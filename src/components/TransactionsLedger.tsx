import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  CloudUpload,
  Download,
  FilePlus2,
  FileText,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BkuTransaction,
  RapbsItem,
  SchoolProfile,
  SpjDocumentPackage,
  VendorPartner,
} from '../types/bos';
import {
  MONTH_FILTER_OPTIONS,
  countTransactionsByMonth,
  filterTransactionsByMonth,
  formatRupiah,
  formatTanggalIndonesia,
  getMonthLabel,
  getTransactionMonthKey,
  resolveFakturFormat,
  sortBkuTransactions,
  sumTransactionTaxes,
  type MonthFilterKey,
  type TransactionUpdateInput,
} from '../utils/bosLogic';
import { buildBkuLedgerPdf, buildTaxRecapPdf } from '../utils/pdfGenerator';
import { GoogleDriveExportModal } from './GoogleDriveExportModal';
import {
  TransactionFormModal,
  type CreateTransactionPayload,
} from './TransactionFormModal';

interface TransactionsLedgerProps {
  school?: SchoolProfile;
  transactions: BkuTransaction[];
  spjPackages: SpjDocumentPackage[];
  rapbs: RapbsItem[];
  vendors?: VendorPartner[];
  onCreateTransaction: (payload: CreateTransactionPayload) => Promise<void>;
  onOpenTaxRecap?: () => void;
  onUpdateTransaction: (
    transactionId: string,
    payload: TransactionUpdateInput
  ) => Promise<void>;
  onDeleteTransaction: (transactionId: string) => Promise<void>;
  onClearAllData: (includeRapbs: boolean) => Promise<void>;
  onGenerateSpj: (transactionId: string) => Promise<void>;
  onGenerateAllSpj: () => Promise<void>;
  onOpenSpjDocument: (spjId: string) => void;
  onSavePdfArchive?: (
    spjId: string,
    pdfBase64: string,
    fileName: string
  ) => Promise<void>;
}

type FilterTab = 'all' | 'has_spj' | 'no_spj';

