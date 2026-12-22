import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  FileSpreadsheet,
  Pencil,
  ReceiptText,
  X,
} from 'lucide-react';
import type { BkuTransaction, SchoolProfile } from '../types/bos';
import {
  MONTH_FILTER_OPTIONS,
  computeTaxRecapSummary,
  countTransactionsByMonth,
  filterTransactionsByMonth,
  formatRupiah,
  formatTanggalIndonesia,
  getMonthLabel,
  resolveNamaPenyedia,
  sortBkuTransactions,
  sumTransactionTaxes,
  type MonthFilterKey,
} from '../utils/bosLogic';
import { buildTaxRecapPdf } from '../utils/pdfGenerator';

interface TaxRecapPageProps {
  school: SchoolProfile;
  transactions: BkuTransaction[];
  onOpenLedger?: () => void;
}

export const TaxRecapPage: React.FC<TaxRecapPageProps> = ({
  school,
  transactions,
  onOpenLedger,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<MonthFilterKey>('all');
  const [onlyWithTax, setOnlyWithTax] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const monthCounts = useMemo(
    () => countTransactionsByMonth(transactions),
    [transactions]
  );

  const scopedTransactions = useMemo(
    () => sortBkuTransactions(filterTransactionsByMonth(transactions, selectedMonth)),
    [transactions, selectedMonth]
  );

  const summary = useMemo(
    () => computeTaxRecapSummary(scopedTransactions),
    [scopedTransactions]
  );

  const detailRows = useMemo(
    () =>
      onlyWithTax
        ? scopedTransactions.filter((tx) => sumTransactionTaxes(tx) > 0)
        : scopedTransactions,
    [scopedTransactions, onlyWithTax]
  );

  const handleDownloadPdf = async (scope: 'all' | 'month', monthKey?: MonthFilterKey) => {
    const key = scope === 'all' ? 'all' : monthKey || 'month';
    setDownloading(key);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await buildTaxRecapPdf(transactions, school, {
        scope,
        monthKey: scope === 'month' ? monthKey : undefined,
        onlyWithTax,
      });
      result.doc.save(result.fileName);
      setStatusMessage(`PDF berhasil diunduh: ${result.fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal membuat PDF rekapitulasi pajak.'
      );
    } finally {
      setDownloading(null);
    }
  };

  const taxCards = [
    { label: 'Total PPN', value: summary.totalPpn, tone: 'text-[#07265c]' },
    { label: 'Total PPh 21', value: summary.totalPph21, tone: 'text-[#07265c]' },
    { label: 'Total PPh 22', value: summary.totalPph22, tone: 'text-[#07265c]' },
    { label: 'Total PPh 23', value: summary.totalPph23, tone: 'text-[#07265c]' },
    { label: 'Total PPD', value: summary.totalPpd, tone: 'text-[#07265c]' },
    {
      label: 'Total Semua Pajak',
      value: summary.totalPajak,
      tone: 'text-[#055ac8]',
      highlight: true,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header Aksi */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-100 bg-white/95 p-4 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0284e8] to-[#0550a8] text-white shadow-sm">
            <ReceiptText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#07265c]">
              Rekapitulasi &amp; Rangkuman Pajak Dana BOS
            </h2>
            <p className="mt-0.5 text-xs text-[#4a628a]">
              {school.namaSekolah} · NPSN {school.npsn} · TA {school.tahunAnggaran} ({summary.taxableTransactions} dari {summary.totalTransactions} transaksi berpajak)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedMonth !== 'all' && (
            <button
              type="button"
              disabled={downloading !== null || transactions.length === 0}
              onClick={() => handleDownloadPdf('all')}
              className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-[#f4f8fd] px-4 py-2 text-xs font-semibold text-[#055ac8] hover:bg-sky-50 whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading === 'all' ? 'Menyiapkan...' : 'Unduh Semua Bulan (PDF)'}
            </button>
          )}
          <button
            type="button"
            disabled={downloading !== null || scopedTransactions.length === 0}
            onClick={() =>
              handleDownloadPdf(
                selectedMonth === 'all' ? 'all' : 'month',
                selectedMonth === 'all' ? undefined : selectedMonth
              )
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0552b5] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(2,132,232,0.3)] hover:brightness-105 whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {downloading !== null
              ? 'Menyiapkan PDF...'
              : selectedMonth === 'all'
                ? 'Unduh PDF Rekap Pajak (Semua)'
                : `Unduh PDF ${getMonthLabel(selectedMonth)}`}
          </button>
          {onOpenLedger && (
            <button
              type="button"
              onClick={onOpenLedger}
              className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-semibold text-[#0b2a5b] hover:bg-[#f4f8fd] whitespace-nowrap transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" />
              Atur Pajak di BKU
            </button>
          )}
        </div>
      </div>

      {/* Filter Bulan & Opsi */}
      <div className="rounded-2xl border border-blue-100 bg-white p-4 shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#07265c]">
            <Calendar className="h-4 w-4 text-[#0284e8]" />
            <span>Periode Rekapitulasi Pajak</span>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0b2a5b]">
            <input
              type="checkbox"
              checked={onlyWithTax}
              onChange={(e) => setOnlyWithTax(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-blue-300 text-[#0284e8] focus:ring-[#0284e8]"
            />
            Hanya tampilkan transaksi yang memiliki potongan pajak
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter bulan rekap pajak">
          <button
            type="button"
            role="tab"
            aria-selected={selectedMonth === 'all'}
            onClick={() => setSelectedMonth('all')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
              selectedMonth === 'all'
                ? 'border-[#0f8f79] bg-gradient-to-r from-[#0f8f79] to-[#0a6d5c] text-white shadow-sm'
                : 'border-blue-200 bg-[#f8fbff] text-[#0b2a5b] hover:bg-[#eef4fc]'
            }`}
          >
            <span>Semua</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                selectedMonth === 'all' ? 'bg-white/20 text-white' : 'bg-white text-[#4a628a]'
              }`}
            >
              {monthCounts.all}
            </span>
          </button>

          {MONTH_FILTER_OPTIONS.map((m) => {
            const count = monthCounts[m.key] || 0;
            const active = selectedMonth === m.key;
            return (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedMonth(m.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-all ${
                  active
                    ? 'border-[#0284e8] bg-gradient-to-r from-[#0284e8] to-[#064ab3] font-semibold text-white shadow-sm'
                    : count > 0
                      ? 'border-blue-200 bg-white text-[#07265c] hover:border-sky-300 hover:bg-[#f4f8fd]'
                      : 'border-blue-100 bg-[#f8fbff] text-slate-400 hover:bg-[#eef4fc] hover:text-[#4a628a]'
                }`}
              >
                <span>{m.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : count > 0
                        ? 'bg-sky-100 font-semibold text-[#055ac8]'
                        : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Tutup pemberitahuan unduh"
            className="rounded p-0.5 text-emerald-700 hover:bg-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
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

      {/* Ringkasan Jenis Pajak */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {taxCards.map((card) => (
          <div
            key={card.label}
            className={`rounded-2xl border p-4 shadow-[0_4px_16px_rgba(12,42,92,0.04)] ${
              card.highlight
                ? 'border-sky-300 bg-gradient-to-br from-[#e6f3ff] to-[#d4ebff]'
                : 'border-blue-100 bg-white'
            }`}
          >
            <p className="text-[11px] font-semibold text-[#4a628a]">{card.label}</p>
            <p className={`mt-1.5 font-mono text-sm font-bold tabular-nums ${card.tone}`}>
              {formatRupiah(card.value)}
            </p>
          </div>
        ))}
      </div>

      {/* Tabel Ringkasan Per Bulan (hanya saat filter Semua) */}
      {selectedMonth === 'all' && summary.byMonth.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
          <div className="flex items-center justify-between gap-3 border-b border-blue-100 bg-[#f4f8fd] px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#07265c]">
              <FileSpreadsheet className="h-4 w-4 text-[#0284e8]" />
              <span>Ringkasan Potongan Pajak Per Bulan</span>
            </div>
            <span className="text-[11px] text-[#4a628a]">
              {summary.byMonth.length} bulan aktif
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gradient-to-r from-[#0284e8] via-[#0566cc] to-[#044fa8] text-white">
                <tr>
                  <th className="px-4 py-3 font-bold">Bulan</th>
                  <th className="px-3 py-3 text-center font-bold">Trx</th>
                  <th className="px-3 py-3 text-right font-bold">Bruto</th>
                  <th className="px-3 py-3 text-right font-bold">PPN</th>
                  <th className="px-3 py-3 text-right font-bold">PPh 21</th>
                  <th className="px-3 py-3 text-right font-bold">PPh 22</th>
                  <th className="px-3 py-3 text-right font-bold">PPh 23</th>
                  <th className="px-3 py-3 text-right font-bold">PPD</th>
                  <th className="px-3 py-3 text-right font-bold">Total Pajak</th>
                  <th className="px-4 py-3 text-right font-bold">Unduh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50">
                {summary.byMonth.map((m) => (
                  <tr key={m.monthKey} className="hover:bg-[#f8fbff]">
                    <td className="px-4 py-3 font-semibold text-[#07265c]">{m.label}</td>
                    <td className="px-3 py-3 text-center font-mono tabular-nums text-[#4a628a]">
                      {m.transactionCount}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#07265c] whitespace-nowrap">
                      {formatRupiah(m.bruto)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.ppn)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.pph21)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.pph22)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.pph23)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                      {formatRupiah(m.ppd)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-[#055ac8] whitespace-nowrap">
                      {formatRupiah(m.totalPajak)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={downloading !== null}
                        onClick={() => handleDownloadPdf('month', m.monthKey)}
                        className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-3 py-1 text-[11px] font-semibold text-[#055ac8] hover:bg-sky-50 disabled:opacity-50"
                      >
                        <Download className="h-3 w-3" />
                        {downloading === m.monthKey ? '...' : 'PDF'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#eef4fc] font-bold text-[#07265c]">
                <tr>
                  <td className="px-4 py-3">JUMLAH TOTAL</td>
                  <td className="px-3 py-3 text-center font-mono tabular-nums">
                    {summary.totalTransactions}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRupiah(summary.totalBruto)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRupiah(summary.totalPpn)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRupiah(summary.totalPph21)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRupiah(summary.totalPph22)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRupiah(summary.totalPph23)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatRupiah(summary.totalPpd)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-[#055ac8] whitespace-nowrap">
                    {formatRupiah(summary.totalPajak)}
                  </td>
                  <td className="px-4 py-3" />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Rincian Pajak per Transaksi */}
      <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="flex items-center justify-between gap-3 border-b border-blue-100 bg-[#f4f8fd] px-4 py-3">
          <span className="text-xs font-bold text-[#07265c]">
            Rincian Transaksi &amp; Potongan Pajak ({getMonthLabel(selectedMonth)})
          </span>
          <span className="font-mono text-[11px] text-[#4a628a]">
            {detailRows.length} baris ditampilkan
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gradient-to-r from-[#0284e8] via-[#0566cc] to-[#044fa8] text-white">
              <tr>
                <th className="px-4 py-3 font-bold">Tanggal / Bukti</th>
                <th className="px-4 py-3 font-bold">Uraian &amp; Penyedia</th>
                <th className="px-3 py-3 text-right font-bold">Bruto</th>
                <th className="px-3 py-3 text-right font-bold">PPN</th>
                <th className="px-3 py-3 text-right font-bold">PPh 21</th>
                <th className="px-3 py-3 text-right font-bold">PPh 22</th>
                <th className="px-3 py-3 text-right font-bold">PPh 23</th>
                <th className="px-3 py-3 text-right font-bold">PPD</th>
                <th className="px-4 py-3 text-right font-bold">Total Pajak</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-50">
              {detailRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-sm text-[#4a628a]">
                    {onlyWithTax
                      ? `Tidak ada potongan pajak pada periode ${getMonthLabel(selectedMonth)}.`
                      : `Belum ada transaksi BKU pada periode ${getMonthLabel(selectedMonth)}.`}
                  </td>
                </tr>
              ) : (
                detailRows.map((tx) => {
                  const totalTax = sumTransactionTaxes(tx);
                  const vendorLabel = (resolveNamaPenyedia(tx) || tx.penerima || '-').trim();
                  return (
                    <tr key={tx.id} className="hover:bg-[#f8fbff]">
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <p className="font-mono font-bold text-[#07265c]">{tx.noBukti}</p>
                        <p className="mt-0.5 text-[11px] text-[#4a628a]">
                          {formatTanggalIndonesia(tx.tanggal)}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-[#07265c]">{tx.uraian}</p>
                        <p className="mt-0.5 text-[11px] text-[#4a628a]">
                          {vendorLabel}
                          {tx.npwpPenerima && tx.npwpPenerima !== '-'
                            ? ` · NPWP: ${tx.npwpPenerima}`
                            : ''}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono tabular-nums text-[#07265c] whitespace-nowrap">
                        {formatRupiah(tx.jumlahBruto)}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                        {formatRupiah(tx.ppn || 0)}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                        {formatRupiah(tx.pph21 || 0)}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                        {formatRupiah(tx.pph22 || 0)}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                        {formatRupiah(tx.pph23 || 0)}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                        {formatRupiah(tx.ppd || 0)}
                      </td>
                      <td className="px-4 py-3 text-right align-top font-mono font-bold tabular-nums text-[#055ac8] whitespace-nowrap">
                        {formatRupiah(totalTax)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
