import React, { useMemo, useRef, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  CloudUpload,
  FilePlus2,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BkuTransaction,
  FakturFormat,
  JenisBelanja,
  RapbsItem,
  SpjDocumentPackage,
  SpjLineItem,
  VendorPartner,
} from '../types/bos';
import {
  computeTransactionTaxes,
  deduplicateRapbsOptions,
  formatRupiah,
  formatTanggalIndonesia,
  generateDocumentNumbers,
  normalizeSpjLineItems,
  resolveFakturFormat,
  shiftIsoDate,
  sortBkuTransactions,
  sumTransactionTaxes,
  type TransactionUpdateInput,
} from '../utils/bosLogic';
import { GoogleDriveExportModal } from './GoogleDriveExportModal';

const SATUAN_OPTIONS = [
  'Paket',
  'Lembar',
  'Rim',
  'Hari',
  'Orang',
  'Buah',
  'Unit',
  'Pcs',
  'Set',
  'Dus',
  'Kotak',
  'Botol',
  'Buku',
  'Eks',
  'Meter',
  'Roll',
  'Kegiatan',
  'Bulan',
  'Kali',
  'Jam',
] as const;

interface TransactionsLedgerProps {
  transactions: BkuTransaction[];
  spjPackages: SpjDocumentPackage[];
  rapbs: RapbsItem[];
  vendors?: VendorPartner[];
  onCreateTransaction: (payload: {
    tanggal: string;
    noBukti: string;
    kodeKegiatan: string;
    kodeRekening: string;
    uraian: string;
    penerima: string;
    alamatPenerima: string;
    npwpPenerima: string;
    jumlahBruto: number;
    jenisBelanja: JenisBelanja;
    fakturFormat?: FakturFormat;
    items?: SpjLineItem[];
    autoCreateSpj: boolean;
    nomorNotaPesanan?: string;
    tanggalNotaPesanan?: string;
    nomorFaktur?: string;
    tanggalFaktur?: string;
    nomorBast?: string;
    tanggalBast?: string;
    tanggalLunasBayar?: string;
    ppn?: number;
    pph21?: number;
    pph22?: number;
    pph23?: number;
    ppd?: number;
    pajakManual?: boolean;
  }) => Promise<void>;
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
  transactions,
  spjPackages,
  rapbs,
  vendors = [],
  onCreateTransaction,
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
  const [showModal, setShowModal] = useState(false);
  const [editingTx, setEditingTx] = useState<BkuTransaction | null>(null);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [batchGenerating, setBatchGenerating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [driveModalOpen, setDriveModalOpen] = useState(false);

  // Delete confirmation modal state
  const [deleteConfirm, setDeleteConfirm] = useState<
    { mode: 'single'; tx: BkuTransaction } | { mode: 'all' } | null
  >(null);
  const [clearIncludeRapbs, setClearIncludeRapbs] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Transaction form state (shared for Create & Edit)
  const [tanggal, setTanggal] = useState('2026-03-20');
  const [tanggalLunasBayar, setTanggalLunasBayar] = useState('2026-03-20');
  const [noBukti, setNoBukti] = useState('');
  const [nomorNotaPesanan, setNomorNotaPesanan] = useState('');
  const [tanggalNotaPesanan, setTanggalNotaPesanan] = useState('');
  const [nomorFaktur, setNomorFaktur] = useState('');
  const [tanggalFaktur, setTanggalFaktur] = useState('');
  const [nomorBast, setNomorBast] = useState('');
  const [tanggalBast, setTanggalBast] = useState('');
  const [kodeKegiatan, setKodeKegiatan] = useState(rapbs[0]?.kodeKegiatan || '03.03.01');
  const [kodeRekening, setKodeRekening] = useState(rapbs[0]?.kodeRekening || '5.1.02.01.0001');
  const [uraian, setUraian] = useState('');
  const [penerima, setPenerima] = useState('');
  const [alamatPenerima, setAlamatPenerima] = useState('');
  const [npwpPenerima, setNpwpPenerima] = useState('');
  const [selectedVendorId, setSelectedVendorId] = useState('');
  const [jumlahBruto, setJumlahBruto] = useState('');
  const [jenisBelanja, setJenisBelanja] = useState<JenisBelanja>('barang');
  const [fakturFormat, setFakturFormat] = useState<FakturFormat>('faktur_belanja');
  const [fakturFormatTouched, setFakturFormatTouched] = useState(false);
  const [items, setItems] = useState<SpjLineItem[]>([]);
  const [customSatuanRows, setCustomSatuanRows] = useState<Record<number, boolean>>({});
  const [pajakManual, setPajakManual] = useState(false);
  const [manualPphType, setManualPphType] = useState<'pph22' | 'pph23' | 'pph21'>('pph22');
  const [manualPphValue, setManualPphValue] = useState('0');
  const [manualPpdValue, setManualPpdValue] = useState('0');
  const [manualPpnValue, setManualPpnValue] = useState('0');
  const taxSectionRef = useRef<HTMLDivElement | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const spjByTx = useMemo(() => {
    const map = new Map<string, SpjDocumentPackage>();
    for (const s of spjPackages) {
      map.set(s.transactionId, s);
    }
    return map;
  }, [spjPackages]);

  const uniqueRapbsOptions = useMemo(() => deduplicateRapbsOptions(rapbs), [rapbs]);

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === selectedVendorId) || null,
    [vendors, selectedVendorId]
  );

  const vendorNameSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const v of vendors) {
      for (const candidate of [v.namaUsaha, v.namaPenerima]) {
        const clean = (candidate || '').trim();
        if (!clean || seen.has(clean.toLowerCase())) continue;
        seen.add(clean.toLowerCase());
        list.push(clean);
      }
    }
    return list;
  }, [vendors]);

  const vendorAddressSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ id: string; label: string; alamat: string; vendor: VendorPartner }> = [];
    for (const v of vendors) {
      const clean = (v.alamat || '').trim();
      if (!clean || clean === '-' || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      list.push({
        id: v.id,
        label: v.namaUsaha ? `${v.namaUsaha} — ${clean}` : clean,
        alamat: clean,
        vendor: v,
      });
    }
    return list;
  }, [vendors]);

  const handleSelectVendor = (vendorId: string) => {
    setSelectedVendorId(vendorId);
    const chosen = vendors.find((v) => v.id === vendorId);
    if (!chosen) return;
    setPenerima(chosen.namaUsaha || chosen.namaPenerima);
    setAlamatPenerima(chosen.alamat && chosen.alamat !== '-' ? chosen.alamat : '');
    setNpwpPenerima(chosen.npwp && chosen.npwp !== '-' ? chosen.npwp : '');
  };

  const openCreateModal = () => {
    const defaultDate = '2026-03-20';
    setEditingTx(null);
    setFormError(null);
    setSelectedVendorId('');
    setTanggal(defaultDate);
    setTanggalLunasBayar(defaultDate);
    setNoBukti('');
    setNomorNotaPesanan('');
    setTanggalNotaPesanan(shiftIsoDate(defaultDate, -3));
    setNomorFaktur('');
    setTanggalFaktur(shiftIsoDate(defaultDate, -1));
    setNomorBast('');
    setTanggalBast(shiftIsoDate(defaultDate, -1));
    setKodeKegiatan(rapbs[0]?.kodeKegiatan || '03.03.01');
    setKodeRekening(rapbs[0]?.kodeRekening || '5.1.02.01.0001');
    setUraian('');
    setPenerima('');
    setAlamatPenerima('');
    setNpwpPenerima('');
    setJumlahBruto('');
    setJenisBelanja('barang');
    setFakturFormat('faktur_belanja');
    setFakturFormatTouched(false);
    setItems([
      {
        namaBarang: '',
        spesifikasi: '',
        volume: 1,
        satuan: 'Paket',
        hargaSatuan: 0,
        jumlah: 0,
      },
    ]);
    setCustomSatuanRows({});
    setPajakManual(false);
    setManualPphType('pph22');
    setManualPphValue('0');
    setManualPpdValue('0');
    setManualPpnValue('0');
    setShowModal(true);
  };

  const openEditModal = (tx: BkuTransaction, options?: { focusTax?: boolean }) => {
    const linkedSpj = spjByTx.get(tx.id);
    const fallbackNums = generateDocumentNumbers(tx.noBukti, tx.tanggal, 1);
    const sourceItems =
      linkedSpj?.items && linkedSpj.items.length > 0
        ? linkedSpj.items
        : tx.items && tx.items.length > 0
          ? tx.items
          : [
              {
                namaBarang: tx.uraian,
                spesifikasi: 'Sesuai nota transaksi BKU',
                volume: 1,
                satuan: 'Paket',
                hargaSatuan: tx.jumlahBruto,
                jumlah: tx.jumlahBruto,
              },
            ];

    setEditingTx(tx);
    setFormError(null);
    setTanggal(tx.tanggal);
    setTanggalLunasBayar(
      linkedSpj?.tanggalLunasBayar || tx.tanggalLunasBayar || tx.tanggal
    );
    setNoBukti(tx.noBukti);
    setNomorNotaPesanan(
      linkedSpj?.nomorNotaPesanan ||
        tx.nomorNotaPesanan ||
        fallbackNums.nomorNotaPesanan
    );
    setTanggalNotaPesanan(
      linkedSpj?.tanggalNotaPesanan ||
        tx.tanggalNotaPesanan ||
        shiftIsoDate(tx.tanggal, -3)
    );
    setNomorFaktur(
      linkedSpj?.nomorFaktur || tx.nomorFaktur || fallbackNums.nomorFaktur
    );
    setTanggalFaktur(
      linkedSpj?.tanggalFaktur ||
        tx.tanggalFaktur ||
        linkedSpj?.tanggalBast ||
        tx.tanggalBast ||
        shiftIsoDate(tx.tanggal, -1)
    );
    setNomorBast(
      linkedSpj?.nomorBast || tx.nomorBast || fallbackNums.nomorBast
    );
    setTanggalBast(
      linkedSpj?.tanggalBast || tx.tanggalBast || shiftIsoDate(tx.tanggal, -1)
    );
    setKodeKegiatan(tx.kodeKegiatan);
    setKodeRekening(tx.kodeRekening);
    setUraian(tx.uraian);
    setPenerima(tx.penerima);
    setAlamatPenerima(tx.alamatPenerima || '');
    setNpwpPenerima(tx.npwpPenerima && tx.npwpPenerima !== '-' ? tx.npwpPenerima : '');
    const matchedVendor = vendors.find(
      (v) =>
        v.namaUsaha.trim().toLowerCase() === tx.penerima.trim().toLowerCase() ||
        v.namaPenerima.trim().toLowerCase() === tx.penerima.trim().toLowerCase()
    );
    setSelectedVendorId(matchedVendor?.id || '');
    setJumlahBruto(String(tx.jumlahBruto));
    setJenisBelanja(tx.jenisBelanja);
    setFakturFormat(linkedSpj?.fakturFormat || tx.fakturFormat || resolveFakturFormat(tx));
    setFakturFormatTouched(true);
    setItems(
      sourceItems.map((it) => ({
        namaBarang: it.namaBarang || tx.uraian,
        spesifikasi: it.spesifikasi || '',
        volume: Number(it.volume) > 0 ? Number(it.volume) : 1,
        satuan: it.satuan || 'Paket',
        hargaSatuan: Math.round(Number(it.hargaSatuan) || 0),
        jumlah: Math.round(
          (Number(it.volume) > 0 ? Number(it.volume) : 1) *
            (Number(it.hargaSatuan) || 0)
        ),
        ...(it.jabatanPeran ? { jabatanPeran: it.jabatanPeran } : {}),
        ...(it.nipGolongan ? { nipGolongan: it.nipGolongan } : {}),
        ...(it.tujuanTanggal ? { tujuanTanggal: it.tujuanTanggal } : {}),
        ...(it.pajakPph21 !== undefined ? { pajakPph21: Number(it.pajakPph21) || 0 } : {}),
      }))
    );
    setCustomSatuanRows({});
    const detectedPphType: 'pph22' | 'pph23' | 'pph21' =
      tx.pph23 > 0
        ? 'pph23'
        : tx.pph21 > 0
          ? 'pph21'
          : tx.pph22 > 0
            ? 'pph22'
            : tx.jenisBelanja === 'jasa'
              ? 'pph23'
              : 'pph22';
    const detectedPphVal =
      detectedPphType === 'pph23'
        ? tx.pph23
        : detectedPphType === 'pph21'
          ? tx.pph21
          : tx.pph22;
    const shouldEnableManual = Boolean(
      tx.pajakManual || (tx.ppd || 0) > 0 || options?.focusTax
    );
    setPajakManual(shouldEnableManual);
    setManualPphType(detectedPphType);
    setManualPphValue(String(detectedPphVal || 0));
    setManualPpdValue(String(tx.ppd || 0));
    setManualPpnValue(String(tx.ppn || 0));
    setShowModal(true);

    if (options?.focusTax) {
      window.setTimeout(() => {
        taxSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    }
  };

  const itemsTotal = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.jumlah) || 0), 0),
    [items]
  );

  const handleUpdateItem = (
    index: number,
    patch: Partial<SpjLineItem>,
    syncBruto = false
  ) => {
    setItems((prev) => {
      const next = prev.map((it, idx) => {
        if (idx !== index) return it;
        const merged = { ...it, ...patch };
        const vol = Number.isFinite(Number(merged.volume)) ? Math.max(0, Number(merged.volume)) : 0;
        const harga = Number.isFinite(Number(merged.hargaSatuan))
          ? Math.max(0, Math.round(Number(merged.hargaSatuan)))
          : 0;
        return {
          ...merged,
          volume: vol,
          hargaSatuan: harga,
          jumlah: Math.round(vol * harga),
        };
      });
      if (syncBruto) {
        const nextTotal = next.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0);
        if (nextTotal > 0) {
          setJumlahBruto(String(nextTotal));
        }
      }
      return next;
    });
  };

  const handleAddItemRow = () => {
    const defaultSatuan =
      fakturFormat === 'honorarium'
        ? 'Bulan'
        : fakturFormat === 'sppd' || fakturFormat === 'jasa_upah'
          ? 'Hari'
          : 'Paket';
    setItems((prev) => [
      ...prev,
      {
        namaBarang: '',
        spesifikasi: '',
        volume: 1,
        satuan: defaultSatuan,
        hargaSatuan: 0,
        jumlah: 0,
        ...(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah' ? { pajakPph21: 0 } : {}),
      },
    ]);
  };

  const handleRemoveItemRow = (index: number) => {
    setItems((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, idx) => idx !== index);
      const nextTotal = next.reduce((sum, item) => sum + (Number(item.jumlah) || 0), 0);
      if (nextTotal > 0) {
        setJumlahBruto(String(nextTotal));
      }
      return next;
    });
    setCustomSatuanRows({});
  };

  const ungeneratedCount = transactions.filter((t) => !spjByTx.has(t.id)).length;

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = transactions.filter((tx) => {
      const spj = spjByTx.get(tx.id);
      if (filter === 'no_spj' && spj) return false;
      if (filter === 'has_spj' && !spj) return false;
      if (!q) return true;
      return (
        tx.noBukti.toLowerCase().includes(q) ||
        tx.uraian.toLowerCase().includes(q) ||
        tx.penerima.toLowerCase().includes(q) ||
        tx.kodeRekening.toLowerCase().includes(q)
      );
    });
    return sortBkuTransactions(matched);
  }, [transactions, spjByTx, filter, search]);

  const manualPphNum = Math.max(0, Math.round(Number(manualPphValue) || 0));
  const manualPpdNum = Math.max(0, Math.round(Number(manualPpdValue) || 0));
  const manualPpnNum = Math.max(0, Math.round(Number(manualPpnValue) || 0));

  const autoTaxPreview = computeTransactionTaxes(
    Number(jumlahBruto) || 0,
    jenisBelanja,
    Boolean(npwpPenerima.trim() && npwpPenerima.trim() !== '-'),
    fakturFormat,
    items
  );

  const liveTaxPreview = computeTransactionTaxes(
    Number(jumlahBruto) || 0,
    jenisBelanja,
    Boolean(npwpPenerima.trim() && npwpPenerima.trim() !== '-'),
    fakturFormat,
    items,
    fakturFormat === 'faktur_belanja' && pajakManual
      ? {
          pajakManual: true,
          ppn: manualPpnNum,
          pph21: manualPphType === 'pph21' ? manualPphNum : 0,
          pph22: manualPphType === 'pph22' ? manualPphNum : 0,
          pph23: manualPphType === 'pph23' ? manualPphNum : 0,
          ppd: manualPpdNum,
        }
      : undefined
  );

  const handleEnableManualTax = () => {
    const defaultType: 'pph22' | 'pph23' | 'pph21' =
      jenisBelanja === 'jasa' ? 'pph23' : 'pph22';
    const currentAutoPph =
      defaultType === 'pph23' ? autoTaxPreview.pph23 : autoTaxPreview.pph22;
    setManualPphType(defaultType);
    if (!pajakManual) {
      setManualPphValue(String(currentAutoPph || 0));
      setManualPpnValue(String(autoTaxPreview.ppn || 0));
    }
    setPajakManual(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const brutoNum = Number(jumlahBruto);
    if (!uraian.trim() || !penerima.trim() || !Number.isFinite(brutoNum) || brutoNum <= 0) {
      setFormError('Uraian belanja, nama penerima/rekanan, dan nominal bruto wajib diisi.');
      return;
    }

    const preparedItems = normalizeSpjLineItems(
      items.length > 0
        ? items.map((it, idx) =>
            idx === 0 && items.length === 1 && !it.namaBarang.trim() && it.hargaSatuan === 0
              ? { ...it, namaBarang: uraian.trim(), hargaSatuan: brutoNum }
              : it
          )
        : [
            {
              namaBarang: uraian.trim(),
              spesifikasi: 'Sesuai nota transaksi BKU',
              volume: 1,
              satuan: 'Paket',
              hargaSatuan: brutoNum,
              jumlah: brutoNum,
            },
          ],
      uraian.trim()
    );

    setSubmitting(true);
    try {
      const taxPayload =
        fakturFormat === 'faktur_belanja'
          ? pajakManual
            ? {
                pajakManual: true,
                ppn: manualPpnNum,
                pph21: manualPphType === 'pph21' ? manualPphNum : 0,
                pph22: manualPphType === 'pph22' ? manualPphNum : 0,
                pph23: manualPphType === 'pph23' ? manualPphNum : 0,
                ppd: manualPpdNum,
              }
            : {
                pajakManual: false,
                ppd: 0,
              }
          : {};

      if (editingTx) {
        await onUpdateTransaction(editingTx.id, {
          tanggal,
          tanggalLunasBayar: tanggalLunasBayar.trim() || tanggal,
          noBukti: noBukti.trim() || editingTx.noBukti,
          nomorNotaPesanan: nomorNotaPesanan.trim() || undefined,
          tanggalNotaPesanan: tanggalNotaPesanan.trim() || undefined,
          nomorFaktur: nomorFaktur.trim() || undefined,
          tanggalFaktur: tanggalFaktur.trim() || undefined,
          nomorBast: nomorBast.trim() || undefined,
          tanggalBast: tanggalBast.trim() || undefined,
          kodeKegiatan: kodeKegiatan.trim() || editingTx.kodeKegiatan,
          kodeRekening: kodeRekening.trim() || editingTx.kodeRekening,
          uraian: uraian.trim(),
          penerima: penerima.trim(),
          alamatPenerima: alamatPenerima.trim() || 'Alamat Mitra Terdaftar',
          npwpPenerima: npwpPenerima.trim() || '-',
          jumlahBruto: brutoNum,
          jenisBelanja,
          fakturFormat,
          items: preparedItems,
          ...taxPayload,
        });
      } else {
        await onCreateTransaction({
          tanggal,
          tanggalLunasBayar: tanggalLunasBayar.trim() || tanggal,
          noBukti: noBukti.trim() || `BKU-${String(transactions.length + 1).padStart(3, '0')}`,
          nomorNotaPesanan: nomorNotaPesanan.trim() || undefined,
          tanggalNotaPesanan: tanggalNotaPesanan.trim() || undefined,
          nomorFaktur: nomorFaktur.trim() || undefined,
          tanggalFaktur: tanggalFaktur.trim() || undefined,
          nomorBast: nomorBast.trim() || undefined,
          tanggalBast: tanggalBast.trim() || undefined,
          kodeKegiatan,
          kodeRekening,
          uraian: uraian.trim(),
          penerima: penerima.trim(),
          alamatPenerima: alamatPenerima.trim() || 'Alamat Mitra Terdaftar',
          npwpPenerima: npwpPenerima.trim() || '-',
          jumlahBruto: brutoNum,
          jenisBelanja,
          fakturFormat,
          items: preparedItems,
          autoCreateSpj: true,
          ...taxPayload,
        });
      }
      setShowModal(false);
      setEditingTx(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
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

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari no. bukti, uraian, atau rekanan..."
              aria-label="Cari transaksi BKU"
              className="w-72 rounded-lg border border-slate-300 py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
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
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap transition-colors"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {batchGenerating
                ? 'Membuat SPJ...'
                : `Buat Semua SPJ (${ungeneratedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setDriveModalOpen(true)}
            disabled={spjPackages.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50"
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus Semua Data
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap transition-colors"
          >
            <Plus className="h-4 w-4" />
            Catat Belanja BKU
          </button>
        </div>
      </div>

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
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Tanggal / Bukti</th>
                <th className="px-4 py-3 font-semibold">Uraian &amp; Rekanan</th>
                <th className="px-4 py-3 text-right font-semibold">Bruto</th>
                <th className="px-4 py-3 text-right font-semibold">Pajak</th>
                <th className="px-4 py-3 text-right font-semibold">Netto</th>
                <th className="px-4 py-3 font-semibold">Status SPJ</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-sm text-slate-500">
                    Tidak ada transaksi BKU yang sesuai filter pencarian.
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
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <p className="font-mono font-semibold text-slate-900">{tx.noBukti}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatTanggalIndonesia(tx.tanggal)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-medium text-slate-900">{tx.uraian}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {tx.penerima} ·{' '}
                          <span className="font-mono">{tx.kodeRekening}</span>
                          {tx.items.length > 1
                            ? ` · ${tx.items.length} item belanja`
                            : tx.items[0]
                              ? ` · ${tx.items[0].volume} ${tx.items[0].satuan} @ ${formatRupiah(tx.items[0].hargaSatuan)}`
                              : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatRupiah(tx.jumlahBruto)}
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        <p className="font-medium text-slate-800">{formatRupiah(totalTax)}</p>
                        {(txPph > 0 || txPpd > 0 || tx.ppn > 0) && (
                          <p className="mt-0.5 font-sans text-[10px] text-slate-500">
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
                            className="mt-0.5 font-sans text-[10px] font-semibold text-teal-700 hover:underline"
                          >
                            Input PPh / PPD
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right align-top font-mono font-medium tabular-nums text-teal-800 whitespace-nowrap">
                        {formatRupiah(tx.jumlahNetto)}
                      </td>
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        {!spj ? (
                          <span className="text-slate-400">Belum dibuat SPJ</span>
                        ) : spj.pdfSavedAt ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Arsip PDF
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-teal-700">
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
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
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
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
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
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 transition-colors"
                            >
                              <FilePlus2 className="h-3.5 w-3.5" />
                              {generatingId === tx.id ? 'Membuat...' : 'Buat Paket SPJ'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenSpjDocument(spj.id)}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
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
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bku-modal-title"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 id="bku-modal-title" className="text-base font-semibold text-slate-900">
                  {editingTx
                    ? `Edit Transaksi BKU (${editingTx.noBukti})`
                    : 'Catat Pengeluaran BKU & Buat SPJ Otomatis'}
                </h2>
                <p className="text-xs text-slate-500">
                  {editingTx
                    ? 'Perubahan otomatis memperbarui pajak BOS serta nomor & tanggal pada Kuitansi, BAST, dan Nota Pesanan.'
                    : 'Menghasilkan Kuitansi, BAST, dan Nota Pesanan beserta perhitungan pajak BOS otomatis.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setEditingTx(null);
                }}
                aria-label="Tutup form belanja"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="space-y-4 overflow-y-auto p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="tx-tanggal" className="mb-1 block text-xs font-medium text-slate-700">
                    Tanggal Transaksi
                  </label>
                  <input
                    id="tx-tanggal"
                    type="date"
                    value={tanggal}
                    onChange={(e) => setTanggal(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="tx-tanggal-lunas" className="mb-1 block text-xs font-medium text-slate-700">
                    Tanggal Lunas Bayar
                  </label>
                  <input
                    id="tx-tanggal-lunas"
                    type="date"
                    value={tanggalLunasBayar}
                    onChange={(e) => setTanggalLunasBayar(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="tx-bukti" className="mb-1 block text-xs font-medium text-slate-700">
                    No. Bukti BKU
                  </label>
                  <input
                    id="tx-bukti"
                    type="text"
                    value={noBukti}
                    onChange={(e) => setNoBukti(e.target.value)}
                    placeholder={`BKU-${String(transactions.length + 1).padStart(3, '0')}`}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Penomoran &amp; Tanggal Dokumen SPJ (Nota Pesanan, Faktur &amp; BAST)
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="tx-nomor-nota" className="mb-1 block text-xs font-medium text-slate-700">
                      Nomor Nota Pesanan
                    </label>
                    <input
                      id="tx-nomor-nota"
                      type="text"
                      value={nomorNotaPesanan}
                      onChange={(e) => setNomorNotaPesanan(e.target.value)}
                      placeholder="Otomatis (NP/001/BOS/...)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tx-tanggal-nota" className="mb-1 block text-xs font-medium text-slate-700">
                      Tanggal Nota Pesanan
                    </label>
                    <input
                      id="tx-tanggal-nota"
                      type="date"
                      value={tanggalNotaPesanan}
                      onChange={(e) => setTanggalNotaPesanan(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tx-nomor-faktur" className="mb-1 block text-xs font-medium text-slate-700">
                      Nomor Faktur Belanja
                    </label>
                    <input
                      id="tx-nomor-faktur"
                      type="text"
                      value={nomorFaktur}
                      onChange={(e) => setNomorFaktur(e.target.value)}
                      placeholder="Otomatis (FKT/001/BOS/...)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tx-tanggal-faktur" className="mb-1 block text-xs font-medium text-slate-700">
                      Tanggal Faktur Belanja
                    </label>
                    <input
                      id="tx-tanggal-faktur"
                      type="date"
                      value={tanggalFaktur}
                      onChange={(e) => setTanggalFaktur(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tx-nomor-bast" className="mb-1 block text-xs font-medium text-slate-700">
                      Nomor BAST
                    </label>
                    <input
                      id="tx-nomor-bast"
                      type="text"
                      value={nomorBast}
                      onChange={(e) => setNomorBast(e.target.value)}
                      placeholder="Otomatis (BAST/001/BOS/...)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="tx-tanggal-bast" className="mb-1 block text-xs font-medium text-slate-700">
                      Tanggal BAST
                    </label>
                    <input
                      id="tx-tanggal-bast"
                      type="date"
                      value={tanggalBast}
                      onChange={(e) => setTanggalBast(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="tx-jenis" className="mb-1 block text-xs font-medium text-slate-700">
                    Jenis Belanja
                  </label>
                  <select
                    id="tx-jenis"
                    value={jenisBelanja}
                    onChange={(e) => setJenisBelanja(e.target.value as JenisBelanja)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="barang">Belanja Barang / Habis Pakai</option>
                    <option value="modal">Belanja Modal / Peralatan</option>
                    <option value="jasa">Belanja Jasa / Servis / Honorarium</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="tx-faktur-format" className="mb-1 block text-xs font-medium text-slate-700">
                    Format Faktur / Daftar Penerimaan
                  </label>
                  <select
                    id="tx-faktur-format"
                    value={fakturFormat}
                    onChange={(e) => {
                      const nextFmt = e.target.value as FakturFormat;
                      setFakturFormat(nextFmt);
                      setFakturFormatTouched(true);
                      if (
                        nextFmt === 'honorarium' ||
                        nextFmt === 'sppd' ||
                        nextFmt === 'jasa_upah'
                      ) {
                        setJenisBelanja('jasa');
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="faktur_belanja">Faktur Belanja Barang / Jasa</option>
                    <option value="honorarium">Daftar Penerimaan Honorarium</option>
                    <option value="sppd">Daftar Penerimaan Biaya SPPD</option>
                    <option value="jasa_upah">Daftar Penerimaan Jasa / Upah</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="tx-kegiatan" className="mb-1 block text-xs font-medium text-slate-700">
                    Kode Kegiatan
                  </label>
                  <input
                    id="tx-kegiatan"
                    type="text"
                    value={kodeKegiatan}
                    onChange={(e) => setKodeKegiatan(e.target.value)}
                    placeholder="03.03.01"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="tx-rekening" className="mb-1 block text-xs font-medium text-slate-700">
                    Kode Rekening
                  </label>
                  <input
                    id="tx-rekening"
                    type="text"
                    value={kodeRekening}
                    onChange={(e) => setKodeRekening(e.target.value)}
                    placeholder="5.1.02.01.0001"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              {uniqueRapbsOptions.length > 0 && (
                <div>
                  <label htmlFor="tx-rapbs" className="mb-1 block text-xs font-medium text-slate-700">
                    Pilih Cepat dari Pos RAPBS (Opsional)
                  </label>
                  <select
                    id="tx-rapbs"
                    value={
                      uniqueRapbsOptions.some(
                        (r) =>
                          r.kodeKegiatan === kodeKegiatan.trim() &&
                          r.kodeRekening === kodeRekening.trim()
                      )
                        ? `${kodeKegiatan.trim()}|${kodeRekening.trim()}`
                        : ''
                    }
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const [keg, rek] = e.target.value.split('|');
                      setKodeKegiatan(keg);
                      setKodeRekening(rek);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="">— Pertahankan kode saat ini ({kodeKegiatan} · {kodeRekening}) —</option>
                    {uniqueRapbsOptions.map((r) => (
                      <option key={`${r.kodeKegiatan}|${r.kodeRekening}`} value={`${r.kodeKegiatan}|${r.kodeRekening}`}>
                        {r.kodeKegiatan} · {r.kodeRekening} — {r.namaKegiatan}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="tx-uraian" className="mb-1 block text-xs font-medium text-slate-700">
                  Uraian Pembelian / Kegiatan
                </label>
                <input
                  id="tx-uraian"
                  type="text"
                  value={uraian}
                  onChange={(e) => {
                    const nextUraian = e.target.value;
                    if (!fakturFormatTouched) {
                      const detected = resolveFakturFormat({
                        fakturFormat: undefined,
                        uraian: nextUraian,
                      });
                      setFakturFormat(detected);
                      if (
                        detected === 'honorarium' ||
                        detected === 'sppd' ||
                        detected === 'jasa_upah'
                      ) {
                        setJenisBelanja('jasa');
                      }
                    }
                    if (
                      items.length === 1 &&
                      (!items[0].namaBarang.trim() || items[0].namaBarang === uraian)
                    ) {
                      handleUpdateItem(0, { namaBarang: nextUraian }, false);
                    }
                    setUraian(nextUraian);
                  }}
                  placeholder="Contoh: Honorarium Guru Honorer / Biaya Perjalanan Dinas (SPPD) / Pengadaan ATK"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              {vendors.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <label
                    htmlFor="tx-vendor-select"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Pilih Penyedia / Rekanan Tersimpan (Opsional)
                  </label>
                  <select
                    id="tx-vendor-select"
                    value={selectedVendorId}
                    onChange={(e) => handleSelectVendor(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="">
                      — Pilih PT/CV/Toko/Penerima untuk mengisi otomatis nama, alamat &amp; NPWP —
                    </option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.namaUsaha}
                        {v.namaPenerima && v.namaPenerima !== v.namaUsaha
                          ? ` (${v.namaPenerima})`
                          : ''}
                        {v.alamat && v.alamat !== '-' ? ` — ${v.alamat}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="tx-penerima" className="mb-1 block text-xs font-medium text-slate-700">
                    Nama Rekanan / Toko / Penerima
                  </label>
                  <input
                    id="tx-penerima"
                    type="text"
                    list="tx-vendor-penerima-list"
                    value={penerima}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPenerima(val);
                      const exact = vendors.find(
                        (v) =>
                          v.namaUsaha.trim().toLowerCase() === val.trim().toLowerCase() ||
                          v.namaPenerima.trim().toLowerCase() === val.trim().toLowerCase()
                      );
                      if (exact) {
                        setSelectedVendorId(exact.id);
                        if (exact.alamat && exact.alamat !== '-') {
                          setAlamatPenerima(exact.alamat);
                        }
                        if (exact.npwp && exact.npwp !== '-') {
                          setNpwpPenerima(exact.npwp);
                        }
                      }
                    }}
                    placeholder="Contoh: CV Cerdas Mandiri"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                  {vendorNameSuggestions.length > 0 && (
                    <datalist id="tx-vendor-penerima-list">
                      {vendorNameSuggestions.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  )}
                  {selectedVendor &&
                    selectedVendor.namaPenerima &&
                    selectedVendor.namaPenerima !== selectedVendor.namaUsaha && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setPenerima(selectedVendor.namaUsaha)}
                          className="font-medium text-teal-700 hover:underline"
                        >
                          Pakai PT/Toko: {selectedVendor.namaUsaha}
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          onClick={() => setPenerima(selectedVendor.namaPenerima)}
                          className="font-medium text-teal-700 hover:underline"
                        >
                          Pakai Penerima: {selectedVendor.namaPenerima}
                        </button>
                      </div>
                    )}
                </div>
                <div>
                  <label htmlFor="tx-bruto" className="mb-1 block text-xs font-medium text-slate-700">
                    Nominal Bruto (Rp)
                  </label>
                  <input
                    id="tx-bruto"
                    type="number"
                    min={1}
                    step={1}
                    value={jumlahBruto}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setJumlahBruto(raw);
                      if (items.length === 1) {
                        const num = Math.max(0, Math.round(Number(raw) || 0));
                        const vol = items[0].volume > 0 ? items[0].volume : 1;
                        handleUpdateItem(
                          0,
                          {
                            hargaSatuan: vol === 1 ? num : Math.round(num / vol),
                          },
                          false
                        );
                      }
                    }}
                    placeholder="2500000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* View & Input Rincian Transaksi / Belanja / Daftar Penerimaan */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-slate-900">
                        {fakturFormat === 'honorarium'
                          ? 'Daftar Penerimaan Honorarium'
                          : fakturFormat === 'sppd'
                            ? 'Daftar Penerimaan Biaya Perjalanan Dinas (SPPD)'
                            : fakturFormat === 'jasa_upah'
                              ? 'Daftar Penerimaan Jasa / Upah'
                              : 'Rincian Transaksi / Belanja'}
                      </p>
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                        {items.length} {fakturFormat === 'faktur_belanja' ? 'item' : 'penerima'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {fakturFormat === 'honorarium'
                        ? 'Isi nama penerima, jabatan/peran, volume, satuan, besaran honor, dan potongan PPh 21. Hasil tampil otomatis pada Daftar Penerimaan Honorarium, Nota Pesanan & BAST.'
                        : fakturFormat === 'sppd'
                          ? 'Isi nama pelaksana, NIP/Golongan, tujuan/tanggal dinas, lama perjalanan, dan tarif. Hasil tampil otomatis pada Daftar Penerimaan SPPD, Nota Pesanan & BAST.'
                          : fakturFormat === 'jasa_upah'
                            ? 'Isi nama pekerja/penerima jasa, jenis jasa/pekerjaan, lama/volume, tarif/upah satuan, dan potongan PPh (opsional). Hasil tampil otomatis pada Daftar Penerimaan Jasa / Upah, Nota Pesanan & BAST.'
                            : 'Isi volume, satuan, dan harga satuan. Hasil rincian ini tampil otomatis pada tabel Nota Pesanan, Faktur & BAST.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddItemRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-700 bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {fakturFormat === 'faktur_belanja' ? 'Tambah Item' : 'Tambah Penerima'}
                  </button>
                </div>

                {/* Ringkasan Tabel Rincian Saat Ini */}
                <div className="mb-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-slate-200 bg-slate-100/80 text-slate-600">
                      <tr>
                        <th className="px-2.5 py-1.5 text-center font-semibold">No</th>
                        <th className="px-2.5 py-1.5 font-semibold">
                          {fakturFormat === 'honorarium'
                            ? 'Nama Penerima'
                            : fakturFormat === 'sppd'
                              ? 'Nama Pelaksana / NIP'
                              : fakturFormat === 'jasa_upah'
                                ? 'Nama Penerima / Pekerja'
                                : 'Barang / Jasa'}
                        </th>
                        {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                          <th className="px-2.5 py-1.5 font-semibold">
                            {fakturFormat === 'jasa_upah' ? 'Uraian Jasa / Pekerjaan' : 'Jabatan / Tugas'}
                          </th>
                        )}
                        {fakturFormat === 'sppd' && (
                          <th className="px-2.5 py-1.5 font-semibold">Tujuan &amp; Tanggal</th>
                        )}
                        <th className="px-2.5 py-1.5 text-center font-semibold">Volume &amp; Satuan</th>
                        <th className="px-2.5 py-1.5 text-right font-semibold">
                          {fakturFormat === 'honorarium'
                            ? 'Besaran'
                            : fakturFormat === 'sppd'
                              ? 'Tarif'
                              : fakturFormat === 'jasa_upah'
                                ? 'Upah / Tarif'
                                : 'Harga Satuan'}
                        </th>
                        {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                          <th className="px-2.5 py-1.5 text-right font-semibold">
                            {fakturFormat === 'jasa_upah' ? 'Pot. PPh' : 'PPh 21'}
                          </th>
                        )}
                        <th className="px-2.5 py-1.5 text-right font-semibold">
                          {fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah' ? 'Netto' : 'Jumlah'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {items.map((it, idx) => {
                        const pph21Row = Math.max(0, Math.round(Number(it.pajakPph21) || 0));
                        const nettoRow = Math.max(0, it.jumlah - pph21Row);
                        return (
                          <tr key={idx}>
                            <td className="px-2.5 py-1.5 text-center font-mono text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="px-2.5 py-1.5">
                              <p className="font-medium text-slate-900">
                                {it.namaBarang.trim() || uraian.trim() || 'Item belanja'}
                              </p>
                              {fakturFormat === 'sppd' && it.nipGolongan && (
                                <p className="font-mono text-[10px] text-slate-500">
                                  NIP/Gol: {it.nipGolongan}
                                </p>
                              )}
                              {it.spesifikasi && (
                                <p className="text-[10px] text-slate-500">{it.spesifikasi}</p>
                              )}
                            </td>
                            {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                              <td className="px-2.5 py-1.5 text-slate-700">
                                {it.jabatanPeran || '-'}
                              </td>
                            )}
                            {fakturFormat === 'sppd' && (
                              <td className="px-2.5 py-1.5 text-slate-700">
                                {it.tujuanTanggal || '-'}
                              </td>
                            )}
                            <td className="px-2.5 py-1.5 text-center font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {it.volume} {it.satuan}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {formatRupiah(it.hargaSatuan)}
                            </td>
                            {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                              <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                                {formatRupiah(pph21Row)}
                              </td>
                            )}
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                              {formatRupiah(
                                fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah'
                                  ? nettoRow
                                  : it.jumlah
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Form Input Detail Per Item */}
                <div className="space-y-2.5">
                  {items.map((it, idx) => {
                    const isKnownSatuan = SATUAN_OPTIONS.includes(
                      it.satuan as (typeof SATUAN_OPTIONS)[number]
                    );
                    const isCustomSatuan = Boolean(customSatuanRows[idx]);

                    return (
                      <div
                        key={idx}
                        className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-slate-600">
                            {fakturFormat === 'faktur_belanja' ? `Item #${idx + 1}` : `Penerima #${idx + 1}`}
                          </span>
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItemRow(idx)}
                              aria-label={`Hapus item rincian ${idx + 1}`}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              Hapus
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor={`item-nama-${idx}`}
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              {fakturFormat === 'honorarium'
                                ? 'Nama Penerima Honorarium'
                                : fakturFormat === 'sppd'
                                  ? 'Nama Pelaksana SPPD'
                                  : fakturFormat === 'jasa_upah'
                                    ? 'Nama Penerima / Pekerja Jasa'
                                    : 'Nama Barang / Jasa'}
                            </label>
                            <input
                              id={`item-nama-${idx}`}
                              type="text"
                              value={it.namaBarang}
                              onChange={(e) =>
                                handleUpdateItem(idx, { namaBarang: e.target.value }, false)
                              }
                              placeholder={
                                fakturFormat === 'honorarium'
                                  ? 'Contoh: Andi Rahmawati, S.Pd.'
                                  : fakturFormat === 'sppd'
                                    ? 'Contoh: Yanto Priyatmo, S.Pd.'
                                    : fakturFormat === 'jasa_upah'
                                      ? 'Contoh: Muh. Yusuf (Tukang)'
                                      : uraian || 'Contoh: Kertas HVS F4 75 Gsm'
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                          </div>

                          {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                            <div>
                              <label
                                htmlFor={`item-jabatan-${idx}`}
                                className="mb-1 block text-[11px] font-medium text-slate-700"
                              >
                                {fakturFormat === 'jasa_upah' ? 'Jenis Jasa / Pekerjaan' : 'Jabatan / Tugas'}
                              </label>
                              <input
                                id={`item-jabatan-${idx}`}
                                type="text"
                                value={it.jabatanPeran || ''}
                                onChange={(e) =>
                                  handleUpdateItem(idx, { jabatanPeran: e.target.value }, false)
                                }
                                placeholder={
                                  fakturFormat === 'jasa_upah'
                                    ? 'Contoh: Tukang Cat / Pekerja Harian / Teknisi'
                                    : 'Contoh: Guru Honorer / Narasumber / Operator'
                                }
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                              />
                            </div>
                          )}

                          {fakturFormat === 'sppd' && (
                            <div>
                              <label
                                htmlFor={`item-nip-${idx}`}
                                className="mb-1 block text-[11px] font-medium text-slate-700"
                              >
                                NIP / Golongan
                              </label>
                              <input
                                id={`item-nip-${idx}`}
                                type="text"
                                value={it.nipGolongan || ''}
                                onChange={(e) =>
                                  handleUpdateItem(idx, { nipGolongan: e.target.value }, false)
                                }
                                placeholder="Contoh: 198008302005021004 / III.c"
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                              />
                            </div>
                          )}

                          <div>
                            <label
                              htmlFor={`item-spek-${idx}`}
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              {fakturFormat === 'honorarium'
                                ? 'Periode / Keterangan'
                                : fakturFormat === 'sppd'
                                  ? 'Rincian Komponen Biaya'
                                  : fakturFormat === 'jasa_upah'
                                    ? 'Lokasi / Periode Kerja'
                                    : 'Spesifikasi / Keterangan'}
                            </label>
                            <input
                              id={`item-spek-${idx}`}
                              type="text"
                              value={it.spesifikasi}
                              onChange={(e) =>
                                handleUpdateItem(idx, { spesifikasi: e.target.value }, false)
                              }
                              placeholder={
                                fakturFormat === 'honorarium'
                                  ? 'Contoh: Bulan Maret 2026'
                                  : fakturFormat === 'sppd'
                                    ? 'Contoh: Transport + Uang Harian'
                                    : fakturFormat === 'jasa_upah'
                                      ? 'Contoh: Pengecatan Ruang Kelas (10-14 Mar)'
                                      : 'Contoh: Isi 500 lembar/rim'
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                          </div>

                          {fakturFormat === 'sppd' && (
                            <div>
                              <label
                                htmlFor={`item-tujuan-${idx}`}
                                className="mb-1 block text-[11px] font-medium text-slate-700"
                              >
                                Tujuan &amp; Tanggal Perjalanan
                              </label>
                              <input
                                id={`item-tujuan-${idx}`}
                                type="text"
                                value={it.tujuanTanggal || ''}
                                onChange={(e) =>
                                  handleUpdateItem(idx, { tujuanTanggal: e.target.value }, false)
                                }
                                placeholder="Contoh: Dinas Pendidikan Kab. Luwu Utara (12–13 Mar 2026)"
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                              />
                            </div>
                          )}
                        </div>

                        <div
                          className={`grid grid-cols-2 gap-2.5 ${
                            fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah'
                              ? 'sm:grid-cols-5'
                              : 'sm:grid-cols-4'
                          }`}
                        >
                          <div>
                            <label
                              htmlFor={`item-vol-${idx}`}
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              Volume
                            </label>
                            <input
                              id={`item-vol-${idx}`}
                              type="number"
                              min={0}
                              step="any"
                              value={it.volume}
                              onChange={(e) =>
                                handleUpdateItem(
                                  idx,
                                  { volume: Number(e.target.value) },
                                  true
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={`item-satuan-${idx}`}
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              Satuan
                            </label>
                            {isCustomSatuan ? (
                              <div className="flex gap-1">
                                <input
                                  id={`item-satuan-${idx}`}
                                  type="text"
                                  value={it.satuan}
                                  onChange={(e) =>
                                    handleUpdateItem(idx, { satuan: e.target.value }, false)
                                  }
                                  placeholder="Satuan..."
                                  className="w-full min-w-0 rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCustomSatuanRows((prev) => ({
                                      ...prev,
                                      [idx]: false,
                                    }))
                                  }
                                  title="Pilih dari daftar satuan"
                                  className="shrink-0 rounded-lg border border-slate-300 bg-slate-50 px-2 text-[11px] text-slate-600 hover:bg-slate-100"
                                >
                                  Daftar
                                </button>
                              </div>
                            ) : (
                              <select
                                id={`item-satuan-${idx}`}
                                value={it.satuan || 'Paket'}
                                onChange={(e) => {
                                  if (e.target.value === '__custom__') {
                                    setCustomSatuanRows((prev) => ({
                                      ...prev,
                                      [idx]: true,
                                    }));
                                  } else {
                                    handleUpdateItem(
                                      idx,
                                      { satuan: e.target.value },
                                      false
                                    );
                                  }
                                }}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                              >
                                {SATUAN_OPTIONS.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                                {!isKnownSatuan && it.satuan && (
                                  <option value={it.satuan}>{it.satuan}</option>
                                )}
                                <option value="__custom__">+ Satuan Lainnya...</option>
                              </select>
                            )}
                          </div>

                          <div>
                            <label
                              htmlFor={`item-harga-${idx}`}
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              {fakturFormat === 'honorarium'
                                ? 'Besaran (Rp)'
                                : fakturFormat === 'sppd'
                                  ? 'Tarif Satuan (Rp)'
                                  : fakturFormat === 'jasa_upah'
                                    ? 'Upah / Tarif (Rp)'
                                    : 'Harga Satuan (Rp)'}
                            </label>
                            <input
                              id={`item-harga-${idx}`}
                              type="number"
                              min={0}
                              step={1}
                              value={it.hargaSatuan}
                              onChange={(e) =>
                                handleUpdateItem(
                                  idx,
                                  { hargaSatuan: Number(e.target.value) },
                                  true
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                          </div>

                          {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                            <div>
                              <label
                                htmlFor={`item-pph21-${idx}`}
                                className="mb-1 block text-[11px] font-medium text-slate-700"
                              >
                                {fakturFormat === 'jasa_upah' ? 'Pot. PPh (Rp)' : 'PPh 21 (Rp)'}
                              </label>
                              <input
                                id={`item-pph21-${idx}`}
                                type="number"
                                min={0}
                                step={1}
                                value={it.pajakPph21 ?? 0}
                                onChange={(e) =>
                                  handleUpdateItem(
                                    idx,
                                    { pajakPph21: Math.max(0, Math.round(Number(e.target.value) || 0)) },
                                    false
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                              />
                            </div>
                          )}

                          <div>
                            <span className="mb-1 block text-[11px] font-medium text-slate-700">
                              {fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah'
                                ? 'Diterima (Netto)'
                                : 'Jumlah'}
                            </span>
                            <div className="flex h-[30px] items-center justify-end rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs font-semibold tabular-nums text-slate-900">
                              {formatRupiah(
                                fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah'
                                  ? Math.max(0, it.jumlah - Math.max(0, Math.round(Number(it.pajakPph21) || 0)))
                                  : it.jumlah
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-xs">
                  <span className="font-medium text-slate-700">
                    {fakturFormat === 'honorarium'
                      ? 'Total Bruto Daftar Honorarium:'
                      : fakturFormat === 'sppd'
                        ? 'Total Biaya Perjalanan Dinas (SPPD):'
                        : fakturFormat === 'jasa_upah'
                          ? 'Total Bruto Daftar Jasa / Upah:'
                          : 'Total Rincian Belanja (Nota Pesanan & BAST):'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {formatRupiah(itemsTotal)}
                    </span>
                    {itemsTotal > 0 && Math.round(Number(jumlahBruto) || 0) !== itemsTotal && (
                      <button
                        type="button"
                        onClick={() => setJumlahBruto(String(itemsTotal))}
                        className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        Samakan Bruto
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="tx-alamat" className="mb-1 block text-xs font-medium text-slate-700">
                    {fakturFormat === 'faktur_belanja' ? 'Alamat Rekanan' : 'Alamat / Unit Kerja Penerima'}
                  </label>
                  {vendorAddressSuggestions.length > 0 && (
                    <select
                      id="tx-alamat-select"
                      aria-label="Pilih alamat penyedia tersimpan"
                      value={
                        vendorAddressSuggestions.some((a) => a.alamat === alamatPenerima.trim())
                          ? alamatPenerima.trim()
                          : ''
                      }
                      onChange={(e) => {
                        const chosenAddr = e.target.value;
                        if (!chosenAddr) return;
                        setAlamatPenerima(chosenAddr);
                        const matched = vendorAddressSuggestions.find(
                          (a) => a.alamat === chosenAddr
                        )?.vendor;
                        if (matched) {
                          setSelectedVendorId(matched.id);
                          if (!penerima.trim()) {
                            setPenerima(matched.namaUsaha || matched.namaPenerima);
                          }
                          if (!npwpPenerima.trim() && matched.npwp && matched.npwp !== '-') {
                            setNpwpPenerima(matched.npwp);
                          }
                        }
                      }}
                      className="mb-2 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="">— Pilih Alamat Penyedia Tersimpan —</option>
                      {vendorAddressSuggestions.map((opt) => (
                        <option key={opt.id} value={opt.alamat}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    id="tx-alamat"
                    type="text"
                    list="tx-vendor-alamat-list"
                    value={alamatPenerima}
                    onChange={(e) => setAlamatPenerima(e.target.value)}
                    placeholder="Jl. Pendidikan No. 5"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                  {vendorAddressSuggestions.length > 0 && (
                    <datalist id="tx-vendor-alamat-list">
                      {vendorAddressSuggestions.map((opt) => (
                        <option key={opt.id} value={opt.alamat} />
                      ))}
                    </datalist>
                  )}
                </div>
                <div>
                  <label htmlFor="tx-npwp" className="mb-1 block text-xs font-medium text-slate-700">
                    NPWP Rekanan / Penerima (Opsional)
                  </label>
                  <input
                    id="tx-npwp"
                    type="text"
                    value={npwpPenerima}
                    onChange={(e) => setNpwpPenerima(e.target.value)}
                    placeholder="01.234.567.8-001.000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div
                ref={taxSectionRef}
                id="tx-tax-section"
                className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3.5 text-xs"
              >
                {fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah' ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-600">
                        {fakturFormat === 'jasa_upah'
                          ? 'Potongan Pajak Jasa / Upah (PPh 21):'
                          : 'Potongan Pajak Honorarium (PPh 21):'}
                      </span>
                      <span className="font-mono font-medium tabular-nums text-slate-900">
                        PPh 21 {formatRupiah(liveTaxPreview.pph21)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between border-t border-slate-200 pt-1.5">
                      <span className="font-medium text-slate-700">Nilai Dibayar Netto:</span>
                      <span className="font-mono font-bold tabular-nums text-teal-800">
                        {formatRupiah(liveTaxPreview.netto)}
                      </span>
                    </div>
                  </>
                ) : fakturFormat === 'sppd' ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-600">Ketentuan Pajak SPPD:</span>
                      <span className="font-mono font-medium tabular-nums text-slate-900">
                        Bebas Pajak (Perjalanan Dinas / SPPD)
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between border-t border-slate-200 pt-1.5">
                      <span className="font-medium text-slate-700">Nilai Dibayar Netto:</span>
                      <span className="font-mono font-bold tabular-nums text-teal-800">
                        {formatRupiah(liveTaxPreview.netto)}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Calculator className="h-3.5 w-3.5 text-teal-700" />
                        <span className="font-semibold text-slate-900">
                          Potongan Pajak Belanja Barang / Jasa (PPh &amp; PPD)
                        </span>
                      </div>
                      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                        <button
                          type="button"
                          onClick={() => setPajakManual(false)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            !pajakManual
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Otomatis BOS
                        </button>
                        <button
                          type="button"
                          onClick={handleEnableManualTax}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            pajakManual
                              ? 'bg-teal-700 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Input Manual PPh &amp; PPD
                        </button>
                      </div>
                    </div>

                    {pajakManual ? (
                      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                          <div>
                            <label
                              htmlFor="tx-manual-pph-type"
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              Jenis PPh
                            </label>
                            <select
                              id="tx-manual-pph-type"
                              value={manualPphType}
                              onChange={(e) =>
                                setManualPphType(
                                  e.target.value as 'pph22' | 'pph23' | 'pph21'
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                            >
                              <option value="pph22">PPh Pasal 22</option>
                              <option value="pph23">PPh Pasal 23</option>
                              <option value="pph21">PPh Pasal 21</option>
                            </select>
                          </div>

                          <div>
                            <label
                              htmlFor="tx-manual-pph"
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              Nilai PPh (Rp)
                            </label>
                            <input
                              id="tx-manual-pph"
                              type="number"
                              min={0}
                              step={1}
                              value={manualPphValue}
                              onChange={(e) => setManualPphValue(e.target.value)}
                              placeholder="0"
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="tx-manual-ppd"
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              Nilai PPD (Rp)
                            </label>
                            <input
                              id="tx-manual-ppd"
                              type="number"
                              min={0}
                              step={1}
                              value={manualPpdValue}
                              onChange={(e) => setManualPpdValue(e.target.value)}
                              placeholder="0"
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="tx-manual-ppn"
                              className="mb-1 block text-[11px] font-medium text-slate-700"
                            >
                              Nilai PPN (Rp)
                            </label>
                            <input
                              id="tx-manual-ppn"
                              type="number"
                              min={0}
                              step={1}
                              value={manualPpnValue}
                              onChange={(e) => setManualPpnValue(e.target.value)}
                              placeholder="0"
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                            <span>Jumlah PPh + PPD (Otomatis Terjumlah):</span>
                            <span className="font-mono font-semibold tabular-nums text-slate-900">
                              {formatRupiah(manualPphNum)} + {formatRupiah(manualPpdNum)} ={' '}
                              {formatRupiah(manualPphNum + manualPpdNum)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-700">
                              Total Potongan Pajak (PPh + PPD{manualPpnNum > 0 ? ' + PPN' : ''}):
                            </span>
                            <span className="font-mono font-bold tabular-nums text-slate-950">
                              {formatRupiah(liveTaxPreview.totalPajak)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                            <span className="font-semibold text-slate-800">
                              Nilai Dibayar Netto (Bruto − Total Pajak):
                            </span>
                            <span className="font-mono text-sm font-bold tabular-nums text-teal-800">
                              {formatRupiah(liveTaxPreview.netto)}
                            </span>
                          </div>
                        </div>

                        {liveTaxPreview.totalPajak > (Number(jumlahBruto) || 0) && (
                          <p className="text-[11px] font-medium text-amber-700">
                            Total potongan pajak melebihi nominal bruto; nilai netto dibatasi Rp 0.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-slate-600">Estimasi Pajak BOS Otomatis:</span>
                          <span className="font-mono font-medium tabular-nums text-slate-900">
                            PPN {formatRupiah(liveTaxPreview.ppn)} · PPh22{' '}
                            {formatRupiah(liveTaxPreview.pph22)} · PPh23{' '}
                            {formatRupiah(liveTaxPreview.pph23)} · PPD{' '}
                            {formatRupiah(liveTaxPreview.ppd)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-slate-600">Total Potongan Pajak:</span>
                          <span className="font-mono font-semibold tabular-nums text-slate-900">
                            {formatRupiah(liveTaxPreview.totalPajak)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                          <span className="font-medium text-slate-700">Nilai Dibayar Netto:</span>
                          <span className="font-mono font-bold tabular-nums text-teal-800">
                            {formatRupiah(liveTaxPreview.netto)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setEditingTx(null);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingTx
                      ? 'Simpan Perubahan'
                      : 'Simpan BKU & Buat Paket SPJ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Delete Single / Delete All Confirmation Modal */}
      {deleteConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="delete-modal-title" className="text-base font-semibold text-slate-900">
                  {deleteConfirm.mode === 'single'
                    ? `Hapus Transaksi ${deleteConfirm.tx.noBukti}?`
                    : 'Hapus Seluruh Data BKU & SPJ?'}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {deleteConfirm.mode === 'single' ? (
                    <>
                      Transaksi{' '}
                      <span className="font-semibold text-slate-900">
                        {deleteConfirm.tx.uraian}
                      </span>{' '}
                      ({formatRupiah(deleteConfirm.tx.jumlahBruto)}) beserta paket SPJ
                      (Kuitansi, BAST, dan Nota Pesanan) terkait akan dihapus permanen.
                    </>
                  ) : (
                    <>
                      Seluruh{' '}
                      <span className="font-semibold text-slate-900">
                        {transactions.length} transaksi BKU
                      </span>{' '}
                      dan{' '}
                      <span className="font-semibold text-slate-900">
                        {spjPackages.length} paket dokumen SPJ
                      </span>{' '}
                      akan dihapus. Tindakan ini tidak dapat dibatalkan.
                    </>
                  )}
                </p>

                {deleteConfirm.mode === 'all' && rapbs.length > 0 && (
                  <label className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearIncludeRapbs}
                      onChange={(e) => setClearIncludeRapbs(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-red-600 focus:ring-red-500"
                    />
                    <span>
                      Hapus juga seluruh pos anggaran RAPBS ({rapbs.length} item)
                    </span>
                  </label>
                )}

                {deleteError && (
                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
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
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleConfirmDelete}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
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
        </div>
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
