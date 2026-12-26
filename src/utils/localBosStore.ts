import { createInitialAppState } from '../data/seedData';
import type {
  BkuTransaction,
  BosAppState,
  DigitalSignature,
  FakturFormat,
  JenisBelanja,
  RapbsItem,
  SchoolProfile,
  SpjDocumentPackage,
  SpjLineItem,
  SpjStatus,
  UserRole,
  VendorPartner,
  VerificationNotification,
} from '../types/bos';
import {
  applyTransactionUpdate,
  computeTransactionTaxes,
  createSpjPackageFromTransaction,
  enrichBkuTransactionsWithRapbs,
  normalizeSpjLineItems,
  resolveFakturFormat,
  sortBkuTransactions,
  sortSpjPackagesByBku,
  syncSpjPackagesWithEnrichedTransactions,
  type TransactionUpdateInput,
} from './bosLogic';

const STORAGE_KEY = 'sibosku_app_state_v1';
const SCOPED_STORAGE_PREFIX = 'sibosku_app_state_v2_';

function resolveStorageKey(npsn?: string): string {
  const clean = String(npsn || '').replace(/\D+/g, '');
  return clean ? `${SCOPED_STORAGE_PREFIX}${clean}` : STORAGE_KEY;
}

function computeLocalHash(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`.toUpperCase();
}

export function loadLocalState(npsn?: string): BosAppState {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const clean = String(npsn || '').replace(/\D+/g, '');
      const scopedKey = resolveStorageKey(clean);
      const raw = window.localStorage.getItem(scopedKey);
      const fallbackRaw = !raw && clean ? window.localStorage.getItem(STORAGE_KEY) : null;
      const chosenRaw = raw || fallbackRaw;
      if (chosenRaw) {
        const parsed = JSON.parse(chosenRaw) as BosAppState;
        if (parsed && parsed.school && Array.isArray(parsed.transactions)) {
          const parsedNpsn = String(parsed.school.npsn || '').replace(/\D+/g, '');
          // Only reuse legacy unscoped state if it belongs to the same school NPSN
          if (!raw && clean && parsedNpsn !== clean) {
            return createInitialAppState();
          }
          const rapbsList = Array.isArray(parsed.rapbs) ? parsed.rapbs : [];
          const sortedTxs = enrichBkuTransactionsWithRapbs(
            sortBkuTransactions(parsed.transactions),
            rapbsList
          );
          const sortedSpjs = Array.isArray(parsed.spjPackages)
            ? syncSpjPackagesWithEnrichedTransactions(
                sortSpjPackagesByBku(parsed.spjPackages, sortedTxs),
                sortedTxs
              )
            : [];
          return {
            ...parsed,
            rapbs: rapbsList,
            transactions: sortedTxs,
            spjPackages: sortedSpjs,
            vendors: Array.isArray(parsed.vendors) ? parsed.vendors : [],
          };
        }
      }
    }
  } catch {
    // Ignore storage read errors and fall back to seed state
  }
  return createInitialAppState();
}

export function saveLocalState(state: BosAppState, npsn?: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const serialized = JSON.stringify(state);
      if (serialized.length > 2_000_000) {
        return;
      }
      const targetKey = resolveStorageKey(npsn || state.school?.npsn);
      window.localStorage.setItem(targetKey, serialized);
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function prependNotification(
  notifications: VerificationNotification[],
  input: Omit<VerificationNotification, 'id' | 'createdAt' | 'read'>
): { notification: VerificationNotification; notifications: VerificationNotification[] } {
  const notification: VerificationNotification = {
    ...input,
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    read: false,
  };
  return {
    notification,
    notifications: [notification, ...notifications].slice(0, 50),
  };
}

export function applyImportCommitToState(
  state: BosAppState,
  payload: {
    transactions?: BkuTransaction[];
    rapbsItems?: RapbsItem[];
    schoolPatch?: Partial<SchoolProfile>;
    autoGenerateSpj?: boolean;
    replaceExisting?: boolean;
  }
): {
  nextState: BosAppState;
  addedSpjs: SpjDocumentPackage[];
  notification: VerificationNotification;
} {
  const {
    transactions = [],
    rapbsItems = [],
    schoolPatch,
    autoGenerateSpj = true,
    replaceExisting = false,
  } = payload;

  let nextSchool = { ...state.school };
  if (schoolPatch && Object.keys(schoolPatch).length > 0) {
    const switchingSchool =
      Boolean(schoolPatch.npsn) && schoolPatch.npsn !== state.school.npsn;
    nextSchool = {
      ...state.school,
      ...(switchingSchool
        ? {
            kodePos: '',
            telepon: '',
            email: '',
            namaPengurusBarang:
              schoolPatch.namaBendahara || 'Pengurus Barang Sekolah',
            nipPengurusBarang: schoolPatch.nipBendahara || '-',
          }
        : {}),
      ...schoolPatch,
    };
  }

  let baseTransactions = state.transactions;
  let baseSpjPackages = state.spjPackages;
  let baseRapbs = state.rapbs;

  if (replaceExisting) {
    if (transactions.length > 0) {
      baseTransactions = [];
      baseSpjPackages = [];
    }
    if (rapbsItems.length > 0) {
      baseRapbs = [];
    }
  }

  const addedRapbs: RapbsItem[] = rapbsItems.map((r, i) => ({
    ...r,
    id: r.id || `rapbs-imp-${Date.now()}-${i}`,
  }));
  const combinedRapbs = [...addedRapbs, ...baseRapbs];

  const existingNoBukti = new Set(baseTransactions.map((t) => t.noBukti));
  const rawAddedTxs: BkuTransaction[] = [];

  for (const rawTx of transactions) {
    let noBukti = rawTx.noBukti;
    if (existingNoBukti.has(noBukti)) {
      const monthPart = rawTx.tanggal?.slice(5, 7);
      const withMonth = monthPart ? `${rawTx.noBukti}-B${monthPart}` : `${rawTx.noBukti}-2`;
      if (!existingNoBukti.has(withMonth)) {
        noBukti = withMonth;
      } else {
        let seq = 2;
        while (existingNoBukti.has(`${rawTx.noBukti}-${seq}`)) seq++;
        noBukti = `${rawTx.noBukti}-${seq}`;
      }
    }
    existingNoBukti.add(noBukti);

    rawAddedTxs.push({
      ...rawTx,
      id: rawTx.id || `tx-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      noBukti,
    });
  }

  const enrichedAddedTxs = enrichBkuTransactionsWithRapbs(rawAddedTxs, combinedRapbs);
  const enrichedBaseTxs = enrichBkuTransactionsWithRapbs(baseTransactions, combinedRapbs);
  const addedTxs: BkuTransaction[] = [];
  const addedSpjs: SpjDocumentPackage[] = [];

  for (const tx of enrichedAddedTxs) {
    const nextTx = { ...tx };
    if (autoGenerateSpj) {
      const spj = createSpjPackageFromTransaction(
        nextTx,
        nextSchool,
        baseSpjPackages.length + addedSpjs.length + 1
      );
      nextTx.spjId = spj.id;
      addedSpjs.push(spj);
    }
    addedTxs.push(nextTx);
  }

  const { notification, notifications } = prependNotification(state.notifications, {
    spjId: addedSpjs[0]?.id || baseSpjPackages[0]?.id || 'spj-001',
    nomorKuitansi:
      addedTxs.length > 0
        ? `${addedTxs.length} Transaksi BKU`
        : `${addedRapbs.length} Pos RAPBS`,
    judul: 'Impor RAPBS & BKU Berhasil',
    pesan: `Berhasil mengimpor ${addedTxs.length} transaksi BKU, ${addedRapbs.length} item RAPBS, dan membuat ${addedSpjs.length} paket SPJ otomatis.`,
    status: 'draft',
    actorName: nextSchool.namaBendahara || 'Sistem Impor PDF',
    actorRole: 'bendahara',
  });

  const sortedTransactions = sortBkuTransactions([...addedTxs, ...enrichedBaseTxs]);
  const sortedSpjPackages = syncSpjPackagesWithEnrichedTransactions(
    sortSpjPackagesByBku([...addedSpjs, ...baseSpjPackages], sortedTransactions),
    sortedTransactions
  );

  const nextState: BosAppState = {
    school: nextSchool,
    rapbs: combinedRapbs,
    transactions: sortedTransactions,
    spjPackages: sortedSpjPackages,
    vendors: Array.isArray(state.vendors) ? state.vendors : [],
    notifications,
    activeRole: state.activeRole,
  };

  return { nextState, addedSpjs, notification };
}

