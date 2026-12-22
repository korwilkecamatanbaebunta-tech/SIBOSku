import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, Plus, Trash2, X } from 'lucide-react';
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
  generateDocumentNumbers,
  normalizeSpjLineItems,
  resolveFakturFormat,
  shiftIsoDate,
  type TransactionUpdateInput,
} from '../utils/bosLogic';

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

export interface CreateTransactionPayload {
  tanggal: string;
  noBukti: string;
  kodeKegiatan: string;
  kodeRekening: string;
  uraian: string;
  penerima: string;
  namaPenyedia?: string;
  vendorId?: string;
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
}

interface TransactionFormModalProps {
  open: boolean;
  editingTx: BkuTransaction | null;
  linkedSpj?: SpjDocumentPackage;
  rapbs: RapbsItem[];
  vendors?: VendorPartner[];
  defaultDate?: string;
  nextBuktiNumber?: number;
  focusTax?: boolean;
  onClose: () => void;
  onCreateTransaction?: (payload: CreateTransactionPayload) => Promise<void>;
  onUpdateTransaction: (
    transactionId: string,
    payload: TransactionUpdateInput
  ) => Promise<void>;
  onSaved?: (savedTanggal: string, isEdit: boolean) => void;
}

export const TransactionFormModal: React.FC<TransactionFormModalProps> = ({
  open,
  editingTx,
  linkedSpj,
  rapbs,
  vendors = [],
  defaultDate = '2026-03-20',
  nextBuktiNumber = 1,
  focusTax = false,
  onClose,
  onCreateTransaction,
  onUpdateTransaction,
  onSaved,
}) => {
  const [tanggal, setTanggal] = useState(defaultDate);
  const [tanggalLunasBayar, setTanggalLunasBayar] = useState(defaultDate);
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
  const [namaPenyedia, setNamaPenyedia] = useState('');
  const [kosongkanPenyedia, setKosongkanPenyedia] = useState(false);
  const [kosongkanPenerima, setKosongkanPenerima] = useState(false);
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
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const taxSectionRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!open) return;

    if (!editingTx) {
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
      setNamaPenyedia('');
      setKosongkanPenyedia(false);
      setKosongkanPenerima(false);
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
      return;
    }

    const fallbackNums = generateDocumentNumbers(editingTx.noBukti, editingTx.tanggal, 1);
    const sourceItems =
      linkedSpj?.items && linkedSpj.items.length > 0
        ? linkedSpj.items
        : editingTx.items && editingTx.items.length > 0
          ? editingTx.items
          : [
              {
                namaBarang: editingTx.uraian,
                spesifikasi: 'Sesuai nota transaksi BKU',
                volume: 1,
                satuan: 'Paket',
                hargaSatuan: editingTx.jumlahBruto,
                jumlah: editingTx.jumlahBruto,
              },
            ];

    setFormError(null);
    setTanggal(editingTx.tanggal);
    setTanggalLunasBayar(
      linkedSpj?.tanggalLunasBayar || editingTx.tanggalLunasBayar || editingTx.tanggal
    );
    setNoBukti(editingTx.noBukti);
    setNomorNotaPesanan(
      linkedSpj?.nomorNotaPesanan ||
        editingTx.nomorNotaPesanan ||
        fallbackNums.nomorNotaPesanan
    );
    setTanggalNotaPesanan(
      linkedSpj?.tanggalNotaPesanan ||
        editingTx.tanggalNotaPesanan ||
        shiftIsoDate(editingTx.tanggal, -3)
    );
    setNomorFaktur(
      linkedSpj?.nomorFaktur || editingTx.nomorFaktur || fallbackNums.nomorFaktur
    );
    setTanggalFaktur(
      linkedSpj?.tanggalFaktur ||
        editingTx.tanggalFaktur ||
        linkedSpj?.tanggalBast ||
        editingTx.tanggalBast ||
        shiftIsoDate(editingTx.tanggal, -1)
    );
    setNomorBast(
      linkedSpj?.nomorBast || editingTx.nomorBast || fallbackNums.nomorBast
    );
    setTanggalBast(
      linkedSpj?.tanggalBast || editingTx.tanggalBast || shiftIsoDate(editingTx.tanggal, -1)
    );
    setKodeKegiatan(editingTx.kodeKegiatan);
    setKodeRekening(editingTx.kodeRekening);
    setUraian(editingTx.uraian);
    setPenerima(editingTx.penerima);
    setKosongkanPenerima(editingTx.penerima === '');
    setAlamatPenerima(editingTx.alamatPenerima || '');
    setNpwpPenerima(
      editingTx.npwpPenerima && editingTx.npwpPenerima !== '-' ? editingTx.npwpPenerima : ''
    );
    const storedNamaPenyedia =
      editingTx.namaPenyedia !== undefined
        ? editingTx.namaPenyedia
        : linkedSpj?.namaPenyedia;
    const storedVendorId =
      editingTx.vendorId !== undefined ? editingTx.vendorId : linkedSpj?.vendorId;
    const matchedById = storedVendorId
      ? vendors.find((v) => v.id === storedVendorId)
      : undefined;
    const vendorSearchText = (storedNamaPenyedia || editingTx.penerima || '').trim().toLowerCase();
    const matchedVendor =
      matchedById ||
      (vendorSearchText
        ? vendors.find(
            (v) =>
              v.namaUsaha.trim().toLowerCase() === vendorSearchText ||
              v.namaPenerima.trim().toLowerCase() === vendorSearchText
          )
        : undefined);
    const isPenyediaCleared = storedNamaPenyedia === '';
    setKosongkanPenyedia(isPenyediaCleared);
    setSelectedVendorId(isPenyediaCleared ? '' : matchedVendor?.id || '');
    setNamaPenyedia(
      isPenyediaCleared
        ? ''
        : storedNamaPenyedia !== undefined
          ? storedNamaPenyedia
          : matchedVendor?.namaUsaha || editingTx.penerima || ''
    );
    setJumlahBruto(String(editingTx.jumlahBruto));
    setJenisBelanja(editingTx.jenisBelanja);
    setFakturFormat(
      linkedSpj?.fakturFormat || editingTx.fakturFormat || resolveFakturFormat(editingTx)
    );
    setFakturFormatTouched(true);
    setItems(
      sourceItems.map((it) => ({
        namaBarang: it.namaBarang || editingTx.uraian,
        spesifikasi: it.spesifikasi || '',
        volume: Number(it.volume) > 0 ? Number(it.volume) : 1,
        satuan: it.satuan || 'Paket',
        hargaSatuan: Math.round(Number(it.hargaSatuan) || 0),
        jumlah: Math.round(
          (Number(it.volume) > 0 ? Number(it.volume) : 1) * (Number(it.hargaSatuan) || 0)
        ),
        ...(it.jabatanPeran ? { jabatanPeran: it.jabatanPeran } : {}),
        ...(it.nipGolongan ? { nipGolongan: it.nipGolongan } : {}),
        ...(it.tujuanTanggal ? { tujuanTanggal: it.tujuanTanggal } : {}),
        ...(it.pajakPph21 !== undefined ? { pajakPph21: Number(it.pajakPph21) || 0 } : {}),
      }))
    );
    setCustomSatuanRows({});
    const detectedPphType: 'pph22' | 'pph23' | 'pph21' =
      editingTx.pph23 > 0
        ? 'pph23'
        : editingTx.pph21 > 0
          ? 'pph21'
          : editingTx.pph22 > 0
            ? 'pph22'
            : editingTx.jenisBelanja === 'jasa'
              ? 'pph23'
              : 'pph22';
    const detectedPphVal =
      detectedPphType === 'pph23'
        ? editingTx.pph23
        : detectedPphType === 'pph21'
          ? editingTx.pph21
          : editingTx.pph22;
    const shouldEnableManual = Boolean(
      editingTx.pajakManual || (editingTx.ppd || 0) > 0 || focusTax
    );
    setPajakManual(shouldEnableManual);
    setManualPphType(detectedPphType);
    setManualPphValue(String(detectedPphVal || 0));
    setManualPpdValue(String(editingTx.ppd || 0));
    setManualPpnValue(String(editingTx.ppn || 0));

    if (focusTax) {
      window.setTimeout(() => {
        taxSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    }
  }, [open, editingTx, linkedSpj, defaultDate, focusTax, rapbs, vendors]);

  const handleSelectVendor = (vendorId: string) => {
    if (vendorId === '__CLEAR__') {
      setKosongkanPenyedia(true);
      setSelectedVendorId('');
      setNamaPenyedia('');
      return;
    }
    const prevVendor = vendors.find((v) => v.id === selectedVendorId) || null;
    setSelectedVendorId(vendorId);
    const chosen = vendors.find((v) => v.id === vendorId);
    if (!chosen) return;
    setKosongkanPenyedia(false);
    const nextVendorName = chosen.namaUsaha || chosen.namaPenerima;
    setNamaPenyedia(nextVendorName);
    setAlamatPenerima(chosen.alamat && chosen.alamat !== '-' ? chosen.alamat : '');
    setNpwpPenerima(chosen.npwp && chosen.npwp !== '-' ? chosen.npwp : '');
    const currentSigLower = penerima.trim().toLowerCase();
    const matchesPrevVendor =
      prevVendor &&
      (currentSigLower === prevVendor.namaUsaha.trim().toLowerCase() ||
        currentSigLower === prevVendor.namaPenerima.trim().toLowerCase());
    if (!kosongkanPenerima && (!currentSigLower || matchesPrevVendor)) {
      setPenerima(nextVendorName);
    }
  };

  const handleTanggalChange = (nextTanggal: string) => {
    const prevTanggal = tanggal;
    setTanggal(nextTanggal);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextTanggal)) return;

    if (!tanggalLunasBayar || tanggalLunasBayar === prevTanggal) {
      setTanggalLunasBayar(nextTanggal);
    }
    if (!tanggalNotaPesanan || tanggalNotaPesanan === shiftIsoDate(prevTanggal, -3)) {
      setTanggalNotaPesanan(shiftIsoDate(nextTanggal, -3));
    }
    if (!tanggalBast || tanggalBast === shiftIsoDate(prevTanggal, -1)) {
      setTanggalBast(shiftIsoDate(nextTanggal, -1));
    }
    if (!tanggalFaktur || tanggalFaktur === shiftIsoDate(prevTanggal, -1)) {
      setTanggalFaktur(shiftIsoDate(nextTanggal, -1));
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
    if (!uraian.trim() || !Number.isFinite(brutoNum) || brutoNum <= 0) {
      setFormError('Uraian belanja dan nominal bruto wajib diisi.');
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
          penerima: kosongkanPenerima ? '' : penerima.trim(),
          namaPenyedia: kosongkanPenyedia
            ? ''
            : namaPenyedia.trim() ||
              selectedVendor?.namaUsaha ||
              selectedVendor?.namaPenerima ||
              (kosongkanPenerima ? '' : penerima.trim()),
          vendorId: kosongkanPenyedia ? '' : selectedVendorId,
          alamatPenerima: alamatPenerima.trim() || 'Alamat Mitra Terdaftar',
          npwpPenerima: npwpPenerima.trim() || '-',
          jumlahBruto: brutoNum,
          jenisBelanja,
          fakturFormat,
          items: preparedItems,
          ...taxPayload,
        });
        onSaved?.(tanggal, true);
      } else if (onCreateTransaction) {
        await onCreateTransaction({
          tanggal,
          tanggalLunasBayar: tanggalLunasBayar.trim() || tanggal,
          noBukti: noBukti.trim() || `BKU-${String(nextBuktiNumber).padStart(3, '0')}`,
          nomorNotaPesanan: nomorNotaPesanan.trim() || undefined,
          tanggalNotaPesanan: tanggalNotaPesanan.trim() || undefined,
          nomorFaktur: nomorFaktur.trim() || undefined,
          tanggalFaktur: tanggalFaktur.trim() || undefined,
          nomorBast: nomorBast.trim() || undefined,
          tanggalBast: tanggalBast.trim() || undefined,
          kodeKegiatan,
          kodeRekening,
          uraian: uraian.trim(),
          penerima: kosongkanPenerima ? '' : penerima.trim(),
          namaPenyedia: kosongkanPenyedia
            ? ''
            : namaPenyedia.trim() ||
              selectedVendor?.namaUsaha ||
              selectedVendor?.namaPenerima ||
              (kosongkanPenerima ? '' : penerima.trim()),
          vendorId: kosongkanPenyedia ? '' : selectedVendorId,
          alamatPenerima: alamatPenerima.trim() || 'Alamat Mitra Terdaftar',
          npwpPenerima: npwpPenerima.trim() || '-',
          jumlahBruto: brutoNum,
          jenisBelanja,
          fakturFormat,
          items: preparedItems,
          autoCreateSpj: true,
          ...taxPayload,
        });
        onSaved?.(tanggal, false);
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="no-print fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#02153b]/55 p-4 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bku-modal-title"
    >
      <div className="my-auto flex max-h-[calc(100vh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-2xl sm:max-h-[90vh]">
        <div className="flex shrink-0 items-center justify-between border-b border-blue-100 px-6 py-4">
          <div>
            <h2 id="bku-modal-title" className="text-base font-bold text-[#07265c]">
              {editingTx
                ? `Edit Transaksi BKU (${editingTx.noBukti})`
                : 'Catat Pengeluaran BKU & Buat SPJ Otomatis'}
            </h2>
            <p className="text-xs text-[#4a628a]">
              {editingTx
                ? 'Perubahan otomatis memperbarui pajak BOS serta data pada Kuitansi, BAST, Nota Pesanan, dan Daftar Penerimaan.'
                : 'Menghasilkan Kuitansi, BAST, dan Nota Pesanan beserta perhitungan pajak BOS otomatis.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form belanja"
            className="rounded-lg p-1.5 text-[#4a628a] hover:bg-[#f4f8fd] hover:text-[#07265c]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmitForm} className="space-y-4 overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="tx-tanggal" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                Tanggal Transaksi
              </label>
              <input
                id="tx-tanggal"
                type="date"
                value={tanggal}
                onChange={(e) => handleTanggalChange(e.target.value)}
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="tx-tanggal-lunas" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                Tanggal Lunas Bayar
              </label>
              <input
                id="tx-tanggal-lunas"
                type="date"
                value={tanggalLunasBayar}
                onChange={(e) => setTanggalLunasBayar(e.target.value)}
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="tx-bukti" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                No. Bukti BKU
              </label>
              <input
                id="tx-bukti"
                type="text"
                value={noBukti}
                onChange={(e) => setNoBukti(e.target.value)}
                placeholder={`BKU-${String(nextBuktiNumber).padStart(3, '0')}`}
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-blue-100 bg-[#f4f8fd] p-4">
            <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wide text-[#0b2a5b]">
              Penomoran &amp; Tanggal Dokumen SPJ (Nota Pesanan, Faktur &amp; BAST)
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="tx-nomor-nota" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                  Nomor Nota Pesanan
                </label>
                <input
                  id="tx-nomor-nota"
                  type="text"
                  value={nomorNotaPesanan}
                  onChange={(e) => setNomorNotaPesanan(e.target.value)}
                  placeholder="Otomatis (NP/001/BOS/...)"
                  className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-tanggal-nota" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                  Tanggal Nota Pesanan
                </label>
                <input
                  id="tx-tanggal-nota"
                  type="date"
                  value={tanggalNotaPesanan}
                  onChange={(e) => setTanggalNotaPesanan(e.target.value)}
                  className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-nomor-faktur" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                  Nomor Faktur Belanja
                </label>
                <input
                  id="tx-nomor-faktur"
                  type="text"
                  value={nomorFaktur}
                  onChange={(e) => setNomorFaktur(e.target.value)}
                  placeholder="Otomatis (FKT/001/BOS/...)"
                  className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-tanggal-faktur" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                  Tanggal Faktur Belanja
                </label>
                <input
                  id="tx-tanggal-faktur"
                  type="date"
                  value={tanggalFaktur}
                  onChange={(e) => setTanggalFaktur(e.target.value)}
                  className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-nomor-bast" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                  Nomor BAST
                </label>
                <input
                  id="tx-nomor-bast"
                  type="text"
                  value={nomorBast}
                  onChange={(e) => setNomorBast(e.target.value)}
                  placeholder="Otomatis (BAST/001/BOS/...)"
                  className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-tanggal-bast" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                  Tanggal BAST
                </label>
                <input
                  id="tx-tanggal-bast"
                  type="date"
                  value={tanggalBast}
                  onChange={(e) => setTanggalBast(e.target.value)}
                  className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="tx-jenis" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                Jenis Belanja
              </label>
              <select
                id="tx-jenis"
                value={jenisBelanja}
                onChange={(e) => setJenisBelanja(e.target.value as JenisBelanja)}
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              >
                <option value="barang">Belanja Barang / Habis Pakai</option>
                <option value="modal">Belanja Modal / Peralatan</option>
                <option value="jasa">Belanja Jasa / Servis / Honorarium</option>
              </select>
            </div>

            <div>
              <label htmlFor="tx-faktur-format" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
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
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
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
              <label htmlFor="tx-kegiatan" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                Kode Kegiatan
              </label>
              <input
                id="tx-kegiatan"
                type="text"
                value={kodeKegiatan}
                onChange={(e) => setKodeKegiatan(e.target.value)}
                placeholder="03.03.01"
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="tx-rekening" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                Kode Rekening
              </label>
              <input
                id="tx-rekening"
                type="text"
                value={kodeRekening}
                onChange={(e) => setKodeRekening(e.target.value)}
                placeholder="5.1.02.01.0001"
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {uniqueRapbsOptions.length > 0 && (
            <div>
              <label htmlFor="tx-rapbs" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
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
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              >
                <option value="">
                  — Pertahankan kode saat ini ({kodeKegiatan} · {kodeRekening}) —
                </option>
                {uniqueRapbsOptions.map((r) => (
                  <option
                    key={`${r.kodeKegiatan}|${r.kodeRekening}`}
                    value={`${r.kodeKegiatan}|${r.kodeRekening}`}
                  >
                    {r.kodeKegiatan} · {r.kodeRekening} — {r.namaKegiatan}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="tx-uraian" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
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
              className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="rounded-2xl border border-blue-100 bg-[#f4f8fd] p-3.5">
            <label
              htmlFor="tx-vendor-select"
              className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
            >
              Pilih Penyedia / Rekanan Tersimpan (Opsional)
            </label>
            <p className="mb-2 text-[11px] text-[#4a628a]">
              Tampil pada bagian Penyedia Barang/Jasa (Faktur), Nama Penyedia (BAST), dan Kepada Yth. (Nota Pesanan).
            </p>
            {vendors.length > 0 && (
              <select
                id="tx-vendor-select"
                value={kosongkanPenyedia ? '__CLEAR__' : selectedVendorId}
                onChange={(e) => handleSelectVendor(e.target.value)}
                className="w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
              >
                <option value="">
                  — Pilih PT/CV/Toko/Penerima untuk mengisi otomatis nama, alamat &amp; NPWP —
                </option>
                <option value="__CLEAR__">
                  — Kosongkan Penyedia / Rekanan —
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
            )}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-medium text-[#0b2a5b]">
                <input
                  type="checkbox"
                  checked={kosongkanPenyedia}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setKosongkanPenyedia(checked);
                    if (checked) {
                      setSelectedVendorId('');
                      setNamaPenyedia('');
                    } else if (!namaPenyedia && !kosongkanPenerima && penerima.trim()) {
                      setNamaPenyedia(penerima.trim());
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-blue-300 text-[#0284e8] focus:ring-[#0284e8]"
                />
                Kosongkan Penyedia / Rekanan
              </label>
              <span className="text-[11px] text-[#4a628a]">
                {kosongkanPenyedia ? (
                  <em className="text-slate-500">Dikosongkan pada dokumen</em>
                ) : namaPenyedia ? (
                  <>
                    Tampil: <strong className="text-[#07265c]">{namaPenyedia}</strong>
                  </>
                ) : (
                  <em className="text-slate-500">Belum diisi</em>
                )}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="tx-penerima" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                Nama Rekanan / Toko / Penerima
              </label>
              <p className="mb-1.5 text-[11px] text-[#4a628a]">
                Tampil pada tempat tanda tangan (Kuitansi, BAST &amp; Faktur).
              </p>
              <input
                id="tx-penerima"
                type="text"
                list="tx-vendor-penerima-list"
                disabled={kosongkanPenerima}
                value={kosongkanPenerima ? '' : penerima}
                onChange={(e) => {
                  const val = e.target.value;
                  setPenerima(val);
                  if (kosongkanPenerima && val.trim()) {
                    setKosongkanPenerima(false);
                  }
                  const exact = vendors.find(
                    (v) =>
                      v.namaUsaha.trim().toLowerCase() === val.trim().toLowerCase() ||
                      v.namaPenerima.trim().toLowerCase() === val.trim().toLowerCase()
                  );
                  if (exact && !selectedVendorId && !kosongkanPenyedia) {
                    setSelectedVendorId(exact.id);
                    setNamaPenyedia(exact.namaUsaha || exact.namaPenerima);
                    if (exact.alamat && exact.alamat !== '-') {
                      setAlamatPenerima(exact.alamat);
                    }
                    if (exact.npwp && exact.npwp !== '-') {
                      setNpwpPenerima(exact.npwp);
                    }
                  }
                }}
                placeholder={
                  kosongkanPenerima ? 'Dikosongkan pada tempat tanda tangan' : 'Contoh: CV Cerdas Mandiri'
                }
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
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
                      onClick={() => {
                        setKosongkanPenerima(false);
                        setPenerima(selectedVendor.namaUsaha);
                      }}
                      className={`font-semibold hover:underline ${
                        !kosongkanPenerima && penerima === selectedVendor.namaUsaha
                          ? 'text-[#0550a8] underline'
                          : 'text-[#0284e8]'
                      }`}
                    >
                      Pakai PT/Toko: {selectedVendor.namaUsaha}
                    </button>
                    <span className="text-blue-200">·</span>
                    <button
                      type="button"
                      onClick={() => {
                        setKosongkanPenerima(false);
                        setPenerima(selectedVendor.namaPenerima);
                      }}
                      className={`font-semibold hover:underline ${
                        !kosongkanPenerima && penerima === selectedVendor.namaPenerima
                          ? 'text-[#0550a8] underline'
                          : 'text-[#0284e8]'
                      }`}
                    >
                      Pakai Penerima: {selectedVendor.namaPenerima}
                    </button>
                  </div>
                )}
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-[11px] font-medium text-[#0b2a5b]">
                <input
                  type="checkbox"
                  checked={kosongkanPenerima}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setKosongkanPenerima(checked);
                    if (checked) {
                      setPenerima('');
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-blue-300 text-[#0284e8] focus:ring-[#0284e8]"
                />
                Kosongkan nama pada tempat tanda tangan
              </label>
            </div>
            <div>
              <label htmlFor="tx-bruto" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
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
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 font-mono text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* View & Input Rincian Transaksi / Belanja / Daftar Penerimaan */}
          <div className="rounded-2xl border border-blue-100 bg-[#f4f8fd] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-bold text-[#07265c]">
                    {fakturFormat === 'honorarium'
                      ? 'Daftar Penerimaan Honorarium'
                      : fakturFormat === 'sppd'
                        ? 'Daftar Penerimaan Biaya Perjalanan Dinas (SPPD)'
                        : fakturFormat === 'jasa_upah'
                          ? 'Daftar Penerimaan Jasa / Upah'
                          : 'Rincian Transaksi / Belanja'}
                  </p>
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 font-mono text-[10px] font-bold text-[#055ac8]">
                    {items.length} {fakturFormat === 'faktur_belanja' ? 'item' : 'penerima'}
                  </span>
                </div>
                <p className="text-[11px] text-[#4a628a]">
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
                className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#055ac8] hover:bg-sky-50 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                {fakturFormat === 'faktur_belanja' ? 'Tambah Item' : 'Tambah Penerima'}
              </button>
            </div>

            {/* Ringkasan Tabel Rincian Saat Ini */}
            <div className="mb-3 overflow-x-auto rounded-xl border border-blue-100 bg-white">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-blue-100 bg-[#f4f8fd] text-[#0b2a5b]">
                  <tr>
                    <th className="px-2.5 py-1.5 text-center font-bold">No</th>
                    <th className="px-2.5 py-1.5 font-bold">
                      {fakturFormat === 'honorarium'
                        ? 'Nama Penerima'
                        : fakturFormat === 'sppd'
                          ? 'Nama Pelaksana / NIP'
                          : fakturFormat === 'jasa_upah'
                            ? 'Nama Penerima / Pekerja'
                            : 'Barang / Jasa'}
                    </th>
                    {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                      <th className="px-2.5 py-1.5 font-bold">
                        {fakturFormat === 'jasa_upah' ? 'Uraian Jasa / Pekerjaan' : 'Jabatan / Tugas'}
                      </th>
                    )}
                    {fakturFormat === 'sppd' && (
                      <th className="px-2.5 py-1.5 font-bold">Tujuan &amp; Tanggal</th>
                    )}
                    <th className="px-2.5 py-1.5 text-center font-bold">Volume &amp; Satuan</th>
                    <th className="px-2.5 py-1.5 text-right font-bold">
                      {fakturFormat === 'honorarium'
                        ? 'Besaran'
                        : fakturFormat === 'sppd'
                          ? 'Tarif'
                          : fakturFormat === 'jasa_upah'
                            ? 'Upah / Tarif'
                            : 'Harga Satuan'}
                    </th>
                    {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                      <th className="px-2.5 py-1.5 text-right font-bold">
                        {fakturFormat === 'jasa_upah' ? 'Pot. PPh' : 'PPh 21'}
                      </th>
                    )}
                    <th className="px-2.5 py-1.5 text-right font-bold">
                      {fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah'
                        ? 'Netto'
                        : 'Jumlah'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50">
                  {items.map((it, idx) => {
                    const pph21Row = Math.max(0, Math.round(Number(it.pajakPph21) || 0));
                    const nettoRow = Math.max(0, it.jumlah - pph21Row);
                    return (
                      <tr key={idx}>
                        <td className="px-2.5 py-1.5 text-center font-mono text-[#4a628a]">
                          {idx + 1}
                        </td>
                        <td className="px-2.5 py-1.5">
                          <p className="font-semibold text-[#07265c]">
                            {it.namaBarang.trim() || uraian.trim() || 'Item belanja'}
                          </p>
                          {fakturFormat === 'sppd' && it.nipGolongan && (
                            <p className="font-mono text-[10px] text-[#4a628a]">
                              NIP/Gol: {it.nipGolongan}
                            </p>
                          )}
                          {it.spesifikasi && (
                            <p className="text-[10px] text-[#4a628a]">{it.spesifikasi}</p>
                          )}
                        </td>
                        {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                          <td className="px-2.5 py-1.5 text-[#0b2a5b]">
                            {it.jabatanPeran || '-'}
                          </td>
                        )}
                        {fakturFormat === 'sppd' && (
                          <td className="px-2.5 py-1.5 text-[#0b2a5b]">
                            {it.tujuanTanggal || '-'}
                          </td>
                        )}
                        <td className="px-2.5 py-1.5 text-center font-mono tabular-nums text-[#07265c] whitespace-nowrap">
                          {it.volume} {it.satuan}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[#0b2a5b] whitespace-nowrap">
                          {formatRupiah(it.hargaSatuan)}
                        </td>
                        {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                            {formatRupiah(pph21Row)}
                          </td>
                        )}
                        <td className="px-2.5 py-1.5 text-right font-mono font-bold tabular-nums text-[#07265c] whitespace-nowrap">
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
                    className="rounded-xl border border-blue-100 bg-white p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#055ac8]">
                        {fakturFormat === 'faktur_belanja' ? `Item #${idx + 1}` : `Penerima #${idx + 1}`}
                      </span>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItemRow(idx)}
                          aria-label={`Hapus item rincian ${idx + 1}`}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-red-600 hover:bg-red-50"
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
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                          className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        />
                      </div>

                      {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                        <div>
                          <label
                            htmlFor={`item-jabatan-${idx}`}
                            className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                            className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                          />
                        </div>
                      )}

                      {fakturFormat === 'sppd' && (
                        <div>
                          <label
                            htmlFor={`item-nip-${idx}`}
                            className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                            className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                          />
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor={`item-spek-${idx}`}
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                          className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        />
                      </div>

                      {fakturFormat === 'sppd' && (
                        <div>
                          <label
                            htmlFor={`item-tujuan-${idx}`}
                            className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                            className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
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
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                          className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`item-satuan-${idx}`}
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                              className="w-full min-w-0 rounded-lg border border-blue-200 bg-[#f8fbff] px-2 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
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
                              className="shrink-0 rounded-lg border border-blue-200 bg-[#f4f8fd] px-2 text-[11px] text-[#0b2a5b] hover:bg-sky-50"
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
                            className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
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
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                          className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        />
                      </div>

                      {(fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') && (
                        <div>
                          <label
                            htmlFor={`item-pph21-${idx}`}
                            className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                            className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                          />
                        </div>
                      )}

                      <div>
                        <span className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]">
                          {fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah'
                            ? 'Diterima (Netto)'
                            : 'Jumlah'}
                        </span>
                        <div className="flex h-[30px] items-center justify-end rounded-lg border border-blue-100 bg-[#f4f8fd] px-2.5 font-mono text-xs font-bold tabular-nums text-[#07265c]">
                          {formatRupiah(
                            fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah'
                              ? Math.max(
                                  0,
                                  it.jumlah - Math.max(0, Math.round(Number(it.pajakPph21) || 0))
                                )
                              : it.jumlah
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-blue-100 pt-2.5 text-xs">
              <span className="font-semibold text-[#0b2a5b]">
                {fakturFormat === 'honorarium'
                  ? 'Total Bruto Daftar Honorarium:'
                  : fakturFormat === 'sppd'
                    ? 'Total Biaya Perjalanan Dinas (SPPD):'
                    : fakturFormat === 'jasa_upah'
                      ? 'Total Bruto Daftar Jasa / Upah:'
                      : 'Total Rincian Belanja (Nota Pesanan & BAST):'}
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold tabular-nums text-[#07265c]">
                  {formatRupiah(itemsTotal)}
                </span>
                {itemsTotal > 0 && Math.round(Number(jumlahBruto) || 0) !== itemsTotal && (
                  <button
                    type="button"
                    onClick={() => setJumlahBruto(String(itemsTotal))}
                    className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    Samakan Bruto
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="tx-alamat" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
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
                  className="mb-2 w-full rounded-xl border border-blue-200 bg-[#f4f8fd] px-3 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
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
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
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
              <label htmlFor="tx-npwp" className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                NPWP Rekanan / Penerima (Opsional)
              </label>
              <input
                id="tx-npwp"
                type="text"
                value={npwpPenerima}
                onChange={(e) => setNpwpPenerima(e.target.value)}
                placeholder="01.234.567.8-001.000"
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div
            ref={taxSectionRef}
            id="tx-tax-section"
            className="rounded-2xl border border-blue-100 bg-[#f4f8fd] px-4 py-3.5 text-xs"
          >
            {fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#4a628a]">
                    {fakturFormat === 'jasa_upah'
                      ? 'Potongan Pajak Jasa / Upah (PPh 21):'
                      : 'Potongan Pajak Honorarium (PPh 21):'}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[#07265c]">
                    PPh 21 {formatRupiah(liveTaxPreview.pph21)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between border-t border-blue-100 pt-1.5">
                  <span className="font-semibold text-[#0b2a5b]">Nilai Dibayar Netto:</span>
                  <span className="font-mono font-bold tabular-nums text-[#0f8f79]">
                    {formatRupiah(liveTaxPreview.netto)}
                  </span>
                </div>
              </>
            ) : fakturFormat === 'sppd' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#4a628a]">Ketentuan Pajak SPPD:</span>
                  <span className="font-mono font-semibold tabular-nums text-[#07265c]">
                    Bebas Pajak (Perjalanan Dinas / SPPD)
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between border-t border-blue-100 pt-1.5">
                  <span className="font-semibold text-[#0b2a5b]">Nilai Dibayar Netto:</span>
                  <span className="font-mono font-bold tabular-nums text-[#0f8f79]">
                    {formatRupiah(liveTaxPreview.netto)}
                  </span>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Calculator className="h-3.5 w-3.5 text-[#0284e8]" />
                    <span className="font-bold text-[#07265c]">
                      Potongan Pajak Belanja Barang / Jasa (PPh &amp; PPD)
                    </span>
                  </div>
                  <div className="inline-flex rounded-full border border-blue-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setPajakManual(false)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all ${
                        !pajakManual
                          ? 'bg-[#062a6f] text-white'
                          : 'text-[#4a628a] hover:text-[#07265c]'
                      }`}
                    >
                      Otomatis BOS
                    </button>
                    <button
                      type="button"
                      onClick={handleEnableManualTax}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all ${
                        pajakManual
                          ? 'bg-gradient-to-r from-[#0284e8] to-[#064ab3] text-white'
                          : 'text-[#4a628a] hover:text-[#07265c]'
                      }`}
                    >
                      Input Manual PPh &amp; PPD
                    </button>
                  </div>
                </div>

                {pajakManual ? (
                  <div className="space-y-3 rounded-xl border border-blue-100 bg-white p-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <div>
                        <label
                          htmlFor="tx-manual-pph-type"
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
                        >
                          Jenis PPh
                        </label>
                        <select
                          id="tx-manual-pph-type"
                          value={manualPphType}
                          onChange={(e) =>
                            setManualPphType(e.target.value as 'pph22' | 'pph23' | 'pph21')
                          }
                          className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        >
                          <option value="pph22">PPh Pasal 22</option>
                          <option value="pph23">PPh Pasal 23</option>
                          <option value="pph21">PPh Pasal 21</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="tx-manual-pph"
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                          className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="tx-manual-ppd"
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                          className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="tx-manual-ppn"
                          className="mb-1 block text-[11px] font-semibold text-[#0b2a5b]"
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
                          className="w-full rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-blue-100 bg-[#f4f8fd] px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4a628a]">
                        <span>Jumlah PPh + PPD (Otomatis Terjumlah):</span>
                        <span className="font-mono font-semibold tabular-nums text-[#07265c]">
                          {formatRupiah(manualPphNum)} + {formatRupiah(manualPpdNum)} ={' '}
                          {formatRupiah(manualPphNum + manualPpdNum)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#0b2a5b]">
                          Total Potongan Pajak (PPh + PPD{manualPpnNum > 0 ? ' + PPN' : ''}):
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#07265c]">
                          {formatRupiah(liveTaxPreview.totalPajak)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-t border-blue-100 pt-1.5">
                        <span className="font-semibold text-[#07265c]">
                          Nilai Dibayar Netto (Bruto − Total Pajak):
                        </span>
                        <span className="font-mono text-sm font-bold tabular-nums text-[#0f8f79]">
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
                      <span className="text-[#4a628a]">Estimasi Pajak BOS Otomatis:</span>
                      <span className="font-mono font-semibold tabular-nums text-[#07265c]">
                        PPN {formatRupiah(liveTaxPreview.ppn)} · PPh22{' '}
                        {formatRupiah(liveTaxPreview.pph22)} · PPh23{' '}
                        {formatRupiah(liveTaxPreview.pph23)} · PPD{' '}
                        {formatRupiah(liveTaxPreview.ppd)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#4a628a]">Total Potongan Pajak:</span>
                      <span className="font-mono font-semibold tabular-nums text-[#07265c]">
                        {formatRupiah(liveTaxPreview.totalPajak)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-blue-100 pt-1.5">
                      <span className="font-semibold text-[#0b2a5b]">Nilai Dibayar Netto:</span>
                      <span className="font-mono font-bold tabular-nums text-[#0f8f79]">
                        {formatRupiah(liveTaxPreview.netto)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-blue-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-medium text-[#0b2a5b] hover:bg-[#f4f8fd]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60"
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
    </div>,
    document.body
  );
};
