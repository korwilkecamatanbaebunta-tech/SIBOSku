import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  ExternalLink,
  FolderOpen,
  LogOut,
  X,
} from 'lucide-react';
import type { FakturFormat, SpjDocumentPackage } from '../types/bos';
import {
  clearCachedDriveAccessToken,
  getCachedDriveAccessToken,
  getCurrentGoogleUser,
  initGoogleDriveAuth,
  signInWithGoogleDrive,
  signOutGoogleDrive,
} from '../utils/googleDriveAuth';
import {
  buildSpjPdfForDrive,
  DriveAuthExpiredError,
  ensureDriveFolder,
  findExistingFileInFolder,
  uploadBlobToDrive,
  type DriveFileRecord,
} from '../utils/googleDriveExport';
import type { SpjDocType } from '../utils/pdfGenerator';
import { GoogleSignInButton } from './GoogleSignInButton';

export type DriveExportScope = 'active_doc' | 'single_bundle' | 'all_bundles';

interface PendingPreparedItem {
  spj: SpjDocumentPackage;
  kind: SpjDocType;
  fileName: string;
  blob: Blob;
  base64: string;
  existingFile: DriveFileRecord | null;
}

interface GoogleDriveExportModalProps {
  open: boolean;
  onClose: () => void;
  spjList: SpjDocumentPackage[];
  activeSpj?: SpjDocumentPackage | null;
  activeDocTab?: 'kuitansi' | 'bast' | 'nota_pesanan' | 'faktur' | 'kuitansi_faktur';
  activeFakturFormat?: FakturFormat;
  defaultScope?: DriveExportScope;
  onSavePdfArchive?: (
    spjId: string,
    pdfBase64: string,
    fileName: string
  ) => Promise<void>;
}

const DOC_TAB_LABELS: Record<
  'kuitansi' | 'bast' | 'nota_pesanan' | 'faktur' | 'kuitansi_faktur',
  string
> = {
  kuitansi: 'Kuitansi',
  bast: 'Berita Acara (BAST)',
  nota_pesanan: 'Nota Pesanan',
  faktur: 'Faktur / Daftar Penerimaan',
  kuitansi_faktur: 'Kuitansi + Faktur (Gabungan)',
};

