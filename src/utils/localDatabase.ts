import type { BosAppState } from '../types/bos';
import {
  enrichBkuTransactionsWithRapbs,
  sortBkuTransactions,
  sortSpjPackagesByBku,
  syncSpjPackagesWithEnrichedTransactions,
} from './bosLogic';
import { loadLocalState, saveLocalState } from './localBosStore';

const DB_NAME = 'sibosku_local_db';
const DB_VERSION = 1;
const STORE_NAME = 'app_state';
const PRIMARY_KEY = 'primary';

export interface LocalDbSaveInfo {
  savedAt: string;
  sizeBytes: number;
  engine: 'IndexedDB' | 'localStorage';
}

export interface LocalDbBackupEnvelope {
  app: 'SIAP-BOSku' | 'SI-BOSku';
  schemaVersion: 1;
  exportedAt: string;
  summary: {
    namaSekolah: string;
    npsn: string;
    tahunAnggaran: string;
    transactionsCount: number;
    spjCount: number;
    rapbsCount: number;
  };
  data: BosAppState;
}

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openLocalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error('IndexedDB tidak tersedia pada peramban ini.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error || new Error('Gagal membuka database lokal IndexedDB.'));
  });
}

function isValidBosState(candidate: unknown): candidate is BosAppState {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Partial<BosAppState>;
  return Boolean(
    obj.school &&
      typeof obj.school === 'object' &&
      Array.isArray(obj.transactions) &&
      Array.isArray(obj.rapbs) &&
      Array.isArray(obj.spjPackages)
  );
}

function resolveDbKey(npsn?: string): string {
  const clean = String(npsn || '').replace(/\D+/g, '');
  return clean ? `school:${clean}` : PRIMARY_KEY;
}

export async function loadFromLocalDb(npsn?: string): Promise<{
  state: BosAppState;
  engine: 'IndexedDB' | 'localStorage';
  savedAt?: string;
}> {
  const cleanNpsn = String(npsn || '').replace(/\D+/g, '');
  const key = resolveDbKey(cleanNpsn);
  if (hasIndexedDb()) {
    try {
      const db = await openLocalDb();
      const record = await new Promise<{
        state: BosAppState;
        savedAt?: string;
      } | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => {
          const val = req.result as
            | { state?: unknown; savedAt?: string }
            | undefined;
          if (val && isValidBosState(val.state)) {
            resolve({ state: val.state, savedAt: val.savedAt });
          } else if (isValidBosState(val)) {
            resolve({ state: val });
          } else {
            resolve(null);
          }
        };
        req.onerror = () => reject(req.error);
      });
      db.close();

      if (record) {
        const rapbsList = Array.isArray(record.state.rapbs) ? record.state.rapbs : [];
        const enrichedTxs = enrichBkuTransactionsWithRapbs(
          sortBkuTransactions(record.state.transactions),
          rapbsList
        );
        const enrichedSpjs = syncSpjPackagesWithEnrichedTransactions(
          sortSpjPackagesByBku(record.state.spjPackages, enrichedTxs),
          enrichedTxs
        );
        return {
          state: {
            ...record.state,
            rapbs: rapbsList,
            transactions: enrichedTxs,
            spjPackages: enrichedSpjs,
          },
          engine: 'IndexedDB',
          savedAt: record.savedAt,
        };
      }
    } catch {
      // Fall back to localStorage below
    }
  }

  const fallback = loadLocalState(cleanNpsn || undefined);
  // Seed IndexedDB in background if available
  if (hasIndexedDb()) {
    void saveToLocalDb(fallback, cleanNpsn || undefined);
  }
  return { state: fallback, engine: 'localStorage' };
}

