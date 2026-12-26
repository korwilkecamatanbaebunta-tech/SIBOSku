import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  Upload,
} from 'lucide-react';
import type { BosAppState } from '../types/bos';
import {
  buildDatabaseBackupJson,
  formatByteSize,
  parseDatabaseBackupJson,
  type LocalDbSaveInfo,
} from '../utils/localDatabase';
import { PWAInstallButton } from './PWAInstallButton';

interface SqliteStatusView {
  engine: 'SQLite';
  journalMode: string;
  dbFileName: string;
  sizeBytes: number;
  migratedFromJson: boolean;
  migratedAt: string | null;
  registeredSchoolsCount?: number;
  counts: {
    rapbs: number;
    transactions: number;
    spjPackages: number;
    vendors: number;
    notifications: number;
  };
  updatedAt: string;
}

interface BackupRestorePageProps {
  appState: BosAppState;
  dbSaveInfo: LocalDbSaveInfo | null;
  serverAvailable?: boolean;
  authToken?: string | null;
  onRestoreDatabase: (restored: BosAppState) => Promise<void>;
  onSqliteRestored?: (result: {
    restoredSchoolsCount: number;
    requiresRelogin: boolean;
  }) => Promise<void> | void;
}

export const BackupRestorePage: React.FC<BackupRestorePageProps> = ({
  appState,
  dbSaveInfo,
  serverAvailable = false,
  authToken = null,
  onRestoreDatabase,
  onSqliteRestored,
}) => {
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    state: BosAppState;
    exportedAt?: string;
  } | null>(null);
  const [pendingSqliteRestore, setPendingSqliteRestore] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoringSqlite, setRestoringSqlite] = useState(false);
  const [downloadingSqlite, setDownloadingSqlite] = useState(false);
  const [sqliteStatus, setSqliteStatus] = useState<SqliteStatusView | null>(null);
  const [dbFeedback, setDbFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!serverAvailable) {
      setSqliteStatus(null);
      return;
    }
    let cancelled = false;
    const loadStatus = async () => {
      try {
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const resp = await fetch('/api/database/status', { headers });
        if (!resp.ok) return;
        const data = (await resp.json()) as SqliteStatusView;
        if (!cancelled && data?.engine === 'SQLite') {
          setSqliteStatus(data);
        }
      } catch {
        // Fallback cleanly to local IndexedDB display
      }
    };
    void loadStatus();
    return () => {
      cancelled = true;
    };
  }, [
    serverAvailable,
    authToken,
    appState.transactions.length,
    appState.rapbs.length,
    appState.spjPackages.length,
    appState.vendors?.length,
    dbSaveInfo?.savedAt,
  ]);

  const handleDownloadSqliteBackup = async () => {
    setDownloadingSqlite(true);
    setDbFeedback(null);
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch('/api/database/download', { headers });
      if (!resp.ok) {
        throw new Error('Gagal mengunduh file database SQLite.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateTag = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `SIAP-BOSku-${dateTag}.sqlite`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setDbFeedback({
        type: 'success',
        message: 'Cadangan database SQLite (.sqlite) berhasil diunduh.',
      });
    } catch (err) {
      setDbFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengunduh file database SQLite.',
      });
    } finally {
      setDownloadingSqlite(false);
    }
  };

  const handleSelectSqliteFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDbFeedback(null);
    setPendingRestore(null);
    if (file.size < 100) {
      setDbFeedback({
        type: 'error',
        message: 'File database SQLite terlalu kecil atau kosong.',
      });
      return;
    }
    setPendingSqliteRestore(file);
  };

  const handleConfirmSqliteRestore = async () => {
    if (!pendingSqliteRestore) return;
    setRestoringSqlite(true);
    setDbFeedback(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/octet-stream',
      };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch('/api/database/restore', {
        method: 'POST',
        headers,
        body: pendingSqliteRestore,
      });
      let data: {
        ok?: boolean;
        error?: string;
        restoredSchoolsCount?: number;
        requiresRelogin?: boolean;
        status?: SqliteStatusView | null;
      } | null = null;
      try {
        data = await resp.json();
      } catch {
        data = null;
      }
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Gagal memulihkan file database SQLite.');
      }

      const fileName = pendingSqliteRestore.name;
      const schoolsCount = Number(data.restoredSchoolsCount || 0);
      const requiresRelogin = Boolean(data.requiresRelogin);
      setPendingSqliteRestore(null);

      if (data.status && data.status.engine === 'SQLite') {
        setSqliteStatus(data.status);
      }

      if (onSqliteRestored) {
        await onSqliteRestored({
          restoredSchoolsCount: schoolsCount,
          requiresRelogin,
        });
      }

      if (!requiresRelogin) {
        setDbFeedback({
          type: 'success',
          message: `Database SQLite berhasil dipulihkan dari "${fileName}" (${schoolsCount} sekolah).`,
        });
      }
    } catch (err) {
      setDbFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Gagal memulihkan file database SQLite.',
      });
    } finally {
      setRestoringSqlite(false);
    }
  };

  const handleExportBackup = () => {
    setDbFeedback(null);
    const { json, fileName } = buildDatabaseBackupJson(appState);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    setDbFeedback({
      type: 'success',
      message: `Cadangan database lokal berhasil diunduh (${fileName}).`,
    });
  };

  const handleSelectBackupFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDbFeedback(null);
    setPendingSqliteRestore(null);
    try {
      const text = await file.text();
      const parsed = parseDatabaseBackupJson(text);
      setPendingRestore({
        fileName: file.name,
        state: parsed.state,
        exportedAt: parsed.exportedAt,
      });
    } catch (err) {
      setDbFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Gagal membaca file cadangan.',
      });
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setRestoring(true);
    setDbFeedback(null);
    try {
      await onRestoreDatabase(pendingRestore.state);
      setDbFeedback({
        type: 'success',
        message: `Database berhasil dipulihkan dari "${pendingRestore.fileName}" (${pendingRestore.state.transactions.length} transaksi BKU & ${pendingRestore.state.spjPackages.length} paket SPJ).`,
      });
      setPendingRestore(null);
    } catch (err) {
      setDbFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal memulihkan database lokal.',
      });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-blue-100 bg-white p-6 shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-blue-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-[#0284e8]">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#07265c]">
                {sqliteStatus
                  ? 'Database Lokal SQLite & Aplikasi Terpasang'
                  : 'Database Lokal (Offline) & Aplikasi Terpasang'}
              </h2>
              <p className="text-xs text-[#4a628a]">
                {sqliteStatus
                  ? `Seluruh data tersimpan rapi di server lokal menggunakan SQLite (${sqliteStatus.dbFileName}) dengan mode transaksi aman ${sqliteStatus.journalMode} serta salinan offline IndexedDB di browser.`
                  : 'Seluruh transaksi BKU, RAPBS, dan dokumen SPJ otomatis tersimpan di penyimpanan lokal perangkat (IndexedDB) agar tetap dapat dibuka tanpa koneksi internet.'}
              </p>
            </div>
          </div>
          <PWAInstallButton />
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] p-3.5">
            <p className="text-[11px] text-[#4a628a]">Mesin Penyimpanan</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-[#07265c]">
              {sqliteStatus
                ? `SQLite (${sqliteStatus.journalMode})`
                : dbSaveInfo?.engine || 'IndexedDB'}
            </p>
          </div>
          <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] p-3.5">
            <p className="text-[11px] text-[#4a628a]">Transaksi &amp; SPJ</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-[#07265c]">
              {appState.transactions.length} BKU · {appState.spjPackages.length} SPJ
            </p>
          </div>
          <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] p-3.5">
            <p className="text-[11px] text-[#4a628a]">Pos RAPBS</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-[#07265c]">
              {appState.rapbs.length} Item
            </p>
          </div>
          <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] p-3.5">
            <p className="text-[11px] text-[#4a628a]">Ukuran Database</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-[#07265c]">
              {sqliteStatus
                ? formatByteSize(sqliteStatus.sizeBytes)
                : dbSaveInfo
                  ? formatByteSize(dbSaveInfo.sizeBytes)
                  : '-'}
            </p>
          </div>
        </div>

        {pendingSqliteRestore && (
          <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="space-y-2">
                <p className="font-bold">Konfirmasi Pemulihan Database SQLite</p>
                <p>
                  File <strong>{pendingSqliteRestore.name}</strong> (
                  <strong>{formatByteSize(pendingSqliteRestore.size)}</strong>) akan menggantikan seluruh database aktif{' '}
                  <strong>{sqliteStatus?.dbFileName || 'siap-bosku.sqlite'}</strong> (termasuk semua akun sekolah terdaftar). Salinan pengaman otomatis akan dibuat sebelum pemulihan.
                </p>
                <p className="text-[11px] text-amber-900/90">
                  Jika file cadangan ini berisi akun NPSN yang berbeda dari sesi saat ini, Anda akan diminta login ulang memakai NPSN dan password dari database yang dipulihkan.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmSqliteRestore}
                    disabled={restoringSqlite}
                    className="rounded-full bg-amber-700 px-3.5 py-1.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                  >
                    {restoringSqlite ? 'Memulihkan SQLite...' : 'Ya, Pulihkan Database (.sqlite)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingSqliteRestore(null)}
                    disabled={restoringSqlite}
                    className="rounded-full border border-amber-400 bg-white px-3.5 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
                  >
                    Batal
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {pendingRestore && (
          <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="space-y-2">
                <p className="font-bold">Konfirmasi Pemulihan Database Lokal</p>
                <p>
                  File <strong>{pendingRestore.fileName}</strong> berisi{' '}
                  <strong>{pendingRestore.state.transactions.length} transaksi BKU</strong>,{' '}
                  <strong>{pendingRestore.state.spjPackages.length} paket SPJ</strong>, dan{' '}
                  <strong>{pendingRestore.state.rapbs.length} pos RAPBS</strong> untuk sekolah{' '}
                  <strong>{pendingRestore.state.school.namaSekolah}</strong>. Memulihkan file ini akan menggantikan data aktif saat ini.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    disabled={restoring}
                    className="rounded-full bg-amber-700 px-3.5 py-1.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                  >
                    {restoring ? 'Memulihkan...' : 'Ya, Pulihkan Database'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingRestore(null)}
                    disabled={restoring}
                    className="rounded-full border border-amber-400 bg-white px-3.5 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
                  >
                    Batal
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {dbFeedback && (
          <div
            className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              dbFeedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            {dbFeedback.message}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 pt-4">
          <p className="text-[11px] text-[#4a628a]">
            {sqliteStatus
              ? `Database SQLite aktif di data/${sqliteStatus.dbFileName}${
                  sqliteStatus.registeredSchoolsCount
                    ? ` · ${sqliteStatus.registeredSchoolsCount} sekolah terdaftar`
                    : ''
                } · Tersimpan ${new Date(sqliteStatus.updatedAt).toLocaleString('id-ID')}`
              : dbSaveInfo
                ? `Terakhir tersimpan lokal: ${new Date(dbSaveInfo.savedAt).toLocaleString('id-ID')}`
                : 'Sinkronisasi lokal otomatis aktif setiap ada perubahan.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {sqliteStatus && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadSqliteBackup}
                  disabled={downloadingSqlite || restoringSqlite}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-sky-50 px-4 py-2 text-xs font-semibold text-[#064ab3] hover:bg-sky-100 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingSqlite ? 'Menyiapkan...' : 'Unduh Database (.sqlite)'}
                </button>
                <label
                  htmlFor="restore-sqlite-input"
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0284e8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0369a1] ${
                    restoringSqlite ? 'pointer-events-none opacity-60' : ''
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{restoringSqlite ? 'Memulihkan...' : 'Pulihkan Database (.sqlite)'}</span>
                  <input
                    id="restore-sqlite-input"
                    type="file"
                    accept=".sqlite,.db,.sqlite3,application/octet-stream,application/x-sqlite3"
                    onChange={handleSelectSqliteFile}
                    className="sr-only"
                  />
                </label>
              </>
            )}
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-semibold text-[#0b2a5b] hover:bg-[#f4f8fd]"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh Cadangan (.json)
            </button>
            <label
              htmlFor="restore-db-input"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#062a6f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#083892]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Pulihkan Database (.json)</span>
              <input
                id="restore-db-input"
                type="file"
                accept="application/json,.json"
                onChange={handleSelectBackupFile}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </section>
    </div>
  );
};
