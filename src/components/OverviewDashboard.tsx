import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Folder,
  Package,
} from 'lucide-react';
import type {
  ActiveView,
  BkuTransaction,
  RapbsItem,
  SchoolProfile,
  SpjDocumentPackage,
  VerificationNotification,
} from '../types/bos';
import { formatRupiah, matchBkuWithRapbs } from '../utils/bosLogic';

interface OverviewDashboardProps {
  school: SchoolProfile;
  rapbs: RapbsItem[];
  transactions: BkuTransaction[];
  spjPackages: SpjDocumentPackage[];
  notifications: VerificationNotification[];
  onNavigate: (view: ActiveView, spjId?: string) => void;
}

const MiniChartWatermark: React.FC<{ colorClass: string }> = ({ colorClass }) => (
  <svg
    viewBox="0 0 80 48"
    fill="currentColor"
    aria-hidden="true"
    className={`pointer-events-none absolute right-4 bottom-2 h-11 w-20 ${colorClass}`}
  >
    <rect x="4" y="34" width="10" height="14" rx="2" />
    <rect x="20" y="26" width="10" height="22" rx="2" />
    <rect x="36" y="18" width="10" height="30" rx="2" />
    <rect x="52" y="10" width="10" height="38" rx="2" />
    <rect x="68" y="2" width="10" height="46" rx="2" />
  </svg>
);

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  school,
  rapbs,
  transactions,
  spjPackages,
  notifications,
  onNavigate,
}) => {
  const totalPaguRapbs = rapbs.reduce((s, r) => s + r.jumlahPagu, 0);
  const totalRealisasiBku = transactions.reduce((s, t) => s + t.jumlahBruto, 0);
  const archivedCount = spjPackages.filter((s) => Boolean(s.pdfSavedAt)).length;
  const ungeneratedCount = transactions.filter(
    (tx) => !spjPackages.some((s) => s.transactionId === tx.id)
  ).length;

  const percentAbsorbed =
    totalPaguRapbs > 0
      ? Math.round((totalRealisasiBku / totalPaguRapbs) * 1000) / 10
      : 0;

  const rapbsSummary = matchBkuWithRapbs(transactions, rapbs);
  const recentSpjList = spjPackages.slice(0, 4);

  return (
    <div className="space-y-6">
      {/* 2x2 Financial & SPJ KPI Cards */}
      <section
        aria-label="Ringkasan Keuangan BOS"
        className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-5"
      >
        {/* Card 1: Total Pagu RAPBS Terdaftar */}
        <button
          type="button"
          onClick={() => onNavigate('importer')}
          className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-white via-white to-[#f4f9ff] p-5 text-left shadow-[0_6px_22px_rgba(12,42,92,0.05)] transition-all duration-150 hover:border-sky-300 hover:shadow-[0_10px_28px_rgba(2,132,232,0.12)]"
        >
          <MiniChartWatermark colorClass="text-sky-200/45" />
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-sky-100/70 p-1.5 shadow-inner">
            <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#38bdf8] via-[#0284e8] to-[#0452bd] text-white shadow-[0_6px_14px_rgba(2,132,232,0.35)]">
              <svg viewBox="0 0 28 28" fill="none" className="h-7 w-7" aria-hidden="true">
                <path
                  d="M7 4.5C7 3.67 7.67 3 8.5 3H16.5L21 7.5V23.5C21 24.33 20.33 25 19.5 25H8.5C7.67 25 7 24.33 7 23.5V4.5Z"
                  fill="white"
                  fillOpacity="0.95"
                />
                <path d="M16.5 3V7.5H21" fill="#bae6fd" />
                <text
                  x="14"
                  y="19"
                  textAnchor="middle"
                  fill="#0452bd"
                  fontSize="8.5"
                  fontWeight="800"
                  fontFamily="sans-serif"
                >
                  Rp
                </text>
              </svg>
            </div>
          </div>

          <div className="relative z-10 min-w-0 flex-1 pr-8">
            <p className="text-xs font-semibold text-[#1e3a6e] sm:text-sm">
              Total Pagu RAPBS Terdaftar
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight tabular-nums text-[#07265c] sm:text-[28px]">
              {formatRupiah(totalPaguRapbs)}
            </p>
            <p className="mt-1.5 text-xs text-[#4a628a]">
              {rapbs.length} pos anggaran · {school.tahapBos}
            </p>
          </div>

          <span className="absolute top-4 right-4 flex h-7 w-7 items-center justify-center rounded-full bg-sky-100/90 text-[#0284e8] transition-transform group-hover:translate-x-0.5 group-hover:bg-[#0284e8] group-hover:text-white">
            <ChevronRight className="h-4 w-4" />
          </span>
        </button>

        {/* Card 2: Realisasi Buku Kas Umum */}
        <button
          type="button"
          onClick={() => onNavigate('ledger')}
          className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-white via-white to-[#f2fbf8] p-5 text-left shadow-[0_6px_22px_rgba(12,42,92,0.05)] transition-all duration-150 hover:border-emerald-300 hover:shadow-[0_10px_28px_rgba(15,143,121,0.12)]"
        >
          <MiniChartWatermark colorClass="text-emerald-200/45" />
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-emerald-100/70 p-1.5 shadow-inner">
            <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#34d399] via-[#0f8f79] to-[#0a6554] text-white shadow-[0_6px_14px_rgba(15,143,121,0.35)]">
              <Calculator className="h-7 w-7" />
            </div>
          </div>

          <div className="relative z-10 min-w-0 flex-1 pr-8">
            <p className="text-xs font-semibold text-[#1e3a6e] sm:text-sm">
              Realisasi Buku Kas Umum
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight tabular-nums text-[#07265c] sm:text-[28px]">
              {formatRupiah(totalRealisasiBku)}
            </p>
            <p className="mt-1.5 text-xs text-[#4a628a]">
              {transactions.length} transaksi ·{' '}
              <span className="font-mono font-bold tabular-nums text-[#0f8f79]">
                {percentAbsorbed}% terserap
              </span>
            </p>
          </div>

          <span className="absolute top-4 right-4 flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100/90 text-[#0f8f79] transition-transform group-hover:translate-x-0.5 group-hover:bg-[#0f8f79] group-hover:text-white">
            <ChevronRight className="h-4 w-4" />
          </span>
        </button>

        {/* Card 3: Paket SPJ Siap Cetak */}
        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-white via-white to-[#fffaf2] p-5 text-left shadow-[0_6px_22px_rgba(12,42,92,0.05)] transition-all duration-150 hover:border-amber-300 hover:shadow-[0_10px_28px_rgba(245,158,11,0.12)]"
        >
          <FileText
            aria-hidden="true"
            className="pointer-events-none absolute right-5 bottom-2 h-14 w-14 text-amber-200/45"
          />
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-amber-100/75 p-1.5 shadow-inner">
            <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#fcd34d] via-[#f59e0b] to-[#ea580c] text-white shadow-[0_6px_14px_rgba(245,158,11,0.35)]">
              <Package className="h-7 w-7" />
            </div>
          </div>

          <div className="relative z-10 min-w-0 flex-1 pr-8">
            <p className="text-xs font-semibold text-[#1e3a6e] sm:text-sm">
              Paket SPJ Siap Cetak
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight tabular-nums text-[#0b7a5c] sm:text-[28px]">
              {spjPackages.length} Paket
            </p>
            <p className="mt-1.5 text-xs text-[#4a628a]">
              Kuitansi, BAST, Nota Pesanan &amp; Faktur siap cetak PDF
            </p>
          </div>

          <span className="absolute top-4 right-4 flex h-7 w-7 items-center justify-center rounded-full bg-orange-100/90 text-[#ea580c] transition-transform group-hover:translate-x-0.5 group-hover:bg-[#ea580c] group-hover:text-white">
            <ChevronRight className="h-4 w-4" />
          </span>
        </button>

        {/* Card 4: Arsip PDF & Kelengkapan */}
        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-white via-white to-[#f5f6ff] p-5 text-left shadow-[0_6px_22px_rgba(12,42,92,0.05)] transition-all duration-150 hover:border-indigo-300 hover:shadow-[0_10px_28px_rgba(79,70,229,0.12)]"
        >
          <Folder
            aria-hidden="true"
            className="pointer-events-none absolute right-5 bottom-2 h-14 w-14 text-blue-200/45"
          />
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-indigo-100/75 p-1.5 shadow-inner">
            <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-[#818cf8] via-[#6366f1] to-[#4338ca] text-white shadow-[0_6px_14px_rgba(99,102,241,0.35)]">
              <svg viewBox="0 0 28 28" fill="none" className="h-7 w-7" aria-hidden="true">
                <path
                  d="M7 4.5C7 3.67 7.67 3 8.5 3H16.5L21 7.5V23.5C21 24.33 20.33 25 19.5 25H8.5C7.67 25 7 24.33 7 23.5V4.5Z"
                  fill="white"
                  fillOpacity="0.95"
                />
                <path d="M16.5 3V7.5H21" fill="#c7d2fe" />
                <rect x="9" y="13.5" width="10" height="6" rx="1.2" fill="#4338ca" />
                <text
                  x="14"
                  y="18"
                  textAnchor="middle"
                  fill="white"
                  fontSize="4.6"
                  fontWeight="800"
                  fontFamily="sans-serif"
                >
                  PDF
                </text>
              </svg>
            </div>
          </div>

          <div className="relative z-10 min-w-0 flex-1 pr-8">
            <p className="text-xs font-semibold text-[#1e3a6e] sm:text-sm">
              Arsip PDF &amp; Kelengkapan
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight tabular-nums text-[#0b7a5c] sm:text-[28px]">
              {archivedCount} Arsip
            </p>
            <p className="mt-1.5 text-xs text-[#4a628a]">
              {ungeneratedCount > 0
                ? `${ungeneratedCount} transaksi BKU belum dibuat SPJ`
                : 'Seluruh transaksi BKU memiliki paket SPJ'}
            </p>
          </div>

          <span className="absolute top-4 right-4 flex h-7 w-7 items-center justify-center rounded-full bg-sky-100/90 text-[#0284e8] transition-transform group-hover:translate-x-0.5 group-hover:bg-[#0284e8] group-hover:text-white">
            <ChevronRight className="h-4 w-4" />
          </span>
        </button>
      </section>

      {/* Full-Width Kesesuaian RAPBS vs Realisasi BKU Card */}
      <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_8px_28px_rgba(12,42,92,0.06)]">
        {/* Royal Blue Header Banner */}
        <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden bg-gradient-to-r from-[#073382] via-[#064ab3] to-[#0267d6] px-6 py-4 text-white">
          <svg
            viewBox="0 0 600 100"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 h-full w-2/3 opacity-35"
            preserveAspectRatio="none"
          >
            <path d="M120 100C260 55 400 20 600 0V100H120Z" fill="#38bdf8" />
            <path d="M260 100C380 70 490 45 600 32V100H260Z" fill="#0ea5e9" />
          </svg>

          <div className="relative z-10 flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/10 backdrop-blur-xs">
              <FileText className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
                Kesesuaian RAPBS vs Realisasi BKU
              </h2>
              <p className="text-xs text-blue-100/90">
                Pemantauan pagu anggaran dan serapan belanja sekolah tahun {school.tahunAnggaran} ·{' '}
                {rapbsSummary.length} kelompok kegiatan
                {rapbs.length > rapbsSummary.length
                  ? ` (digabung dari ${rapbs.length} pos)`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('importer')}
            className="relative z-10 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#07265c] shadow-sm transition-colors hover:bg-sky-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-[#0f8f79]" />
            Impor BKU / RAPBS PDF
          </button>
        </div>

        <div className="max-h-[460px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-blue-100 bg-[#f4f8fd] text-[#0b2a5b]">
              <tr>
                <th className="px-6 py-3.5 font-bold">Kode Kegiatan / Uraian</th>
                <th className="px-4 py-3.5 text-right font-bold">Pagu RAPBS</th>
                <th className="px-4 py-3.5 text-right font-bold">Realisasi BKU</th>
                <th className="px-6 py-3.5 text-right font-bold">Serapan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-50">
              {rapbsSummary.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-10 text-center text-xs text-[#4a628a]">
                    Belum ada data RAPBS atau BKU. Klik tombol &ldquo;Impor BKU / RAPBS PDF&rdquo; untuk memulai.
                  </td>
                </tr>
              ) : (
                rapbsSummary.map((row) => (
                  <tr
                    key={`${row.rapbsItem.kodeKegiatan || row.rapbsItem.kodeRekening}-${row.rapbsItem.id}`}
                    className="transition-colors hover:bg-sky-50/50"
                  >
                    <td className="px-6 py-3.5">
                      <p className="font-semibold text-[#07265c]">{row.rapbsItem.namaKegiatan}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#4a628a]">
                        {row.rapbsItem.kodeKegiatan || row.rapbsItem.kodeRekening}
                        {(row.mergedCount || 1) > 1 ? ` · ${row.mergedCount} pos digabung` : ''}
                        {row.transactionCount > 0 ? ` · ${row.transactionCount} transaksi` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#334e7b]">
                      {formatRupiah(row.rapbsItem.jumlahPagu)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-bold tabular-nums text-[#07265c]">
                      {formatRupiah(row.realisasi)}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <div className="inline-flex flex-col items-end gap-1.5">
                        <span
                          className={`font-mono text-xs font-bold tabular-nums ${
                            row.melebihiPagu ? 'text-red-600' : 'text-[#0284e8]'
                          }`}
                        >
                          {row.persenSerapan}%
                        </span>
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-blue-100/80 sm:w-28">
                          <div
                            className={`h-full rounded-full ${
                              row.melebihiPagu
                                ? 'bg-red-600'
                                : 'bg-gradient-to-r from-[#0284e8] to-[#0ea5e9]'
                            }`}
                            style={{ width: `${Math.min(100, row.persenSerapan)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Secondary Row Below: Recent SPJ Packages & Activity Feed */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
          <div className="flex items-center justify-between border-b border-blue-100 bg-[#f4f8fd]/60 px-5 py-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#07265c]">
                Daftar Paket SPJ Terbaru
              </h2>
              <p className="text-xs text-[#4a628a]">
                Dokumen Kuitansi, BAST, Nota Pesanan &amp; Faktur siap cetak
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-semibold text-[#0284e8] hover:text-[#064ab3] whitespace-nowrap"
            >
              Lihat Semua
            </button>
          </div>

          <div className="divide-y divide-blue-50">
            {recentSpjList.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#4a628a]">
                Belum ada paket SPJ. Impor BKU atau buat SPJ dari Buku Kas.
              </div>
            ) : (
              recentSpjList.map((spj) => (
                <div
                  key={spj.id}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-sky-50/50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#0284e8]" />
                      <span className="font-mono font-bold text-[#07265c]">
                        {spj.noBuktiBku}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono tabular-nums text-[#334e7b]">
                        {formatRupiah(spj.jumlahBruto)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs font-medium text-[#334e7b]">
                      {spj.penerima} — {spj.uraianKegiatan}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('documents', spj.id)}
                    aria-label={`Buka dokumen ${spj.noBuktiBku}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#07265c] transition-colors hover:border-[#0284e8] hover:bg-sky-50"
                  >
                    Buka
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
          <div className="border-b border-blue-100 bg-[#f4f8fd]/60 px-5 py-4">
            <h2 className="font-display text-base font-bold text-[#07265c]">
              Aktivitas Dokumen Terbaru
            </h2>
            <p className="text-xs text-[#4a628a]">
              Pembaruan langsung pembuatan SPJ &amp; impor BKU/RAPBS
            </p>
          </div>
          <div className="divide-y divide-blue-50">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#4a628a]">
                Belum ada aktivitas dokumen tercatat.
              </div>
            ) : (
              notifications.slice(0, 4).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onNavigate('documents', n.spjId)}
                  className="flex w-full items-start gap-3 px-5 py-3 text-left transition-colors hover:bg-sky-50/50"
                >
                  {n.status === 'terverifikasi' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0f8f79]" />
                  ) : n.status === 'menunggu_verifikasi' ? (
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  ) : n.status === 'perlu_revisi' ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  ) : (
                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#4a628a]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#07265c]">{n.judul}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-[#4a628a]">{n.pesan}</p>
                    <p className="mt-1 font-mono text-[10px] text-slate-400">
                      {n.nomorKuitansi} · {n.actorName}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