export function applyCreateTransactionToState(
  state: BosAppState,
  payload: {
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
  }
): {
  nextState: BosAppState;
  spjPackage: SpjDocumentPackage | null;
  notification: VerificationNotification | null;
} {
  const bruto = Math.round(Number(payload.jumlahBruto));
  const txId = `tx-${Date.now()}`;
  const noBukti =
    payload.noBukti || `BKU-${String(state.transactions.length + 1).padStart(3, '0')}`;
  const normalizedItems =
    payload.items && payload.items.length > 0
      ? normalizeSpjLineItems(payload.items, payload.uraian)
      : [
          {
            namaBarang: payload.uraian,
            spesifikasi: 'Sesuai Nota Pesanan & BKU BOS',
            volume: 1,
            satuan: 'Paket',
            hargaSatuan: bruto,
            jumlah: bruto,
          },
        ];

  const fakturFormat =
    payload.fakturFormat ||
    resolveFakturFormat({ fakturFormat: undefined, uraian: payload.uraian });
  const hasExplicitManual =
    Boolean(payload.pajakManual) ||
    payload.ppn !== undefined ||
    payload.pph21 !== undefined ||
    payload.pph22 !== undefined ||
    payload.pph23 !== undefined ||
    payload.ppd !== undefined;
  const useManualTax = payload.pajakManual !== undefined ? payload.pajakManual : hasExplicitManual;

  const tax = computeTransactionTaxes(
    bruto,
    payload.jenisBelanja,
    Boolean(payload.npwpPenerima && payload.npwpPenerima !== '-'),
    fakturFormat,
    normalizedItems,
    useManualTax
      ? {
          pajakManual: true,
          ppn: payload.ppn,
          pph21: payload.pph21,
          pph22: payload.pph22,
          pph23: payload.pph23,
          ppd: payload.ppd,
        }
      : undefined
  );

  const tx: BkuTransaction = {
    id: txId,
    tanggal: payload.tanggal || new Date().toISOString().slice(0, 10),
    noBukti,
    kodeKegiatan: payload.kodeKegiatan || '03.03.01',
    kodeRekening: payload.kodeRekening || '5.1.02.01.0001',
    uraian: payload.uraian,
    penerima: payload.penerima.trim(),
    ...(payload.namaPenyedia !== undefined ? { namaPenyedia: payload.namaPenyedia.trim() } : {}),
    ...(payload.vendorId !== undefined ? { vendorId: payload.vendorId.trim() } : {}),
    alamatPenerima: payload.alamatPenerima || 'Alamat Penyedia Terdaftar',
    npwpPenerima: payload.npwpPenerima || '-',
    jumlahBruto: bruto,
    ppn: tax.ppn,
    pph21: tax.pph21,
    pph22: tax.pph22,
    pph23: tax.pph23,
    ppd: tax.ppd,
    pajakManual: useManualTax,
    jumlahNetto: tax.netto,
    jenisBelanja: payload.jenisBelanja,
    fakturFormat,
    items: normalizedItems,
    source: 'manual',
    nomorNotaPesanan: payload.nomorNotaPesanan?.trim() || undefined,
    tanggalNotaPesanan: payload.tanggalNotaPesanan?.trim() || undefined,
    nomorFaktur: payload.nomorFaktur?.trim() || undefined,
    tanggalFaktur: payload.tanggalFaktur?.trim() || undefined,
    nomorBast: payload.nomorBast?.trim() || undefined,
    tanggalBast: payload.tanggalBast?.trim() || undefined,
    tanggalLunasBayar: payload.tanggalLunasBayar?.trim() || undefined,
  };

  let spjPackage: SpjDocumentPackage | null = null;
  let nextSpjs = state.spjPackages;
  let nextNotifications = state.notifications;
  let notification: VerificationNotification | null = null;

  if (payload.autoCreateSpj) {
    spjPackage = createSpjPackageFromTransaction(
      tx,
      state.school,
      state.spjPackages.length + 1
    );
    tx.spjId = spjPackage.id;
    nextSpjs = [spjPackage, ...state.spjPackages];
    const added = prependNotification(state.notifications, {
      spjId: spjPackage.id,
      nomorKuitansi: spjPackage.nomorKuitansi,
      judul: 'Paket SPJ Otomatis Dibuat',
      pesan: `Kuitansi, BAST, dan Nota Pesanan untuk ${tx.uraian} telah dibuat sebagai draf.`,
      status: 'draft',
      actorName: state.school.namaBendahara,
      actorRole: 'bendahara',
    });
    notification = added.notification;
    nextNotifications = added.notifications;
  }

  const sortedTransactions = sortBkuTransactions([tx, ...state.transactions]);
  const sortedSpjPackages = sortSpjPackagesByBku(nextSpjs, sortedTransactions);

  return {
    nextState: {
      ...state,
      transactions: sortedTransactions,
      spjPackages: sortedSpjPackages,
      notifications: nextNotifications,
    },
    spjPackage,
    notification,
  };
}

