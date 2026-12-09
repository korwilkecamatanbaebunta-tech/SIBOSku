import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FilePlus2,
  FileText,
  AlertTriangle,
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

  const rapbsSummary = matchBkuWithRapbs(transactions, rapbs);
  const recentSpjList = spjPackages.slice(0, 4);

  return (
    <div className="space-y-6">
      {/* 4-Column Financial KPI Strip */}
      <section aria-label="Ringkasan Keuangan BOS" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Pagu RAPBS Terdaftar</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatRupiah(totalPaguRapbs)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {rapbs.length} pos anggaran · {school.tahapBos}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Realisasi Buku Kas Umum</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatRupiah(totalRealisasiBku)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {transactions.length} transaksi ·{' '}
            <span className="font-mono tabular-nums font-medium text-teal-700">
              {totalPaguRapbs > 0
                ? `${Math.round((totalRealisasiBku / totalPaguRapbs) * 1000) / 10}% terserap`
                : '0%'}
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Paket SPJ Siap Cetak</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {spjPackages.length} Paket
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Kuitansi, BAST, Nota Pesanan &amp; Faktur siap cetak PDF
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Arsip PDF &amp; Kelengkapan</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-teal-700">
            {archivedCount} Arsip
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {ungeneratedCount > 0
              ? `${ungeneratedCount} transaksi BKU belum dibuat SPJ`
              : 'Seluruh transaksi BKU memiliki paket SPJ'}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* RAPBS vs BKU Realization Table */}
        <section className="rounded-xl border border-slate-200 bg-white xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Kesesuaian RAPBS vs Realisasi BKU
              </h2>
              <p className="text-xs text-slate-500">
                Pemantauan pagu anggaran dan serapan belanja tahun {school.tahunAnggaran} ·{' '}
                {rapbsSummary.length} kelompok kegiatan/rekening
                {rapbs.length > rapbsSummary.length
                  ? ` (digabung dari ${rapbs.length} pos)`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('importer')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              <FilePlus2 className="h-4 w-4" />
              Impor BKU / RAPBS PDF
            </button>
          </div>

          <div className="max-h-[480px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">Kode Rek / Kegiatan</th>
                  <th className="px-4 py-3 text-right font-semibold">Pagu RAPBS</th>
                  <th className="px-4 py-3 text-right font-semibold">Realisasi BKU</th>
                  <th className="px-5 py-3 text-right font-semibold">Serapan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rapbsSummary.map((row) => (
                  <tr
                    key={`${row.rapbsItem.kodeKegiatan}-${row.rapbsItem.kodeRekening}-${row.rapbsItem.id}`}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{row.rapbsItem.namaKegiatan}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {row.rapbsItem.kodeKegiatan} · {row.rapbsItem.kodeRekening}
                        {(row.mergedCount || 1) > 1 ? ` · ${row.mergedCount} pos digabung` : ''}
                        {row.transactionCount > 0 ? ` · ${row.transactionCount} transaksi` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                      {formatRupiah(row.rapbsItem.jumlahPagu)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatRupiah(row.realisasi)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex flex-col items-end gap-1">
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            row.melebihiPagu ? 'text-red-700' : 'text-teal-700'
                          }`}
                        >
                          {row.persenSerapan}%
                        </span>
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${
                              row.melebihiPagu ? 'bg-red-600' : 'bg-teal-600'
                            }`}
                            style={{ width: `${Math.min(100, row.persenSerapan)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Column: Recent SPJ Packages & Latest Notifications */}
        <div className="space-y-6 xl:col-span-5">
          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Daftar Paket SPJ Terbaru
                </h2>
                <p className="text-xs text-slate-500">
                  Dokumen Kuitansi, BAST, Nota Pesanan &amp; Faktur siap cetak
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap"
              >
                Lihat Semua
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {recentSpjList.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada paket SPJ. Impor BKU atau buat SPJ dari Buku Kas.
                </div>
              ) : (
                recentSpjList.map((spj) => (
                  <div
                    key={spj.id}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <FileText className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                        <span className="font-mono font-semibold text-slate-900">
                          {spj.noBuktiBku}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {formatRupiah(spj.jumlahBruto)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs font-medium text-slate-700">
                        {spj.penerima} — {spj.uraianKegiatan}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('documents', spj.id)}
                      aria-label={`Buka dokumen ${spj.noBuktiBku}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Buka
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Aktivitas Dokumen Terbaru
              </h2>
              <p className="text-xs text-slate-500">
                Pembaruan langsung pembuatan SPJ &amp; impor BKU/RAPBS
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {notifications.slice(0, 4).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onNavigate('documents', n.spjId)}
                  className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-slate-50 transition-colors"
                >
                  {n.status === 'terverifikasi' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600 shrink-0" />
                  ) : n.status === 'menunggu_verifikasi' ? (
                    <Clock className="mt-0.5 h-4 w-4 text-amber-600 shrink-0" />
                  ) : n.status === 'perlu_revisi' ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 text-red-600 shrink-0" />
                  ) : (
                    <FileText className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900">{n.judul}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{n.pesan}</p>
                    <p className="mt-1 font-mono text-[10px] text-slate-400">
                      {n.nomorKuitansi} · {n.actorName}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
