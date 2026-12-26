import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { createEmptySchoolState, createInitialAppState } from '../src/data/seedData';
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
import { normalizeNpsn } from '../src/utils/offlineLicense';

export interface SqliteDatabaseStatus {
  engine: 'SQLite';
  journalMode: string;
  dbFileName: string;
  sizeBytes: number;
  migratedFromJson: boolean;
  migratedAt: string | null;
  registeredSchoolsCount: number;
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

const SCHEMA_VERSION = '2';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_licenses (
  npsn TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  school_name TEXT,
  expires_at TEXT,
  activated_at TEXT NOT NULL,
  password_salt TEXT,
  password_hash TEXT,
  password_algo TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS school_profiles (
  npsn TEXT PRIMARY KEY,
  nama_sekolah TEXT NOT NULL,
  tahun_anggaran TEXT NOT NULL,
  active_role TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS school_rapbs_items (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  kode_kegiatan TEXT NOT NULL,
  kode_rekening TEXT NOT NULL,
  uraian TEXT NOT NULL,
  jumlah_pagu REAL NOT NULL,
  sumber_dana TEXT NOT NULL,
  tahap TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_rapbs_npsn ON school_rapbs_items (npsn, sort_order);

CREATE TABLE IF NOT EXISTS school_bku_transactions (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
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
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_bku_npsn ON school_bku_transactions (npsn, sort_order);
CREATE INDEX IF NOT EXISTS idx_school_bku_tanggal ON school_bku_transactions (npsn, tanggal);
CREATE INDEX IF NOT EXISTS idx_school_bku_no_bukti ON school_bku_transactions (npsn, no_bukti);
CREATE INDEX IF NOT EXISTS idx_school_bku_vendor_id ON school_bku_transactions (npsn, vendor_id);

CREATE TABLE IF NOT EXISTS school_spj_packages (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  transaction_id TEXT NOT NULL,
  nomor_kuitansi TEXT NOT NULL,
  status TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_spj_npsn ON school_spj_packages (npsn, sort_order);
CREATE INDEX IF NOT EXISTS idx_school_spj_tx ON school_spj_packages (npsn, transaction_id);

CREATE TABLE IF NOT EXISTS school_vendors (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  nama TEXT NOT NULL,
  npwp TEXT,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_vendors_npsn ON school_vendors (npsn, sort_order);

CREATE TABLE IF NOT EXISTS school_notifications (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  spj_id TEXT NOT NULL,
  is_read INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_notif_npsn ON school_notifications (npsn, sort_order);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  npsn TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_npsn ON auth_sessions (npsn);
`;

function safeParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function normalizeState(rawState: BosAppState, enforcedNpsn?: string): BosAppState {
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

  const cleanSchool: SchoolProfile = enforcedNpsn
    ? { ...rawState.school, npsn: normalizeNpsn(enforcedNpsn) }
    : rawState.school;

  return {
    school: cleanSchool,
    rapbs: rapbsList,
    transactions: sortedTransactions,
    spjPackages: sortedSpjs,
    vendors: Array.isArray(rawState.vendors) ? rawState.vendors : [],
    notifications: Array.isArray(rawState.notifications) ? rawState.notifications : [],
    activeRole,
  };
}

function mapLicenseRow(row: {
  code: string;
  npsn: string;
  school_name: string | null;
  expires_at: string | null;
  activated_at: string;
  password_salt: string | null;
  password_hash: string | null;
  password_algo: string | null;
  updated_at: string;
}): StoredLicenseRecord {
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

export class SqliteBosStore {
  public readonly dataDir: string;
  public readonly dbFileName: string;
  public readonly dbPath: string;
  public readonly legacyJsonPath: string;
  private db: DatabaseSync;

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

  private tableExists(tableName: string): boolean {
    const row = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(tableName) as { name?: string } | undefined;
    return Boolean(row?.name);
  }

  private configureAndMigrate(): void {
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec(SCHEMA_SQL);

    const nowIso = new Date().toISOString();

    if (!this.getMeta('migrated_multitenant_v2')) {
      this.migrateLegacySingleTenant(nowIso);
    }

    if (!this.getMeta('initialized_v1')) {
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

      const seedNpsn = normalizeNpsn(initialState.school.npsn || '40307113');
      if (!this.hasSchoolState(seedNpsn)) {
        this.saveState(seedNpsn, initialState);
      }
      this.setMeta('schema_version', SCHEMA_VERSION, nowIso);
      this.setMeta('initialized_v1', 'true', nowIso);
      if (migratedFromJson) {
        this.setMeta('migrated_from_json_at', nowIso, nowIso);
      }
    }
  }

  private migrateLegacySingleTenant(nowIso: string): void {
    const hasLegacyLicense = this.tableExists('app_license');
    const hasLegacySchool = this.tableExists('school_profile');

    let legacyLicense: StoredLicenseRecord | null = null;
    if (hasLegacyLicense) {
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
      if (row) {
        legacyLicense = mapLicenseRow(row);
      }
    }

    let legacyState: BosAppState | null = null;
    if (hasLegacySchool) {
      const schoolRow = this.db
        .prepare('SELECT payload_json FROM school_profile WHERE id = 1')
        .get() as { payload_json?: string } | undefined;
      const school = schoolRow?.payload_json
        ? safeParseJson<SchoolProfile>(schoolRow.payload_json)
        : null;

      if (school) {
        const readLegacy = (
          table:
            | 'rapbs_items'
            | 'bku_transactions'
            | 'spj_packages'
            | 'vendors'
            | 'notifications'
        ): string[] => {
          if (!this.tableExists(table)) return [];
          const rows = this.db
            .prepare(`SELECT payload_json FROM ${table} ORDER BY sort_order ASC`)
            .all() as Array<{ payload_json: string }>;
          return rows.map((r) => r.payload_json);
        };

        const roleMeta = this.getMeta('active_role');
        const activeRole: UserRole =
          roleMeta === 'kepala_sekolah' || roleMeta === 'verifikator' ? roleMeta : 'bendahara';

        legacyState = {
          school,
          rapbs: readLegacy('rapbs_items')
            .map((raw) => safeParseJson<RapbsItem>(raw))
            .filter((x): x is RapbsItem => x !== null),
          transactions: readLegacy('bku_transactions')
            .map((raw) => safeParseJson<BkuTransaction>(raw))
            .filter((x): x is BkuTransaction => x !== null),
          spjPackages: readLegacy('spj_packages')
            .map((raw) => safeParseJson<SpjDocumentPackage>(raw))
            .filter((x): x is SpjDocumentPackage => x !== null),
          vendors: readLegacy('vendors')
            .map((raw) => safeParseJson<VendorPartner>(raw))
            .filter((x): x is VendorPartner => x !== null),
          notifications: readLegacy('notifications')
            .map((raw) => safeParseJson<VerificationNotification>(raw))
            .filter((x): x is VerificationNotification => x !== null),
          activeRole,
        };
      }
    }

    if (legacyLicense) {
      const cleanNpsn = normalizeNpsn(legacyLicense.npsn);
      if (!this.getLicenseRecord(cleanNpsn)) {
        this.saveLicenseRecord({
          code: legacyLicense.code,
          npsn: cleanNpsn,
          schoolName: legacyLicense.schoolName,
          expiresAt: legacyLicense.expiresAt,
          activatedAt: legacyLicense.activatedAt,
          passwordSalt: legacyLicense.passwordSalt,
          passwordHash: legacyLicense.passwordHash,
          passwordAlgo: legacyLicense.passwordAlgo,
        });
      }
    }

    if (legacyState) {
      const targetNpsn = normalizeNpsn(legacyLicense?.npsn || legacyState.school.npsn || '40307113');
      if (!this.hasSchoolState(targetNpsn)) {
        this.saveState(targetNpsn, legacyState);
      }
    }

    this.setMeta('schema_version', SCHEMA_VERSION, nowIso);
    this.setMeta('migrated_multitenant_v2', 'true', nowIso);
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

  public hasSchoolState(npsn: string): boolean {
    const cleanNpsn = normalizeNpsn(npsn);
    if (!cleanNpsn) return false;
    const row = this.db
      .prepare('SELECT npsn FROM school_profiles WHERE npsn = ?')
      .get(cleanNpsn) as { npsn?: string } | undefined;
    return Boolean(row?.npsn);
  }

  public createOrEnsureSchoolState(npsn: string, namaSekolah: string): BosAppState {
    const cleanNpsn = normalizeNpsn(npsn);
    if (this.hasSchoolState(cleanNpsn)) {
      const existing = this.loadState(cleanNpsn);
      const cleanName = namaSekolah.trim();
      if (cleanName && existing.school.namaSekolah !== cleanName) {
        const updated: BosAppState = {
          ...existing,
          school: { ...existing.school, npsn: cleanNpsn, namaSekolah: cleanName },
        };
        this.saveState(cleanNpsn, updated);
        return updated;
      }
      return existing;
    }

    const fresh = createEmptySchoolState(cleanNpsn, namaSekolah);
    this.saveState(cleanNpsn, fresh);
    return fresh;
  }

  public loadState(npsn: string): BosAppState {
    const cleanNpsn = normalizeNpsn(npsn);
    const schoolRow = this.db
      .prepare('SELECT payload_json, active_role FROM school_profiles WHERE npsn = ?')
      .get(cleanNpsn) as { payload_json?: string; active_role?: string } | undefined;
    const school = schoolRow?.payload_json
      ? safeParseJson<SchoolProfile>(schoolRow.payload_json)
      : null;

    if (!school) {
      const license = this.getLicenseRecord(cleanNpsn);
      const fallback = normalizeState(
        createEmptySchoolState(cleanNpsn, license?.schoolName || `Sekolah ${cleanNpsn}`),
        cleanNpsn
      );
      this.saveState(cleanNpsn, fallback);
      return fallback;
    }

    const rapbsRows = this.db
      .prepare('SELECT payload_json FROM school_rapbs_items WHERE npsn = ? ORDER BY sort_order ASC')
      .all(cleanNpsn) as Array<{ payload_json: string }>;
    const txRows = this.db
      .prepare(
        'SELECT payload_json FROM school_bku_transactions WHERE npsn = ? ORDER BY sort_order ASC'
      )
      .all(cleanNpsn) as Array<{ payload_json: string }>;
    const spjRows = this.db
      .prepare('SELECT payload_json FROM school_spj_packages WHERE npsn = ? ORDER BY sort_order ASC')
      .all(cleanNpsn) as Array<{ payload_json: string }>;
    const vendorRows = this.db
      .prepare('SELECT payload_json FROM school_vendors WHERE npsn = ? ORDER BY sort_order ASC')
      .all(cleanNpsn) as Array<{ payload_json: string }>;
    const notifRows = this.db
      .prepare('SELECT payload_json FROM school_notifications WHERE npsn = ? ORDER BY sort_order ASC')
      .all(cleanNpsn) as Array<{ payload_json: string }>;

    const activeRole: UserRole =
      schoolRow?.active_role === 'kepala_sekolah' || schoolRow?.active_role === 'verifikator'
        ? schoolRow.active_role
        : 'bendahara';

    return normalizeState(
      {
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
      },
      cleanNpsn
    );
  }

  public saveState(npsn: string, inputState: BosAppState): void {
    const cleanNpsn = normalizeNpsn(npsn);
    const state = normalizeState(inputState, cleanNpsn);
    const nowIso = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(`
          INSERT INTO school_profiles (npsn, nama_sekolah, tahun_anggaran, active_role, payload_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(npsn) DO UPDATE SET
            nama_sekolah = excluded.nama_sekolah,
            tahun_anggaran = excluded.tahun_anggaran,
            active_role = excluded.active_role,
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        `)
        .run(
          cleanNpsn,
          String(state.school.namaSekolah || ''),
          String(state.school.tahunAnggaran || ''),
          state.activeRole,
          JSON.stringify(state.school),
          nowIso
        );

      this.db.prepare('DELETE FROM school_rapbs_items WHERE npsn = ?').run(cleanNpsn);
      const insertRapbs = this.db.prepare(`
        INSERT INTO school_rapbs_items (
          npsn, id, sort_order, kode_kegiatan, kode_rekening, uraian,
          jumlah_pagu, sumber_dana, tahap, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      state.rapbs.forEach((item, idx) => {
        insertRapbs.run(
          cleanNpsn,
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

      this.db.prepare('DELETE FROM school_bku_transactions WHERE npsn = ?').run(cleanNpsn);
      const insertTx = this.db.prepare(`
        INSERT INTO school_bku_transactions (
          npsn, id, sort_order, tanggal, no_bukti, kode_kegiatan, kode_rekening,
          uraian, penerima, nama_penyedia, vendor_id, jumlah_bruto,
          total_pajak, jumlah_netto, spj_status, spj_id, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      state.transactions.forEach((tx, idx) => {
        const totalPajak =
          Number(tx.ppn || 0) +
          Number(tx.pph21 || 0) +
          Number(tx.pph22 || 0) +
          Number(tx.pph23 || 0) +
          Number(tx.ppd || 0);
        insertTx.run(
          cleanNpsn,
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

      this.db.prepare('DELETE FROM school_spj_packages WHERE npsn = ?').run(cleanNpsn);
      const insertSpj = this.db.prepare(`
        INSERT INTO school_spj_packages (
          npsn, id, sort_order, transaction_id, nomor_kuitansi, status, fingerprint, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      state.spjPackages.forEach((spj, idx) => {
        insertSpj.run(
          cleanNpsn,
          String(spj.id),
          idx,
          String(spj.transactionId || ''),
          String(spj.nomorKuitansi || ''),
          String(spj.status || 'draft'),
          String(spj.documentHash || ''),
          JSON.stringify(spj)
        );
      });

      this.db.prepare('DELETE FROM school_vendors WHERE npsn = ?').run(cleanNpsn);
      const insertVendor = this.db.prepare(`
        INSERT INTO school_vendors (npsn, id, sort_order, nama, npwp, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      (state.vendors || []).forEach((vendor, idx) => {
        insertVendor.run(
          cleanNpsn,
          String(vendor.id),
          idx,
          String(vendor.namaUsaha || vendor.namaPenerima || ''),
          vendor.npwp ?? null,
          JSON.stringify(vendor)
        );
      });

      this.db.prepare('DELETE FROM school_notifications WHERE npsn = ?').run(cleanNpsn);
      const insertNotif = this.db.prepare(`
        INSERT INTO school_notifications (npsn, id, sort_order, spj_id, is_read, created_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      state.notifications.forEach((notif, idx) => {
        insertNotif.run(
          cleanNpsn,
          String(notif.id),
          idx,
          String(notif.spjId || ''),
          notif.read ? 1 : 0,
          String(notif.createdAt || nowIso),
          JSON.stringify(notif)
        );
      });

      this.setMeta('last_saved_at', nowIso, nowIso);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public getSchoolProfile(npsn: string): { school: SchoolProfile; activeRole: UserRole } {
    const cleanNpsn = normalizeNpsn(npsn);
    const schoolRow = this.db
      .prepare('SELECT active_role, payload_json FROM school_profiles WHERE npsn = ?')
      .get(cleanNpsn) as { active_role?: string; payload_json: string } | undefined;
    const parsed = schoolRow ? safeParseJson<SchoolProfile>(schoolRow.payload_json) : null;
    if (parsed) {
      const activeRole: UserRole =
        schoolRow?.active_role === 'kepala_sekolah' || schoolRow?.active_role === 'verifikator'
          ? schoolRow.active_role
          : 'bendahara';
      return {
        school: { ...parsed, npsn: cleanNpsn },
        activeRole,
      };
    }
    const license = this.getLicenseRecord(cleanNpsn);
    const fallback = normalizeState(
      createEmptySchoolState(cleanNpsn, license?.schoolName || `Sekolah ${cleanNpsn}`),
      cleanNpsn
    );
    this.saveState(cleanNpsn, fallback);
    return { school: fallback.school, activeRole: fallback.activeRole };
  }

  public getTableCount(
    npsn: string,
    table:
      | 'school_rapbs_items'
      | 'school_bku_transactions'
      | 'school_spj_packages'
      | 'school_vendors'
      | 'school_notifications'
  ): number {
    const cleanNpsn = normalizeNpsn(npsn);
    let sql: string;
    switch (table) {
      case 'school_rapbs_items':
        sql = 'SELECT COUNT(*) AS cnt FROM school_rapbs_items WHERE npsn = ?';
        break;
      case 'school_bku_transactions':
        sql = 'SELECT COUNT(*) AS cnt FROM school_bku_transactions WHERE npsn = ?';
        break;
      case 'school_spj_packages':
        sql = 'SELECT COUNT(*) AS cnt FROM school_spj_packages WHERE npsn = ?';
        break;
      case 'school_vendors':
        sql = 'SELECT COUNT(*) AS cnt FROM school_vendors WHERE npsn = ?';
        break;
      case 'school_notifications':
        sql = 'SELECT COUNT(*) AS cnt FROM school_notifications WHERE npsn = ?';
        break;
    }
    const row = this.db.prepare(sql).get(cleanNpsn) as { cnt?: number } | undefined;
    return Number(row?.cnt || 0);
  }

  public getTransactionById(npsn: string, id: string): BkuTransaction | null {
    const cleanNpsn = normalizeNpsn(npsn);
    const row = this.db
      .prepare('SELECT payload_json FROM school_bku_transactions WHERE npsn = ? AND id = ?')
      .get(cleanNpsn, String(id)) as { payload_json: string } | undefined;
    return row ? safeParseJson<BkuTransaction>(row.payload_json) : null;
  }

  public getSpjById(npsn: string, id: string): SpjDocumentPackage | null {
    const cleanNpsn = normalizeNpsn(npsn);
    const row = this.db
      .prepare('SELECT payload_json FROM school_spj_packages WHERE npsn = ? AND id = ?')
      .get(cleanNpsn, String(id)) as { payload_json: string } | undefined;
    return row ? safeParseJson<SpjDocumentPackage>(row.payload_json) : null;
  }

  public getSpjByTransactionId(npsn: string, txId: string): SpjDocumentPackage | null {
    const cleanNpsn = normalizeNpsn(npsn);
    const row = this.db
      .prepare(
        'SELECT payload_json FROM school_spj_packages WHERE npsn = ? AND transaction_id = ? LIMIT 1'
      )
      .get(cleanNpsn, String(txId)) as { payload_json: string } | undefined;
    return row ? safeParseJson<SpjDocumentPackage>(row.payload_json) : null;
  }

  public getVendors(npsn: string): VendorPartner[] {
    const cleanNpsn = normalizeNpsn(npsn);
    const rows = this.db
      .prepare('SELECT payload_json FROM school_vendors WHERE npsn = ? ORDER BY sort_order ASC')
      .all(cleanNpsn) as Array<{ payload_json: string }>;
    return rows
      .map((r) => safeParseJson<VendorPartner>(r.payload_json))
      .filter((x): x is VendorPartner => x !== null);
  }

  public getNotifications(npsn: string): VerificationNotification[] {
    const cleanNpsn = normalizeNpsn(npsn);
    const rows = this.db
      .prepare(
        'SELECT payload_json FROM school_notifications WHERE npsn = ? ORDER BY sort_order ASC'
      )
      .all(cleanNpsn) as Array<{ payload_json: string }>;
    return rows
      .map((r) => safeParseJson<VerificationNotification>(r.payload_json))
      .filter((x): x is VerificationNotification => x !== null);
  }

  public upsertTransactionAndSpj(
    npsn: string,
    tx: BkuTransaction,
    spj?: SpjDocumentPackage
  ): void {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = new Date().toISOString();
    const totalPajak =
      Number(tx.ppn || 0) +
      Number(tx.pph21 || 0) +
      Number(tx.pph22 || 0) +
      Number(tx.pph23 || 0) +
      Number(tx.ppd || 0);

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const existingTxOrder = this.db
        .prepare('SELECT sort_order FROM school_bku_transactions WHERE npsn = ? AND id = ?')
        .get(cleanNpsn, String(tx.id)) as { sort_order?: number } | undefined;
      const txSortOrder =
        existingTxOrder?.sort_order !== undefined
          ? Number(existingTxOrder.sort_order)
          : Number(
              (
                this.db
                  .prepare(
                    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM school_bku_transactions WHERE npsn = ?'
                  )
                  .get(cleanNpsn) as { next_order?: number } | undefined
              )?.next_order || 0
            );

      this.db
        .prepare(`
          INSERT INTO school_bku_transactions (
            npsn, id, sort_order, tanggal, no_bukti, kode_kegiatan, kode_rekening,
            uraian, penerima, nama_penyedia, vendor_id, jumlah_bruto,
            total_pajak, jumlah_netto, spj_status, spj_id, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(npsn, id) DO UPDATE SET
            sort_order = excluded.sort_order,
            tanggal = excluded.tanggal,
            no_bukti = excluded.no_bukti,
            kode_kegiatan = excluded.kode_kegiatan,
            kode_rekening = excluded.kode_rekening,
            uraian = excluded.uraian,
            penerima = excluded.penerima,
            nama_penyedia = excluded.nama_penyedia,
            vendor_id = excluded.vendor_id,
            jumlah_bruto = excluded.jumlah_bruto,
            total_pajak = excluded.total_pajak,
            jumlah_netto = excluded.jumlah_netto,
            spj_status = excluded.spj_status,
            spj_id = excluded.spj_id,
            payload_json = excluded.payload_json
        `)
        .run(
          cleanNpsn,
          String(tx.id),
          txSortOrder,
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

      if (spj) {
        const existingSpjOrder = this.db
          .prepare('SELECT sort_order FROM school_spj_packages WHERE npsn = ? AND id = ?')
          .get(cleanNpsn, String(spj.id)) as { sort_order?: number } | undefined;
        const spjSortOrder =
          existingSpjOrder?.sort_order !== undefined
            ? Number(existingSpjOrder.sort_order)
            : Number(
                (
                  this.db
                    .prepare(
                      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM school_spj_packages WHERE npsn = ?'
                    )
                    .get(cleanNpsn) as { next_order?: number } | undefined
                )?.next_order || 0
              );

        this.db
          .prepare(`
            INSERT INTO school_spj_packages (
              npsn, id, sort_order, transaction_id, nomor_kuitansi, status, fingerprint, payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(npsn, id) DO UPDATE SET
              sort_order = excluded.sort_order,
              transaction_id = excluded.transaction_id,
              nomor_kuitansi = excluded.nomor_kuitansi,
              status = excluded.status,
              fingerprint = excluded.fingerprint,
              payload_json = excluded.payload_json
          `)
          .run(
            cleanNpsn,
            String(spj.id),
            spjSortOrder,
            String(spj.transactionId || ''),
            String(spj.nomorKuitansi || ''),
            String(spj.status || 'draft'),
            String(spj.documentHash || ''),
            JSON.stringify(spj)
          );
      }

      this.setMeta('last_saved_at', nowIso, nowIso);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public upsertSpjPackage(npsn: string, spj: SpjDocumentPackage): void {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const existingSpjOrder = this.db
        .prepare('SELECT sort_order FROM school_spj_packages WHERE npsn = ? AND id = ?')
        .get(cleanNpsn, String(spj.id)) as { sort_order?: number } | undefined;
      const spjSortOrder =
        existingSpjOrder?.sort_order !== undefined
          ? Number(existingSpjOrder.sort_order)
          : Number(
              (
                this.db
                  .prepare(
                    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM school_spj_packages WHERE npsn = ?'
                  )
                  .get(cleanNpsn) as { next_order?: number } | undefined
              )?.next_order || 0
            );

      this.db
        .prepare(`
          INSERT INTO school_spj_packages (
            npsn, id, sort_order, transaction_id, nomor_kuitansi, status, fingerprint, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(npsn, id) DO UPDATE SET
            sort_order = excluded.sort_order,
            transaction_id = excluded.transaction_id,
            nomor_kuitansi = excluded.nomor_kuitansi,
            status = excluded.status,
            fingerprint = excluded.fingerprint,
            payload_json = excluded.payload_json
        `)
        .run(
          cleanNpsn,
          String(spj.id),
          spjSortOrder,
          String(spj.transactionId || ''),
          String(spj.nomorKuitansi || ''),
          String(spj.status || 'draft'),
          String(spj.documentHash || ''),
          JSON.stringify(spj)
        );
      this.setMeta('last_saved_at', nowIso, nowIso);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public deleteTransactionAndSpj(npsn: string, txId: string, spjId?: string): void {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare('DELETE FROM school_bku_transactions WHERE npsn = ? AND id = ?')
        .run(cleanNpsn, String(txId));
      if (spjId) {
        this.db
          .prepare('DELETE FROM school_spj_packages WHERE npsn = ? AND (transaction_id = ? OR id = ?)')
          .run(cleanNpsn, String(txId), String(spjId));
      } else {
        this.db
          .prepare('DELETE FROM school_spj_packages WHERE npsn = ? AND transaction_id = ?')
          .run(cleanNpsn, String(txId));
      }
      this.setMeta('last_saved_at', nowIso, nowIso);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public saveNotification(npsn: string, notif: VerificationNotification): void {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare('UPDATE school_notifications SET sort_order = sort_order + 1 WHERE npsn = ?')
        .run(cleanNpsn);
      this.db
        .prepare(`
          INSERT INTO school_notifications (npsn, id, sort_order, spj_id, is_read, created_at, payload_json)
          VALUES (?, ?, 0, ?, ?, ?, ?)
          ON CONFLICT(npsn, id) DO UPDATE SET
            sort_order = 0,
            spj_id = excluded.spj_id,
            is_read = excluded.is_read,
            created_at = excluded.created_at,
            payload_json = excluded.payload_json
        `)
        .run(
          cleanNpsn,
          String(notif.id),
          String(notif.spjId || ''),
          notif.read ? 1 : 0,
          String(notif.createdAt || nowIso),
          JSON.stringify(notif)
        );
      this.db
        .prepare('DELETE FROM school_notifications WHERE npsn = ? AND sort_order >= 50')
        .run(cleanNpsn);
      this.setMeta('last_saved_at', nowIso, nowIso);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public saveNotifications(npsn: string, notifications: VerificationNotification[]): void {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.prepare('DELETE FROM school_notifications WHERE npsn = ?').run(cleanNpsn);
      const insertNotif = this.db.prepare(`
        INSERT INTO school_notifications (npsn, id, sort_order, spj_id, is_read, created_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      notifications.slice(0, 50).forEach((notif, idx) => {
        insertNotif.run(
          cleanNpsn,
          String(notif.id),
          idx,
          String(notif.spjId || ''),
          notif.read ? 1 : 0,
          String(notif.createdAt || nowIso),
          JSON.stringify(notif)
        );
      });
      this.setMeta('last_saved_at', nowIso, nowIso);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public saveVendors(npsn: string, vendors: VendorPartner[]): void {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.prepare('DELETE FROM school_vendors WHERE npsn = ?').run(cleanNpsn);
      const insertVendor = this.db.prepare(`
        INSERT INTO school_vendors (npsn, id, sort_order, nama, npwp, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      vendors.forEach((vendor, idx) => {
        insertVendor.run(
          cleanNpsn,
          String(vendor.id),
          idx,
          String(vendor.namaUsaha || vendor.namaPenerima || ''),
          vendor.npwp ?? null,
          JSON.stringify(vendor)
        );
      });
      this.setMeta('last_saved_at', nowIso, nowIso);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public getStatus(npsn: string): SqliteDatabaseStatus {
    const cleanNpsn = normalizeNpsn(npsn);
    const journalRow = this.db.prepare('PRAGMA journal_mode;').get() as
      | { journal_mode?: string }
      | undefined;

    const countOf = (
      table:
        | 'school_rapbs_items'
        | 'school_bku_transactions'
        | 'school_spj_packages'
        | 'school_vendors'
        | 'school_notifications'
    ): number => {
      let sql: string;
      switch (table) {
        case 'school_rapbs_items':
          sql = 'SELECT COUNT(*) AS cnt FROM school_rapbs_items WHERE npsn = ?';
          break;
        case 'school_bku_transactions':
          sql = 'SELECT COUNT(*) AS cnt FROM school_bku_transactions WHERE npsn = ?';
          break;
        case 'school_spj_packages':
          sql = 'SELECT COUNT(*) AS cnt FROM school_spj_packages WHERE npsn = ?';
          break;
        case 'school_vendors':
          sql = 'SELECT COUNT(*) AS cnt FROM school_vendors WHERE npsn = ?';
          break;
        case 'school_notifications':
          sql = 'SELECT COUNT(*) AS cnt FROM school_notifications WHERE npsn = ?';
          break;
      }
      const row = this.db.prepare(sql).get(cleanNpsn) as { cnt?: number } | undefined;
      return Number(row?.cnt || 0);
    };

    const schoolCountRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM app_licenses')
      .get() as { cnt?: number } | undefined;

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
      registeredSchoolsCount: Number(schoolCountRow?.cnt || 0),
      counts: {
        rapbs: countOf('school_rapbs_items'),
        transactions: countOf('school_bku_transactions'),
        spjPackages: countOf('school_spj_packages'),
        vendors: countOf('school_vendors'),
        notifications: countOf('school_notifications'),
      },
      updatedAt,
    };
  }

  public listLicenses(): StoredLicenseRecord[] {
    const rows = this.db
      .prepare(`
        SELECT code, npsn, school_name, expires_at, activated_at,
               password_salt, password_hash, password_algo, updated_at
        FROM app_licenses
        ORDER BY activated_at ASC, npsn ASC
      `)
      .all() as Array<{
      code: string;
      npsn: string;
      school_name: string | null;
      expires_at: string | null;
      activated_at: string;
      password_salt: string | null;
      password_hash: string | null;
      password_algo: string | null;
      updated_at: string;
    }>;
    return rows.map(mapLicenseRow);
  }

  public getLicenseRecord(npsn: string): StoredLicenseRecord | null {
    const cleanNpsn = normalizeNpsn(npsn);
    if (!cleanNpsn) return null;
    const row = this.db
      .prepare(`
        SELECT code, npsn, school_name, expires_at, activated_at,
               password_salt, password_hash, password_algo, updated_at
        FROM app_licenses
        WHERE npsn = ?
      `)
      .get(cleanNpsn) as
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
    return row ? mapLicenseRow(row) : null;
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
    const cleanNpsn = normalizeNpsn(record.npsn);
    const nowIso = new Date().toISOString();
    const activatedAt = record.activatedAt || nowIso;
    const cleanSchoolName = record.schoolName?.trim() || null;
    this.db
      .prepare(`
        INSERT INTO app_licenses (
          npsn, code, school_name, expires_at, activated_at,
          password_salt, password_hash, password_algo, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(npsn) DO UPDATE SET
          code = excluded.code,
          school_name = excluded.school_name,
          expires_at = excluded.expires_at,
          activated_at = excluded.activated_at,
          password_salt = excluded.password_salt,
          password_hash = excluded.password_hash,
          password_algo = excluded.password_algo,
          updated_at = excluded.updated_at
      `)
      .run(
        cleanNpsn,
        record.code,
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
      npsn: cleanNpsn,
      schoolName: cleanSchoolName,
      expiresAt: record.expiresAt ?? null,
      activatedAt,
      passwordSalt: record.passwordSalt ?? null,
      passwordHash: record.passwordHash ?? null,
      passwordAlgo: record.passwordAlgo ?? null,
      updatedAt: nowIso,
    };
  }

  public deleteLicenseRecord(npsn: string): void {
    const cleanNpsn = normalizeNpsn(npsn);
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.prepare('DELETE FROM app_licenses WHERE npsn = ?').run(cleanNpsn);
      this.db.prepare('DELETE FROM auth_sessions WHERE npsn = ?').run(cleanNpsn);
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  public createSession(
    tokenHash: string,
    npsn: string,
    ttlMs = 1000 * 60 * 60 * 24 * 7
  ): StoredSessionRecord {
    const cleanNpsn = normalizeNpsn(npsn);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const expiresIso = new Date(now + ttlMs).toISOString();
    this.db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(nowIso);
    this.db
      .prepare(`
        INSERT INTO auth_sessions (token_hash, npsn, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `)
      .run(tokenHash, cleanNpsn, nowIso, expiresIso);
    return {
      tokenHash,
      npsn: cleanNpsn,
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

  public deleteSessionsForNpsn(npsn: string, exceptTokenHash?: string): void {
    const cleanNpsn = normalizeNpsn(npsn);
    if (exceptTokenHash) {
      this.db
        .prepare('DELETE FROM auth_sessions WHERE npsn = ? AND token_hash != ?')
        .run(cleanNpsn, exceptTokenHash);
    } else {
      this.db.prepare('DELETE FROM auth_sessions WHERE npsn = ?').run(cleanNpsn);
    }
  }

  public async createBackupSnapshot(destPath: string): Promise<void> {
    await backup(this.db, destPath);
  }

  public restoreFromSnapshotFile(snapshotPath: string): { restoredSchoolsCount: number } {
    const resolvedSnap = path.resolve(snapshotPath);
    if (!fs.existsSync(resolvedSnap)) {
      throw new Error('File cadangan SQLite tidak ditemukan.');
    }

    const stat = fs.statSync(resolvedSnap);
    if (stat.size < 100) {
      throw new Error('File SQLite tidak valid atau kosong.');
    }

    // 1. Validate SQLite magic header ("SQLite format 3\0")
    const headerBuf = Buffer.alloc(16);
    const fd = fs.openSync(resolvedSnap, 'r');
    try {
      fs.readSync(fd, headerBuf, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (headerBuf.toString('ascii', 0, 16) !== 'SQLite format 3\0') {
      throw new Error('File yang dipilih bukan database SQLite yang valid.');
    }

    // 2. Validate SQLite integrity & confirm it belongs to SIAP-BOSku (read-only)
    const testDb = new DatabaseSync(resolvedSnap, { readOnly: true });
    try {
      const checkRow = testDb.prepare('PRAGMA integrity_check;').get() as
        | Record<string, unknown>
        | undefined;
      const checkVal = checkRow ? String(Object.values(checkRow)[0] || '').toLowerCase() : '';
      if (checkVal !== 'ok') {
        throw new Error('Integritas file SQLite rusak atau tidak lengkap.');
      }

      const tables = testDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Array<{ name: string }>;
      const tableNames = new Set(tables.map((t) => t.name));
      const hasKnownSchema =
        tableNames.has('school_profiles') ||
        tableNames.has('app_licenses') ||
        tableNames.has('school_bku_transactions') ||
        tableNames.has('bku_transactions') ||
        tableNames.has('app_meta');
      if (!hasKnownSchema) {
        throw new Error('Struktur tabel file SQLite tidak sesuai dengan format SIAP-BOSku.');
      }
    } finally {
      testDb.close();
    }

    // 3. Checkpoint WAL & close current DB so the safety backup contains 100% of committed data,
    //    then copy safety backup, swap files, clean stale WAL/SHM, reopen & migrate
    const bakPath = `${this.dbPath}.before-restore.bak`;
    const walPath = `${this.dbPath}-wal`;
    const shmPath = `${this.dbPath}-shm`;

    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Proceed even if checkpoint fails (e.g., non-WAL or closing)
    }

    try {
      this.db.close();
    } catch {
      // Proceed even if already closed
    }

    if (fs.existsSync(this.dbPath)) {
      fs.copyFileSync(this.dbPath, bakPath);
    }

    try {
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
      fs.copyFileSync(resolvedSnap, this.dbPath);

      this.db = new DatabaseSync(this.dbPath);
      this.configureAndMigrate();
    } catch (err) {
      // Rollback cleanly if swap or migration failed
      try {
        this.db.close();
      } catch {
        // Ignore close error during rollback
      }
      if (fs.existsSync(bakPath)) {
        if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
        if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
        fs.copyFileSync(bakPath, this.dbPath);
      }
      this.db = new DatabaseSync(this.dbPath);
      this.configureAndMigrate();
      throw err;
    }

    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM school_profiles')
      .get() as { cnt?: number } | undefined;
    const licRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM app_licenses')
      .get() as { cnt?: number } | undefined;
    const restoredSchoolsCount = Math.max(Number(row?.cnt || 0), Number(licRow?.cnt || 0));

    return { restoredSchoolsCount };
  }

  public close(): void {
    this.db.close();
  }
}