export function applyUpdateTransactionToState(
  state: BosAppState,
  transactionId: string,
  patch: TransactionUpdateInput
): {
  nextState: BosAppState;
  transaction: BkuTransaction | null;
  spjPackage: SpjDocumentPackage | null;
} {
  const txIdx = state.transactions.findIndex((t) => t.id === transactionId);
  if (txIdx === -1) {
    return { nextState: state, transaction: null, spjPackage: null };
  }

  const existingTx = state.transactions[txIdx];
  const spjIdx = state.spjPackages.findIndex((s) => s.transactionId === transactionId);
  const existingSpj = spjIdx !== -1 ? state.spjPackages[spjIdx] : undefined;

  const { updatedTx, updatedSpj } = applyTransactionUpdate(existingTx, existingSpj, patch);
  const transactions = sortBkuTransactions(
    state.transactions.map((t, idx) => (idx === txIdx ? updatedTx : t))
  );
  const spjPackages = sortSpjPackagesByBku(
    updatedSpj && spjIdx !== -1
      ? state.spjPackages.map((s, idx) => (idx === spjIdx ? updatedSpj : s))
      : state.spjPackages,
    transactions
  );

  return {
    nextState: {
      ...state,
      transactions,
      spjPackages,
    },
    transaction: updatedTx,
    spjPackage: updatedSpj || null,
  };
}

