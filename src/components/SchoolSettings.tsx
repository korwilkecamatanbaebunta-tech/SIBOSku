import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BosAppState, SchoolProfile } from '../types/bos';
import { formatTanggalIndonesia } from '../utils/bosLogic';
import { validatePasswordStrength } from '../utils/offlineLicense';
import {
  buildDatabaseBackupJson,
  formatByteSize,
  parseDatabaseBackupJson,
  type LocalDbSaveInfo,
} from '../utils/localDatabase';
import { AdminLicenseModal } from './AdminLicenseModal';
import { PWAInstallButton } from './PWAInstallButton';

interface SchoolSettingsProps {
  school: SchoolProfile;
  appState: BosAppState;
  dbSaveInfo: LocalDbSaveInfo | null;
  serverAvailable?: boolean;
  authToken?: string | null;
  activeLicense?: { code: string; npsn: string; expiresAt: string | null } | null;
  onDeactivateLicense?: () => void;
  onUpdatePassword?: (currentPassword: string, newPassword: string) => Promise<void>;
  onLockApp?: () => void;
  onSaveSchool: (updated: SchoolProfile) => Promise<void>;
  onResetDemo: () => Promise<void>;
  onRestoreDatabase: (restored: BosAppState) => Promise<void>;
}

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

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

