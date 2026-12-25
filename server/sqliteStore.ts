import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { createInitialAppState } from '../src/data/seedData';
import type {
  BkuTransaction,
  BosAppState,
  RapbsItem,
  SchoolProfile,
  SpjDocumentPackage,
  UserRole,
  VendorPartner,
  VerificationNotification,
} from '../src/types/bos';
import {
  enrichBkuTransactionsWithRapbs,
  sortBkuTransactions,
  sortSpjPackagesByBku,
  syncSpjPackagesWithEnrichedTransactions,
} from '../src/utils/bosLogic';

export interface SqliteDatabaseStatus {
  engine: 'SQLite';
  journalMode: string;
  dbFileName: string;
  sizeBytes: number;
  migratedFromJson: boolean;
  migratedAt: string | null;
  counts: {
    rapbs: number;
    transactions: number;
    spjPackages: number;
    vendors: number;
    notifications: number;
  };
  updatedAt: string;
}

export interface StoredLicenseRecord {
  code: string;
  npsn: string;
  schoolName: string | null;
  expiresAt: string | null;
  activatedAt: string;
  passwordSalt: string | null;
  passwordHash: string | null;
  passwordAlgo: string | null;
  updatedAt: string;
}

export interface StoredSessionRecord {
  tokenHash: string;
  npsn: string;
  createdAt: string;
  expiresAt: string;
}

interface SqliteStoreOptions {
  dataDir?: string;
  dbFileName?: string;
  legacyJsonFileName?: string;
}