export function applyDeleteTransactionToState(
  state: BosAppState,
  transactionId: string
): BosAppState {
  const target = state.transactions.find((t) => t.id === transactionId);
  if (!target) return state;

  return {
    ...state,
    transactions: state.transactions.filter((t) => t.id !== transactionId),
    spjPackages: state.spjPackages.filter(
      (s) => s.transactionId !== transactionId && s.id !== target.spjId
    ),
  };
}

export function applyClearAllDataToState(
  state: BosAppState,
  includeRapbs = false
): { nextState: BosAppState; notification: VerificationNotification } {
  const added = prependNotification(state.notifications, {
    spjId: 'spj-cleared',
    nomorKuitansi: 'Data BKU',
    judul: includeRapbs ? 'Seluruh Data BKU, SPJ & RAPBS Dihapus' : 'Seluruh Data BKU & SPJ Dihapus',
    pesan: includeRapbs
      ? 'Seluruh transaksi BKU, paket SPJ, dan pos RAPBS telah dikosongkan.'
      : 'Seluruh transaksi BKU dan paket SPJ telah dikosongkan.',
    status: 'draft',
    actorName: state.school.namaBendahara || 'Bendahara BOS',
    actorRole: 'bendahara',
  });

  return {
    nextState: {
      ...state,
      transactions: [],
      spjPackages: [],
      rapbs: includeRapbs ? [] : state.rapbs,
      notifications: added.notifications,
    },
    notification: added.notification,
  };
}

export function applyGenerateSpjToState(
  state: BosAppState,
  transactionId: string
): { nextState: BosAppState; spjPackage: SpjDocumentPackage | null } {
  const tx = state.transactions.find((t) => t.id === transactionId);
  if (!tx) return { nextState: state, spjPackage: null };

  const existing = state.spjPackages.find((s) => s.transactionId === transactionId);
  if (existing) return { nextState: state, spjPackage: existing };

  const spjPackage = createSpjPackageFromTransaction(
    tx,
    state.school,
    state.spjPackages.length + 1
  );
  const transactions = state.transactions.map((t) =>
    t.id === transactionId ? { ...t, spjId: spjPackage.id } : t
  );
  return {
    nextState: {
      ...state,
      transactions,
      spjPackages: sortSpjPackagesByBku([spjPackage, ...state.spjPackages], transactions),
    },
    spjPackage,
  };
}

