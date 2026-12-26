import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  DatabaseBackup,
  FileCheck2,
  FileUp,
  HardDriveDownload,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptText,
  Settings,
  Store,
  X,
} from 'lucide-react';
import { ActivationGate } from './components/ActivationGate';
import { BackupRestorePage } from './components/BackupRestorePage';
import { BkuRapbsImporter } from './components/BkuRapbsImporter';
import { DownloadCenterPage } from './components/DownloadCenterPage';
import { HomeWelcomePage } from './components/HomeWelcomePage';
import { NotificationDrawer } from './components/NotificationDrawer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewDashboard } from './components/OverviewDashboard';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SchoolSettings } from './components/SchoolSettings';
import { SpjDocumentPreview } from './components/SpjDocumentPreview';
import { TaxRecapPage } from './components/TaxRecapPage';
import { TransactionsLedger } from './components/TransactionsLedger';
import { VendorsDirectory } from './components/VendorsDirectory';
import { createEmptySchoolState, createInitialAppState, defaultSchoolProfile } from './data/seedData';
import { isApiUnavailableError, safeParseJsonResponse } from './utils/httpUtils';
import {
  getStoredOfflineLicense,
  hashOfflinePassword,
  listRegisteredOfflineSchools,
  loadStoredOfflineLicenses,
  normalizeNpsn,
  removeStoredOfflineLicense,
  saveStoredOfflineLicense,
  verifyOfflineActivationCode,
  verifyOfflinePassword,
  type RegisteredSchoolSummary,
  type StoredOfflineLicense,
  type StoredPasswordHash,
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
  { id: 'taxes', label: 'Rekap Pajak', icon: <ReceiptText className="h-4 w-4" /> },
  { id: 'vendors', label: 'Penyedia & Rekanan', icon: <Store className="h-4 w-4" /> },
  { id: 'importer', label: 'Impor BKU/RAPBS', icon: <FileUp className="h-4 w-4" /> },
  { id: 'documents', label: 'Dokumen SPJ', icon: <FileCheck2 className="h-4 w-4" /> },
  { id: 'downloads', label: 'Pusat Unduhan', icon: <HardDriveDownload className="h-4 w-4" /> },
  { id: 'settings', label: 'Pengaturan', icon: <Settings className="h-4 w-4" /> },
  { id: 'backup', label: 'Backup & Restore', icon: <DatabaseBackup className="h-4 w-4" /> },
];

