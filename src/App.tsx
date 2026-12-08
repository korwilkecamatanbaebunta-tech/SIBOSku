import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  FileCheck2,
  FileUp,
  Home,
  LayoutDashboard,
  Menu,
  Settings,
  Store,
  X,
} from 'lucide-react';
import { ActivationGate } from './components/ActivationGate';
import { BkuRapbsImporter } from './components/BkuRapbsImporter';
import { HomeWelcomePage } from './components/HomeWelcomePage';
import { NotificationDrawer } from './components/NotificationDrawer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewDashboard } from './components/OverviewDashboard';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SchoolSettings } from './components/SchoolSettings';
import { SpjDocumentPreview } from './components/SpjDocumentPreview';
import { TransactionsLedger } from './components/TransactionsLedger';
import { VendorsDirectory } from './components/VendorsDirectory';
import { createInitialAppState, defaultSchoolProfile } from './data/seedData';
import { isApiUnavailableError, safeParseJsonResponse } from './utils/httpUtils';
import {
  clearStoredOfflineLicense,
  loadStoredOfflineLicense,
  normalizeNpsn,
  saveStoredOfflineLicense,
  verifyOfflineActivationCode,
  type StoredOfflineLicense,
} from './utils/offlineLicense';
import {
  loadFromLocalDb,
  saveToLocalDb,
  type LocalDbSaveInfo,
} from './utils/localDatabase';
import {
  applyClearAllDataToState,
  applyCreateTransactionToState,
  applyCreateVendorToState,
  applyDeleteTransactionToState,
  applyDeleteVendorToState,
  applyGenerateAllSpjToState,
  applyGenerateSpjToState,
  applyImportCommitToState,
  applySavePdfArchiveToState,
  applySaveSchoolToState,
  applySyncVendorsFromBkuToState,
  applyUpdateTransactionToState,
  applyUpdateVendorToState,
  loadLocalState,
  saveLocalState,
} from './utils/localBosStore';
import {
  sortBkuTransactions,
  sortSpjPackagesByBku,
  type TransactionUpdateInput,
} from './utils/bosLogic';
import type {
  ActiveView,
  BkuTransaction,
  BosAppState,
  FakturFormat,
  JenisBelanja,
  RapbsItem,
  SchoolProfile,
  SpjDocumentPackage,
  SpjLineItem,
  UserRole,
  VendorPartner,
  VerificationNotification,
} from './types/bos';

const NAV_ITEMS: Array<{ id: ActiveView; label: string; icon: React.ReactNode }> = [
  { id: 'home', label: 'Beranda', icon: <Home className="h-4 w-4" /> },
  { id: 'overview', label: 'Ringkasan', icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'ledger', label: 'Buku Kas & SPJ', icon: <BookOpen className="h-4 w-4" /> },
  { id: 'vendors', label: 'Penyedia & Rekanan', icon: <Store className="h-4 w-4" /> },
  { id: 'importer', label: 'Impor BKU/RAPBS', icon: <FileUp className="h-4 w-4" /> },
  { id: 'documents', label: 'Dokumen SPJ', icon: <FileCheck2 className="h-4 w-4" /> },
  { id: 'settings', label: 'Pengaturan', icon: <Settings className="h-4 w-4" /> },
];

