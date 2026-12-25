import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  HardDriveDownload,
  ReceiptText,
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
  getMonthLabel,
  sortBkuTransactions,
  type MonthFilterKey,
} from '../utils/bosLogic';
import {
  buildBkuLedgerPdf,
  buildTaxRecapPdf,
} from '../utils/pdfGenerator';

interface DownloadCenterPageProps {
  school: SchoolProfile;
  appState?: BosAppState;
  transactions: BkuTransaction[];
  spjPackages: SpjDocumentPackage[];
  serverAvailable?: boolean;
  authToken?: string | null;
  onSavePdfArchive?: (
    spjId: string,
    pdfBase64: string,
    fileName: string
  ) => Promise<void>;
  onOpenSpjDocument?: (spjId: string) => void;
}

export const DownloadCenterPage: React.FC<DownloadCenterPageProps> = ({
  school,
  transactions,
  spjPackages,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<MonthFilterKey>('all');
  const [onlyWithTax, setOnlyWithTax] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
              Pusat Unduhan Laporan
            </h2>
            <p className="mt-0.5 text-xs text-[#4a628a]">
              {school.namaSekolah} · NPSN {school.npsn} · TA {school.tahunAnggaran} — Unduh laporan BKU dan rekapitulasi pajak sekolah di satu tempat.
            </p>
          </div>
        </div>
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
              ? `Menampilkan seluruh ${transactions.length} transaksi`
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

    </div>
  );
};