export const GoogleDriveExportModal: React.FC<GoogleDriveExportModalProps> = ({
  open,
  onClose,
  spjList,
  activeSpj = null,
  activeDocTab = 'kuitansi',
  activeFakturFormat,
  defaultScope = 'single_bundle',
  onSavePdfArchive,
}) => {
  const defaultTahun =
    activeSpj?.sekolah?.tahunAnggaran ||
    spjList[0]?.sekolah?.tahunAnggaran ||
    '2026';

  const [user, setUser] = useState<User | null>(() => getCurrentGoogleUser());
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    getCachedDriveAccessToken()
  );
  const [needsAuth, setNeedsAuth] = useState<boolean>(
    () => !getCachedDriveAccessToken()
  );
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [exportScope, setExportScope] = useState<DriveExportScope>(
    activeSpj ? defaultScope : 'all_bundles'
  );
  const [folderName, setFolderName] = useState(
    `SIAP-BOSku Arsip SPJ ${defaultTahun}`
  );

  const [working, setWorking] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Explicit confirmation prompt when target files already exist in Drive
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    folder: DriveFileRecord;
    items: PendingPreparedItem[];
    duplicates: PendingPreparedItem[];
  } | null>(null);

  const [completedResult, setCompletedResult] = useState<{
    folder: DriveFileRecord;
    files: DriveFileRecord[];
  } | null>(null);

  useEffect(() => {
    const unsub = initGoogleDriveAuth(
      (signedUser, token) => {
        setUser(signedUser);
        setAccessToken(token);
        setNeedsAuth(false);
      },
      (signedUser) => {
        setUser(signedUser);
        setAccessToken(null);
        setNeedsAuth(true);
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setProgressText(null);
    setPendingOverwrite(null);
    setCompletedResult(null);
    setExportScope(activeSpj ? defaultScope : 'all_bundles');
    setFolderName(`SIAP-BOSku Arsip SPJ ${defaultTahun}`);
    const token = getCachedDriveAccessToken();
    setAccessToken(token);
    setNeedsAuth(!token);
  }, [open, activeSpj, defaultScope, defaultTahun]);

  const activeFakturLabel =
    activeFakturFormat === 'honorarium'
      ? 'Daftar Honorarium'
      : activeFakturFormat === 'sppd'
        ? 'Daftar SPPD'
        : activeFakturFormat === 'jasa_upah'
          ? 'Daftar Jasa / Upah'
          : DOC_TAB_LABELS[activeDocTab];

  const targetSummary = useMemo(() => {
    if (exportScope === 'active_doc' && activeSpj) {
      const label = activeDocTab === 'faktur' ? activeFakturLabel : DOC_TAB_LABELS[activeDocTab];
      return `1 dokumen PDF (${label} · ${activeSpj.noBuktiBku})`;
    }
    if (exportScope === 'single_bundle' && activeSpj) {
      return `1 Paket PDF 4-in-1 (${activeSpj.noBuktiBku} · Nota, Faktur/Daftar, BAST, Kuitansi)`;
    }
    return `${spjList.length} Paket PDF 4-in-1 (seluruh transaksi ber-SPJ)`;
  }, [exportScope, activeSpj, activeDocTab, activeFakturLabel, spjList.length]);

  if (!open) return null;

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setIsLoggingIn(true);
    try {
      const res = await signInWithGoogleDrive();
      setUser(res.user);
      setAccessToken(res.accessToken);
      setNeedsAuth(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal masuk dengan akun Google. Pastikan pop-up browser diizinkan.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await signOutGoogleDrive();
    setUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setCompletedResult(null);
    setPendingOverwrite(null);
  };

  const executeUploads = async (
    token: string,
    folder: DriveFileRecord,
    items: PendingPreparedItem[],
    overwriteExisting: boolean
  ) => {
    const uploaded: DriveFileRecord[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      setProgressText(
        `Mengunggah ${i + 1} dari ${items.length}: ${item.fileName}...`
      );
      const record = await uploadBlobToDrive(token, {
        blob: item.blob,
        fileName: item.fileName,
        mimeType: 'application/pdf',
        folderId: folder.id,
        description: `Dokumen SPJ Dana BOS (${item.spj.noBuktiBku}) - ${item.spj.uraianKegiatan}`,
        overwriteFileId:
          overwriteExisting && item.existingFile ? item.existingFile.id : undefined,
      });
      uploaded.push(record);

      if (item.kind === 'paket_lengkap' && onSavePdfArchive) {
        try {
          await onSavePdfArchive(item.spj.id, item.base64, item.fileName);
        } catch {
          // Non-fatal if local archive timestamp update fails
        }
      }
    }
    setCompletedResult({ folder, files: uploaded });
  };

  const handleStartExport = async () => {
    const token = accessToken || getCachedDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }

    const jobs: Array<{ spj: SpjDocumentPackage; kind: SpjDocType }> =
      exportScope === 'active_doc' && activeSpj
        ? [{ spj: activeSpj, kind: activeDocTab }]
        : exportScope === 'single_bundle' && activeSpj
          ? [{ spj: activeSpj, kind: 'paket_lengkap' }]
          : spjList.map((spj) => ({ spj, kind: 'paket_lengkap' }));

    if (jobs.length === 0) {
      setErrorMsg('Belum ada paket SPJ yang siap diekspor.');
      return;
    }

    setWorking(true);
    setErrorMsg(null);
    setCompletedResult(null);
    setPendingOverwrite(null);

    try {
      setProgressText(`Menyiapkan folder "${folderName.trim() || 'SIAP-BOSku Arsip SPJ'}" di Google Drive...`);
      const folder = await ensureDriveFolder(token, folderName);

      const prepared: PendingPreparedItem[] = [];
      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        setProgressText(
          `Menyusun PDF ${i + 1} dari ${jobs.length} (${job.spj.noBuktiBku})...`
        );
        const formatForJob =
          activeSpj && job.spj.id === activeSpj.id ? activeFakturFormat : undefined;
        const { blob, base64, fileName } = await buildSpjPdfForDrive(
          job.spj,
          job.kind,
          formatForJob
        );
        const existingFile = await findExistingFileInFolder(
          token,
          fileName,
          folder.id
        );
        prepared.push({
          spj: job.spj,
          kind: job.kind,
          fileName,
          blob,
          base64,
          existingFile,
        });
      }

      const duplicates = prepared.filter((p) => p.existingFile !== null);
      if (duplicates.length > 0) {
        setPendingOverwrite({ folder, items: prepared, duplicates });
        setProgressText(null);
        setWorking(false);
        return;
      }

      await executeUploads(token, folder, prepared, false);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearCachedDriveAccessToken();
        setAccessToken(null);
        setNeedsAuth(true);
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat mengekspor ke Google Drive.'
      );
    } finally {
      setProgressText(null);
      setWorking(false);
    }
  };

  const handleConfirmDuplicateDecision = async (overwrite: boolean) => {
    if (!pendingOverwrite) return;
    const token = accessToken || getCachedDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      setPendingOverwrite(null);
      return;
    }

    const { folder, items } = pendingOverwrite;
    setPendingOverwrite(null);
    setWorking(true);
    setErrorMsg(null);
    try {
      await executeUploads(token, folder, items, overwrite);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearCachedDriveAccessToken();
        setAccessToken(null);
        setNeedsAuth(true);
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat mengunggah file ke Google Drive.'
      );
    } finally {
      setProgressText(null);
      setWorking(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="no-print fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#02153b]/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gdrive-export-title"
    >
      <div className="my-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-blue-100 bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-blue-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-[#0284e8]">
              <CloudUpload className="h-5 w-5" />
            </div>
            <div>
              <h3 id="gdrive-export-title" className="text-base font-bold text-[#07265c]">
                Ekspor Dokumen SPJ ke Google Drive
              </h3>
              <p className="text-xs text-[#4a628a]">
                Simpan PDF siap cetak (margin 2,54 cm) langsung ke Google Drive Anda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={working}
            aria-label="Tutup modal ekspor Google Drive"
            className="rounded-lg p-1.5 text-[#4a628a] hover:bg-[#f4f8fd] hover:text-[#07265c] disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {/* Status Akun Google */}
          {needsAuth ? (
            <div className="rounded-2xl border border-blue-100 bg-[#f4f8fd] p-4 text-center">
              <p className="text-xs font-medium text-[#0b2a5b]">
                Hubungkan akun Google Anda untuk mengunggah dan mengelola arsip PDF SPJ di Google Drive.
              </p>
              <div className="mt-3 flex justify-center">
                <GoogleSignInButton
                  onClick={handleGoogleLogin}
                  disabled={isLoggingIn}
                  label={
                    isLoggingIn ? 'Menghubungkan...' : 'Sign in with Google'
                  }
                />
              </div>
              {user?.email && (
                <p className="mt-2 text-[11px] text-[#4a628a]">
                  Terakhir terhubung sebagai {user.email} — klik tombol di atas untuk menyegarkan izin unggah.
                </p>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-900">
                  Terhubung ke Google Drive
                </p>
                <p className="truncate text-xs text-emerald-700">
                  {user?.displayName ? `${user.displayName} · ` : ''}
                  {user?.email || 'Akun Google aktif'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleGoogleLogout}
                disabled={working}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Ganti Akun
              </button>
            </div>
          )}

          {/* Konfirmasi eksplisit apabila file duplikat ditemukan */}
          {pendingOverwrite && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="space-y-2">
                  <p className="font-bold">
                    Konfirmasi Pembaruan File di Google Drive
                  </p>
                  <p>
                    Ditemukan {pendingOverwrite.duplicates.length} file dengan nama
                    yang sama di folder{' '}
                    <strong>{pendingOverwrite.folder.name}</strong>:
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4 font-mono text-[11px]">
                    {pendingOverwrite.duplicates.slice(0, 5).map((d) => (
                      <li key={d.fileName}>{d.fileName}</li>
                    ))}
                    {pendingOverwrite.duplicates.length > 5 && (
                      <li>
                        ...dan {pendingOverwrite.duplicates.length - 5} file
                        lainnya
                      </li>
                    )}
                  </ul>
                  <p>
                    Apakah Anda ingin menimpa file yang sudah ada atau menyimpan
                    sebagai file baru?
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleConfirmDuplicateDecision(true)}
                      className="rounded-full bg-amber-700 px-3.5 py-1.5 font-semibold text-white hover:bg-amber-800"
                    >
                      Timpa File Lama
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmDuplicateDecision(false)}
                      className="rounded-full border border-amber-400 bg-white px-3.5 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Simpan Sebagai File Baru
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingOverwrite(null)}
                      className="rounded-full px-3.5 py-1.5 font-medium text-[#4a628a] hover:bg-amber-100/70"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Pilihan Dokumen & Folder Tujuan */}
          {!completedResult && !pendingOverwrite && (
            <div className="space-y-4">
              {activeSpj && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]">
                    Pilih Jenis Ekspor PDF
                  </label>
                  <div className="space-y-2">
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-blue-100 bg-[#f8fbff] p-3 hover:bg-[#eef4fc]">
                      <input
                        type="radio"
                        name="drive-export-scope"
                        checked={exportScope === 'active_doc'}
                        onChange={() => setExportScope('active_doc')}
                        className="mt-0.5 accent-[#0284e8]"
                      />
                      <div className="text-xs">
                        <p className="font-semibold text-[#07265c]">
                          Hanya Dokumen yang Sedang Dibuka ({activeDocTab === 'faktur' ? activeFakturLabel : DOC_TAB_LABELS[activeDocTab]})
                        </p>
                        <p className="text-[#4a628a]">
                          Bukti {activeSpj.noBuktiBku} · {activeSpj.penerima}
                        </p>
                      </div>
                    </label>

                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-blue-100 bg-[#f8fbff] p-3 hover:bg-[#eef4fc]">
                      <input
                        type="radio"
                        name="drive-export-scope"
                        checked={exportScope === 'single_bundle'}
                        onChange={() => setExportScope('single_bundle')}
                        className="mt-0.5 accent-[#0284e8]"
                      />
                      <div className="text-xs">
                        <p className="font-semibold text-[#07265c]">
                          Paket Lengkap 1 Transaksi (4-in-1 PDF)
                        </p>
                        <p className="text-[#4a628a]">
                          Gabungan Nota Pesanan, Faktur Belanja, BAST &amp; Kuitansi ({activeSpj.noBuktiBku})
                        </p>
                      </div>
                    </label>

                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-blue-100 bg-[#f8fbff] p-3 hover:bg-[#eef4fc]">
                      <input
                        type="radio"
                        name="drive-export-scope"
                        checked={exportScope === 'all_bundles'}
                        onChange={() => setExportScope('all_bundles')}
                        className="mt-0.5 accent-[#0284e8]"
                      />
                      <div className="text-xs">
                        <p className="font-semibold text-[#07265c]">
                          Semua Paket SPJ ({spjList.length} Transaksi)
                        </p>
                        <p className="text-[#4a628a]">
                          Unggah seluruh paket 4-in-1 PDF ke dalam satu folder Google Drive
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="drive-folder-name"
                  className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]"
                >
                  Nama Folder Tujuan di Google Drive
                </label>
                <div className="relative">
                  <FolderOpen className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#4a628a]" />
                  <input
                    id="drive-folder-name"
                    type="text"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    disabled={working}
                    placeholder="SIAP-BOSku Arsip SPJ 2026"
                    className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] py-2 pr-3 pl-9 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                  />
                </div>
                <p className="mt-1 text-[11px] text-[#4a628a]">
                  Target unggah: <span className="font-semibold text-[#0b2a5b]">{targetSummary}</span>
                </p>
              </div>
            </div>
          )}

          {progressText && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-medium text-[#07265c]">
              {progressText}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
              {errorMsg}
            </div>
          )}

          {completedResult && (
            <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#0f8f79]" />
                <div className="text-xs">
                  <p className="font-bold text-emerald-950">
                    {completedResult.files.length} Dokumen Berhasil Diekspor ke Google Drive!
                  </p>
                  <p className="mt-0.5 text-emerald-800">
                    Tersimpan di folder{' '}
                    <strong>{completedResult.folder.name}</strong>.
                  </p>
                </div>
              </div>

              {completedResult.folder.webViewLink && (
                <a
                  href={completedResult.folder.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0f8f79] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a6d5c]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Buka Folder di Google Drive
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}

              <div className="max-h-40 space-y-1.5 overflow-y-auto pt-1">
                {completedResult.files.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs"
                  >
                    <span className="truncate font-mono text-[#07265c]">
                      {f.name}
                    </span>
                    {f.webViewLink && (
                      <a
                        href={f.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#0284e8] hover:text-[#064ab3]"
                      >
                        Lihat
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-blue-100 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={working}
            className="rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-medium text-[#0b2a5b] hover:bg-[#f4f8fd] disabled:opacity-50"
          >
            {completedResult ? 'Tutup' : 'Batal'}
          </button>
          {!needsAuth && !completedResult && !pendingOverwrite && (
            <button
              type="button"
              onClick={handleStartExport}
              disabled={working}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              {working ? 'Mengunggah...' : 'Unggah ke Google Drive'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
