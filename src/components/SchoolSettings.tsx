import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  ImagePlus,
  KeyRound,
  Lock,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BosAppState, SchoolProfile } from '../types/bos';
import { formatTanggalIndonesia } from '../utils/bosLogic';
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
  activeLicense?: { code: string; npsn: string; expiresAt: string | null } | null;
  onDeactivateLicense?: () => void;
  onSaveSchool: (updated: SchoolProfile) => Promise<void>;
  onResetDemo: () => Promise<void>;
  onRestoreDatabase: (restored: BosAppState) => Promise<void>;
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
  activeLicense = null,
  onDeactivateLicense,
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

  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    state: BosAppState;
    exportedAt?: string;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [dbFeedback, setDbFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    setForm(school);
  }, [school]);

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

  return (
    <div className="space-y-6">
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Identitas Sekolah &amp; Kop Dokumen SPJ
            </h2>
            <p className="text-xs text-slate-500">
              Data dan logo ini otomatis muncul pada Kop Surat Kuitansi, Berita Acara Serah Terima, dan Nota Pesanan PDF.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetClick}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Data Awal
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="set-kop" className="mb-1 block text-xs font-medium text-slate-700">
              Kop Dinas / Pemda (Gunakan pemisah <code className="font-mono">·</code> untuk 2 baris)
            </label>
            <input
              id="set-kop"
              type="text"
              value={form.kopDinas}
              onChange={(e) => handleChange('kopDinas', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="set-npsn" className="block text-xs font-medium text-slate-700">
                NPSN
              </label>
              {activeLicense && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700">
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
              className={`w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:outline-none ${
                activeLicense
                  ? 'cursor-not-allowed bg-slate-100 text-slate-600'
                  : 'text-slate-900 focus:border-teal-600'
              }`}
            />
          </div>

          <div>
            <label htmlFor="set-nama" className="mb-1 block text-xs font-medium text-slate-700">
              Nama Sekolah
            </label>
            <input
              id="set-nama"
              type="text"
              value={form.namaSekolah}
              onChange={(e) => handleChange('namaSekolah', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-tahun" className="mb-1 block text-xs font-medium text-slate-700">
              Tahun Anggaran
            </label>
            <input
              id="set-tahun"
              type="text"
              value={form.tahunAnggaran}
              onChange={(e) => handleChange('tahunAnggaran', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-tahap" className="mb-1 block text-xs font-medium text-slate-700">
              Tahap Penyaluran BOS
            </label>
            <select
              id="set-tahap"
              value={form.tahapBos}
              onChange={(e) =>
                handleChange('tahapBos', e.target.value as SchoolProfile['tahapBos'])
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            >
              <option value="Tahap 1 (Jan–Jun)">Tahap 1 (Jan–Jun)</option>
              <option value="Tahap 2 (Jul–Des)">Tahap 2 (Jul–Des)</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="set-alamat" className="mb-1 block text-xs font-medium text-slate-700">
              Alamat Jalan / Desa
            </label>
            <input
              id="set-alamat"
              type="text"
              value={form.alamat}
              onChange={(e) => handleChange('alamat', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-kec" className="mb-1 block text-xs font-medium text-slate-700">
              Kecamatan (Kota TTD Kuitansi)
            </label>
            <input
              id="set-kec"
              type="text"
              value={form.kecamatan}
              onChange={(e) => handleChange('kecamatan', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="set-kab" className="mb-1 block text-xs font-medium text-slate-700">
              Kabupaten / Kota
            </label>
            <input
              id="set-kab"
              type="text"
              value={form.kabupaten}
              onChange={(e) => handleChange('kabupaten', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-prov" className="mb-1 block text-xs font-medium text-slate-700">
              Provinsi
            </label>
            <input
              id="set-prov"
              type="text"
              value={form.provinsi}
              onChange={(e) => handleChange('provinsi', e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="set-pos" className="mb-1 block text-xs font-medium text-slate-700">
              Kode Pos
            </label>
            <input
              id="set-pos"
              type="text"
              value={form.kodePos}
              onChange={(e) => handleChange('kodePos', e.target.value)}
              placeholder="Contoh: 92965"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Kop Surat Dual Logo Uploaders */}
        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center gap-3">
              {form.logoKiri ? (
                <img
                  src={form.logoKiri}
                  alt="Logo Pemda Kiri"
                  className="h-12 w-12 rounded object-contain bg-white p-1 border border-slate-200"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded border border-dashed border-slate-300 bg-white text-slate-400">
                  <ImagePlus className="h-5 w-5" />
                </div>
              )}
              <div>
                <p className="text-xs font-semibold text-slate-900">Logo Daerah / Pemda (Kiri Kop)</p>
                <p className="text-[11px] text-slate-500">Format PNG / JPG transparan</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label
                htmlFor="logo-kiri-input"
                className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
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
                  className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center gap-3">
              {form.logoKanan ? (
                <img
                  src={form.logoKanan}
                  alt="Logo Sekolah Kanan"
                  className="h-12 w-12 rounded object-contain bg-white p-1 border border-slate-200"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded border border-dashed border-slate-300 bg-white text-slate-400">
                  <ImagePlus className="h-5 w-5" />
                </div>
              )}
              <div>
                <p className="text-xs font-semibold text-slate-900">Logo Sekolah (Kanan Kop)</p>
                <p className="text-[11px] text-slate-500">Format PNG / JPG transparan</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label
                htmlFor="logo-kanan-input"
                className="cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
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
                  className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="border-b border-slate-200 pb-4 text-base font-semibold text-slate-900">
          Pejabat Penandatangan Dokumen BOS
        </h2>
        <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-3">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-800">Kepala Sekolah</p>
            <div>
              <label htmlFor="set-ks" className="mb-1 block text-xs text-slate-600">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                id="set-ks"
                type="text"
                value={form.namaKepalaSekolah}
                onChange={(e) => handleChange('namaKepalaSekolah', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-nip-ks" className="mb-1 block text-xs text-slate-600">
                NIP
              </label>
              <input
                id="set-nip-ks"
                type="text"
                value={form.nipKepalaSekolah}
                onChange={(e) => handleChange('nipKepalaSekolah', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-800">Bendahara Dana BOS</p>
            <div>
              <label htmlFor="set-bnd" className="mb-1 block text-xs text-slate-600">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                id="set-bnd"
                type="text"
                value={form.namaBendahara}
                onChange={(e) => handleChange('namaBendahara', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-nip-bnd" className="mb-1 block text-xs text-slate-600">
                NIP
              </label>
              <input
                id="set-nip-bnd"
                type="text"
                value={form.nipBendahara}
                onChange={(e) => handleChange('nipBendahara', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-800">Pengurus Barang (BAST)</p>
            <div>
              <label htmlFor="set-pb" className="mb-1 block text-xs text-slate-600">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                id="set-pb"
                type="text"
                value={form.namaPengurusBarang}
                onChange={(e) => handleChange('namaPengurusBarang', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-nip-pb" className="mb-1 block text-xs text-slate-600">
                NIP
              </label>
              <input
                id="set-nip-pb"
                type="text"
                value={form.nipPengurusBarang}
                onChange={(e) => handleChange('nipPengurusBarang', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          {saveError ? (
            <span className="text-xs font-medium text-red-700">{saveError}</span>
          ) : savedNotice ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Pengaturan sekolah, logo kop, dan penandatangan berhasil disimpan.
            </span>
          ) : (
            <span className="text-xs text-slate-500">
              Perubahan langsung memperbarui seluruh draf dokumen SPJ.
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan Sekolah'}
          </button>
        </div>
      </div>
    </form>

    {/* Database Lokal (IndexedDB) & Instalasi PWA */}
    <section className="rounded-xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Database Lokal (Offline) &amp; Aplikasi Terpasang
            </h2>
            <p className="text-xs text-slate-500">
              Seluruh transaksi BKU, RAPBS, dan dokumen SPJ otomatis tersimpan di penyimpanan lokal perangkat (IndexedDB) agar tetap dapat dibuka tanpa koneksi internet.
            </p>
          </div>
        </div>
        <PWAInstallButton />
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-[11px] text-slate-500">Mesin Penyimpanan</p>
          <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
            {dbSaveInfo?.engine || 'IndexedDB'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-[11px] text-slate-500">Transaksi &amp; SPJ</p>
          <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
            {appState.transactions.length} BKU · {appState.spjPackages.length} SPJ
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-[11px] text-slate-500">Pos RAPBS</p>
          <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
            {appState.rapbs.length} Item
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-[11px] text-slate-500">Ukuran Data Lokal</p>
          <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
            {dbSaveInfo ? formatByteSize(dbSaveInfo.sizeBytes) : '-'}
          </p>
        </div>
      </div>

      {pendingRestore && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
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
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {restoring ? 'Memulihkan...' : 'Ya, Pulihkan Database'}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingRestore(null)}
                  disabled={restoring}
                  className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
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
          className={`mt-4 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
            dbFeedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {dbFeedback.message}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
        <p className="text-[11px] text-slate-500">
          {dbSaveInfo
            ? `Terakhir tersimpan lokal: ${new Date(dbSaveInfo.savedAt).toLocaleString('id-ID')}`
            : 'Sinkronisasi lokal otomatis aktif setiap ada perubahan.'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Unduh Cadangan (.json)
          </button>
          <label
            htmlFor="restore-db-input"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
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
    <section className="rounded-xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Lisensi Offline &amp; Penguncian NPSN Sekolah
            </h2>
            <p className="text-xs text-slate-500">
              Aplikasi diverifikasi secara offline dan dikunci ke satu NPSN sekolah agar tidak dapat dipakai untuk impor data sekolah lain.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAdminModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <KeyRound className="h-3.5 w-3.5 text-teal-700" />
          Panel Pembuat Kode (Pemilik)
        </button>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-[11px] text-slate-500">Status Aktivasi</p>
          <p className="mt-0.5 text-sm font-bold text-emerald-700">
            {activeLicense ? 'Aktif Offline (Terkunci)' : 'Belum Teraktivasi'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-[11px] text-slate-500">NPSN Terdaftar</p>
          <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
            {activeLicense?.npsn || form.npsn || '-'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-[11px] text-slate-500">Masa Berlaku</p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {activeLicense?.expiresAt
              ? `s.d. ${formatTanggalIndonesia(activeLicense.expiresAt)}`
              : 'Permanen'}
          </p>
        </div>
      </div>

      {activeLicense && onDeactivateLicense && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <p className="text-xs text-slate-500">
            Untuk mengganti NPSN atau memindahkan lisensi, lepas aktivasi pada perangkat ini terlebih dahulu.
          </p>
          {!confirmDeactivate ? (
            <button
              type="button"
              onClick={() => setConfirmDeactivate(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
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
                className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
              >
                Ya, Lepas Lisensi
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeactivate(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