export function applyGenerateAllSpjToState(state: BosAppState): {
  nextState: BosAppState;
  createdCount: number;
} {
  let nextState = state;
  let createdCount = 0;
  for (const tx of state.transactions) {
    const hasSpj = nextState.spjPackages.some((s) => s.transactionId === tx.id);
    if (!hasSpj) {
      const res = applyGenerateSpjToState(nextState, tx.id);
      nextState = res.nextState;
      if (res.spjPackage) createdCount++;
    }
  }
  return { nextState, createdCount };
}

export function applySignSpjToState(
  state: BosAppState,
  spjId: string,
  payload: {
    role: UserRole | 'penyedia';
    namaPenandatangan: string;
    nip: string;
    jabatan: string;
    signatureDataUrl: string;
    action: 'sign_only' | 'submit' | 'approve' | 'reject';
    catatanRevisi?: string;
  }
): {
  nextState: BosAppState;
  spjPackage: SpjDocumentPackage | null;
  notification: VerificationNotification | null;
} {
  const idx = state.spjPackages.findIndex((s) => s.id === spjId);
  if (idx === -1) return { nextState: state, spjPackage: null, notification: null };

  const current = state.spjPackages[idx];
  const nowIso = new Date().toISOString();
  const sigRoleKey =
    payload.role === 'kepala_sekolah'
      ? 'kepalaSekolah'
      : payload.role === 'penyedia'
        ? 'penyedia'
        : 'bendahara';

  const signatures = { ...current.signatures };
  if (payload.signatureDataUrl) {
    const roleTag =
      sigRoleKey === 'kepalaSekolah' ? 'KS' : sigRoleKey === 'penyedia' ? 'PNY' : 'BND';
    const sig: DigitalSignature = {
      role: payload.role,
      namaPenandatangan: payload.namaPenandatangan,
      nip: payload.nip || '-',
      jabatan: payload.jabatan,
      signatureDataUrl: payload.signatureDataUrl,
      signedAt: nowIso,
      certificateHash: `${current.documentHash}-${computeLocalHash(
        `${current.id}|${sigRoleKey}|${nowIso}`
      ).slice(0, 6)}`,
      verificationCode: `VER-${idx + 1}-${roleTag}`,
    };
    signatures[sigRoleKey] = sig;
  }

  let nextStatus: SpjStatus = current.status;
  let catatanRevisi = current.catatanRevisi;
  let notifTitle = 'Tanda Tangan Digital Ditambahkan';
  let notifMsg = `${payload.namaPenandatangan} (${payload.jabatan}) membubuhkan tanda tangan digital pada ${current.nomorKuitansi}.`;

  if (payload.action === 'submit') {
    nextStatus = 'menunggu_verifikasi';
    catatanRevisi = undefined;
    notifTitle = 'Dokumen SPJ Diajukan untuk Verifikasi';
    notifMsg = `${payload.namaPenandatangan} mengajukan ${current.nomorKuitansi} (${current.uraianKegiatan}) untuk diverifikasi Kepala Sekolah.`;
  } else if (payload.action === 'approve') {
    nextStatus = 'terverifikasi';
    catatanRevisi = undefined;
    notifTitle = 'Dokumen SPJ Terverifikasi & Sah Dicetak';
    notifMsg = `${payload.namaPenandatangan} menyetujui & menandatangani ${current.nomorKuitansi}. Kuitansi, BAST & Nota Pesanan siap cetak.`;
  } else if (payload.action === 'reject') {
    nextStatus = 'perlu_revisi';
    catatanRevisi = payload.catatanRevisi || 'Perlu perbaikan kelengkapan dokumen.';
    notifTitle = 'Dokumen SPJ Dikembalikan (Perlu Revisi)';
    notifMsg = `${payload.namaPenandatangan} mengembalikan ${current.nomorKuitansi}: "${catatanRevisi}"`;
  }

  const updatedSpj: SpjDocumentPackage = {
    ...current,
    signatures,
    status: nextStatus,
    catatanRevisi,
    updatedAt: nowIso,
  };

  const nextSpjs = state.spjPackages.map((s, i) => (i === idx ? updatedSpj : s));
  const addedNotif = prependNotification(state.notifications, {
    spjId: updatedSpj.id,
    nomorKuitansi: updatedSpj.nomorKuitansi,
    judul: notifTitle,
    pesan: notifMsg,
    status: nextStatus,
    actorName: payload.namaPenandatangan || 'Verifikator',
    actorRole: payload.role === 'penyedia' ? 'bendahara' : payload.role,
  });

  return {
    nextState: {
      ...state,
      spjPackages: nextSpjs,
      notifications: addedNotif.notifications,
    },
    spjPackage: updatedSpj,
    notification: addedNotif.notification,
  };
}