const SCHEMA_VERSION = '1';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS school_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  npsn TEXT NOT NULL,
  nama_sekolah TEXT NOT NULL,
  tahun_anggaran TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rapbs_items (
  id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  kode_kegiatan TEXT NOT NULL,
  kode_rekening TEXT NOT NULL,
  uraian TEXT NOT NULL,
  jumlah_pagu REAL NOT NULL,
  sumber_dana TEXT NOT NULL,
  tahap TEXT NOT NULL,
  payload_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bku_transactions (
  id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  tanggal TEXT NOT NULL,
  no_bukti TEXT NOT NULL,
  kode_kegiatan TEXT NOT NULL,
  kode_rekening TEXT NOT NULL,
  uraian TEXT NOT NULL,
  penerima TEXT NOT NULL,
  nama_penyedia TEXT,
  vendor_id TEXT,
  jumlah_bruto REAL NOT NULL,
  total_pajak REAL NOT NULL,
  jumlah_netto REAL NOT NULL,
  spj_status TEXT NOT NULL,
  spj_id TEXT,
  payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bku_tanggal ON bku_transactions (tanggal);
CREATE INDEX IF NOT EXISTS idx_bku_no_bukti ON bku_transactions (no_bukti);
CREATE INDEX IF NOT EXISTS idx_bku_vendor_id ON bku_transactions (vendor_id);

CREATE TABLE IF NOT EXISTS spj_packages (
  id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  transaction_id TEXT NOT NULL,
  nomor_kuitansi TEXT NOT NULL,
  status TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_spj_transaction_id ON spj_packages (transaction_id);

CREATE TABLE IF NOT EXISTS vendors (
  id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  nama TEXT NOT NULL,
  npwp TEXT,
  payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vendors_nama ON vendors (nama);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  spj_id TEXT NOT NULL,
  is_read INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  payload_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications (created_at);

CREATE TABLE IF NOT EXISTS app_license (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  code TEXT NOT NULL,
  npsn TEXT NOT NULL,
  school_name TEXT,
  expires_at TEXT,
  activated_at TEXT NOT NULL,
  password_salt TEXT,
  password_hash TEXT,
  password_algo TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  npsn TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at);
`;

function safeParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function normalizeState(rawState: BosAppState): BosAppState {
  const rapbsList = Array.isArray(rawState.rapbs) ? rawState.rapbs : [];
  const rawTransactions = Array.isArray(rawState.transactions) ? rawState.transactions : [];
  const sortedTransactions = enrichBkuTransactionsWithRapbs(
    sortBkuTransactions(rawTransactions),
    rapbsList
  );
  const sortedSpjs = Array.isArray(rawState.spjPackages)
    ? syncSpjPackagesWithEnrichedTransactions(
        sortSpjPackagesByBku(rawState.spjPackages, sortedTransactions),
        sortedTransactions
      )
    : [];

  const activeRole: UserRole =
    rawState.activeRole === 'kepala_sekolah' || rawState.activeRole === 'verifikator'
      ? rawState.activeRole
      : 'bendahara';

  return {
    school: rawState.school,
    rapbs: rapbsList,
    transactions: sortedTransactions,
    spjPackages: sortedSpjs,
    vendors: Array.isArray(rawState.vendors) ? rawState.vendors : [],
    notifications: Array.isArray(rawState.notifications) ? rawState.notifications : [],
    activeRole,
  };
}

export class SqliteBosStore {
  public readonly dataDir: string;
  public readonly dbFileName: string;
  public readonly dbPath: string;
  public readonly legacyJsonPath: string;
  private readonly db: DatabaseSync;

  constructor(options: SqliteStoreOptions = {}) {
    this.dataDir = path.resolve(options.dataDir || path.join(process.cwd(), 'data'));
    this.dbFileName = path.basename(options.dbFileName || 'siap-bosku.sqlite');
    const legacyName = path.basename(options.legacyJsonFileName || 'bos-state.json');

    this.dbPath = path.resolve(this.dataDir, this.dbFileName);
    this.legacyJsonPath = path.resolve(this.dataDir, legacyName);

    if (!this.dbPath.startsWith(this.dataDir + path.sep)) {
      throw new Error('Lokasi database SQLite harus berada di dalam folder data.');
    }

    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new DatabaseSync(this.dbPath);
    this.configureAndMigrate();
  }

  private configureAndMigrate(): void {
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec(SCHEMA_SQL);

    const initFlag = this.getMeta('initialized_v1');
    if (initFlag) return;

    const nowIso = new Date().toISOString();
    let initialState: BosAppState | null = null;
    let migratedFromJson = false;

    if (fs.existsSync(this.legacyJsonPath)) {
      try {
        const raw = fs.readFileSync(this.legacyJsonPath, 'utf-8');
        const parsed = JSON.parse(raw) as BosAppState;
        if (parsed && parsed.school && Array.isArray(parsed.transactions)) {
          initialState = normalizeState(parsed);
          migratedFromJson = true;
        }
      } catch {
        initialState = null;
      }
    }

    if (!initialState) {
      initialState = normalizeState(createInitialAppState());
    }

    this.saveState(initialState);
    this.setMeta('schema_version', SCHEMA_VERSION, nowIso);
    this.setMeta('initialized_v1', 'true', nowIso);
    if (migratedFromJson) {
      this.setMeta('migrated_from_json_at', nowIso, nowIso);
    }
  }

  private getMeta(key: string): string | null {
    const stmt = this.db.prepare('SELECT value FROM app_meta WHERE key = ?');
    const row = stmt.get(key) as { value?: string } | undefined;
    return typeof row?.value === 'string' ? row.value : null;
  }

  private setMeta(key: string, value: string, nowIso = new Date().toISOString()): void {
    const stmt = this.db.prepare(`
      INSERT INTO app_meta (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `);
    stmt.run(key, value, nowIso);
  }

  public loadState(): BosAppState {
    const schoolRow = this.db
      .prepare('SELECT payload_json FROM school_profile WHERE id = 1')
      .get() as { payload_json?: string } | undefined;
    const school = schoolRow?.payload_json
      ? safeParseJson<SchoolProfile>(schoolRow.payload_json)
      : null;

    if (!school) {
      const fallback = normalizeState(createInitialAppState());
      this.saveState(fallback);
      return fallback;
    }

    const rapbsRows = this.db
      .prepare('SELECT payload_json FROM rapbs_items ORDER BY sort_order ASC')
      .all() as Array<{ payload_json: string }>;
    const txRows = this.db
      .prepare('SELECT payload_json FROM bku_transactions ORDER BY sort_order ASC')
      .all() as Array<{ payload_json: string }>;
    const spjRows = this.db
      .prepare('SELECT payload_json FROM spj_packages ORDER BY sort_order ASC')
      .all() as Array<{ payload_json: string }>;
    const vendorRows = this.db
      .prepare('SELECT payload_json FROM vendors ORDER BY sort_order ASC')
      .all() as Array<{ payload_json: string }>;
    const notifRows = this.db
      .prepare('SELECT payload_json FROM notifications ORDER BY sort_order ASC')
      .all() as Array<{ payload_json: string }>;

    const roleMeta = this.getMeta('active_role');
    const activeRole: UserRole =
      roleMeta === 'kepala_sekolah' || roleMeta === 'verifikator' ? roleMeta : 'bendahara';

    return normalizeState({
      school,
      rapbs: rapbsRows
        .map((r) => safeParseJson<RapbsItem>(r.payload_json))
        .filter((x): x is RapbsItem => x !== null),
      transactions: txRows
        .map((r) => safeParseJson<BkuTransaction>(r.payload_json))
        .filter((x): x is BkuTransaction => x !== null),
      spjPackages: spjRows
        .map((r) => safeParseJson<SpjDocumentPackage>(r.payload_json))
        .filter((x): x is SpjDocumentPackage => x !== null),
      vendors: vendorRows
        .map((r) => safeParseJson<VendorPartner>(r.payload_json))
        .filter((x): x is VendorPartner => x !== null),
      notifications: notifRows
        .map((r) => safeParseJson<VerificationNotification>(r.payload_json))
        .filter((x): x is VerificationNotification => x !== null),
      activeRole,
    });
  }

  public saveState(inputState: BosAppState): void {
    const state = normalizeState(inputState);
    const nowIso = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(`
          INSERT INTO school_profile (id, npsn, nama_sekolah, tahun_anggaran, payload_json, updated_at)
          VALUES (1, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            npsn = excluded.npsn,
            nama_sekolah = excluded.nama_sekolah,
            tahun_anggaran = excluded.tahun_anggaran,
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        `)
        .run(
          String(state.school.npsn || ''),
          String(state.school.namaSekolah || ''),
          String(state.school.tahunAnggaran || ''),
          JSON.stringify(state.school),
          nowIso
        );

      this.db.exec('DELETE FROM rapbs_items;');
      const insertRapbs = this.db.prepare(`
        INSERT INTO rapbs_items (
          id, sort_order, kode_kegiatan, kode_rekening, uraian,
          jumlah_pagu, sumber_dana, tahap, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      state.rapbs.forEach((item, idx) => {
        insertRapbs.run(
          String(item.id),
          idx,
          String(item.kodeKegiatan || ''),
          String(item.kodeRekening || ''),
          String(item.uraian || ''),
          Number(item.jumlahPagu || 0),
          String(item.sumberDana || ''),
          String(item.tahap || ''),
          JSON.stringify(item)
        );
      });

      this.db.exec('DELETE FROM bku_transactions;');
      const insertTx = this.db.prepare(`
        INSERT INTO bku_transactions (
          id, sort_order, tanggal, no_bukti, kode_kegiatan, kode_rekening,
          uraian, penerima, nama_penyedia, vendor_id, jumlah_bruto,
          total_pajak, jumlah_netto, spj_status, spj_id, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      state.transactions.forEach((tx, idx) => {
        const totalPajak =
          Number(tx.ppn || 0) +
          Number(tx.pph21 || 0) +
          Number(tx.pph22 || 0) +
          Number(tx.pph23 || 0) +
          Number(tx.ppd || 0);
        insertTx.run(
          String(tx.id),
          idx,
          String(tx.tanggal || ''),
          String(tx.noBukti || ''),
          String(tx.kodeKegiatan || ''),
          String(tx.kodeRekening || ''),
          String(tx.uraian || ''),
          String(tx.penerima || ''),
          tx.namaPenyedia ?? null,
          tx.vendorId ?? null,
          Number(tx.jumlahBruto || 0),
          totalPajak,
          Number(tx.jumlahNetto || 0),
          tx.spjId ? 'sudah_spj' : 'belum_spj',
          tx.spjId ?? null,
          JSON.stringify(tx)
        );
      });

      this.db.exec('DELETE FROM spj_packages;');
      const insertSpj = this.db.prepare(`
        INSERT INTO spj_packages (
          id, sort_order, transaction_id, nomor_kuitansi, status, fingerprint, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      state.spjPackages.forEach((spj, idx) => {
        insertSpj.run(
          String(spj.id),
          idx,
          String(spj.transactionId || ''),
          String(spj.nomorKuitansi || ''),
          String(spj.status || 'draft'),
          String(spj.documentHash || ''),
          JSON.stringify(spj)
        );
      });

      this.db.exec('DELETE FROM vendors;');
      const insertVendor = this.db.prepare(`
        INSERT INTO vendors (id, sort_order, nama, npwp, payload_json)
        VALUES (?, ?, ?, ?, ?)
      `);
      (state.vendors || []).forEach((vendor, idx) => {
        insertVendor.run(
          String(vendor.id),
          idx,
          String(vendor.namaUsaha || vendor.namaPenerima || ''),
          vendor.npwp ?? null,
          JSON.stringify(vendor)
        );
      });

      this.db.exec('DELETE FROM notifications;');
      const insertNotif = this.db.prepare(`
        INSERT INTO notifications (id, sort_order, spj_id, is_read, created_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      state.notifications.forEach((notif, idx) => {
        insertNotif.run(
          String(notif.id),
          idx,
          String(notif.spjId || ''),
          notif.read ? 1 : 0,
          String(notif.createdAt || nowIso),
          JSON.stringify(notif)
        );
      });

      this.setMeta('active_role', state.activeRole, nowIso);
      this.setMeta('last_saved_at', nowIso, nowIso);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public getStatus(): SqliteDatabaseStatus {
    const journalRow = this.db.prepare('PRAGMA journal_mode;').get() as
      | { journal_mode?: string }
      | undefined;
    const countOf = (
      table: 'rapbs_items' | 'bku_transactions' | 'spj_packages' | 'vendors' | 'notifications'
    ): number => {
      let sql: string;
      switch (table) {
        case 'rapbs_items':
          sql = 'SELECT COUNT(*) AS cnt FROM rapbs_items';
          break;
        case 'bku_transactions':
          sql = 'SELECT COUNT(*) AS cnt FROM bku_transactions';
          break;
        case 'spj_packages':
          sql = 'SELECT COUNT(*) AS cnt FROM spj_packages';
          break;
        case 'vendors':
          sql = 'SELECT COUNT(*) AS cnt FROM vendors';
          break;
        case 'notifications':
          sql = 'SELECT COUNT(*) AS cnt FROM notifications';
          break;
      }
      const row = this.db.prepare(sql).get() as { cnt?: number } | undefined;
      return Number(row?.cnt || 0);
    };

    let sizeBytes = 0;
    try {
      sizeBytes += fs.statSync(this.dbPath).size;
      const walPath = `${this.dbPath}-wal`;
      if (fs.existsSync(walPath)) {
        sizeBytes += fs.statSync(walPath).size;
      }
    } catch {
      sizeBytes = 0;
    }

    const migratedAt = this.getMeta('migrated_from_json_at');
    const updatedAt = this.getMeta('last_saved_at') || new Date().toISOString();

    return {
      engine: 'SQLite',
      journalMode: String(journalRow?.journal_mode || 'wal').toUpperCase(),
      dbFileName: this.dbFileName,
      sizeBytes,
      migratedFromJson: Boolean(migratedAt),
      migratedAt,
      counts: {
        rapbs: countOf('rapbs_items'),
        transactions: countOf('bku_transactions'),
        spjPackages: countOf('spj_packages'),
        vendors: countOf('vendors'),
        notifications: countOf('notifications'),
      },
      updatedAt,
    };
  }

  public getLicenseRecord(): StoredLicenseRecord | null {
    const row = this.db
      .prepare(`
        SELECT code, npsn, school_name, expires_at, activated_at,
               password_salt, password_hash, password_algo, updated_at
        FROM app_license
        WHERE id = 1
      `)
      .get() as
      | {
          code: string;
          npsn: string;
          school_name: string | null;
          expires_at: string | null;
          activated_at: string;
          password_salt: string | null;
          password_hash: string | null;
          password_algo: string | null;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      code: row.code,
      npsn: row.npsn,
      schoolName: row.school_name ?? null,
      expiresAt: row.expires_at ?? null,
      activatedAt: row.activated_at,
      passwordSalt: row.password_salt ?? null,
      passwordHash: row.password_hash ?? null,
      passwordAlgo: row.password_algo ?? null,
      updatedAt: row.updated_at,
    };
  }

  public saveLicenseRecord(record: {
    code: string;
    npsn: string;
    schoolName?: string | null;
    expiresAt?: string | null;
    activatedAt?: string;
    passwordSalt?: string | null;
    passwordHash?: string | null;
    passwordAlgo?: string | null;
  }): StoredLicenseRecord {
    const nowIso = new Date().toISOString();
    const activatedAt = record.activatedAt || nowIso;
    const cleanSchoolName = record.schoolName?.trim() || null;
    this.db
      .prepare(`
        INSERT INTO app_license (
          id, code, npsn, school_name, expires_at, activated_at,
          password_salt, password_hash, password_algo, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          code = excluded.code,
          npsn = excluded.npsn,
          school_name = excluded.school_name,
          expires_at = excluded.expires_at,
          activated_at = excluded.activated_at,
          password_salt = excluded.password_salt,
          password_hash = excluded.password_hash,
          password_algo = excluded.password_algo,
          updated_at = excluded.updated_at
      `)
      .run(
        record.code,
        record.npsn,
        cleanSchoolName,
        record.expiresAt ?? null,
        activatedAt,
        record.passwordSalt ?? null,
        record.passwordHash ?? null,
        record.passwordAlgo ?? null,
        nowIso
      );
    return {
      code: record.code,
      npsn: record.npsn,
      schoolName: cleanSchoolName,
      expiresAt: record.expiresAt ?? null,
      activatedAt,
      passwordSalt: record.passwordSalt ?? null,
      passwordHash: record.passwordHash ?? null,
      passwordAlgo: record.passwordAlgo ?? null,
      updatedAt: nowIso,
    };
  }

  public clearLicenseRecord(): void {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.exec('DELETE FROM app_license;');
      this.db.exec('DELETE FROM auth_sessions;');
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public createSession(tokenHash: string, npsn: string, ttlMs = 1000 * 60 * 60 * 24 * 7): StoredSessionRecord {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const expiresIso = new Date(now + ttlMs).toISOString();
    this.db
      .prepare('DELETE FROM auth_sessions WHERE expires_at <= ?')
      .run(nowIso);
    this.db
      .prepare(`
        INSERT INTO auth_sessions (token_hash, npsn, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `)
      .run(tokenHash, npsn, nowIso, expiresIso);
    return {
      tokenHash,
      npsn,
      createdAt: nowIso,
      expiresAt: expiresIso,
    };
  }

  public getSession(tokenHash: string): StoredSessionRecord | null {
    const row = this.db
      .prepare(`
        SELECT token_hash, npsn, created_at, expires_at
        FROM auth_sessions
        WHERE token_hash = ?
      `)
      .get(tokenHash) as
      | {
          token_hash: string;
          npsn: string;
          created_at: string;
          expires_at: string;
        }
      | undefined;
    if (!row) return null;
    if (row.expires_at <= new Date().toISOString()) {
      this.deleteSession(tokenHash);
      return null;
    }
    return {
      tokenHash: row.token_hash,
      npsn: row.npsn,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  public deleteSession(tokenHash: string): void {
    this.db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
  }

  public deleteAllSessions(exceptTokenHash?: string): void {
    if (exceptTokenHash) {
      this.db.prepare('DELETE FROM auth_sessions WHERE token_hash != ?').run(exceptTokenHash);
    } else {
      this.db.exec('DELETE FROM auth_sessions;');
    }
  }

  public async createBackupSnapshot(destPath: string): Promise<void> {
    await backup(this.db, destPath);
  }

  public close(): void {
    this.db.close();
  }
}