export async function saveToLocalDb(
  state: BosAppState,
  npsn?: string
): Promise<LocalDbSaveInfo> {
  const savedAt = new Date().toISOString();
  const scopedNpsn = String(npsn || state.school?.npsn || '').replace(/\D+/g, '');
  const key = resolveDbKey(scopedNpsn);
  let sizeBytes = 0;

  if (hasIndexedDb()) {
    try {
      const db = await openLocalDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put({ state, savedAt, sizeBytes }, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      // Only mirror small offline states to localStorage (quota is ~5 MB)
      if ((state.transactions.length + state.spjPackages.length) <= 100) {
        saveLocalState(state, scopedNpsn || undefined);
      }
      return { savedAt, sizeBytes, engine: 'IndexedDB' };
    } catch {
      // Fall back cleanly to localStorage reporting
    }
  }

  saveLocalState(state, scopedNpsn || undefined);
  try {
    sizeBytes = JSON.stringify(state).length;
  } catch {
    sizeBytes = 0;
  }
  return { savedAt, sizeBytes, engine: 'localStorage' };
}

export function buildDatabaseBackupJson(state: BosAppState): {
  json: string;
  fileName: string;
} {
  const envelope: LocalDbBackupEnvelope = {
    app: 'SIAP-BOSku',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    summary: {
      namaSekolah: state.school.namaSekolah,
      npsn: state.school.npsn,
      tahunAnggaran: state.school.tahunAnggaran,
      transactionsCount: state.transactions.length,
      spjCount: state.spjPackages.length,
      rapbsCount: state.rapbs.length,
    },
    data: state,
  };
  const dateTag = new Date().toISOString().slice(0, 10);
  const safeNpsn = (state.school.npsn || 'sekolah').replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    json: JSON.stringify(envelope, null, 2),
    fileName: `SIAP-BOSku-Database-${safeNpsn}-${dateTag}.json`,
  };
}

export function parseDatabaseBackupJson(rawText: string): {
  state: BosAppState;
  exportedAt?: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('File cadangan bukan format JSON yang valid.');
  }

  if (parsed && typeof parsed === 'object' && 'data' in parsed) {
    const env = parsed as Partial<LocalDbBackupEnvelope>;
    if (isValidBosState(env.data)) {
      const rapbsList = Array.isArray(env.data.rapbs) ? env.data.rapbs : [];
      const enrichedTxs = enrichBkuTransactionsWithRapbs(
        sortBkuTransactions(env.data.transactions),
        rapbsList
      );
      const enrichedSpjs = syncSpjPackagesWithEnrichedTransactions(
        sortSpjPackagesByBku(env.data.spjPackages, enrichedTxs),
        enrichedTxs
      );
      return {
        state: {
          ...env.data,
          rapbs: rapbsList,
          transactions: enrichedTxs,
          spjPackages: enrichedSpjs,
          vendors: Array.isArray(env.data.vendors) ? env.data.vendors : [],
          notifications: Array.isArray(env.data.notifications)
            ? env.data.notifications
            : [],
          activeRole: env.data.activeRole || 'bendahara',
        },
        exportedAt: env.exportedAt,
      };
    }
  }

  if (isValidBosState(parsed)) {
    const rapbsList = Array.isArray(parsed.rapbs) ? parsed.rapbs : [];
    const enrichedTxs = enrichBkuTransactionsWithRapbs(
      sortBkuTransactions(parsed.transactions),
      rapbsList
    );
    const enrichedSpjs = syncSpjPackagesWithEnrichedTransactions(
      sortSpjPackagesByBku(parsed.spjPackages, enrichedTxs),
      enrichedTxs
    );
    return {
      state: {
        ...parsed,
        rapbs: rapbsList,
        transactions: enrichedTxs,
        spjPackages: enrichedSpjs,
        vendors: Array.isArray(parsed.vendors) ? parsed.vendors : [],
        notifications: Array.isArray(parsed.notifications)
          ? parsed.notifications
          : [],
        activeRole: parsed.activeRole || 'bendahara',
      },
    };
  }

  throw new Error(
    'Struktur file cadangan tidak sesuai dengan format database SIAP-BOSku.'
  );
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