export function applySavePdfArchiveToState(
  state: BosAppState,
  spjId: string
): BosAppState {
  const nowIso = new Date().toISOString();
  return {
    ...state,
    spjPackages: state.spjPackages.map((s) =>
      s.id === spjId ? { ...s, pdfSavedAt: nowIso, updatedAt: nowIso } : s
    ),
  };
}

export function applySaveSchoolToState(
  state: BosAppState,
  updatedSchool: SchoolProfile
): BosAppState {
  const nowIso = new Date().toISOString();
  const nextSchool = { ...state.school, ...updatedSchool };
  const spjPackages = state.spjPackages.map((spj) =>
    spj.status === 'draft' || spj.status === 'perlu_revisi'
      ? { ...spj, sekolah: { ...nextSchool }, updatedAt: nowIso }
      : {
          ...spj,
          sekolah: {
            ...spj.sekolah,
            logoKiri: nextSchool.logoKiri,
            logoKanan: nextSchool.logoKanan,
          },
        }
  );
  return {
    ...state,
    school: nextSchool,
    spjPackages,
  };
}

export function applyCreateVendorToState(
  state: BosAppState,
  payload: Omit<VendorPartner, 'id'>
): { nextState: BosAppState; vendor: VendorPartner } {
  const vendor: VendorPartner = {
    id: `vendor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    namaUsaha: payload.namaUsaha.trim(),
    namaPenerima: payload.namaPenerima.trim(),
    alamat: payload.alamat.trim(),
    npwp: payload.npwp.trim() || '-',
  };
  const currentVendors = Array.isArray(state.vendors) ? state.vendors : [];
  return {
    nextState: {
      ...state,
      vendors: [...currentVendors, vendor],
    },
    vendor,
  };
}

export function applyUpdateVendorToState(
  state: BosAppState,
  vendorId: string,
  patch: Partial<Omit<VendorPartner, 'id'>>
): { nextState: BosAppState; vendor: VendorPartner | null } {
  const currentVendors = Array.isArray(state.vendors) ? state.vendors : [];
  const idx = currentVendors.findIndex((v) => v.id === vendorId);
  if (idx === -1) return { nextState: state, vendor: null };

  const existing = currentVendors[idx];
  const updated: VendorPartner = {
    ...existing,
    namaUsaha: patch.namaUsaha !== undefined ? patch.namaUsaha.trim() : existing.namaUsaha,
    namaPenerima:
      patch.namaPenerima !== undefined ? patch.namaPenerima.trim() : existing.namaPenerima,
    alamat: patch.alamat !== undefined ? patch.alamat.trim() : existing.alamat,
    npwp: patch.npwp !== undefined ? patch.npwp.trim() || '-' : existing.npwp,
  };

  return {
    nextState: {
      ...state,
      vendors: currentVendors.map((v, i) => (i === idx ? updated : v)),
    },
    vendor: updated,
  };
}

export function applyDeleteVendorToState(
  state: BosAppState,
  vendorId: string
): BosAppState {
  const currentVendors = Array.isArray(state.vendors) ? state.vendors : [];
  return {
    ...state,
    vendors: currentVendors.filter((v) => v.id !== vendorId),
  };
}

export function applySyncVendorsFromBkuToState(state: BosAppState): {
  nextState: BosAppState;
  addedCount: number;
} {
  const currentVendors = Array.isArray(state.vendors) ? state.vendors : [];
  const existingNames = new Set(
    currentVendors.flatMap((v) => [
      v.namaUsaha.trim().toLowerCase(),
      v.namaPenerima.trim().toLowerCase(),
    ]).filter(Boolean)
  );

  const added: VendorPartner[] = [];
  for (const tx of state.transactions) {
    const nama = (tx.penerima || '').trim();
    if (!nama) continue;
    const key = nama.toLowerCase();
    if (existingNames.has(key)) continue;
    existingNames.add(key);

    added.push({
      id: `vendor-bku-${Date.now()}-${added.length + 1}`,
      namaUsaha: nama,
      namaPenerima: nama,
      alamat: (tx.alamatPenerima || '').trim() || '-',
      npwp: (tx.npwpPenerima || '').trim() || '-',
    });
  }

  return {
    nextState: {
      ...state,
      vendors: [...currentVendors, ...added],
    },
    addedCount: added.length,
  };
}