export const SchoolSettings: React.FC<SchoolSettingsProps> = ({
  school,
  appState,
  dbSaveInfo,
  serverAvailable = false,
  authToken = null,
  activeLicense = null,
  onDeactivateLicense,
  onUpdatePassword,
  onLockApp,
  onSaveSchool,
  onResetDemo,
  onRestoreDatabase,
}) => {
  const [form, setForm] = useState<SchoolProfile>(school);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);

  const [passwordPanelOpen, setPasswordPanelOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    state: BosAppState;
    exportedAt?: string;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [downloadingSqlite, setDownloadingSqlite] = useState(false);
  const [sqliteStatus, setSqliteStatus] = useState<SqliteStatusView | null>(null);
  const [dbFeedback, setDbFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setForm(school);
  }, [school]);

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

  const handleChange = (field: keyof SchoolProfile, value: string | number) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setSavedNotice(false);
    setSaveError(null);
  };

  const handleLogoUpload = async (
    field: 'logoKiri' | 'logoKanan',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaveError(null);
    try {
      const dataUrl = await readImageAsDataUrl(file);
      handleChange(field, dataUrl);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Gagal membaca file logo sekolah.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSavedNotice(false);
    try {
      await onSaveSchool(form);
      setSavedNotice(true);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan sekolah.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetClick = async () => {
    setSaveError(null);
    setSavedNotice(false);
    try {
      await onResetDemo();
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Gagal mereset data awal.'
      );
    }
  };

  const handleExportBackup = () => {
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

  const newPasswordStrength = validatePasswordStrength(newPassword);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdatePassword) return;
    setPasswordFeedback(null);

    if (!currentPassword) {
      setPasswordFeedback({ type: 'error', message: 'Masukkan password saat ini.' });
      return;
    }

    if (!newPasswordStrength.valid) {
      setPasswordFeedback({
        type: 'error',
        message: newPasswordStrength.message || 'Password baru belum memenuhi syarat keamanan.',
      });
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPasswordFeedback({
        type: 'error',
        message: 'Konfirmasi password baru tidak cocok.',
      });
      return;
    }

    setUpdatingPassword(true);
    try {
      await onUpdatePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordPanelOpen(false);
      setPasswordFeedback({
        type: 'success',
        message: 'Password login aplikasi berhasil diperbarui.',
      });
    } catch (err) {
      setPasswordFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memperbarui password.',
      });
    } finally {
      setUpdatingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="rounded-2xl border border-blue-100 bg-white/95 p-6 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-blue-100 pb-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#07265c] sm:text-lg">
              Identitas Sekolah &amp; Kop Dokumen SPJ
            </h2>
            <p className="mt-0.5 text-xs text-[#4a628a]">
              Data dan logo ini otomatis muncul pada Kop Surat Kuitansi, Berita Acara Serah Terima, dan Nota Pesanan PDF.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetClick}
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-4 py-2 text-xs font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-50 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#0284e8]" />
            Reset Data Awal
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="set-kop" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Kop Dinas / Pemda (Gunakan pemisah <code className="font-mono">·</code> untuk 2 baris)
            </label>
            <input
              id="set-kop"
              type="text"
              value={form.kopDinas}
              onChange={(e) => handleChange('kopDinas', e.target.value)}
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="set-npsn" className="block text-xs font-semibold text-[#055ac8]">
                NPSN
              </label>
              {activeLicense && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0f8f79]">
                  <Lock className="h-3 w-3" />
                  Terkunci lisensi
                </span>
              )}
            </div>
            <input
              id="set-npsn"
              type="text"
              value={activeLicense ? activeLicense.npsn : form.npsn}
              readOnly={Boolean(activeLicense)}
              onChange={(e) => handleChange('npsn', e.target.value)}
              className={`w-full rounded-full border border-blue-200 px-4 py-2 font-mono text-sm focus:outline-none ${
                activeLicense
                  ? 'cursor-not-allowed bg-[#eef4fc] text-[#055ac8] font-semibold'
                  : 'bg-gradient-to-b from-white to-[#f4f8ff] text-[#07265c] focus:border-[#0284e8] focus:bg-white'
              }`}
            />
          </div>

          <div>
            <label htmlFor="set-nama" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Nama Sekolah
            </label>
            <input
              id="set-nama"
              type="text"
              value={form.namaSekolah}
              onChange={(e) => handleChange('namaSekolah', e.target.value)}
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-tahun" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Tahun Anggaran
            </label>
            <input
              id="set-tahun"
              type="text"
              value={form.tahunAnggaran}
              onChange={(e) => handleChange('tahunAnggaran', e.target.value)}
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 font-mono text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-tahap" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Tahap Penyaluran BOS
            </label>
            <select
              id="set-tahap"
              value={form.tahapBos}
              onChange={(e) =>
                handleChange('tahapBos', e.target.value as SchoolProfile['tahapBos'])
              }
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            >
              <option value="Tahap 1 (Jan–Jun)">Tahap 1 (Jan–Jun)</option>
              <option value="Tahap 2 (Jul–Des)">Tahap 2 (Jul–Des)</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="set-alamat" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Alamat Jalan / Desa
            </label>
            <input
              id="set-alamat"
              type="text"
              value={form.alamat}
              onChange={(e) => handleChange('alamat', e.target.value)}
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-kec" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Kecamatan (Kota TTD Kuitansi)
            </label>
            <input
              id="set-kec"
              type="text"
              value={form.kecamatan}
              onChange={(e) => handleChange('kecamatan', e.target.value)}
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="set-kab" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Kabupaten / Kota
            </label>
            <input
              id="set-kab"
              type="text"
              value={form.kabupaten}
              onChange={(e) => handleChange('kabupaten', e.target.value)}
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-prov" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Provinsi
            </label>
            <input
              id="set-prov"
              type="text"
              value={form.provinsi}
              onChange={(e) => handleChange('provinsi', e.target.value)}
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-pos" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
              Kode Pos
            </label>
            <input
              id="set-pos"
              type="text"
              value={form.kodePos}
              onChange={(e) => handleChange('kodePos', e.target.value)}
              placeholder="Contoh: 92965"
              className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 font-mono text-sm text-[#07265c] shadow-[inset_0_1px_2px_rgba(12,42,92,0.03)] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Kop Surat Dual Logo Uploaders */}
        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-blue-100 pt-5 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-blue-100 bg-gradient-to-b from-white to-[#f4f8ff] p-4 shadow-2xs">
            <div className="flex items-center gap-3">
              {form.logoKiri ? (
                <img
                  src={form.logoKiri}
                  alt="Logo Pemda Kiri"
                  className="h-12 w-12 rounded-xl object-contain bg-white p-1 border border-blue-100 shadow-2xs"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-sky-300 bg-white text-[#0284e8]">
                  <ImagePlus className="h-5 w-5" />
                </div>
              )}
              <div>
                <p className="text-xs font-bold text-[#07265c]">Logo Daerah / Pemda (Kiri Kop)</p>
                <p className="text-[11px] text-[#055ac8]/80">Format PNG / JPG transparan</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label
                htmlFor="logo-kiri-input"
                className="cursor-pointer rounded-full border border-sky-200 bg-white px-4 py-1.5 text-xs font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-50 whitespace-nowrap"
              >
                Pilih Logo
                <input
                  id="logo-kiri-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleLogoUpload('logoKiri', e)}
                  className="sr-only"
                />
              </label>
              {form.logoKiri && (
                <button
                  type="button"
                  onClick={() => handleChange('logoKiri', '')}
                  aria-label="Hapus logo kiri"
                  className="rounded-xl border border-sky-200 bg-white p-2 text-[#0284e8] hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-blue-100 bg-gradient-to-b from-white to-[#f4f8ff] p-4 shadow-2xs">
            <div className="flex items-center gap-3">
              {form.logoKanan ? (
                <img
                  src={form.logoKanan}
                  alt="Logo Sekolah Kanan"
                  className="h-12 w-12 rounded-xl object-contain bg-white p-1 border border-blue-100 shadow-2xs"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-sky-300 bg-white text-[#0284e8]">
                  <ImagePlus className="h-5 w-5" />
                </div>
              )}
              <div>
                <p className="text-xs font-bold text-[#07265c]">Logo Sekolah (Kanan Kop)</p>
                <p className="text-[11px] text-[#055ac8]/80">Format PNG / JPG transparan</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label
                htmlFor="logo-kanan-input"
                className="cursor-pointer rounded-full border border-sky-200 bg-white px-4 py-1.5 text-xs font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-50 whitespace-nowrap"
              >
                Pilih Logo
                <input
                  id="logo-kanan-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleLogoUpload('logoKanan', e)}
                  className="sr-only"
                />
              </label>
              {form.logoKanan && (
                <button
                  type="button"
                  onClick={() => handleChange('logoKanan', '')}
                  aria-label="Hapus logo kanan"
                  className="rounded-xl border border-sky-200 bg-white p-2 text-[#0284e8] hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-blue-100 bg-white/95 p-6 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <h2 className="border-b border-blue-100 pb-4 font-display text-base font-bold text-[#07265c]">
          Pejabat Penandatangan Dokumen BOS
        </h2>
        <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-3">
          <div className="space-y-3">
            <p className="text-xs font-bold text-[#07265c]">Kepala Sekolah</p>
            <div>
              <label htmlFor="set-ks" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                id="set-ks"
                type="text"
                value={form.namaKepalaSekolah}
                onChange={(e) => handleChange('namaKepalaSekolah', e.target.value)}
                className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-nip-ks" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
                NIP
              </label>
              <input
                id="set-nip-ks"
                type="text"
                value={form.nipKepalaSekolah}
                onChange={(e) => handleChange('nipKepalaSekolah', e.target.value)}
                className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-bold text-[#07265c]">Bendahara Dana BOS</p>
            <div>
              <label htmlFor="set-bnd" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                id="set-bnd"
                type="text"
                value={form.namaBendahara}
                onChange={(e) => handleChange('namaBendahara', e.target.value)}
                className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-nip-bnd" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
                NIP
              </label>
              <input
                id="set-nip-bnd"
                type="text"
                value={form.nipBendahara}
                onChange={(e) => handleChange('nipBendahara', e.target.value)}
                className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-bold text-[#07265c]">Pengurus Barang (BAST)</p>
            <div>
              <label htmlFor="set-pb" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                id="set-pb"
                type="text"
                value={form.namaPengurusBarang}
                onChange={(e) => handleChange('namaPengurusBarang', e.target.value)}
                className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-nip-pb" className="mb-1.5 block text-xs font-semibold text-[#055ac8]">
                NIP
              </label>
              <input
                id="set-nip-pb"
                type="text"
                value={form.nipPengurusBarang}
                onChange={(e) => handleChange('nipPengurusBarang', e.target.value)}
                className="w-full rounded-full border border-blue-200 bg-gradient-to-b from-white to-[#f4f8ff] px-4 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 pt-4">
          {saveError ? (
            <span className="text-xs font-medium text-red-700">{saveError}</span>
          ) : savedNotice ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0a6d5c]">
              <CheckCircle2 className="h-4 w-4" />
              Pengaturan sekolah, logo kop, dan penandatangan berhasil disimpan.
            </span>
          ) : (
            <span className="text-xs text-[#4a628a]">
              Perubahan langsung memperbarui seluruh draf dokumen SPJ.
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan Sekolah'}
          </button>
        </div>
      </div>
    </form>

    {/* Database Lokal (IndexedDB) & Instalasi PWA */}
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
            <button
              type="button"
              onClick={handleDownloadSqliteBackup}
              disabled={downloadingSqlite}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-sky-50 px-4 py-2 text-xs font-semibold text-[#064ab3] hover:bg-sky-100 disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadingSqlite ? 'Menyiapkan...' : 'Unduh Database (.sqlite)'}
            </button>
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

    {/* Lisensi Offline & Penguncian NPSN */}
    <section className="rounded-2xl border border-blue-100 bg-white p-6 shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-blue-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-[#0284e8]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#07265c]">
              Lisensi Offline &amp; Penguncian NPSN Sekolah
            </h2>
            <p className="text-xs text-[#4a628a]">
              Aplikasi diverifikasi secara offline dan dikunci ke satu NPSN sekolah agar tidak dapat dipakai untuk impor data sekolah lain.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAdminModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-semibold text-[#0b2a5b] hover:bg-[#f4f8fd]"
        >
          <KeyRound className="h-3.5 w-3.5 text-[#0284e8]" />
          Panel Pembuat Kode (Pemilik)
        </button>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] p-3.5">
          <p className="text-[11px] text-[#4a628a]">Status Aktivasi</p>
          <p className="mt-0.5 text-sm font-bold text-[#0f8f79]">
            {activeLicense ? 'Aktif Offline (Terkunci)' : 'Belum Teraktivasi'}
          </p>
        </div>
        <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] p-3.5">
          <p className="text-[11px] text-[#4a628a]">NPSN Terdaftar</p>
          <p className="mt-0.5 font-mono text-sm font-bold text-[#07265c]">
            {activeLicense?.npsn || form.npsn || '-'}
          </p>
        </div>
        <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] p-3.5">
          <p className="text-[11px] text-[#4a628a]">Masa Berlaku</p>
          <p className="mt-0.5 text-sm font-bold text-[#07265c]">
            {activeLicense?.expiresAt
              ? `s.d. ${formatTanggalIndonesia(activeLicense.expiresAt)}`
              : 'Permanen'}
          </p>
        </div>
      </div>

      {activeLicense && (onLockApp || onUpdatePassword) && (
        <div className="mt-4 space-y-4 border-t border-blue-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-[#07265c]">Keamanan Akses Login (NPSN &amp; Password)</p>
              <p className="text-xs text-[#4a628a]">
                Setiap kali aplikasi dibuka kembali, pengguna wajib memasukkan NPSN sekolah terdaftar dan password.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onUpdatePassword && (
                <button
                  type="button"
                  onClick={() => {
                    setPasswordPanelOpen((prev) => !prev);
                    setPasswordFeedback(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-4 py-2 text-xs font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-50"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#0284e8]" />
                  {passwordPanelOpen ? 'Tutup Form Password' : 'Ubah Password Login'}
                </button>
              )}
              {onLockApp && (
                <button
                  type="button"
                  onClick={onLockApp}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#062a6f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#083892]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Kunci / Ganti Sekolah
                </button>
              )}
            </div>
          </div>

          {passwordFeedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                passwordFeedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {passwordFeedback.message}
            </div>
          )}

          {passwordPanelOpen && onUpdatePassword && (
            <form
              onSubmit={handlePasswordSubmit}
              className="space-y-4 rounded-2xl border border-blue-100 bg-[#f4f8fd] p-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="pw-current" className="mb-1 block text-xs font-semibold text-[#055ac8]">
                    Password Saat Ini
                  </label>
                  <div className="relative">
                    <input
                      id="pw-current"
                      type={showCurrentPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        setPasswordFeedback(null);
                      }}
                      placeholder="Masukkan password lama"
                      className="w-full rounded-full border border-blue-200 bg-white py-2 pr-10 pl-4 text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((prev) => !prev)}
                      aria-label={showCurrentPassword ? 'Sembunyikan password saat ini' : 'Lihat password saat ini'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-[#4a628a] hover:text-[#07265c]"
                    >
                      {showCurrentPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="pw-new" className="mb-1 block text-xs font-semibold text-[#055ac8]">
                    Password Baru
                  </label>
                  <div className="relative">
                    <input
                      id="pw-new"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setPasswordFeedback(null);
                      }}
                      placeholder="Contoh: BosSekolah@2026"
                      className="w-full rounded-full border border-blue-200 bg-white py-2 pr-10 pl-4 text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Sembunyikan password baru' : 'Lihat password baru'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-[#4a628a] hover:text-[#07265c]"
                    >
                      {showNewPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="pw-confirm" className="mb-1 block text-xs font-semibold text-[#055ac8]">
                    Konfirmasi Password Baru
                  </label>
                  <input
                    id="pw-confirm"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => {
                      setConfirmNewPassword(e.target.value);
                      setPasswordFeedback(null);
                    }}
                    placeholder="Ketik ulang password baru"
                    className="w-full rounded-full border border-blue-200 bg-white px-4 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                  />
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-[#4a628a]">
                Catatan: Password minimal 8 karakter, terdiri dari karakter unik (seperti @, #, !, $), huruf kapital, huruf kecil, dan angka.
              </p>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPasswordPanelOpen(false);
                    setCurrentPassword('');
                    setNewPassword('');
                    setConfirmNewPassword('');
                  }}
                  className="rounded-full border border-blue-200 bg-white px-4 py-1.5 text-xs font-medium text-[#0b2a5b] hover:bg-sky-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updatingPassword}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-4 py-1.5 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {updatingPassword ? 'Menyimpan...' : 'Simpan Password Baru'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {activeLicense && onDeactivateLicense && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 pt-4">
          <p className="text-xs text-[#4a628a]">
            Untuk mengganti NPSN atau memindahkan lisensi, lepas aktivasi pada perangkat ini terlebih dahulu.
          </p>
          {!confirmDeactivate ? (
            <button
              type="button"
              onClick={() => setConfirmDeactivate(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Lock className="h-3.5 w-3.5" />
              Lepas / Ganti Lisensi
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-red-700">
                Yakin lepas kunci lisensi NPSN {activeLicense.npsn}?
              </span>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeactivate(false);
                  onDeactivateLicense();
                }}
                className="rounded-full bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
              >
                Ya, Lepas Lisensi
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeactivate(false)}
                className="rounded-full border border-blue-200 bg-white px-3.5 py-1.5 text-xs font-medium text-[#0b2a5b] hover:bg-[#f4f8fd]"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      )}
    </section>

    <AdminLicenseModal
      open={adminModalOpen}
      defaultNpsn={activeLicense?.npsn || form.npsn}
      onClose={() => setAdminModalOpen(false)}
    />
    </div>
  );
};
