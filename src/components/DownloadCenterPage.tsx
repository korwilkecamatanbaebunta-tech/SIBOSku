import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  HardDriveDownload,
  ReceiptText,
  Search,
  X,
} from 'lucide-react';
import type {
  BkuTransaction,
  BosAppState,
  SchoolProfile,
  SpjDocumentPackage,
} from '../types/bos';
import {
  MONTH_FILTER_OPTIONS,
  computeTaxRecapSummary,
  countTransactionsByMonth,
  filterTransactionsByMonth,
  formatRupiah,
  formatTanggalIndonesia,
  getMonthLabel,
  getTransactionMonthKey,
  resolveFakturFormat,
  sortBkuTransactions,
  type MonthFilterKey,
} from '../utils/bosLogic';
import { buildDatabaseBackupJson } from '../utils/localDatabase';
import {
  buildBkuLedgerPdf,
  buildSpjPdf,
  buildTaxRecapPdf,
  type SpjDocType,
} from '../utils/pdfGenerator';
import {
  GoogleDriveExportModal,
  type DriveExportScope,
} from './GoogleDriveExportModal';

interface DownloadCenterPageProps {
  school: SchoolProfile;
  appState: BosAppState;
  transactions: BkuTransaction[];
  spjPackages: SpjDocumentPackage[];
  serverAvailable?: boolean;
  authToken?: string | null;
  onSavePdfArchive: (
    spjId: string,
    pdfBase64: string,
    fileName: string
  ) => Promise<void>;
  onOpenSpjDocument: (spjId: string) => void;
}

const SPJ_DOC_LABELS: Array<{ id: SpjDocType; label: string }> = [
  { id: 'kuitansi', label: 'Kuitansi' },
  { id: 'bast', label: 'BAST' },
  { id: 'nota_pesanan', label: 'Nota Pesanan' },
  { id: 'faktur', label: 'Faktur' },
];