const VIEW_TITLES: Record<ActiveView, string> = {
  home: 'Beranda & Pengantar Aplikasi',
  overview: 'Ringkasan Pelaporan Dana BOS',
  ledger: 'Buku Kas Umum & Generator SPJ',
  vendors: 'Data Penyedia Barang/Jasa & Rekanan',
  importer: 'Impor Otomatis BKU & RAPBS (PDF)',
  documents: 'Kuitansi, BAST, Nota Pesanan & Faktur',
  settings: 'Identitas Sekolah & Penandatangan',
};

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [school, setSchool] = useState<SchoolProfile>(defaultSchoolProfile);
  const [rapbs, setRapbs] = useState<RapbsItem[]>([]);
  const [transactions, setTransactions] = useState<BkuTransaction[]>([]);
  const [spjPackages, setSpjPackages] = useState<SpjDocumentPackage[]>([]);
  const [vendors, setVendors] = useState<VendorPartner[]>([]);
  const [notifications, setNotifications] = useState<VerificationNotification[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeRole] = useState<UserRole>('bendahara');
  const [selectedSpjId, setSelectedSpjId] = useState<string | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [liveToast, setLiveToast] = useState<VerificationNotification | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const [serverAvailable, setServerAvailable] = useState(true);
  const [dbSaveInfo, setDbSaveInfo] = useState<LocalDbSaveInfo | null>(null);
  const [licenseChecking, setLicenseChecking] = useState(true);
  const [activeLicense, setActiveLicense] = useState<StoredOfflineLicense | null>(null);
  const [licenseLockNotice, setLicenseLockNotice] = useState<string | null>(null);
  const activeLicenseRef = useRef<StoredOfflineLicense | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const stateRef = useRef<BosAppState>(createInitialAppState());

  const applyAppState = useCallback((next: BosAppState) => {
    const sortedTransactions = sortBkuTransactions(next.transactions);
    const sortedSpjPackages = sortSpjPackagesByBku(next.spjPackages, sortedTransactions);
    const normalizedVendors = Array.isArray(next.vendors) ? next.vendors : [];
    const lockedNpsn = activeLicenseRef.current?.npsn;
    const syncedSchool = lockedNpsn
      ? { ...next.school, npsn: lockedNpsn }
      : next.school;
    const normalizedNext: BosAppState = {
      ...next,
      school: syncedSchool,
      transactions: sortedTransactions,
      spjPackages: sortedSpjPackages,
      vendors: normalizedVendors,
    };
    stateRef.current = normalizedNext;
    setSchool(normalizedNext.school);
    setRapbs(normalizedNext.rapbs);
    setTransactions(normalizedNext.transactions);
    setSpjPackages(normalizedNext.spjPackages);
    setVendors(normalizedVendors);
    setNotifications(normalizedNext.notifications);
    setSelectedSpjId((prev) =>
      prev && normalizedNext.spjPackages.some((s) => s.id === prev)
        ? prev
        : normalizedNext.spjPackages[0]?.id || null
    );
    saveLocalState(normalizedNext);
    void saveToLocalDb(normalizedNext).then(setDbSaveInfo);
  }, []);

  const showToast = useCallback((notif: VerificationNotification) => {
    setLiveToast(notif);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setLiveToast(null);
    }, 6000);
  }, []);

  const fetchInitialState = useCallback(async () => {
    try {
      const resp = await fetch('/api/state');
      if (!resp.ok) {
        setServerAvailable(false);
        const local = await loadFromLocalDb();
        applyAppState(local.state);
        return;
      }
      const data = await resp.json();
      setServerAvailable(true);
      const next: BosAppState = {
        school: data.school || stateRef.current.school,
        rapbs: Array.isArray(data.rapbs) ? data.rapbs : [],
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
        spjPackages: Array.isArray(data.spjPackages) ? data.spjPackages : [],
        vendors: Array.isArray(data.vendors) ? data.vendors : [],
        notifications: Array.isArray(data.notifications) ? data.notifications : [],
        activeRole: stateRef.current.activeRole,
      };
      applyAppState(next);
    } catch {
      setServerAvailable(false);
      const local = await loadFromLocalDb();
      applyAppState(local.state);
    } finally {
      setLoading(false);
    }
  }, [applyAppState]);

  useEffect(() => {
    let cancelled = false;
    const verifyStoredLicense = async () => {
      const stored = loadStoredOfflineLicense();
      if (!stored) {
        if (!cancelled) {
          activeLicenseRef.current = null;
          setActiveLicense(null);
          setLicenseChecking(false);
        }
        return;
      }
      const res = await verifyOfflineActivationCode(stored.code, stored.npsn);
      if (cancelled) return;
      if (res.valid) {
        const verified: StoredOfflineLicense = {
          code: res.code,
          npsn: res.npsn,
          expiresAt: res.expiresAt,
          activatedAt: stored.activatedAt || new Date().toISOString(),
        };
        activeLicenseRef.current = verified;
        setActiveLicense(verified);
        setLicenseLockNotice(null);
        if (normalizeNpsn(stateRef.current.school.npsn) !== verified.npsn) {
          applyAppState({
            ...stateRef.current,
            school: { ...stateRef.current.school, npsn: verified.npsn },
          });
        }
      } else {
        clearStoredOfflineLicense();
        activeLicenseRef.current = null;
        setActiveLicense(null);
        setLicenseLockNotice(res.reason);
      }
      setLicenseChecking(false);
    };
    void verifyStoredLicense();
    return () => {
      cancelled = true;
    };
  }, [applyAppState]);

  useEffect(() => {
    fetchInitialState();
  }, [fetchInitialState]);

  useEffect(() => {
    if (!serverAvailable) return;
    let closed = false;
    let reconnectDelay = 1000;
    let timerId: number | null = null;

    const connectWs = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        reconnectDelay = 1000;
        ws.send(JSON.stringify({ event: 'client:role', role: activeRole }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { event: string; payload: any };
          if (msg.event === 'state:init') {
            applyAppState({
              school: msg.payload.school,
              rapbs: msg.payload.rapbs,
              transactions: msg.payload.transactions,
              spjPackages: msg.payload.spjPackages,
              vendors: Array.isArray(msg.payload.vendors) ? msg.payload.vendors : stateRef.current.vendors,
              notifications: msg.payload.notifications,
              activeRole: stateRef.current.activeRole,
            });
            setLoading(false);
          } else if (msg.event === 'state:sync') {
            applyAppState({
              school: msg.payload.school || stateRef.current.school,
              rapbs: msg.payload.rapbs || stateRef.current.rapbs,
              transactions: msg.payload.transactions || stateRef.current.transactions,
              spjPackages: msg.payload.spjPackages || stateRef.current.spjPackages,
              vendors: Array.isArray(msg.payload.vendors) ? msg.payload.vendors : stateRef.current.vendors,
              notifications: stateRef.current.notifications,
              activeRole: stateRef.current.activeRole,
            });
          } else if (msg.event === 'vendors:sync') {
            applyAppState({
              ...stateRef.current,
              vendors: Array.isArray(msg.payload) ? msg.payload : [],
            });
          } else if (msg.event === 'school:updated') {
            applyAppState({ ...stateRef.current, school: msg.payload });
          } else if (msg.event === 'spj:list') {
            applyAppState({ ...stateRef.current, spjPackages: msg.payload });
          } else if (msg.event === 'spj:updated') {
            const updated = msg.payload as SpjDocumentPackage;
            const exists = stateRef.current.spjPackages.some((s) => s.id === updated.id);
            const spjPackages = exists
              ? stateRef.current.spjPackages.map((s) => (s.id === updated.id ? updated : s))
              : [updated, ...stateRef.current.spjPackages];
            applyAppState({ ...stateRef.current, spjPackages });
          } else if (msg.event === 'notification:new') {
            const notif = msg.payload as VerificationNotification;
            const notifications = stateRef.current.notifications.some((n) => n.id === notif.id)
              ? stateRef.current.notifications
              : [notif, ...stateRef.current.notifications].slice(0, 50);
            applyAppState({ ...stateRef.current, notifications });
            showToast(notif);
          } else if (msg.event === 'notifications:sync') {
            applyAppState({ ...stateRef.current, notifications: msg.payload });
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          timerId = window.setTimeout(connectWs, reconnectDelay);
          reconnectDelay = Math.min(reconnectDelay * 2, 10000);
        }
      };
    };

    connectWs();

    return () => {
      closed = true;
      if (timerId) window.clearTimeout(timerId);
      wsRef.current?.close();
    };
  }, [serverAvailable, showToast, applyAppState]);

  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event: 'client:role', role: activeRole }));
    }
  }, [activeRole]);

  const navigateTo = (view: ActiveView, spjId?: string) => {
    if (spjId) setSelectedSpjId(spjId);
    setActiveView(view);
    setMobileNavOpen(false);
  };

  const handleCreateTransaction = async (payload: {
    tanggal: string;
    noBukti: string;
    kodeKegiatan: string;
    kodeRekening: string;
    uraian: string;
    penerima: string;
    alamatPenerima: string;
    npwpPenerima: string;
    jumlahBruto: number;
    jenisBelanja: JenisBelanja;
    fakturFormat?: FakturFormat;
    items?: SpjLineItem[];
    autoCreateSpj: boolean;
    nomorNotaPesanan?: string;
    tanggalNotaPesanan?: string;
    nomorFaktur?: string;
    tanggalFaktur?: string;
    nomorBast?: string;
    tanggalBast?: string;
    tanggalLunasBayar?: string;
    ppn?: number;
    pph21?: number;
    pph22?: number;
    pph23?: number;
    ppd?: number;
    pajakManual?: boolean;
  }) => {
    if (serverAvailable) {
      try {
        const resp = await fetch('/api/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await safeParseJsonResponse<{ spjPackage?: { id: string } }>(resp);
        if (data.spjPackage) {
          setSelectedSpjId(data.spjPackage.id);
        }
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applyCreateTransactionToState(stateRef.current, payload);
    applyAppState(res.nextState);
    if (res.spjPackage) setSelectedSpjId(res.spjPackage.id);
    if (res.notification) showToast(res.notification);
  };

  const handleUpdateTransaction = async (
    transactionId: string,
    payload: TransactionUpdateInput
  ) => {
    if (serverAvailable) {
      try {
        const resp = await fetch(`/api/transactions/${transactionId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applyUpdateTransactionToState(stateRef.current, transactionId, payload);
    applyAppState(res.nextState);
  };

  const handleDeleteTransaction = async (transactionId: string) => {
    if (serverAvailable) {
      try {
        const resp = await fetch(`/api/transactions/${transactionId}`, {
          method: 'DELETE',
        });
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    applyAppState(applyDeleteTransactionToState(stateRef.current, transactionId));
  };

  const handleClearAllData = async (includeRapbs: boolean) => {
    if (serverAvailable) {
      try {
        const resp = await fetch(
          `/api/transactions?includeRapbs=${includeRapbs ? '1' : '0'}`,
          { method: 'DELETE' }
        );
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applyClearAllDataToState(stateRef.current, includeRapbs);
    applyAppState(res.nextState);
    showToast(res.notification);
  };

  const handleGenerateSpj = async (transactionId: string) => {
    if (serverAvailable) {
      try {
        const resp = await fetch('/api/spj/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transactionId }),
        });
        const data = await safeParseJsonResponse<{ spjPackage?: { id: string } }>(resp);
        await fetchInitialState();
        if (data.spjPackage?.id) {
          navigateTo('documents', data.spjPackage.id);
        }
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applyGenerateSpjToState(stateRef.current, transactionId);
    applyAppState(res.nextState);
    if (res.spjPackage) navigateTo('documents', res.spjPackage.id);
  };

  const handleGenerateAllSpj = async () => {
    if (serverAvailable) {
      try {
        const resp = await fetch('/api/spj/generate-all', { method: 'POST' });
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applyGenerateAllSpjToState(stateRef.current);
    applyAppState(res.nextState);
  };

  const handleCommitImport = async (payload: {
    transactions: BkuTransaction[];
    rapbsItems: RapbsItem[];
    schoolPatch?: Partial<SchoolProfile>;
    autoGenerateSpj: boolean;
    replaceExisting?: boolean;
  }) => {
    const lockedNpsn = activeLicenseRef.current?.npsn;
    if (lockedNpsn && payload.schoolPatch?.npsn) {
      const importedNpsn = normalizeNpsn(payload.schoolPatch.npsn);
      if (importedNpsn && importedNpsn !== lockedNpsn) {
        throw new Error(
          `Impor ditolak: dokumen berasal dari NPSN ${importedNpsn}, sedangkan aplikasi terkunci untuk NPSN ${lockedNpsn}.`
        );
      }
    }
    const sanitizedPayload =
      lockedNpsn && payload.schoolPatch
        ? { ...payload, schoolPatch: { ...payload.schoolPatch, npsn: lockedNpsn } }
        : payload;

    if (serverAvailable) {
      try {
        const resp = await fetch('/api/import/commit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sanitizedPayload),
        });
        const data = await safeParseJsonResponse<{
          school?: SchoolProfile;
          spjPackages?: SpjDocumentPackage[];
        }>(resp);
        if (data.school) {
          setSchool(lockedNpsn ? { ...data.school, npsn: lockedNpsn } : data.school);
        }
        if (Array.isArray(data.spjPackages) && data.spjPackages.length > 0) {
          setSelectedSpjId(data.spjPackages[0].id);
        }
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applyImportCommitToState(stateRef.current, sanitizedPayload);
    applyAppState(res.nextState);
    if (res.addedSpjs.length > 0) {
      setSelectedSpjId(res.addedSpjs[0].id);
    }
    showToast(res.notification);
  };

  const handleSavePdfArchive = async (
    spjId: string,
    pdfBase64: string,
    fileName: string
  ) => {
    if (serverAvailable) {
      try {
        const resp = await fetch(`/api/spj/${spjId}/save-pdf`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pdfBase64, fileName }),
        });
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    applyAppState(applySavePdfArchiveToState(stateRef.current, spjId));
  };

  const handleSaveSchool = async (updated: SchoolProfile) => {
    const lockedNpsn = activeLicenseRef.current?.npsn;
    const enforcedSchool = lockedNpsn ? { ...updated, npsn: lockedNpsn } : updated;
    if (serverAvailable) {
      try {
        const resp = await fetch('/api/school', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(enforcedSchool),
        });
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    applyAppState(applySaveSchoolToState(stateRef.current, enforcedSchool));
  };

  const handleResetDemo = async () => {
    if (serverAvailable) {
      try {
        const resp = await fetch('/api/reset-demo', { method: 'POST' });
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    applyAppState(createInitialAppState());
  };

  const handleRestoreDatabase = async (restored: BosAppState) => {
    const lockedNpsn = activeLicenseRef.current?.npsn;
    if (lockedNpsn) {
      const backupNpsn = normalizeNpsn(restored.school?.npsn || '');
      if (backupNpsn !== lockedNpsn) {
        throw new Error(
          `Pemulihan ditolak: file cadangan milik NPSN ${backupNpsn || '(kosong)'}, sedangkan aplikasi terkunci untuk NPSN ${lockedNpsn}.`
        );
      }
    }
    if (serverAvailable) {
      try {
        const resp = await fetch('/api/state/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(restored),
        });
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    applyAppState(restored);
  };

  const handleActivated = async (lic: {
    code: string;
    npsn: string;
    expiresAt: string | null;
  }) => {
    const stored: StoredOfflineLicense = {
      code: lic.code,
      npsn: lic.npsn,
      expiresAt: lic.expiresAt,
      activatedAt: new Date().toISOString(),
    };
    saveStoredOfflineLicense(stored);
    activeLicenseRef.current = stored;
    setActiveLicense(stored);
    setLicenseLockNotice(null);
    const currentSchool = stateRef.current.school;
    if (normalizeNpsn(currentSchool.npsn) !== lic.npsn) {
      await handleSaveSchool({ ...currentSchool, npsn: lic.npsn });
    }
  };

  const handleDeactivateLicense = () => {
    clearStoredOfflineLicense();
    activeLicenseRef.current = null;
    setActiveLicense(null);
    setLicenseLockNotice(null);
  };

  const handleCreateVendor = async (payload: Omit<VendorPartner, 'id'>) => {
    if (serverAvailable) {
      try {
        const resp = await fetch('/api/vendors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await safeParseJsonResponse<{ vendors?: VendorPartner[] }>(resp);
        if (Array.isArray(data.vendors)) {
          applyAppState({ ...stateRef.current, vendors: data.vendors });
        } else {
          await fetchInitialState();
        }
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applyCreateVendorToState(stateRef.current, payload);
    applyAppState(res.nextState);
  };

  const handleUpdateVendor = async (
    vendorId: string,
    patch: Partial<Omit<VendorPartner, 'id'>>
  ) => {
    if (serverAvailable) {
      try {
        const resp = await fetch(`/api/vendors/${vendorId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await safeParseJsonResponse<{ vendors?: VendorPartner[] }>(resp);
        if (Array.isArray(data.vendors)) {
          applyAppState({ ...stateRef.current, vendors: data.vendors });
        } else {
          await fetchInitialState();
        }
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applyUpdateVendorToState(stateRef.current, vendorId, patch);
    applyAppState(res.nextState);
  };

  const handleDeleteVendor = async (vendorId: string) => {
    if (serverAvailable) {
      try {
        const resp = await fetch(`/api/vendors/${vendorId}`, {
          method: 'DELETE',
        });
        const data = await safeParseJsonResponse<{ vendors?: VendorPartner[] }>(resp);
        if (Array.isArray(data.vendors)) {
          applyAppState({ ...stateRef.current, vendors: data.vendors });
        } else {
          await fetchInitialState();
        }
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    applyAppState(applyDeleteVendorToState(stateRef.current, vendorId));
  };

  const handleSyncVendorsFromBku = async (): Promise<number> => {
    if (serverAvailable) {
      try {
        const resp = await fetch('/api/vendors/sync-from-bku', { method: 'POST' });
        const data = await safeParseJsonResponse<{
          addedCount?: number;
          vendors?: VendorPartner[];
        }>(resp);
        if (Array.isArray(data.vendors)) {
          applyAppState({ ...stateRef.current, vendors: data.vendors });
        } else {
          await fetchInitialState();
        }
        return Number(data.addedCount || 0);
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const res = applySyncVendorsFromBkuToState(stateRef.current);
    applyAppState(res.nextState);
    return res.addedCount;
  };

  const handleMarkAllNotificationsRead = async () => {
    const nextNotifications = stateRef.current.notifications.map((n) => ({ ...n, read: true }));
    applyAppState({ ...stateRef.current, notifications: nextNotifications });
    try {
      await fetch('/api/notifications/read-all', { method: 'POST' });
    } catch {
      // Local state already updated
    }
  };

  const handleSelectNotification = async (notif: VerificationNotification) => {
    if (!notif.read) {
      const nextNotifications = stateRef.current.notifications.map((n) =>
        n.id === notif.id ? { ...n, read: true } : n
      );
      applyAppState({ ...stateRef.current, notifications: nextNotifications });
      try {
        await fetch(`/api/notifications/${notif.id}/read`, { method: 'POST' });
      } catch {
        // Local state already updated
      }
    }
    setNotifOpen(false);
    navigateTo('documents', notif.spjId);
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  if (licenseChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-900 px-4 text-sm text-slate-300">
        Memeriksa lisensi offline aplikasi...
      </div>
    );
  }

  if (!activeLicense) {
    return (
      <ActivationGate
        defaultNpsn={school.npsn}
        lockNotice={licenseLockNotice}
        onActivated={handleActivated}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="flex min-h-screen">
        {/* Sidebar Navigation (Desktop) */}
        <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-900 text-slate-100 lg:flex">
          <div className="border-b border-slate-800 px-5 py-5">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="block w-full text-left focus:outline-none"
              aria-label="Kembali ke Beranda SI-BOSku"
            >
              <div className="flex items-center justify-center rounded-xl bg-white px-3 py-2 shadow-sm">
                <img
                  src="/assets/aistudio/Logo_Profesional_SI-BOSku_bf797031.png"
                  alt="Logo SI-BOSku"
                  className="h-16 w-auto max-w-full object-contain"
                />
              </div>
              <span className="mt-3 block font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
                SI-BOSku
              </span>
            </button>
            <p className="mt-1 truncate text-xs text-slate-400">{school.namaSekolah}</p>
            <p className="font-mono text-[11px] text-slate-500">
              NPSN {school.npsn} · TA {school.tahunAnggaran}
            </p>
          </div>

          <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Navigasi Utama">
            {NAV_ITEMS.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileNavOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-950/50"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative z-10 flex w-72 flex-col bg-slate-900 text-slate-100">
              <div className="border-b border-slate-800 px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => navigateTo('home')}
                    className="flex-1 text-left focus:outline-none"
                    aria-label="Kembali ke Beranda SI-BOSku"
                  >
                    <div className="flex items-center justify-center rounded-xl bg-white px-3 py-2">
                      <img
                        src="/assets/aistudio/Logo_Profesional_SI-BOSku_bf797031.png"
                        alt="Logo SI-BOSku"
                        className="h-14 w-auto max-w-full object-contain"
                      />
                    </div>
                    <span className="mt-2.5 block font-display text-lg font-bold tracking-tight text-white">
                      SI-BOSku
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Tutup menu"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <p className="mt-1 truncate text-xs text-slate-400">{school.namaSekolah}</p>
              </div>
              <nav className="flex-1 space-y-1 p-3">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium ${
                      activeView === item.id
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Header Bar */}
          <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Buka menu navigasi"
                className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => navigateTo('home')}
                className="shrink-0 rounded-md focus:outline-none"
                aria-label="Beranda SI-BOSku"
              >
                <img
                  src="/assets/aistudio/Logo_Profesional_SI-BOSku_bf797031.png"
                  alt="Logo SI-BOSku"
                  className="h-8 w-auto object-contain sm:h-9"
                />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
                  {VIEW_TITLES[activeView]}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <PWAInstallButton compact />

              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label={`Notifikasi verifikasi (${unreadCount} belum dibaca)`}
                className="relative inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap transition-colors"
              >
                <Bell className="h-4 w-4 text-slate-600" />
                <span className="hidden sm:inline">Notifikasi</span>
                {unreadCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-teal-700 px-1.5 font-mono text-[11px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigateTo('importer')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap transition-colors sm:px-4"
              >
                <FileUp className="h-4 w-4" />
                <span className="sm:hidden">Impor</span>
                <span className="hidden sm:inline">Impor BKU / RAPBS</span>
              </button>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 p-4 sm:p-8">
            <div className="mx-auto max-w-7xl">
              {loading ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
                      />
                    ))}
                  </div>
                  <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
                </div>
              ) : (
                <>
                  {activeView === 'home' && (
                    <HomeWelcomePage
                      school={school}
                      rapbs={rapbs}
                      transactions={transactions}
                      spjPackages={spjPackages}
                      vendors={vendors}
                      onNavigate={navigateTo}
                    />
                  )}
                  {activeView === 'overview' && (
                    <OverviewDashboard
                      school={school}
                      rapbs={rapbs}
                      transactions={transactions}
                      spjPackages={spjPackages}
                      notifications={notifications}
                      onNavigate={navigateTo}
                    />
                  )}
                  {activeView === 'ledger' && (
                    <TransactionsLedger
                      transactions={transactions}
                      spjPackages={spjPackages}
                      rapbs={rapbs}
                      vendors={vendors}
                      onCreateTransaction={handleCreateTransaction}
                      onUpdateTransaction={handleUpdateTransaction}
                      onDeleteTransaction={handleDeleteTransaction}
                      onClearAllData={handleClearAllData}
                      onGenerateSpj={handleGenerateSpj}
                      onGenerateAllSpj={handleGenerateAllSpj}
                      onOpenSpjDocument={(spjId) => navigateTo('documents', spjId)}
                      onSavePdfArchive={handleSavePdfArchive}
                    />
                  )}
                  {activeView === 'vendors' && (
                    <VendorsDirectory
                      vendors={vendors}
                      transactions={transactions}
                      onCreateVendor={handleCreateVendor}
                      onUpdateVendor={handleUpdateVendor}
                      onDeleteVendor={handleDeleteVendor}
                      onSyncFromBku={handleSyncVendorsFromBku}
                    />
                  )}
                  {activeView === 'importer' && (
                    <BkuRapbsImporter
                      lockedNpsn={activeLicense.npsn}
                      onCommitImport={handleCommitImport}
                      onNavigateSpj={() => navigateTo('documents')}
                    />
                  )}
                  {activeView === 'documents' && (
                    <SpjDocumentPreview
                      spjList={spjPackages}
                      selectedSpjId={selectedSpjId}
                      onSelectSpj={setSelectedSpjId}
                      onSavePdfArchive={handleSavePdfArchive}
                      transactions={transactions}
                      rapbs={rapbs}
                      vendors={vendors}
                      onUpdateTransaction={handleUpdateTransaction}
                    />
                  )}
                  {activeView === 'settings' && (
                    <SchoolSettings
                      school={school}
                      appState={{
                        school,
                        rapbs,
                        transactions,
                        spjPackages,
                        vendors,
                        notifications,
                        activeRole,
                      }}
                      dbSaveInfo={dbSaveInfo}
                      activeLicense={activeLicense}
                      onDeactivateLicense={handleDeactivateLicense}
                      onSaveSchool={handleSaveSchool}
                      onResetDemo={handleResetDemo}
                      onRestoreDatabase={handleRestoreDatabase}
                    />
                  )}
                </>
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Real-Time Notification Drawer */}
      <NotificationDrawer
        open={notifOpen}
        notifications={notifications}
        wsConnected={wsConnected}
        onClose={() => setNotifOpen(false)}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onSelectNotification={handleSelectNotification}
      />

      {/* Live Real-Time Toast Banner */}
      {liveToast && !notifOpen && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed right-4 bottom-4 z-30 w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-lg"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-teal-800">{liveToast.judul}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{liveToast.pesan}</p>
              <button
                type="button"
                onClick={() => {
                  setLiveToast(null);
                  navigateTo('documents', liveToast.spjId);
                }}
                className="mt-2 text-xs font-semibold text-teal-700 hover:text-teal-800"
              >
                Lihat Dokumen ({liveToast.nomorKuitansi})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              aria-label="Tutup notifikasi"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