export const TransactionsLedger: React.FC<TransactionsLedgerProps> = ({
  school,
  transactions,
  spjPackages,
  rapbs,
  vendors = [],
  onCreateTransaction,
  onOpenTaxRecap,
  onUpdateTransaction,
  onDeleteTransaction,
  onClearAllData,
  onGenerateSpj,
  onGenerateAllSpj,
  onOpenSpjDocument,
  onSavePdfArchive,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [selectedMonth, setSelectedMonth] = useState<MonthFilterKey>('all');
  const [monthNotice, setMonthNotice] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editingTx, setEditingTx] = useState<BkuTransaction | null>(null);
  const [focusTaxModal, setFocusTaxModal] = useState(false);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [batchGenerating, setBatchGenerating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfMenuOpen, setPdfMenuOpen] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);

  // Delete confirmation modal state
  const [deleteConfirm, setDeleteConfirm] = useState<
    { mode: 'single'; tx: BkuTransaction } | { mode: 'all' } | null
  >(null);
  const [clearIncludeRapbs, setClearIncludeRapbs] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const spjByTx = useMemo(() => {
    const map = new Map<string, SpjDocumentPackage>();
    for (const s of spjPackages) {
      map.set(s.transactionId, s);
    }
    return map;
  }, [spjPackages]);

  const monthCounts = useMemo(
    () => countTransactionsByMonth(transactions),
    [transactions]
  );

  const defaultCreateDate = useMemo(() => {
    const firstYearMatch = /^(\d{4})-/.exec(transactions[0]?.tanggal || '');
    const year = firstYearMatch ? firstYearMatch[1] : String(new Date().getFullYear());
    if (selectedMonth !== 'all') {
      return `${year}-${selectedMonth}-15`;
    }
    return `${year}-03-20`;
  }, [transactions, selectedMonth]);

  const openCreateModal = () => {
    setEditingTx(null);
    setFocusTaxModal(false);
    setShowModal(true);
  };

  const openEditModal = (tx: BkuTransaction, options?: { focusTax?: boolean }) => {
    setEditingTx(tx);
    setFocusTaxModal(Boolean(options?.focusTax));
    setShowModal(true);
  };

  const ungeneratedCount = transactions.filter((t) => !spjByTx.has(t.id)).length;

  const monthScopedTransactions = useMemo(
    () => filterTransactionsByMonth(transactions, selectedMonth),
    [transactions, selectedMonth]
  );

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = monthScopedTransactions.filter((tx) => {
      const spj = spjByTx.get(tx.id);
      if (filter === 'no_spj' && spj) return false;
      if (filter === 'has_spj' && !spj) return false;
      if (!q) return true;
      return (
        tx.noBukti.toLowerCase().includes(q) ||
        tx.uraian.toLowerCase().includes(q) ||
        (tx.penerima || '').toLowerCase().includes(q) ||
        (tx.namaPenyedia || '').toLowerCase().includes(q) ||
        tx.kodeRekening.toLowerCase().includes(q)
      );
    });
    return sortBkuTransactions(matched);
  }, [monthScopedTransactions, spjByTx, filter, search]);

  const monthTotalBruto = useMemo(
    () => filteredTransactions.reduce((sum, tx) => sum + (tx.jumlahBruto || 0), 0),
    [filteredTransactions]
  );

  const handleTransactionSaved = (savedTanggal: string, isEdit: boolean) => {
    const targetMonth = getTransactionMonthKey(savedTanggal);
    if (!targetMonth) return;

    const prevMonth = editingTx ? getTransactionMonthKey(editingTx.tanggal) : '';
    if (selectedMonth !== 'all' && targetMonth !== selectedMonth) {
      setSelectedMonth(targetMonth);
      setMonthNotice(
        isEdit
          ? `Bulan transaksi diubah: data otomatis dipindahkan ke bulan ${getMonthLabel(targetMonth)}.`
          : `Transaksi baru ditambahkan pada bulan ${getMonthLabel(targetMonth)}.`
      );
    } else if (isEdit && prevMonth && prevMonth !== targetMonth) {
      setMonthNotice(
        `Tanggal transaksi diperbarui: transaksi berpindah dari ${getMonthLabel(prevMonth)} ke ${getMonthLabel(targetMonth)}.`
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    setDeleteError(null);
    setDeleting(true);
    try {
      if (deleteConfirm.mode === 'single') {
        await onDeleteTransaction(deleteConfirm.tx.id);
      } else {
        await onClearAllData(clearIncludeRapbs);
      }
      setDeleteConfirm(null);
      setClearIncludeRapbs(false);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus data.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadLedgerPdf = async (
    kind: 'bku' | 'tax',
    scope: 'all' | 'month',
    monthKey?: MonthFilterKey
  ) => {
    const resolvedSchool = school || spjPackages[0]?.sekolah;
    if (!resolvedSchool) {
      setActionError('Data profil sekolah belum tersedia untuk membuat PDF.');
      return;
    }
    setPdfMenuOpen(false);
    setDownloadingPdf(true);
    setActionError(null);
    setDownloadSuccess(null);
    try {
      const targetMonth = scope === 'month' ? monthKey : undefined;
      const result =
        kind === 'bku'
          ? await buildBkuLedgerPdf(transactions, spjPackages, resolvedSchool, {
              scope,
              monthKey: targetMonth,
            })
          : await buildTaxRecapPdf(transactions, resolvedSchool, {
              scope,
              monthKey: targetMonth,
              onlyWithTax: false,
            });
      result.doc.save(result.fileName);
      setDownloadSuccess(`PDF berhasil diunduh: ${result.fileName}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal membuat file PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const activeMonthsWithData = useMemo(
    () => MONTH_FILTER_OPTIONS.filter((m) => (monthCounts[m.key] || 0) > 0),
    [monthCounts]
  );

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-100 bg-white/95 p-4 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0284e8]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari no. bukti, uraian, atau rekanan..."
              aria-label="Cari transaksi BKU"
              className="w-72 rounded-full border border-blue-200 bg-white py-2 pr-4 pl-9 text-xs text-[#07265c] placeholder:text-slate-400 shadow-2xs focus:border-[#0284e8] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-full border border-blue-100 bg-[#eef4fc] p-1">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'has_spj', label: 'Sudah SPJ' },
                { id: 'no_spj', label: 'Belum SPJ' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
                  filter === tab.id
                    ? 'border border-sky-300 bg-[#d8ecff] text-[#055ac8] shadow-2xs'
                    : 'text-[#4a628a] hover:text-[#07265c]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {ungeneratedCount > 0 && (
            <button
              type="button"
              onClick={async () => {
                setBatchGenerating(true);
                setActionError(null);
                try {
                  await onGenerateAllSpj();
                } catch (err) {
                  setActionError(
                    err instanceof Error ? err.message : 'Gagal membuat paket SPJ otomatis.'
                  );
                } finally {
                  setBatchGenerating(false);
                }
              }}
              disabled={batchGenerating}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0f8f79] to-[#0a6d5c] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(15,143,121,0.28)] hover:brightness-105 whitespace-nowrap transition-all"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {batchGenerating
                ? 'Membuat SPJ...'
                : `Buat Semua SPJ (${ungeneratedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPdfMenuOpen(true)}
            disabled={downloadingPdf || transactions.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-[#e8f4ff] px-4 py-2 text-xs font-semibold text-[#0552b5] hover:bg-[#d7ecff] whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {downloadingPdf ? 'Membuat PDF...' : 'Unduh PDF'}
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setDriveModalOpen(true)}
            disabled={spjPackages.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0552b5] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(2,132,232,0.3)] hover:brightness-105 whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CloudUpload className="h-3.5 w-3.5" />
            Ekspor ke Drive ({spjPackages.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setDeleteError(null);
              setClearIncludeRapbs(false);
              setDeleteConfirm({ mode: 'all' });
            }}
            disabled={transactions.length === 0 && rapbs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50/70 px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-100 whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus Semua Data
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#07327e] to-[#04235e] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(4,35,94,0.28)] hover:brightness-110 whitespace-nowrap transition-all"
          >
            <Plus className="h-4 w-4" />
            Catat Belanja BKU
          </button>
        </div>
      </div>

      {/* Menu Filter Bulan Transaksi (Januari – Desember) */}
      <div className="rounded-2xl border border-blue-100 bg-white p-4 shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#07265c]">
            <Calendar className="h-4 w-4 text-[#0284e8]" />
            <span>Filter Bulan Transaksi</span>
          </div>
          <div className="text-xs text-[#4a628a]">
            <span className="font-semibold text-[#07265c]">{getMonthLabel(selectedMonth)}</span>
            {' · '}
            <span className="font-mono tabular-nums">
              {filteredTransactions.length} transaksi
            </span>
            {' · '}
            <span className="font-mono font-bold tabular-nums text-[#07265c]">
              {formatRupiah(monthTotalBruto)}
            </span>
          </div>
        </div>
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Menu Bulan Transaksi BKU"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedMonth === 'all'}
            onClick={() => {
              setSelectedMonth('all');
              setMonthNotice(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
              selectedMonth === 'all'
                ? 'border-[#0f8f79] bg-gradient-to-r from-[#0f8f79] to-[#0a6d5c] text-white shadow-sm'
                : 'border-blue-200 bg-[#f8fbff] text-[#0b2a5b] hover:bg-[#eef4fc]'
            }`}
          >
            <span>Semua</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                selectedMonth === 'all'
                  ? 'bg-white/20 text-white'
                  : 'bg-white text-[#4a628a]'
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
                onClick={() => {
                  setSelectedMonth(m.key);
                  setMonthNotice(null);
                }}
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

      {monthNotice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span>{monthNotice}</span>
          <button
            type="button"
            onClick={() => setMonthNotice(null)}
            aria-label="Tutup pemberitahuan pindah bulan"
            className="rounded p-0.5 text-emerald-700 hover:bg-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {downloadSuccess && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span>{downloadSuccess}</span>
          <button
            type="button"
            onClick={() => setDownloadSuccess(null)}
            aria-label="Tutup pemberitahuan unduh PDF"
            className="rounded p-0.5 text-emerald-700 hover:bg-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {actionError && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Tutup pesan kesalahan"
            className="rounded p-0.5 text-red-600 hover:bg-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Ledger Data Table */}
      <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gradient-to-r from-[#0284e8] via-[#0566cc] to-[#044fa8] text-white">
              <tr>
                <th className="px-4 py-3.5 font-bold">Tanggal / Bukti</th>
                <th className="px-4 py-3.5 font-bold">Uraian &amp; Rekanan</th>
                <th className="px-4 py-3.5 text-right font-bold">Bruto</th>
                <th className="px-4 py-3.5 text-right font-bold">Pajak</th>
                <th className="px-4 py-3.5 text-right font-bold">Netto</th>
                <th className="px-4 py-3.5 font-bold">Status SPJ</th>
                <th className="px-4 py-3.5 text-right font-bold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-50">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-sm text-[#4a628a]">
                    {selectedMonth === 'all'
                      ? 'Tidak ada transaksi BKU yang sesuai filter pencarian.'
                      : `Belum ada transaksi BKU pada bulan ${getMonthLabel(selectedMonth)}.`}
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => {
                  const spj = spjByTx.get(tx.id);
                  const totalTax = sumTransactionTaxes(tx);
                  const txPph = tx.pph21 + tx.pph22 + tx.pph23;
                  const txPpd = tx.ppd || 0;
                  const txFmt = spj?.fakturFormat || tx.fakturFormat || resolveFakturFormat(tx);
                  return (
                    <tr key={tx.id} className="hover:bg-[#f8fbff]">
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <p className="font-mono font-bold text-[#07265c]">{tx.noBukti}</p>
                        <p className="mt-0.5 text-[11px] text-[#4a628a]">
                          {formatTanggalIndonesia(tx.tanggal)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-semibold text-[#07265c]">{tx.uraian}</p>
                        <p className="mt-0.5 text-[11px] text-[#4a628a]">
                          {(tx.namaPenyedia !== undefined ? tx.namaPenyedia : tx.penerima) ||
                          tx.penerima
                            ? `${(tx.namaPenyedia !== undefined ? tx.namaPenyedia : tx.penerima) || tx.penerima} · `
                            : ''}
                          <span className="font-mono">{tx.kodeRekening}</span>
                          {tx.items.length > 1
                            ? ` · ${tx.items.length} item belanja`
                            : tx.items[0]
                              ? ` · ${tx.items[0].volume} ${tx.items[0].satuan} @ ${formatRupiah(tx.items[0].hargaSatuan)}`
                              : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono font-semibold tabular-nums text-[#07265c] whitespace-nowrap">
                        {formatRupiah(tx.jumlahBruto)}
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                        <p className="font-semibold text-[#0b2a5b]">{formatRupiah(totalTax)}</p>
                        {(txPph > 0 || txPpd > 0 || tx.ppn > 0) && (
                          <p className="mt-0.5 font-sans text-[10px] text-[#4a628a]">
                            {[
                              txPph > 0 ? `PPh ${formatRupiah(txPph)}` : '',
                              txPpd > 0 ? `PPD ${formatRupiah(txPpd)}` : '',
                              tx.ppn > 0 ? `PPN ${formatRupiah(tx.ppn)}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        {txFmt === 'faktur_belanja' && (
                          <button
                            type="button"
                            onClick={() => openEditModal(tx, { focusTax: true })}
                            className="mt-0.5 font-sans text-[10px] font-semibold text-[#0284e8] hover:underline"
                          >
                            Input PPh / PPD
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono font-semibold tabular-nums text-[#0f8f79] whitespace-nowrap">
                        {formatRupiah(tx.jumlahNetto)}
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        {!spj ? (
                          <span className="text-slate-400">Belum dibuat SPJ</span>
                        ) : spj.pdfSavedAt ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0a6d5c]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Arsip PDF
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#055ac8]">
                            <FileText className="h-3.5 w-3.5" />
                            Siap Cetak
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right align-top whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(tx)}
                            aria-label={`Edit transaksi ${tx.noBukti}`}
                            className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-[#0b2a5b] hover:bg-[#f4f8fd] transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteConfirm({ mode: 'single', tx });
                            }}
                            aria-label={`Hapus transaksi ${tx.noBukti}`}
                            className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </button>
                          {!spj ? (
                            <button
                              type="button"
                              onClick={async () => {
                                setGeneratingId(tx.id);
                                setActionError(null);
                                try {
                                  await onGenerateSpj(tx.id);
                                } catch (err) {
                                  setActionError(
                                    err instanceof Error ? err.message : 'Gagal membuat paket SPJ.'
                                  );
                                } finally {
                                  setGeneratingId(null);
                                }
                              }}
                              disabled={generatingId === tx.id}
                              className="inline-flex items-center gap-1 rounded-full bg-[#0f8f79] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0a6d5c] transition-colors"
                            >
                              <FilePlus2 className="h-3.5 w-3.5" />
                              {generatingId === tx.id ? 'Membuat...' : 'Buat Paket SPJ'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenSpjDocument(spj.id)}
                              className="rounded-full border border-blue-200 bg-[#f4f8fd] px-3.5 py-1.5 text-xs font-semibold text-[#055ac8] hover:bg-sky-50 transition-colors"
                            >
                              Buka SPJ &amp; PDF
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit BKU Transaction Modal */}
      <TransactionFormModal
        open={showModal}
        editingTx={editingTx}
        linkedSpj={editingTx ? spjByTx.get(editingTx.id) : undefined}
        rapbs={rapbs}
        vendors={vendors}
        defaultDate={defaultCreateDate}
        nextBuktiNumber={transactions.length + 1}
        focusTax={focusTaxModal}
        onClose={() => {
          setShowModal(false);
          setEditingTx(null);
          setFocusTaxModal(false);
        }}
        onCreateTransaction={onCreateTransaction}
        onUpdateTransaction={onUpdateTransaction}
        onSaved={handleTransactionSaved}
      />
      {/* Delete Single / Delete All Confirmation Modal */}
      {deleteConfirm && typeof document !== 'undefined' && createPortal(
        <div
          className="no-print fixed inset-0 z-[80] flex items-center justify-center bg-[#02153b]/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-blue-100 bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="delete-modal-title" className="text-base font-bold text-[#07265c]">
                  {deleteConfirm.mode === 'single'
                    ? `Hapus Transaksi ${deleteConfirm.tx.noBukti}?`
                    : 'Hapus Seluruh Data BKU & SPJ?'}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[#4a628a]">
                  {deleteConfirm.mode === 'single' ? (
                    <>
                      Transaksi{' '}
                      <span className="font-semibold text-[#07265c]">
                        {deleteConfirm.tx.uraian}
                      </span>{' '}
                      ({formatRupiah(deleteConfirm.tx.jumlahBruto)}) beserta paket SPJ
                      (Kuitansi, BAST, dan Nota Pesanan) terkait akan dihapus permanen.
                    </>
                  ) : (
                    <>
                      Seluruh{' '}
                      <span className="font-semibold text-[#07265c]">
                        {transactions.length} transaksi BKU
                      </span>{' '}
                      dan{' '}
                      <span className="font-semibold text-[#07265c]">
                        {spjPackages.length} paket dokumen SPJ
                      </span>{' '}
                      akan dihapus. Tindakan ini tidak dapat dibatalkan.
                    </>
                  )}
                </p>

                {deleteConfirm.mode === 'all' && rapbs.length > 0 && (
                  <label className="mt-3 flex items-center gap-2 rounded-xl border border-blue-100 bg-[#f4f8fd] px-3 py-2 text-xs text-[#0b2a5b] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearIncludeRapbs}
                      onChange={(e) => setClearIncludeRapbs(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-blue-300 text-red-600 focus:ring-red-500"
                    />
                    <span>
                      Hapus juga seluruh pos anggaran RAPBS ({rapbs.length} item)
                    </span>
                  </label>
                )}

                {deleteError && (
                  <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                    {deleteError}
                  </div>
                )}

                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => {
                      setDeleteConfirm(null);
                      setDeleteError(null);
                    }}
                    className="rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-medium text-[#0b2a5b] hover:bg-[#f4f8fd]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleConfirmDelete}
                    className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deleting
                      ? 'Menghapus...'
                      : deleteConfirm.mode === 'single'
                        ? 'Ya, Hapus Transaksi'
                        : 'Ya, Hapus Semua Data'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {pdfMenuOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="no-print fixed inset-0 z-[80] flex items-center justify-center bg-[#02153b]/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pdf-menu-modal-title"
          onClick={() => setPdfMenuOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-blue-100 bg-gradient-to-r from-[#f0f7ff] to-white px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0284e8] to-[#0552b5] text-white shadow-sm">
                  <Download className="h-4 w-4" />
                </div>
                <div>
                  <h2 id="pdf-menu-modal-title" className="text-sm font-bold text-[#07265c]">
                    Unduh Laporan PDF
                  </h2>
                  <p className="text-[11px] text-[#4a628a]">
                    Pilih jenis dan periode dokumen yang ingin diunduh.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPdfMenuOpen(false)}
                aria-label="Tutup menu unduh PDF"
                className="rounded-lg p-1.5 text-[#4a628a] hover:bg-blue-50 hover:text-[#07265c]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
              {/* Buku Kas Umum */}
              <div>
                <p className="mb-2 text-[11px] font-bold tracking-wider uppercase text-[#4a628a]">
                  Buku Kas Umum &amp; Status SPJ
                </p>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadLedgerPdf('bku', 'all')}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-blue-200 bg-[#f4f8fd] px-4 py-3 text-left text-xs font-semibold text-[#07265c] transition-colors hover:border-sky-400 hover:bg-sky-50"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Download className="h-4 w-4 text-[#0284e8]" />
                      Semua Transaksi BKU (PDF)
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#4a628a]">
                      {transactions.length} trx
                    </span>
                  </button>

                  {selectedMonth !== 'all' && (
                    <button
                      type="button"
                      onClick={() => handleDownloadLedgerPdf('bku', 'month', selectedMonth)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-sky-300 bg-[#e8f4ff] px-4 py-3 text-left text-xs font-semibold text-[#0552b5] transition-colors hover:bg-[#d7ecff]"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Calendar className="h-4 w-4 text-[#0284e8]" />
                        Bulan {getMonthLabel(selectedMonth)} (PDF)
                      </span>
                      <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#0552b5]">
                        {monthCounts[selectedMonth] || 0} trx
                      </span>
                    </button>
                  )}
                </div>

                {activeMonthsWithData.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-[11px] font-semibold text-[#4a628a]">
                      Atau unduh BKU per bulan:
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {activeMonthsWithData.map((m) => (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => handleDownloadLedgerPdf('bku', 'month', m.key)}
                          className="rounded-xl border border-blue-100 bg-white px-3 py-2 text-center text-xs font-semibold text-[#07265c] transition-colors hover:border-sky-300 hover:bg-sky-50"
                        >
                          <span>{m.label}</span>
                          <span className="ml-1 font-mono text-[10px] font-normal text-[#4a628a]">
                            ({monthCounts[m.key] || 0})
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-blue-100" />

              {/* Rekapitulasi Pajak */}
              <div>
                <p className="mb-2 text-[11px] font-bold tracking-wider uppercase text-[#4a628a]">
                  Rekapitulasi Pajak
                </p>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadLedgerPdf(
                        'tax',
                        selectedMonth === 'all' ? 'all' : 'month',
                        selectedMonth === 'all' ? undefined : selectedMonth
                      )
                    }
                    className="flex w-full items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-left text-xs font-semibold text-[#065f46] transition-colors hover:bg-emerald-100"
                  >
                    <ReceiptText className="h-4 w-4 text-[#0f8f79]" />
                    <span>
                      {selectedMonth === 'all'
                        ? 'Rekap Pajak Semua Transaksi (PDF)'
                        : `Rekap Pajak Bulan ${getMonthLabel(selectedMonth)} (PDF)`}
                    </span>
                  </button>

                  {selectedMonth !== 'all' && (
                    <button
                      type="button"
                      onClick={() => handleDownloadLedgerPdf('tax', 'all')}
                      className="flex w-full items-center gap-2.5 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-left text-xs font-semibold text-[#0b2a5b] transition-colors hover:bg-[#f0f7ff]"
                    >
                      <ReceiptText className="h-4 w-4 text-[#0284e8]" />
                      <span>Rekap Pajak Semua Bulan (PDF)</span>
                    </button>
                  )}

                  {onOpenTaxRecap && (
                    <button
                      type="button"
                      onClick={() => {
                        setPdfMenuOpen(false);
                        onOpenTaxRecap();
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#f4f8fd] px-4 py-2.5 text-xs font-semibold text-[#055ac8] transition-colors hover:bg-sky-100"
                    >
                      Buka Menu Rekap Pajak →
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      <GoogleDriveExportModal
        open={driveModalOpen}
        onClose={() => setDriveModalOpen(false)}
        spjList={spjPackages}
        defaultScope="all_bundles"
        onSavePdfArchive={onSavePdfArchive}
      />
    </div>
  );
};