export const DownloadCenterPage: React.FC<DownloadCenterPageProps> = ({
  school,
  appState,
  transactions,
  spjPackages,
  serverAvailable = false,
  authToken = null,
  onSavePdfArchive,
  onOpenSpjDocument,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<MonthFilterKey>('all');
  const [onlyWithTax, setOnlyWithTax] = useState(true);
  const [spjSearch, setSpjSearch] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveTargetSpjList, setDriveTargetSpjList] = useState<SpjDocumentPackage[]>(spjPackages);
  const [driveScope, setDriveScope] = useState<DriveExportScope>('all_bundles');

  const monthCounts = useMemo(
    () => countTransactionsByMonth(transactions),
    [transactions]
  );

  const activeMonthsWithData = useMemo(
    () => MONTH_FILTER_OPTIONS.filter((m) => (monthCounts[m.key] || 0) > 0),
    [monthCounts]
  );

  const scopedTransactions = useMemo(
    () => sortBkuTransactions(filterTransactionsByMonth(transactions, selectedMonth)),
    [transactions, selectedMonth]
  );

  const taxSummary = useMemo(
    () => computeTaxRecapSummary(scopedTransactions),
    [scopedTransactions]
  );

  const txById = useMemo(() => {
    const map = new Map<string, BkuTransaction>();
    for (const tx of transactions) map.set(tx.id, tx);
    return map;
  }, [transactions]);

  const filteredSpjPackages = useMemo(() => {
    const q = spjSearch.trim().toLowerCase();
    return spjPackages.filter((spj) => {
      if (selectedMonth !== 'all') {
        const linkedTx = txById.get(spj.transactionId);
        const mKey = linkedTx
          ? getTransactionMonthKey(linkedTx.tanggal)
          : getTransactionMonthKey(spj.tanggalKuitansi);
        if (mKey !== selectedMonth) return false;
      }
      if (!q) return true;
      return (
        spj.nomorKuitansi.toLowerCase().includes(q) ||
        spj.noBuktiBku.toLowerCase().includes(q) ||
        spj.uraianKegiatan.toLowerCase().includes(q) ||
        spj.penerima.toLowerCase().includes(q)
      );
    });
  }, [spjPackages, selectedMonth, spjSearch, txById]);

  const clearFeedback = () => {
    setSuccessMessage(null);
    setErrorMessage(null);
  };

  const handleDownloadBku = async (scope: 'all' | 'month', monthKey?: MonthFilterKey) => {
    const key = scope === 'all' ? 'bku-all' : `bku-${monthKey}`;
    setBusyKey(key);
    clearFeedback();
    try {
      const result = await buildBkuLedgerPdf(transactions, spjPackages, school, {
        scope,
        monthKey: scope === 'month' ? monthKey : undefined,
      });
      result.doc.save(result.fileName);
      setSuccessMessage(`Laporan BKU berhasil diunduh: ${result.fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat file PDF Buku Kas Umum.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadTax = async (scope: 'all' | 'month', monthKey?: MonthFilterKey) => {
    const key = scope === 'all' ? 'tax-all' : `tax-${monthKey}`;
    setBusyKey(key);
    clearFeedback();
    try {
      const result = await buildTaxRecapPdf(transactions, school, {
        scope,
        monthKey: scope === 'month' ? monthKey : undefined,
        onlyWithTax,
      });
      result.doc.save(result.fileName);
      setSuccessMessage(`Laporan Rekap Pajak berhasil diunduh: ${result.fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat file PDF Rekapitulasi Pajak.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadSpjPdf = async (spj: SpjDocumentPackage, kind: SpjDocType) => {
    const key = `spj-${spj.id}-${kind}`;
    setBusyKey(key);
    clearFeedback();
    try {
      const linkedTx = txById.get(spj.transactionId);
      const { doc, base64, fileName } = await buildSpjPdf(spj, kind, {
        fakturFormat: resolveFakturFormat(linkedTx || spj),
      });
      doc.save(fileName);
      if (kind === 'paket_lengkap') {
        await onSavePdfArchive(spj.id, base64, fileName);
      }
      setSuccessMessage(`Dokumen SPJ berhasil diunduh: ${fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat file PDF dokumen SPJ.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportJsonBackup = () => {
    clearFeedback();
    try {
      const { json, fileName } = buildDatabaseBackupJson(appState);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      setSuccessMessage(`Cadangan database JSON berhasil diunduh: ${fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengunduh cadangan database JSON.'
      );
    }
  };

  const handleExportSqliteBackup = async () => {
    setBusyKey('db-sqlite');
    clearFeedback();
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch('/api/database/download', { headers });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(errText || 'Gagal mengunduh file database SQLite.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateTag = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `SIAP-BOSku-${dateTag}.sqlite`;
      a.click();
      URL.revokeObjectURL(url);
      setSuccessMessage('Snapshot database lokal SQLite berhasil diunduh.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal mengunduh file database SQLite.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const openDriveAll = () => {
    setDriveTargetSpjList(filteredSpjPackages.length > 0 ? filteredSpjPackages : spjPackages);
    setDriveScope('all_bundles');
    setDriveModalOpen(true);
  };

  const openDriveSingle = (spj: SpjDocumentPackage) => {
    setDriveTargetSpjList([spj]);
    setDriveScope('single_bundle');
    setDriveModalOpen(true);
  };

  return (
    <div className="space-y-5">
      {/* Header & Ringkasan Pusat Unduhan */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-100 bg-white/95 p-5 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0284e8] to-[#0550a8] text-white shadow-sm">
            <HardDriveDownload className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#07265c]">
              Pusat Unduhan Laporan &amp; Dokumen SPJ
            </h2>
            <p className="mt-0.5 text-xs text-[#4a628a]">
              {school.namaSekolah} · NPSN {school.npsn} · TA {school.tahunAnggaran} — Seluruh unduhan BKU, rekapitulasi pajak, paket SPJ, dan cadangan database tersedia di satu tempat.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openDriveAll}
          disabled={spjPackages.length === 0}
          className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0552b5] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(2,132,232,0.3)] hover:brightness-105 whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CloudUpload className="h-4 w-4" />
          Ekspor Semua SPJ ke Google Drive ({spjPackages.length})
        </button>
      </div>

      {/* Feedback Banners */}
      {successMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {successMessage}
          </span>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            aria-label="Tutup pemberitahuan"
            className="rounded p-0.5 text-emerald-700 hover:bg-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Tutup pesan kesalahan"
            className="rounded p-0.5 text-red-600 hover:bg-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter Periode Bulan */}
      <div className="rounded-2xl border border-blue-100 bg-white p-4 shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#07265c]">
            <Calendar className="h-3.5 w-3.5 text-[#0284e8]" />
            Filter Periode Unduhan
          </span>
          <span className="text-[11px] font-medium text-[#4a628a]">
            {selectedMonth === 'all'
              ? `Menampilkan seluruh ${transactions.length} transaksi & ${spjPackages.length} paket SPJ`
              : `Periode ${getMonthLabel(selectedMonth)}: ${scopedTransactions.length} transaksi`}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedMonth('all')}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-all ${
              selectedMonth === 'all'
                ? 'bg-gradient-to-r from-[#0ea5e9] to-[#0552b5] text-white shadow-xs'
                : 'border border-blue-200 bg-[#f4f8fd] text-[#07265c] hover:bg-sky-100'
            }`}
          >
            <span>Semua</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                selectedMonth === 'all'
                  ? 'bg-white/25 text-white'
                  : 'bg-white text-[#4a628a]'
              }`}
            >
              {transactions.length}
            </span>
          </button>
          {MONTH_FILTER_OPTIONS.map((m) => {
            const count = monthCounts[m.key] || 0;
            const active = selectedMonth === m.key;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => setSelectedMonth(m.key)}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-all ${
                  active
                    ? 'bg-gradient-to-r from-[#0ea5e9] to-[#0552b5] text-white shadow-xs'
                    : count > 0
                      ? 'border border-blue-200 bg-[#f4f8fd] text-[#07265c] hover:bg-sky-100'
                      : 'border border-slate-100 bg-slate-50 text-slate-400 hover:bg-slate-100'
                }`}
              >
                <span>{m.label}</span>
                {count > 0 && (
                  <span
                    className={`font-mono text-[10px] ${
                      active ? 'text-blue-100' : 'text-[#4a628a]'
                    }`}
                  >
                    ({count})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Grid Utama: BKU & Rekap Pajak */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Card 1: Buku Kas Umum (BKU) */}
        <section className="flex flex-col rounded-2xl border border-blue-100 bg-white p-5 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#055ac8]">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#07265c]">
                  Laporan Buku Kas Umum (BKU)
                </h3>
                <p className="mt-0.5 text-xs text-[#4a628a]">
                  Daftar transaksi BKU beserta status kelengkapan paket SPJ dalam format PDF siap cetak.
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[#eef4fc] px-2.5 py-1 font-mono text-[11px] font-bold text-[#055ac8] tabular-nums">
              {transactions.length} trx
            </span>
          </div>

          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              disabled={busyKey !== null || transactions.length === 0}
              onClick={() => handleDownloadBku('all')}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-blue-200 bg-[#f4f8fd] px-4 py-3 text-left text-xs font-semibold text-[#07265c] transition-colors hover:border-sky-400 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-2">
                <Download className="h-4 w-4 text-[#0284e8]" />
                {busyKey === 'bku-all'
                  ? 'Menyusun PDF BKU...'
                  : 'Unduh Semua Transaksi BKU (PDF)'}
              </span>
              <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#4a628a]">
                {transactions.length} trx
              </span>
            </button>

            {selectedMonth !== 'all' && (
              <button
                type="button"
                disabled={busyKey !== null || scopedTransactions.length === 0}
                onClick={() => handleDownloadBku('month', selectedMonth)}
                className="flex w-full items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0552b5] px-4 py-3 text-left text-xs font-semibold text-white shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  {busyKey === `bku-${selectedMonth}`
                    ? 'Menyusun PDF BKU...'
                    : `Unduh BKU Bulan ${getMonthLabel(selectedMonth)} (PDF)`}
                </span>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                  {scopedTransactions.length} trx
                </span>
              </button>
            )}
          </div>

          {activeMonthsWithData.length > 0 && (
            <div className="mt-4 border-t border-blue-50 pt-3.5">
              <p className="mb-2 text-[11px] font-semibold text-[#4a628a]">
                Unduh cepat BKU per bulan:
              </p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {activeMonthsWithData.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => handleDownloadBku('month', m.key)}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-blue-100 bg-white px-2.5 py-2 text-[11px] font-semibold text-[#07265c] transition-colors hover:border-sky-300 hover:bg-sky-50 disabled:opacity-50"
                  >
                    <Download className="h-3 w-3 shrink-0 text-[#0284e8]" />
                    <span className="truncate">{m.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Card 2: Rekapitulasi Pajak */}
        <section className="flex flex-col rounded-2xl border border-blue-100 bg-white p-5 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-[#0f766e]">
                <ReceiptText className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#07265c]">
                  Laporan Rekapitulasi Pajak
                </h3>
                <p className="mt-0.5 text-xs text-[#4a628a]">
                  Rangkuman PPN, PPh 21, PPh 22, PPh 23, dan PPD dalam format PDF siap setor dan arsip.
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-bold text-[#0f766e] tabular-nums">
              {taxSummary.taxableTransactions} berpajak
            </span>
          </div>

          <label className="mt-3.5 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1e3a66]">
            <input
              type="checkbox"
              checked={onlyWithTax}
              onChange={(e) => setOnlyWithTax(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-[#0f8f79] focus:ring-[#0f8f79]"
            />
            <span>Hanya sertakan transaksi yang memiliki potongan pajak</span>
          </label>

          <div className="mt-3.5 space-y-2.5">
            <button
              type="button"
              disabled={busyKey !== null || transactions.length === 0}
              onClick={() => handleDownloadTax('all')}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-left text-xs font-semibold text-[#065f46] transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-2">
                <Download className="h-4 w-4 text-[#0f8f79]" />
                {busyKey === 'tax-all'
                  ? 'Menyusun PDF Pajak...'
                  : 'Unduh Rekap Pajak Semua Bulan (PDF)'}
              </span>
              <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0f766e]">
                {formatRupiah(computeTaxRecapSummary(transactions).totalPajak)}
              </span>
            </button>

            {selectedMonth !== 'all' && (
              <button
                type="button"
                disabled={busyKey !== null || scopedTransactions.length === 0}
                onClick={() => handleDownloadTax('month', selectedMonth)}
                className="flex w-full items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#0f8f79] to-[#0a6d5c] px-4 py-3 text-left text-xs font-semibold text-white shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  {busyKey === `tax-${selectedMonth}`
                    ? 'Menyusun PDF Pajak...'
                    : `Unduh Rekap Pajak ${getMonthLabel(selectedMonth)} (PDF)`}
                </span>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                  {formatRupiah(taxSummary.totalPajak)}
                </span>
              </button>
            )}
          </div>

          {activeMonthsWithData.length > 0 && (
            <div className="mt-4 border-t border-emerald-50 pt-3.5">
              <p className="mb-2 text-[11px] font-semibold text-[#4a628a]">
                Unduh cepat rekap pajak per bulan:
              </p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {activeMonthsWithData.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => handleDownloadTax('month', m.key)}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-100 bg-white px-2.5 py-2 text-[11px] font-semibold text-[#065f46] transition-colors hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50"
                  >
                    <Download className="h-3 w-3 shrink-0 text-[#0f8f79]" />
                    <span className="truncate">{m.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Ringkasan Tabel Unduh Pajak Per Bulan */}
      {taxSummary.byMonth.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 px-5 py-3.5">
            <h3 className="text-sm font-bold text-[#07265c]">
              Rekapitulasi &amp; Unduhan Pajak Per Bulan
            </h3>
            <span className="text-[11px] font-medium text-[#4a628a]">
              {taxSummary.byMonth.length} bulan aktif
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gradient-to-r from-[#0284e8] via-[#0566cc] to-[#044fa8] text-white">
                <tr>
                  <th className="px-4 py-3 font-bold">Bulan</th>
                  <th className="px-3 py-3 text-center font-bold">Trx</th>
                  <th className="px-3 py-3 text-right font-bold">PPN</th>
                  <th className="px-3 py-3 text-right font-bold">PPh 21</th>
                  <th className="px-3 py-3 text-right font-bold">PPh 22</th>
                  <th className="px-3 py-3 text-right font-bold">PPh 23</th>
                  <th className="px-3 py-3 text-right font-bold">PPD</th>
                  <th className="px-3 py-3 text-right font-bold">Total Pajak</th>
                  <th className="px-4 py-3 text-right font-bold">Unduh PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50">
                {taxSummary.byMonth.map((m) => (
                  <tr key={m.monthKey} className="hover:bg-[#f8fbff]">
                    <td className="px-4 py-2.5 font-semibold text-[#07265c]">{m.label}</td>
                    <td className="px-3 py-2.5 text-center font-mono tabular-nums text-[#4a628a]">
                      {m.transactionCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.ppn)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.pph21)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.pph22)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.pph23)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.ppd)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-[#055ac8] whitespace-nowrap">
                      {formatRupiah(m.totalPajak)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => handleDownloadTax('month', m.monthKey)}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-[#065f46] hover:bg-emerald-100 disabled:opacity-50"
                      >
                        <Download className="h-3 w-3" />
                        {busyKey === `tax-${m.monthKey}` ? '...' : 'PDF Pajak'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Section 3: Laporan & Paket Dokumen SPJ */}
      <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-[#07327e]">
              <FileCheck2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#07265c]">
                Unduhan Paket Dokumen SPJ (F4 Siap Cetak)
              </h3>
              <p className="mt-0.5 text-xs text-[#4a628a]">
                Unduh Paket Lengkap (4-in-1) atau dokumen satuan: Kuitansi, BAST, Nota Pesanan, dan Faktur untuk setiap transaksi.
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#0284e8]" />
            <input
              type="search"
              value={spjSearch}
              onChange={(e) => setSpjSearch(e.target.value)}
              placeholder="Cari no. bukti, uraian, rekanan..."
              className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2 pr-3.5 pl-9 text-xs text-[#07265c] placeholder:text-slate-400 focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {filteredSpjPackages.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[#4a628a]">
            <FileText className="mx-auto mb-2 h-8 w-8 text-blue-200" />
            {spjPackages.length === 0
              ? 'Belum ada paket dokumen SPJ. Buat paket SPJ terlebih dahulu pada menu Buku Kas & SPJ.'
              : 'Tidak ada paket SPJ yang sesuai dengan filter bulan atau kata kunci pencarian.'}
          </div>
        ) : (
          <div className="divide-y divide-blue-50">
            {filteredSpjPackages.map((spj) => (
              <div
                key={spj.id}
                className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[#f8fbff] lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#eef4fc] px-2 py-0.5 font-mono text-[11px] font-bold text-[#055ac8]">
                      {spj.noBuktiBku}
                    </span>
                    <span className="font-mono text-[11px] text-[#4a628a]">
                      {spj.nomorKuitansi}
                    </span>
                    <span className="text-[11px] text-slate-400">·</span>
                    <span className="text-[11px] text-[#4a628a]">
                      {formatTanggalIndonesia(spj.tanggalKuitansi)}
                    </span>
                  </div>
                  <p className="truncate text-xs font-bold text-[#07265c]">
                    {spj.uraianKegiatan}
                  </p>
                  <p className="text-[11px] text-[#4a628a]">
                    Rekanan: <span className="font-medium text-[#1e3a66]">{spj.penerima || '-'}</span>{' '}
                    · Bruto:{' '}
                    <span className="font-mono font-semibold text-[#07265c]">
                      {formatRupiah(spj.jumlahBruto)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => handleDownloadSpjPdf(spj, 'paket_lengkap')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#07327e] to-[#04235e] px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-xs hover:brightness-110 disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" />
                    {busyKey === `spj-${spj.id}-paket_lengkap`
                      ? 'Menyusun...'
                      : 'Paket 4-in-1 (PDF)'}
                  </button>

                  {SPJ_DOC_LABELS.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => handleDownloadSpjPdf(spj, doc.id)}
                      className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0b2a5b] hover:bg-sky-50 disabled:opacity-50"
                    >
                      <Download className="h-3 w-3 text-[#0284e8]" />
                      {busyKey === `spj-${spj.id}-${doc.id}` ? '...' : doc.label}
                    </button>
                  ))}

                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => openDriveSingle(spj)}
                    className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#055ac8] hover:bg-sky-100 disabled:opacity-50"
                  >
                    <CloudUpload className="h-3 w-3" />
                    Drive
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenSpjDocument(spj.id)}
                    title="Buka pratinjau dokumen SPJ"
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#4a628a] hover:bg-slate-50 hover:text-[#07265c]"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Pratinjau
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 4: Cadangan Database */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-100 bg-white p-5 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-[#055ac8]">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#07265c]">
              Cadangan Database Sekolah
            </h3>
            <p className="mt-0.5 text-xs text-[#4a628a]">
              Unduh arsip database untuk pemulihan data atau pemindahan ke komputer lain.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {serverAvailable && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={handleExportSqliteBackup}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-sky-50 px-4 py-2 text-xs font-semibold text-[#064ab3] hover:bg-sky-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {busyKey === 'db-sqlite' ? 'Menyiapkan...' : 'Unduh Database (.sqlite)'}
            </button>
          )}
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={handleExportJsonBackup}
            className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-semibold text-[#0b2a5b] hover:bg-[#f4f8fd] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Unduh Cadangan (.json)
          </button>
        </div>
      </section>

      <GoogleDriveExportModal
        open={driveModalOpen}
        onClose={() => setDriveModalOpen(false)}
        spjList={driveTargetSpjList}
        activeSpj={driveScope === 'single_bundle' ? driveTargetSpjList[0] || null : null}
        defaultScope={driveScope}
        onSavePdfArchive={onSavePdfArchive}
      />
    </div>
  );
};