const VIEW_TITLES: Record<ActiveView, string> = {
  home: 'Beranda & Pengantar Aplikasi',
  overview: 'Ringkasan Pelaporan Dana BOS',
  ledger: 'Buku Kas Umum & Generator SPJ',
  taxes: 'Rekapitulasi & Rangkuman Pajak',
  vendors: 'Data Penyedia Barang/Jasa & Rekanan',
  importer: 'Impor Otomatis BKU & RAPBS (PDF)',
  documents: 'Kuitansi, BAST, Nota Pesanan & Faktur',
  downloads: 'Pusat Unduhan Laporan',
  settings: 'Identitas Sekolah & Penandatangan',
  backup: 'Backup & Restore Database',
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
  const [serverAuthMode, setServerAuthMode] = useState<'loading' | 'server' | 'offline'>('loading');
  const [serverHasPassword, setServerHasPassword] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [dbSaveInfo, setDbSaveInfo] = useState<LocalDbSaveInfo | null>(null);
  const [licenseChecking, setLicenseChecking] = useState(true);
  const [activeLicense, setActiveLicense] = useState<StoredOfflineLicense | null>(null);
  const [registeredSchools, setRegisteredSchools] = useState<RegisteredSchoolSummary[]>([]);
  const [sessionUnlocked, setSessionUnlocked] = useState(false);
  const [licenseLockNotice, setLicenseLockNotice] = useState<string | null>(null);
  const activeLicenseRef = useRef<StoredOfflineLicense | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const serverAvailableRef = useRef<boolean>(true);
  const wsRef = useRef<WebSocket | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const stateRef = useRef<BosAppState>(createInitialAppState());

  useEffect(() => {
    serverAvailableRef.current = serverAvailable;
  }, [serverAvailable]);

  const setSessionToken = useCallback((token: string | null) => {
    authTokenRef.current = token;
    setAuthToken(token);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (token) {
          window.localStorage.setItem('siap_bosku_session_token', token);
        } else {
          window.localStorage.removeItem('siap_bosku_session_token');
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const authFetch = useCallback(
    async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (authTokenRef.current) {
        headers.set('Authorization', `Bearer ${authTokenRef.current}`);
      }
      const resp = await fetch(input, { ...init, headers });
      if (resp.status === 401 && serverAuthMode === 'server') {
        setSessionToken(null);
        setSessionUnlocked(false);
        setLicenseLockNotice('Sesi login telah berakhir. Silakan masuk kembali.');
      }
      return resp;
    },
    [serverAuthMode, setSessionToken]
  );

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
    // Saat server SQLite aktif, jangan kloning seluruh DB ke localStorage/IndexedDB setiap klik simpan
    if (!serverAvailableRef.current) {
      void saveToLocalDb(normalizedNext, lockedNpsn || normalizedNext.school.npsn).then(setDbSaveInfo);
    }
  }, []);

  const clearInMemoryWorkspace = useCallback((nextSchool?: SchoolProfile) => {
    const fallback = nextSchool || defaultSchoolProfile;
    const empty: BosAppState = {
      school: fallback,
      rapbs: [],
      transactions: [],
      spjPackages: [],
      vendors: [],
      notifications: [],
      activeRole: 'bendahara',
    };
    stateRef.current = empty;
    setSchool(fallback);
    setRapbs([]);
    setTransactions([]);
    setSpjPackages([]);
    setVendors([]);
    setNotifications([]);
    setSelectedSpjId(null);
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

  const refreshServerAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/status');
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('application/json')) return null;
      const data = (await resp.json()) as {
        initialized?: boolean;
        hasPassword?: boolean;
        registeredSchools?: RegisteredSchoolSummary[];
        lockNotice?: string;
        license?: {
          npsn: string;
          schoolName?: string;
          expiresAt: string | null;
          activatedAt?: string;
          code?: string;
        } | null;
      };
      if (Array.isArray(data.registeredSchools)) {
        setRegisteredSchools(data.registeredSchools);
      }
      return data;
    } catch {
      return null;
    }
  }, []);

  const fetchInitialState = useCallback(async () => {
    if (serverAuthMode === 'loading') return;
    if (serverAuthMode === 'server' && !authTokenRef.current) {
      setLoading(false);
      return;
    }
    const scopedNpsn = activeLicenseRef.current?.npsn;
    if (serverAuthMode === 'offline') {
      const local = await loadFromLocalDb(scopedNpsn);
      if (
        scopedNpsn &&
        normalizeNpsn(local.state.school?.npsn || '') !== normalizeNpsn(scopedNpsn)
      ) {
        const empty = createEmptySchoolState(
          scopedNpsn,
          activeLicenseRef.current?.schoolName || `Sekolah ${scopedNpsn}`
        );
        applyAppState(empty);
      } else {
        applyAppState(local.state);
      }
      setLoading(false);
      return;
    }
    try {
      const resp = await authFetch('/api/state');
      if (resp.status === 401) {
        setLoading(false);
        return;
      }
      if (!resp.ok) {
        setServerAvailable(false);
        const local = await loadFromLocalDb(scopedNpsn);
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
      const local = await loadFromLocalDb(scopedNpsn);
      applyAppState(local.state);
    } finally {
      setLoading(false);
    }
  }, [applyAppState, authFetch, serverAuthMode]);

  useEffect(() => {
    let cancelled = false;
    const bootstrapAuth = async () => {
      try {
        let savedToken: string | null = null;
        try {
          savedToken =
            typeof window !== 'undefined' && window.localStorage
              ? window.localStorage.getItem('siap_bosku_session_token')
              : null;
        } catch {
          savedToken = null;
        }

        const resp = await fetch('/api/auth/status', {
          headers: savedToken ? { Authorization: `Bearer ${savedToken}` } : undefined,
        });
        const contentType = resp.headers.get('content-type') || '';
        if (resp.ok && contentType.includes('application/json')) {
          const data = (await resp.json()) as {
            initialized?: boolean;
            hasPassword?: boolean;
            authenticated?: boolean;
            registeredSchools?: RegisteredSchoolSummary[];
            lockNotice?: string;
            license?: {
              npsn: string;
              schoolName?: string;
              expiresAt: string | null;
              activatedAt?: string;
              code?: string;
            } | null;
          };
          if (cancelled) return;
          setServerAvailable(true);
          setServerAuthMode('server');

          const schools = Array.isArray(data.registeredSchools) ? data.registeredSchools : [];
          setRegisteredSchools(schools);

          if (!data.initialized || schools.length === 0) {
            setSessionToken(null);
            setSessionUnlocked(false);
            activeLicenseRef.current = null;
            setActiveLicense(null);
            setServerHasPassword(false);
            setLicenseLockNotice(data.lockNotice || null);
          } else if (savedToken && data.authenticated && data.license) {
            const serverLic: StoredOfflineLicense = {
              code: data.license.code || '',
              npsn: data.license.npsn,
              schoolName: data.license.schoolName?.trim() || undefined,
              expiresAt: data.license.expiresAt ?? null,
              activatedAt: data.license.activatedAt || new Date().toISOString(),
            };
            activeLicenseRef.current = serverLic;
            setActiveLicense(serverLic);
            setServerHasPassword(Boolean(data.hasPassword));
            setSessionToken(savedToken);
            setLicenseLockNotice(null);
            setLoading(true);
            setSessionUnlocked(true);
          } else {
            setSessionToken(null);
            setSessionUnlocked(false);
            const firstSchool = schools[0];
            const serverLic: StoredOfflineLicense = {
              code: '',
              npsn: firstSchool.npsn,
              schoolName: firstSchool.schoolName || undefined,
              expiresAt: null,
              activatedAt: new Date().toISOString(),
            };
            activeLicenseRef.current = serverLic;
            setActiveLicense(serverLic);
            setServerHasPassword(Boolean(firstSchool.hasPassword));
            setLicenseLockNotice(data.lockNotice || null);
          }
          setLicenseChecking(false);
          return;
        }
      } catch {
        // Offline desktop / no localhost backend available — fall back cleanly to localStorage
      }

      if (cancelled) return;
      setServerAvailable(false);
      setServerAuthMode('offline');

      const storedList = loadStoredOfflineLicenses();
      const validList: StoredOfflineLicense[] = [];
      let lastNotice: string | null = null;
      for (const stored of storedList) {
        const res = await verifyOfflineActivationCode(stored.code, stored.npsn);
        if (cancelled) return;
        if (res.valid) {
          validList.push({
            code: res.code,
            npsn: res.npsn,
            schoolName: stored.schoolName?.trim() || undefined,
            expiresAt: res.expiresAt,
            activatedAt: stored.activatedAt || new Date().toISOString(),
            passwordHash: stored.passwordHash,
          });
        } else {
          removeStoredOfflineLicense(stored.npsn);
          lastNotice = res.reason;
        }
      }

      setRegisteredSchools(
        validList.map((lic) => ({
          npsn: lic.npsn,
          schoolName: lic.schoolName || `Sekolah ${lic.npsn}`,
          hasPassword: Boolean(lic.passwordHash),
        }))
      );

      if (validList.length === 0) {
        activeLicenseRef.current = null;
        setActiveLicense(null);
        setLicenseLockNotice(lastNotice);
        setLicenseChecking(false);
        return;
      }

      const initialLic = validList[0];
      activeLicenseRef.current = initialLic;
      setActiveLicense(initialLic);
      setLicenseLockNotice(null);
      setLicenseChecking(false);
    };
    void bootstrapAuth();
    return () => {
      cancelled = true;
    };
  }, [setSessionToken]);

  useEffect(() => {
    if (serverAuthMode === 'offline' && sessionUnlocked && activeLicense?.npsn) {
      void fetchInitialState();
    } else if (serverAuthMode === 'server' && sessionUnlocked && authToken) {
      void fetchInitialState();
    }
  }, [fetchInitialState, serverAuthMode, sessionUnlocked, authToken, activeLicense?.npsn]);

  useEffect(() => {
    if (!serverAvailable || serverAuthMode !== 'server' || !sessionUnlocked || !authToken) {
      return;
    }
    let closed = false;
    let reconnectDelay = 1000;
    let timerId: number | null = null;

    const connectWs = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(authToken)}&skipInit=1`
      );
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
          } else if (msg.event === 'tx:created' || msg.event === 'tx:updated') {
            const incomingTx = msg.payload?.transaction as BkuTransaction | undefined;
            const incomingSpj = msg.payload?.spjPackage as SpjDocumentPackage | undefined;
            const nextTransactions = incomingTx
              ? stateRef.current.transactions.some((t) => t.id === incomingTx.id)
                ? stateRef.current.transactions.map((t) => (t.id === incomingTx.id ? incomingTx : t))
                : [incomingTx, ...stateRef.current.transactions]
              : stateRef.current.transactions;
            const nextSpjPackages = incomingSpj
              ? stateRef.current.spjPackages.some((s) => s.id === incomingSpj.id)
                ? stateRef.current.spjPackages.map((s) => (s.id === incomingSpj.id ? incomingSpj : s))
                : [incomingSpj, ...stateRef.current.spjPackages]
              : stateRef.current.spjPackages;
            applyAppState({
              ...stateRef.current,
              transactions: nextTransactions,
              spjPackages: nextSpjPackages,
            });
          } else if (msg.event === 'tx:deleted') {
            const deletedId = String(msg.payload?.id || '');
            const deletedSpjId = msg.payload?.spjId ? String(msg.payload.spjId) : '';
            applyAppState({
              ...stateRef.current,
              transactions: stateRef.current.transactions.filter((t) => t.id !== deletedId),
              spjPackages: stateRef.current.spjPackages.filter(
                (s) => s.transactionId !== deletedId && (!deletedSpjId || s.id !== deletedSpjId)
              ),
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
  }, [serverAvailable, serverAuthMode, sessionUnlocked, authToken, showToast, applyAppState]);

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
    namaPenyedia?: string;
    vendorId?: string;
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
        const resp = await authFetch('/api/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await safeParseJsonResponse<{
          transaction?: BkuTransaction;
          spjPackage?: SpjDocumentPackage;
        }>(resp);
        if (data.transaction) {
          const tx = data.transaction;
          const spj = data.spjPackage;
          const nextTransactions = stateRef.current.transactions.some((t) => t.id === tx.id)
            ? stateRef.current.transactions.map((t) => (t.id === tx.id ? tx : t))
            : [tx, ...stateRef.current.transactions];
          const nextSpjPackages = spj
            ? stateRef.current.spjPackages.some((s) => s.id === spj.id)
              ? stateRef.current.spjPackages.map((s) => (s.id === spj.id ? spj : s))
              : [spj, ...stateRef.current.spjPackages]
            : stateRef.current.spjPackages;
          applyAppState({
            ...stateRef.current,
            transactions: nextTransactions,
            spjPackages: nextSpjPackages,
          });
          if (spj) setSelectedSpjId(spj.id);
        } else {
          await fetchInitialState();
        }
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
        const resp = await authFetch(`/api/transactions/${transactionId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await safeParseJsonResponse<{
          transaction?: BkuTransaction;
          spjPackage?: SpjDocumentPackage;
        }>(resp);
        if (data.transaction) {
          const tx = data.transaction;
          const spj = data.spjPackage;
          applyAppState({
            ...stateRef.current,
            transactions: stateRef.current.transactions.map((t) => (t.id === tx.id ? tx : t)),
            spjPackages: spj
              ? stateRef.current.spjPackages.map((s) => (s.id === spj.id ? spj : s))
              : stateRef.current.spjPackages,
          });
        } else {
          await fetchInitialState();
        }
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
        const resp = await authFetch(`/api/transactions/${transactionId}`, {
          method: 'DELETE',
        });
        const data = await safeParseJsonResponse<{ deletedId?: string; spjId?: string }>(resp);
        const deletedId = data.deletedId || transactionId;
        const deletedSpjId = data.spjId || '';
        applyAppState({
          ...stateRef.current,
          transactions: stateRef.current.transactions.filter((t) => t.id !== deletedId),
          spjPackages: stateRef.current.spjPackages.filter(
            (s) => s.transactionId !== deletedId && (!deletedSpjId || s.id !== deletedSpjId)
          ),
        });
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
        const resp = await authFetch(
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
        const resp = await authFetch('/api/spj/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transactionId }),
        });
        const data = await safeParseJsonResponse<{
          transaction?: BkuTransaction;
          spjPackage?: SpjDocumentPackage;
        }>(resp);
        if (data.spjPackage) {
          const spj = data.spjPackage;
          const tx = data.transaction;
          applyAppState({
            ...stateRef.current,
            transactions: tx
              ? stateRef.current.transactions.map((t) => (t.id === tx.id ? tx : t))
              : stateRef.current.transactions,
            spjPackages: stateRef.current.spjPackages.some((s) => s.id === spj.id)
              ? stateRef.current.spjPackages.map((s) => (s.id === spj.id ? spj : s))
              : [spj, ...stateRef.current.spjPackages],
          });
          navigateTo('documents', spj.id);
        } else {
          await fetchInitialState();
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
        const resp = await authFetch('/api/spj/generate-all', { method: 'POST' });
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
        const resp = await authFetch('/api/import/commit', {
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
        const resp = await authFetch(`/api/spj/${spjId}/save-pdf`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pdfBase64, fileName }),
        });
        const data = await safeParseJsonResponse<{ spjPackage?: SpjDocumentPackage }>(resp);
        if (data.spjPackage) {
          const spj = data.spjPackage;
          applyAppState({
            ...stateRef.current,
            spjPackages: stateRef.current.spjPackages.some((s) => s.id === spj.id)
              ? stateRef.current.spjPackages.map((s) => (s.id === spj.id ? spj : s))
              : [spj, ...stateRef.current.spjPackages],
          });
        } else {
          await fetchInitialState();
        }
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
    if (activeLicenseRef.current && enforcedSchool.namaSekolah?.trim()) {
      const nextSchoolName = enforcedSchool.namaSekolah.trim();
      if (activeLicenseRef.current.schoolName !== nextSchoolName) {
        const syncedLicense: StoredOfflineLicense = {
          ...activeLicenseRef.current,
          schoolName: nextSchoolName,
        };
        saveStoredOfflineLicense(syncedLicense);
        activeLicenseRef.current = syncedLicense;
        setActiveLicense(syncedLicense);
      }
    }
    if (serverAvailable) {
      try {
        const resp = await authFetch('/api/school', {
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
        const resp = await authFetch('/api/reset-demo', { method: 'POST' });
        await safeParseJsonResponse(resp);
        await fetchInitialState();
        return;
      } catch (err) {
        if (!isApiUnavailableError(err)) throw err;
        setServerAvailable(false);
      }
    }
    const seed = createInitialAppState();
    const lockedNpsn = activeLicenseRef.current?.npsn;
    const currentName = stateRef.current.school?.namaSekolah;
    applyAppState(
      lockedNpsn
        ? {
            ...seed,
            school: {
              ...seed.school,
              npsn: lockedNpsn,
              namaSekolah: currentName || seed.school.namaSekolah,
            },
          }
        : seed
    );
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
        const resp = await authFetch('/api/state/restore', {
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

  const handleServerRegister = async (payload: {
    npsn: string;
    schoolName: string;
    password: string;
    code: string;
  }) => {
    const resp = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await safeParseJsonResponse<{
      token: string;
      license: {
        code?: string;
        npsn: string;
        schoolName?: string;
        expiresAt: string | null;
        activatedAt?: string;
      };
      school?: SchoolProfile;
    }>(resp);
    const lic: StoredOfflineLicense = {
      code: data.license.code || '',
      npsn: data.license.npsn,
      schoolName: data.license.schoolName?.trim() || payload.schoolName.trim(),
      expiresAt: data.license.expiresAt ?? null,
      activatedAt: data.license.activatedAt || new Date().toISOString(),
    };
    activeLicenseRef.current = lic;
    setActiveLicense(lic);
    setServerHasPassword(true);
    setSessionToken(data.token);
    setLicenseLockNotice(null);
    clearInMemoryWorkspace(data.school);
    setLoading(true);
    setSessionUnlocked(true);
    setActiveView('home');
    void refreshServerAuthStatus();
  };

  const handleServerLogin = async (npsn: string, password: string) => {
    const resp = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ npsn, password }),
    });
    const data = await safeParseJsonResponse<{
      token: string;
      license: {
        code?: string;
        npsn: string;
        schoolName?: string;
        expiresAt: string | null;
        activatedAt?: string;
      };
      school?: SchoolProfile;
    }>(resp);
    const lic: StoredOfflineLicense = {
      code: data.license.code || '',
      npsn: data.license.npsn,
      schoolName: data.license.schoolName?.trim() || undefined,
      expiresAt: data.license.expiresAt ?? null,
      activatedAt: data.license.activatedAt || new Date().toISOString(),
    };
    activeLicenseRef.current = lic;
    setActiveLicense(lic);
    setServerHasPassword(true);
    setSessionToken(data.token);
    setLicenseLockNotice(null);
    clearInMemoryWorkspace(data.school);
    setLoading(true);
    setSessionUnlocked(true);
    setActiveView('home');
    void refreshServerAuthStatus();
  };

  const handleServerSetPassword = async (password: string) => {
    const resp = await fetch('/api/auth/set-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ npsn: activeLicenseRef.current?.npsn, password }),
    });
    const data = await safeParseJsonResponse<{
      token: string;
      license: {
        code?: string;
        npsn: string;
        schoolName?: string;
        expiresAt: string | null;
        activatedAt?: string;
      };
    }>(resp);
    const lic: StoredOfflineLicense = {
      code: data.license.code || '',
      npsn: data.license.npsn,
      schoolName: data.license.schoolName?.trim() || undefined,
      expiresAt: data.license.expiresAt ?? null,
      activatedAt: data.license.activatedAt || new Date().toISOString(),
    };
    activeLicenseRef.current = lic;
    setActiveLicense(lic);
    setServerHasPassword(true);
    setSessionToken(data.token);
    setLicenseLockNotice(null);
    clearInMemoryWorkspace();
    setLoading(true);
    setSessionUnlocked(true);
    void refreshServerAuthStatus();
  };

  const handleActivated = async (lic: {
    code: string;
    npsn: string;
    schoolName: string;
    expiresAt: string | null;
    passwordHash: StoredPasswordHash;
  }) => {
    const cleanNpsn = normalizeNpsn(lic.npsn);
    const cleanSchoolName = lic.schoolName.trim();
    const existing = getStoredOfflineLicense(cleanNpsn);
    const stored: StoredOfflineLicense = {
      code: lic.code,
      npsn: cleanNpsn,
      schoolName: cleanSchoolName || existing?.schoolName || undefined,
      expiresAt: lic.expiresAt,
      activatedAt: new Date().toISOString(),
      passwordHash: lic.passwordHash,
    };
    saveStoredOfflineLicense(stored);
    setRegisteredSchools(listRegisteredOfflineSchools());
    activeLicenseRef.current = stored;
    setActiveLicense(stored);
    setLicenseLockNotice(null);

    const existingLocal = await loadFromLocalDb(cleanNpsn);
    if (normalizeNpsn(existingLocal.state.school?.npsn || '') === cleanNpsn) {
      const syncedSchool: SchoolProfile = {
        ...existingLocal.state.school,
        npsn: cleanNpsn,
        ...(cleanSchoolName ? { namaSekolah: cleanSchoolName } : {}),
      };
      applyAppState({ ...existingLocal.state, school: syncedSchool });
    } else {
      applyAppState(createEmptySchoolState(cleanNpsn, cleanSchoolName || `Sekolah ${cleanNpsn}`));
    }
    setActiveView('home');
    setLoading(false);
    setSessionUnlocked(true);
  };

  const handleOfflineLogin = async (npsn: string, password: string) => {
    const cleanNpsn = normalizeNpsn(npsn);
    const stored = getStoredOfflineLicense(cleanNpsn);
    if (!stored || !stored.passwordHash) {
      throw new Error('NPSN sekolah atau password tidak sesuai.');
    }
    const verifyRes = await verifyOfflineActivationCode(stored.code, stored.npsn);
    if (!verifyRes.valid) {
      removeStoredOfflineLicense(stored.npsn);
      setRegisteredSchools(listRegisteredOfflineSchools());
      throw new Error(verifyRes.reason);
    }
    const passMatch = await verifyOfflinePassword(password, stored.passwordHash);
    if (!passMatch) {
      throw new Error('NPSN sekolah atau password tidak sesuai.');
    }
    activeLicenseRef.current = stored;
    setActiveLicense(stored);
    setLicenseLockNotice(null);
    clearInMemoryWorkspace();
    setLoading(true);
    setActiveView('home');
    setSessionUnlocked(true);
  };

  const handleSetLegacyPassword = async (passwordHash: StoredPasswordHash) => {
    const current = activeLicenseRef.current;
    if (!current) return;
    const updated: StoredOfflineLicense = {
      ...current,
      passwordHash,
    };
    saveStoredOfflineLicense(updated);
    setRegisteredSchools(listRegisteredOfflineSchools());
    activeLicenseRef.current = updated;
    setActiveLicense(updated);
    setSessionUnlocked(true);
    setLicenseLockNotice(null);
  };

  const handleUpdatePassword = async (currentPassword: string, newPassword: string) => {
    if (serverAuthMode === 'server') {
      const resp = await authFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      await safeParseJsonResponse(resp);
      return;
    }
    const current = activeLicenseRef.current;
    if (!current) {
      throw new Error('Lisensi aplikasi belum aktif.');
    }
    if (current.passwordHash) {
      const ok = await verifyOfflinePassword(currentPassword, current.passwordHash);
      if (!ok) {
        throw new Error('Password saat ini tidak sesuai.');
      }
    }
    const nextHash = await hashOfflinePassword(newPassword);
    const updated: StoredOfflineLicense = {
      ...current,
      passwordHash: nextHash,
    };
    saveStoredOfflineLicense(updated);
    setRegisteredSchools(listRegisteredOfflineSchools());
    activeLicenseRef.current = updated;
    setActiveLicense(updated);
  };

  const handleLockSession = () => {
    if (serverAuthMode === 'server' && authTokenRef.current) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authTokenRef.current}` },
      }).catch(() => {
        // Ignore network error on logout
      });
      void refreshServerAuthStatus();
    } else if (serverAuthMode === 'offline') {
      setRegisteredSchools(listRegisteredOfflineSchools());
    }
    wsRef.current?.close();
    setSessionToken(null);
    clearInMemoryWorkspace();
    setSessionUnlocked(false);
    setMobileNavOpen(false);
  };

  const handleDeactivateLicense = () => {
    const currentNpsn = activeLicenseRef.current?.npsn;
    if (serverAuthMode === 'server' && authTokenRef.current) {
      void authFetch('/api/auth/deactivate', { method: 'POST' })
        .then(() => refreshServerAuthStatus())
        .then((data) => {
          const remaining = data?.registeredSchools || [];
          if (remaining.length > 0) {
            const nextLic: StoredOfflineLicense = {
              code: '',
              npsn: remaining[0].npsn,
              schoolName: remaining[0].schoolName,
              expiresAt: null,
              activatedAt: new Date().toISOString(),
            };
            activeLicenseRef.current = nextLic;
            setActiveLicense(nextLic);
            setServerHasPassword(remaining[0].hasPassword);
          } else {
            activeLicenseRef.current = null;
            setActiveLicense(null);
            setServerHasPassword(false);
          }
        })
        .catch(() => {
          // Ignore network error on deactivate
        });
    } else if (serverAuthMode === 'offline' && currentNpsn) {
      removeStoredOfflineLicense(currentNpsn);
      const remaining = listRegisteredOfflineSchools();
      setRegisteredSchools(remaining);
      const nextLic = remaining.length > 0 ? getStoredOfflineLicense(remaining[0].npsn) : null;
      activeLicenseRef.current = nextLic;
      setActiveLicense(nextLic);
    }
    wsRef.current?.close();
    setSessionToken(null);
    clearInMemoryWorkspace();
    setSessionUnlocked(false);
    setMobileNavOpen(false);
    setLicenseLockNotice(null);
  };

  const handleCreateVendor = async (payload: Omit<VendorPartner, 'id'>) => {
    if (serverAvailable) {
      try {
        const resp = await authFetch('/api/vendors', {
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
        const resp = await authFetch(`/api/vendors/${vendorId}`, {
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
        const resp = await authFetch(`/api/vendors/${vendorId}`, {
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
        const resp = await authFetch('/api/vendors/sync-from-bku', { method: 'POST' });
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
      await authFetch('/api/notifications/read-all', { method: 'POST' });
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
        await authFetch(`/api/notifications/${notif.id}/read`, { method: 'POST' });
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
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#07317c] via-[#04215a] to-[#02153c] px-4 text-sm text-blue-100">
        Memeriksa status lisensi aplikasi...
      </div>
    );
  }

  const expectedSchoolName =
    activeLicense?.schoolName ||
    (activeLicense && normalizeNpsn(school.npsn) === normalizeNpsn(activeLicense.npsn)
      ? school.namaSekolah
      : '');

  const needsPasswordSetup =
    serverAuthMode === 'server' ? !serverHasPassword : !activeLicense?.passwordHash;

  if (!activeLicense) {
    return (
      <ActivationGate
        mode="activate"
        defaultNpsn=""
        defaultSchoolName=""
        registeredSchools={registeredSchools}
        lockNotice={licenseLockNotice}
        useServerAuth={serverAuthMode === 'server'}
        onActivated={handleActivated}
        onServerRegister={handleServerRegister}
      />
    );
  }

  if (needsPasswordSetup) {
    return (
      <ActivationGate
        mode="set_password"
        expectedNpsn={activeLicense.npsn}
        expectedSchoolName={expectedSchoolName}
        registeredSchools={registeredSchools}
        useServerAuth={serverAuthMode === 'server'}
        onActivated={handleActivated}
        onServerRegister={handleServerRegister}
        onServerSetPassword={handleServerSetPassword}
        onSetLegacyPassword={handleSetLegacyPassword}
        onResetActivation={handleDeactivateLicense}
      />
    );
  }

  if (!sessionUnlocked) {
    return (
      <ActivationGate
        mode="login"
        expectedNpsn={activeLicense.npsn}
        expectedSchoolName={expectedSchoolName}
        registeredSchools={registeredSchools}
        storedPasswordHash={activeLicense.passwordHash}
        lockNotice={licenseLockNotice}
        useServerAuth={serverAuthMode === 'server'}
        onActivated={handleActivated}
        onServerRegister={handleServerRegister}
        onServerLogin={handleServerLogin}
        onOfflineLogin={handleOfflineLogin}
        onLoginSuccess={() => {
          setLicenseLockNotice(null);
          setSessionUnlocked(true);
        }}
        onResetActivation={handleDeactivateLicense}
      />
    );
  }

  const renderSidebarDecoration = () => (
    <div className="no-print relative mt-auto shrink-0 overflow-hidden px-4 pt-8 pb-5">
      <svg
        viewBox="0 0 260 120"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-90"
        preserveAspectRatio="none"
      >
        <path
          d="M0 78C56 42 128 32 260 12V120H0V78Z"
          fill="url(#sibosSidebarWave1)"
        />
        <path
          d="M0 98C78 68 158 62 260 44V120H0V98Z"
          fill="url(#sibosSidebarWave2)"
          opacity="0.7"
        />
        <path
          d="M16 106C84 88 154 86 206 94"
          stroke="#f59e0b"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <defs>
          <linearGradient id="sibosSidebarWave1" x1="0" y1="20" x2="260" y2="120" gradientUnits="userSpaceOnUse">
            <stop stopColor="#0284e8" stopOpacity="0.45" />
            <stop offset="1" stopColor="#05307d" stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id="sibosSidebarWave2" x1="0" y1="45" x2="260" y2="120" gradientUnits="userSpaceOnUse">
            <stop stopColor="#0ea5e9" stopOpacity="0.3" />
            <stop offset="1" stopColor="#031a48" stopOpacity="0.95" />
          </linearGradient>
        </defs>
      </svg>
      <div className="relative z-10 flex items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-left font-display text-[13px] font-semibold italic leading-snug text-white/95 drop-shadow-xs">
          Transparan, Akuntabel
          <br />
          dan Profesional
        </p>
        <button
          type="button"
          onClick={handleLockSession}
          title="Kunci / Keluar"
          aria-label="Kunci / Keluar"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#38bdf8] via-[#0ea5e9] to-[#0284e8] text-white shadow-[0_6px_16px_rgba(14,165,233,0.45)] ring-1 ring-sky-200/60 transition-all hover:brightness-110 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <LogOut className="h-5 w-5" strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f1f6fc] text-[#0b2046]">
      <div className="flex min-h-screen">
        {/* Sidebar Navigation (Desktop) */}
        <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-gradient-to-b from-[#07327e] via-[#04235e] to-[#02153b] text-white shadow-[4px_0_24px_rgba(3,23,66,0.16)] lg:flex">
          <div className="border-b border-white/10 px-4 pt-5 pb-4">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 rounded-2xl"
              aria-label="Kembali ke Beranda SIAP-BOSku"
            >
              <div className="flex h-24 items-center justify-center overflow-hidden rounded-2xl bg-white px-2 py-1 shadow-[0_6px_18px_rgba(2,18,52,0.28)]">
                <img
                  src="/assets/aistudio/Logo_SIAP-BOSku_dengan_Ikon_Laporan_Keuangan__1__051a2f7f.png"
                  alt="Logo SIAP-BOSku"
                  className="h-full w-full object-contain scale-[1.24]"
                />
              </div>
              <span className="mt-3.5 block font-display text-xl font-extrabold tracking-tight text-white whitespace-nowrap">
                SIAP-BOSku
              </span>
            </button>
            <p className="mt-1 truncate text-xs font-semibold uppercase tracking-wide text-blue-100/90">
              {school.namaSekolah}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-blue-200/80 tabular-nums">
              NPSN {school.npsn} &nbsp;|&nbsp; TA {school.tahunAnggaran}
            </p>
          </div>

          <nav className="flex-1 space-y-1.5 overflow-y-auto px-3.5 py-5" aria-label="Navigasi Utama">
            {NAV_ITEMS.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-all duration-150 ${
                    active
                      ? 'bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0460c8] font-semibold text-white ring-1 ring-sky-300/70 shadow-[0_6px_18px_rgba(2,132,199,0.45)]'
                      : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className={active ? 'text-white' : 'text-blue-200/80'}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {renderSidebarDecoration()}
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileNavOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-[#02153b]/60 backdrop-blur-[2px]"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative z-10 flex w-72 flex-col bg-gradient-to-b from-[#07327e] via-[#04235e] to-[#02153b] text-white shadow-2xl">
              <div className="border-b border-white/10 px-4 pt-4 pb-4">
                <div className="flex items-start justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigateTo('home')}
                    className="flex-1 text-left focus:outline-none"
                    aria-label="Kembali ke Beranda SIAP-BOSku"
                  >
                    <div className="flex h-20 items-center justify-center overflow-hidden rounded-2xl bg-white px-2 py-1 shadow-md">
                      <img
                        src="/assets/aistudio/Logo_SIAP-BOSku_dengan_Ikon_Laporan_Keuangan__1__051a2f7f.png"
                        alt="Logo SIAP-BOSku"
                        className="h-full w-full object-contain scale-[1.24]"
                      />
                    </div>
                    <span className="mt-3 block font-display text-lg font-extrabold tracking-tight text-white">
                      SIAP-BOSku
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Tutup menu"
                    className="rounded-lg p-1.5 text-blue-200 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <p className="mt-1 truncate text-xs font-medium text-blue-100/90">
                  {school.namaSekolah}
                </p>
                <p className="font-mono text-[11px] text-blue-200/80 tabular-nums">
                  NPSN {school.npsn} · TA {school.tahunAnggaran}
                </p>
              </div>
              <nav className="flex-1 space-y-1.5 p-3.5">
                {NAV_ITEMS.map((item) => {
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                        active
                          ? 'bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0460c8] font-semibold text-white ring-1 ring-sky-300/70 shadow-md'
                          : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              {renderSidebarDecoration()}
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Header Bar */}
          <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 overflow-hidden border-b-2 border-[#0284e8]/20 bg-white/95 px-4 py-3 backdrop-blur-sm shadow-[0_2px_12px_rgba(6,42,111,0.05)] sm:px-8">
            <svg
              viewBox="0 0 900 84"
              fill="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 h-full w-3/4 opacity-85"
              preserveAspectRatio="none"
            >
              <path
                d="M180 84C360 66 510 18 670 0H900V84H180Z"
                fill="url(#sibosHeaderWave1)"
              />
              <path
                d="M360 84C520 56 660 24 900 10V84H360Z"
                fill="url(#sibosHeaderWave2)"
              />
              <defs>
                <linearGradient id="sibosHeaderWave1" x1="220" y1="42" x2="900" y2="42" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#e0f2fe" stopOpacity="0" />
                  <stop offset="0.55" stopColor="#bae6fd" stopOpacity="0.45" />
                  <stop offset="1" stopColor="#7dd3fc" stopOpacity="0.55" />
                </linearGradient>
                <linearGradient id="sibosHeaderWave2" x1="400" y1="84" x2="900" y2="10" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#e0f2fe" stopOpacity="0.1" />
                  <stop offset="1" stopColor="#38bdf8" stopOpacity="0.35" />
                </linearGradient>
              </defs>
            </svg>
            <div className="relative z-10 flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Buka menu navigasi"
                className="rounded-xl border border-blue-200/80 bg-white p-2 text-[#062a6f] hover:bg-sky-50 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => navigateTo('home')}
                className="shrink-0 rounded-md focus:outline-none"
                aria-label="Beranda SIAP-BOSku"
              >
                <img
                  src="/assets/aistudio/Logo_SIAP-BOSku_dengan_Ikon_Laporan_Keuangan__1__051a2f7f.png"
                  alt="Logo SIAP-BOSku"
                  className="h-10 w-auto object-contain sm:h-12"
                />
              </button>
              <span className="hidden h-6 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="truncate font-display text-base font-bold tracking-tight text-[#07265c] sm:text-lg">
                  {VIEW_TITLES[activeView]}
                </h1>
              </div>
            </div>

            <div className="relative z-10 flex shrink-0 items-center gap-2.5 sm:gap-3">
              <PWAInstallButton compact />

              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label={`Notifikasi verifikasi (${unreadCount} belum dibaca)`}
                className="relative inline-flex items-center gap-2 rounded-full border border-blue-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-[#0b2a5b] shadow-2xs transition-colors hover:bg-sky-50 whitespace-nowrap"
              >
                <Bell className="h-4 w-4 text-[#0284e8]" />
                <span className="hidden sm:inline">Notifikasi</span>
                {unreadCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 font-mono text-[10px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleLockSession}
                title="Keluar dari sesi ini atau ganti sekolah lain"
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-[#0b2a5b] shadow-2xs transition-colors hover:bg-sky-50 whitespace-nowrap"
              >
                <LogOut className="h-4 w-4 text-[#055ac8]" />
                <span className="hidden md:inline">Ganti Sekolah</span>
              </button>

              <button
                type="button"
                onClick={() => navigateTo('importer')}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0f8f79] to-[#0a6d5c] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(15,143,121,0.28)] transition-all hover:brightness-105 whitespace-nowrap sm:px-5"
              >
                <FileUp className="h-4 w-4" />
                <span className="sm:hidden">Impor</span>
                <span className="hidden sm:inline">Impor BKU / RAPBS</span>
              </button>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="relative flex-1 overflow-x-hidden p-4 sm:p-7">
            <svg
              viewBox="0 0 1200 110"
              fill="none"
              aria-hidden="true"
              className="no-print pointer-events-none fixed right-0 bottom-0 z-0 h-24 w-full opacity-85 lg:left-64 lg:w-[calc(100%-16rem)]"
              preserveAspectRatio="none"
            >
              <path
                d="M0 95C360 72 720 40 1200 4V110H0V95Z"
                fill="url(#sibosMainWave1)"
              />
              <path
                d="M420 110C720 82 960 56 1200 28V110H420Z"
                fill="url(#sibosMainWave2)"
              />
              <path
                d="M780 96C950 74 1085 64 1200 56V76C1060 80 925 90 780 104V96Z"
                fill="#facc15"
                fillOpacity="0.85"
              />
              <defs>
                <linearGradient id="sibosMainWave1" x1="0" y1="60" x2="1200" y2="60" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#e0f2fe" stopOpacity="0.15" />
                  <stop offset="0.6" stopColor="#7dd3fc" stopOpacity="0.32" />
                  <stop offset="1" stopColor="#0284e8" stopOpacity="0.55" />
                </linearGradient>
                <linearGradient id="sibosMainWave2" x1="500" y1="90" x2="1200" y2="30" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#38bdf8" stopOpacity="0.35" />
                  <stop offset="1" stopColor="#0369a1" stopOpacity="0.8" />
                </linearGradient>
              </defs>
            </svg>
            <div className="relative z-10 mx-auto max-w-7xl pb-14">
              {loading ? (
                <div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-blue-100 bg-white/95 p-8 text-center shadow-sm">
                  <div className="h-9 w-9 animate-spin rounded-full border-3 border-blue-100 border-t-blue-600" />
                  <p className="mt-4 text-sm font-semibold text-slate-800">
                    Memuat data sekolah dari database lokal...
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Mohon tunggu sebentar, sedang menyiapkan BKU, RAPBS, dan dokumen SPJ.
                  </p>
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
                      school={school}
                      transactions={transactions}
                      spjPackages={spjPackages}
                      rapbs={rapbs}
                      vendors={vendors}
                      onCreateTransaction={handleCreateTransaction}
                      onOpenTaxRecap={() => navigateTo('taxes')}
                      onUpdateTransaction={handleUpdateTransaction}
                      onDeleteTransaction={handleDeleteTransaction}
                      onClearAllData={handleClearAllData}
                      onGenerateSpj={handleGenerateSpj}
                      onGenerateAllSpj={handleGenerateAllSpj}
                      onOpenSpjDocument={(spjId) => navigateTo('documents', spjId)}
                      onOpenDownloads={() => navigateTo('downloads')}
                      onSavePdfArchive={handleSavePdfArchive}
                    />
                  )}
                  {activeView === 'taxes' && (
                    <TaxRecapPage
                      school={school}
                      transactions={transactions}
                      onOpenLedger={() => navigateTo('ledger')}
                      onOpenDownloads={() => navigateTo('downloads')}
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
                      existingRapbs={rapbs}
                      authToken={authToken}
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
                  {activeView === 'downloads' && (
                    <DownloadCenterPage
                      school={school}
                      transactions={transactions}
                      spjPackages={spjPackages}
                    />
                  )}
                  {activeView === 'settings' && (
                    <SchoolSettings
                      school={school}
                      activeLicense={activeLicense}
                      onDeactivateLicense={handleDeactivateLicense}
                      onUpdatePassword={handleUpdatePassword}
                      onLockApp={handleLockSession}
                      onSaveSchool={handleSaveSchool}
                      onResetDemo={handleResetDemo}
                    />
                  )}
                  {activeView === 'backup' && (
                    <BackupRestorePage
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
                      serverAvailable={serverAvailable}
                      authToken={authToken}
                      onRestoreDatabase={handleRestoreDatabase}
                      onSqliteRestored={async ({ restoredSchoolsCount, requiresRelogin }) => {
                        if (requiresRelogin) {
                          wsRef.current?.close();
                          setSessionToken(null);
                          clearInMemoryWorkspace();
                          setSessionUnlocked(false);
                          setMobileNavOpen(false);
                          setLicenseLockNotice(
                            `Database SQLite berhasil dipulihkan (${restoredSchoolsCount} sekolah). Silakan login menggunakan NPSN dan password dari database yang dipulihkan.`
                          );
                          await refreshServerAuthStatus();
                          return;
                        }
                        await fetchInitialState();
                        void refreshServerAuthStatus();
                      }}
                    />
                  )}
                </>
              )}
            </div>
          </main>

          <footer className="no-print pointer-events-none fixed right-0 bottom-0 z-20 flex w-full items-center justify-center border-t border-sky-200/70 bg-white/65 px-4 py-1.5 text-center backdrop-blur-[4px] lg:left-64 lg:w-[calc(100%-16rem)]">
            <p className="text-[11px] font-semibold tracking-tight text-[#07265c] drop-shadow-[0_1px_1px_rgba(255,255,255,0.85)] sm:text-xs">
              Aplikasi Pelaporan Dana BOS &amp; SPJ Otomatis | SIAP-BOSku Versi 2026.1 | Yanto Patau Al Ayubi
            </p>
          </footer>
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
          className="no-print fixed right-4 bottom-12 z-30 w-full max-w-sm rounded-2xl border border-blue-200 bg-white p-4 shadow-xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-[#07265c]">{liveToast.judul}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{liveToast.pesan}</p>
              <button
                type="button"
                onClick={() => {
                  setLiveToast(null);
                  navigateTo('documents', liveToast.spjId);
                }}
                className="mt-2 text-xs font-semibold text-[#0284e8] hover:text-[#064bb5]"
              >
                Lihat Dokumen ({liveToast.nomorKuitansi})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              aria-label="Tutup notifikasi"
              className="rounded-lg p-1 text-slate-400 hover:bg-sky-50 hover:text-[#07265c]"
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
