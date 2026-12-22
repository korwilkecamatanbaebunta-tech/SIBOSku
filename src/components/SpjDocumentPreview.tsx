import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  FileCheck2,
  FileText,
  Pencil,
  Printer,
} from 'lucide-react';
import type {
  BkuTransaction,
  FakturFormat,
  RapbsItem,
  SpjDocumentPackage,
  VendorPartner,
} from '../types/bos';
import {
  bulanIndonesia,
  extractKuitansiShortNumber,
  formatNominalId,
  formatRupiah,
  formatRupiahDot,
  formatTanggalIndonesia,
  formatTanggalSlash,
  hariIndonesia,
  parseIsoDateParts,
  resolveFakturFormat,
  resolveNamaPenyedia,
  resolveNomorFaktur,
  splitKopDinasLines,
  terbilang,
  type TransactionUpdateInput,
} from '../utils/bosLogic';
import { buildSpjPdf, type SpjDocType } from '../utils/pdfGenerator';
import { GoogleDriveExportModal } from './GoogleDriveExportModal';
import { TransactionFormModal } from './TransactionFormModal';

interface SpjDocumentPreviewProps {
  spjList: SpjDocumentPackage[];
  selectedSpjId: string | null;
  onSelectSpj: (id: string) => void;
  onSavePdfArchive: (spjId: string, pdfBase64: string, fileName: string) => Promise<void>;
  transactions?: BkuTransaction[];
  rapbs?: RapbsItem[];
  vendors?: VendorPartner[];
  onUpdateTransaction?: (
    transactionId: string,
    payload: TransactionUpdateInput
  ) => Promise<void>;
}

export const SpjDocumentPreview: React.FC<SpjDocumentPreviewProps> = ({
  spjList,
  selectedSpjId,
  onSelectSpj,
  onSavePdfArchive,
  transactions = [],
  rapbs = [],
  vendors = [],
  onUpdateTransaction,
}) => {
  const [activeDocTab, setActiveDocTab] = useState<
    'kuitansi' | 'bast' | 'nota_pesanan' | 'faktur' | 'kuitansi_faktur'
  >('kuitansi');
  const [fakturFormatOverride, setFakturFormatOverride] = useState<FakturFormat | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);

  const selectedSpj =
    spjList.find((s) => s.id === selectedSpjId) || spjList[0] || null;

  const editingTxForPreview = useMemo<BkuTransaction | null>(() => {
    if (!selectedSpj) return null;
    const matched = transactions.find((t) => t.id === selectedSpj.transactionId);
    if (matched) return matched;
    return {
      id: selectedSpj.transactionId,
      tanggal: selectedSpj.tanggalLunasBayar || selectedSpj.tanggalKuitansi,
      noBukti: selectedSpj.noBuktiBku,
      kodeKegiatan: selectedSpj.kodeKegiatan,
      kodeRekening: selectedSpj.kodeRekening,
      uraian: selectedSpj.uraianKegiatan,
      penerima: selectedSpj.penerima,
      ...(selectedSpj.namaPenyedia !== undefined
        ? { namaPenyedia: selectedSpj.namaPenyedia }
        : {}),
      ...(selectedSpj.vendorId !== undefined ? { vendorId: selectedSpj.vendorId } : {}),
      alamatPenerima: selectedSpj.alamatPenerima,
      npwpPenerima: selectedSpj.npwpPenerima,
      jumlahBruto: selectedSpj.jumlahBruto,
      ppn: selectedSpj.ppn,
      pph21: selectedSpj.pph21,
      pph22: selectedSpj.pph22,
      pph23: selectedSpj.pph23,
      ppd: selectedSpj.ppd,
      pajakManual: selectedSpj.pajakManual,
      jumlahNetto: selectedSpj.jumlahNetto,
      jenisBelanja: selectedSpj.jenisBelanja,
      fakturFormat: selectedSpj.fakturFormat,
      items: selectedSpj.items,
      source: 'manual',
      spjId: selectedSpj.id,
      nomorNotaPesanan: selectedSpj.nomorNotaPesanan,
      tanggalNotaPesanan: selectedSpj.tanggalNotaPesanan,
      nomorFaktur: selectedSpj.nomorFaktur,
      tanggalFaktur: selectedSpj.tanggalFaktur,
      nomorBast: selectedSpj.nomorBast,
      tanggalBast: selectedSpj.tanggalBast,
      tanggalLunasBayar: selectedSpj.tanggalLunasBayar || selectedSpj.tanggalKuitansi,
    };
  }, [selectedSpj, transactions]);

  useEffect(() => {
    setFakturFormatOverride(null);
  }, [selectedSpj?.id]);

  const effectiveFakturFormat: FakturFormat = selectedSpj
    ? fakturFormatOverride || resolveFakturFormat(selectedSpj)
    : 'faktur_belanja';
  const isCombined = activeDocTab === 'kuitansi_faktur';

  const handleDownloadPdf = async (kind: SpjDocType) => {
    if (!selectedSpj) return;
    setExporting(kind);
    setExportSuccess(null);
    setExportError(null);
    try {
      const { doc, base64, fileName } = await buildSpjPdf(selectedSpj, kind, {
        fakturFormat: effectiveFakturFormat,
      });
      doc.save(fileName);
      if (kind === 'paket_lengkap') {
        await onSavePdfArchive(selectedSpj.id, base64, fileName);
      }
      setExportSuccess(`File ${fileName} berhasil dibuat dan siap cetak.`);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Gagal menyusun atau mengunduh file PDF.'
      );
    } finally {
      setExporting(null);
    }
  };

  if (!selectedSpj) {
    return (
      <div className="rounded-2xl border border-blue-100 bg-white p-12 text-center shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
        <FileText className="mx-auto h-10 w-10 text-blue-200" />
        <h3 className="mt-3 font-display text-base font-bold text-[#07265c]">Belum Ada Dokumen SPJ</h3>
        <p className="mt-1 text-sm text-slate-500">
          Impor Buku Kas Umum atau buat transaksi baru untuk menghasilkan Kuitansi, BAST, dan Nota Pesanan otomatis.
        </p>
      </div>
    );
  }

  const renderSignatureSlot = (
    title: string,
    nama: string,
    nip: string,
    compact = false,
    tall = false
  ) => (
    <div className="flex flex-col items-center text-center text-[10pt] text-black">
      <p className="text-[10pt] text-black">{title}</p>
      <div className={tall ? 'my-2 h-14 w-44' : compact ? 'my-1 h-9 w-40' : 'my-2 h-16 w-44'} />
      <p className="min-w-[11rem] border-b border-black px-3 pb-0.5 text-[10pt] font-semibold text-black">
        {nama || '\u00A0'}
      </p>
      <p className="mt-0.5 font-mono text-[10pt] text-black">
        {nip && nip !== '-' ? `NIP. ${nip}` : 'Rekanan / Penyedia'}
      </p>
    </div>
  );

  const renderTwoLineSignatureSlot = (
    line1: string,
    line2: string,
    nama: string,
    nip: string,
    compact = false,
    line1Small = false
  ) => (
    <div className="flex flex-col items-center text-[10pt] text-black">
      <div className="w-64">
        <div className="mx-auto w-fit text-left text-[10pt] leading-snug text-black">
          <p className={line1Small ? 'text-[8pt] leading-[1.65]' : ''}>{line1}</p>
          <p>{line2}</p>
        </div>
        <div className={compact ? 'h-14' : 'h-20'} />
        <p className="text-center text-[10pt] font-bold text-black">{nama}</p>
        <div className="mt-1 border-b border-black" />
        <p className="mt-1 text-center text-[10pt] text-black">
          {nip && nip !== '-' ? `NIP. ${nip}` : 'Rekanan / Penyedia'}
        </p>
      </div>
    </div>
  );

  const renderKopSuratHeader = (compact = false) => {
    const [kopLine1, kopLine2] = splitKopDinasLines(selectedSpj.sekolah);
    const s = selectedSpj.sekolah;
    const addrLine1 = [
      s.alamat,
      s.kecamatan && !/kec\./i.test(s.alamat) ? `Kecamatan ${s.kecamatan}` : '',
    ]
      .filter((x) => x && x !== '-')
      .join(', ');
    const addrLine2 = [
      s.kabupaten,
      s.provinsi,
      s.kodePos && s.kodePos !== '-' ? `Kode Pos : ${s.kodePos}` : '',
    ]
      .filter((x) => x && x !== '-')
      .join(', ');
    return (
      <header className="pb-1 text-black">
        <div className="flex items-center justify-between gap-4">
          <div
            className={`flex shrink-0 items-center justify-center ${
              compact ? 'h-20 w-20' : 'h-24 w-24'
            }`}
          >
            {s.logoKiri && (
              <img
                src={s.logoKiri}
                alt="Logo Pemerintah Daerah"
                className={`${compact ? 'max-h-20 max-w-20' : 'max-h-24 max-w-24'} object-contain`}
              />
            )}
          </div>
          <div className="flex-1 text-center leading-tight text-black">
            <p
              className={`${
                compact ? 'text-[11pt]' : 'text-[12.5pt]'
              } font-medium tracking-wide uppercase text-black`}
            >
              {kopLine1}
            </p>
            <p
              className={`${
                compact ? 'text-[11pt]' : 'text-[12.5pt]'
              } font-medium tracking-wide uppercase text-black`}
            >
              {kopLine2}
            </p>
            <h2
              className={`mt-0.5 font-extrabold tracking-tight uppercase text-black ${
                compact ? 'text-[14pt]' : 'text-[16.5pt]'
              }`}
            >
              {s.namaSekolah}
            </h2>
            {addrLine1 && (
              <p className={`mt-0.5 text-black ${compact ? 'text-[9pt]' : 'text-[9.5pt]'}`}>
                Alamat : {addrLine1}
              </p>
            )}
            {addrLine2 && (
              <p className={`text-black ${compact ? 'text-[9pt]' : 'text-[9.5pt]'}`}>
                {addrLine2}
              </p>
            )}
          </div>
          <div
            className={`flex shrink-0 items-center justify-center ${
              compact ? 'h-20 w-20' : 'h-24 w-24'
            }`}
          >
            {s.logoKanan && (
              <img
                src={s.logoKanan}
                alt="Logo Sekolah"
                className={`${compact ? 'max-h-20 max-w-20' : 'max-h-24 max-w-24'} object-contain`}
              />
            )}
          </div>
        </div>
        <div className={`${compact ? 'mt-2' : 'mt-3'} border-t-[2.5px] border-black pt-[2px]`}>
          <div className="border-t border-black" />
        </div>
      </header>
    );
  };

  const renderKuitansiBody = (compact = false) => (
    <div className={`${compact ? 'mt-3' : 'mt-6'} text-black`}>
      <div className="text-center">
        <h3 className="text-[14pt] font-bold tracking-[0.28em] text-black">
          KUITANSI
        </h3>
      </div>

      {/* Blok Metadata Kuitansi (Kiri Atas) */}
      <div
        className={`${
          compact ? 'mt-2.5' : 'mt-6'
        } w-full max-w-sm text-[10pt] leading-snug text-black`}
      >
        <div className="grid grid-cols-[145px_10px_1fr] py-0.5">
          <span>Nomor</span>
          <span>:</span>
          <span className="font-mono">
            {extractKuitansiShortNumber(selectedSpj.nomorKuitansi, selectedSpj.noBuktiBku)}
          </span>
        </div>
        <div className="grid grid-cols-[145px_10px_1fr] py-0.5">
          <span>Tahun Anggaran</span>
          <span>:</span>
          <span>{selectedSpj.sekolah.tahunAnggaran}</span>
        </div>
        <div className="grid grid-cols-[145px_10px_1fr] py-0.5">
          <span>Nomor Bukti</span>
          <span>:</span>
          <span className="font-mono">{selectedSpj.noBuktiBku}</span>
        </div>
        <div className="grid grid-cols-[145px_10px_1fr] py-0.5">
          <span>Kode Rekening</span>
          <span>:</span>
          <span className="font-mono">{selectedSpj.kodeRekening}</span>
        </div>
        <div className="mt-1 border-b border-dashed border-black" />
      </div>

      {/* Rincian Pembayaran dengan Garis Putus-putus */}
      <div
        className={`${
          compact ? 'mt-3 space-y-2 leading-snug' : 'mt-6 space-y-3.5 leading-relaxed'
        } text-[10pt] text-black`}
      >
        <div className="grid grid-cols-[175px_12px_1fr] items-start">
          <span>Telah terima dari</span>
          <span>:</span>
          <div className="border-b border-dashed border-black pb-0.5">
            Bendahara BOS {selectedSpj.sekolah.namaSekolah}
          </div>
        </div>
        <div className="grid grid-cols-[175px_12px_1fr] items-start">
          <span>Uang sejumlah</span>
          <span>:</span>
          <div className="border-b border-dashed border-black pb-0.5 font-bold italic">
            {selectedSpj.terbilang}
          </div>
        </div>
        <div className="grid grid-cols-[175px_12px_1fr] items-start">
          <span>Untuk Pembayaran</span>
          <span>:</span>
          <div className="border-b border-dashed border-black pb-0.5">
            {selectedSpj.uraianKegiatan}
          </div>
        </div>
      </div>

      {/* Kotak Jajar Genjang Nominal Rupiah */}
      <div className={`${compact ? 'mt-3' : 'mt-6'} flex items-center text-[10pt] text-black`}>
        <span className="w-[100px] shrink-0">Terbilang</span>
        <span className="w-[16px] shrink-0">:</span>
        <div
          className={`ml-1 inline-block -skew-x-12 border-[1.5px] border-black ${
            compact ? 'px-5 py-1.5' : 'px-7 py-2'
          }`}
        >
          <span className="inline-block skew-x-12 text-[14pt] font-bold italic tabular-nums tracking-tight text-black">
            {formatRupiahDot(selectedSpj.jumlahBruto)}
          </span>
        </div>
      </div>

      {/* Blok Tanda Tangan 3 Kolom */}
      <div
        className={`${
          compact ? 'mt-4 gap-4' : 'mt-10 gap-6'
        } grid grid-cols-1 text-[10pt] text-black sm:grid-cols-3`}
      >
        <div className={compact ? 'sm:pt-3' : 'sm:pt-6'}>
          <p>Setuju bayar</p>
          <p>
            {/UPT/i.test(selectedSpj.sekolah.namaSekolah)
              ? 'Kepala UPT,'
              : 'Kepala Sekolah,'}
          </p>
          <div className="my-2 h-16" />
          <p className="inline-block border-b border-black font-bold">
            {selectedSpj.sekolah.namaKepalaSekolah}
          </p>
          <p className="mt-0.5 text-[10pt]">
            NIP. {selectedSpj.sekolah.nipKepalaSekolah}
          </p>
        </div>

        <div className={compact ? 'sm:pt-3' : 'sm:pt-6'}>
          <p>
            Lunas Bayar :{' '}
            {formatTanggalSlash(
              selectedSpj.tanggalLunasBayar || selectedSpj.tanggalKuitansi
            )}
          </p>
          <p>Bendahara BOSP,</p>
          <div className="my-2 h-16" />
          <p className="inline-block border-b border-black font-bold">
            {selectedSpj.sekolah.namaBendahara}
          </p>
          <p className="mt-0.5 text-[10pt]">
            NIP. {selectedSpj.sekolah.nipBendahara}
          </p>
        </div>

        <div>
          <p className="mb-0.5">
            {(
              selectedSpj.sekolah.kecamatan ||
              selectedSpj.sekolah.kabupaten.replace(/^Kab\.\s*/i, '')
            ).replace(/^(Kecamatan|Kec\.)\s+/i, '')}
            , {formatTanggalSlash(selectedSpj.tanggalKuitansi)}
          </p>
          <p className={compact ? 'mt-2' : 'mt-4'}>Yang Menerima,</p>
          <div className="my-2 h-16" />
          <p className="w-44 border-b border-dashed border-black pb-0.5 font-semibold text-black">
            {selectedSpj.penerima || '\u00A0'}
          </p>
        </div>
      </div>

      {/* Catatan Ringkas Pajak */}
      {!compact &&
        selectedSpj.ppn +
          selectedSpj.pph21 +
          selectedSpj.pph22 +
          selectedSpj.pph23 +
          (selectedSpj.ppd || 0) >
          0 && (
        <div className="mt-8 border-t border-black pt-3 font-mono text-[10pt] text-black">
          <p>
            Potongan Pajak:{' '}
            {formatRupiah(
              selectedSpj.ppn +
                selectedSpj.pph21 +
                selectedSpj.pph22 +
                selectedSpj.pph23 +
                (selectedSpj.ppd || 0)
            )}
            {(selectedSpj.ppd || 0) > 0
              ? ` (PPD ${formatRupiah(selectedSpj.ppd || 0)})`
              : ''}{' '}
            · Netto: {formatRupiah(selectedSpj.jumlahNetto)}
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left SPJ Package Selector */}
      <aside className="no-print space-y-3 lg:col-span-4">
        <div className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
          <div className="relative overflow-hidden border-b border-blue-100 bg-gradient-to-br from-[#e3f1ff] via-[#f4f8fd] to-white px-4 py-4">
            <h3 className="font-display text-sm font-bold text-[#07265c]">
              Daftar Paket SPJ ({spjList.length})
            </h3>
            <p className="mt-0.5 text-xs text-[#4a628a]">
              Setiap paket otomatis berisi Kuitansi, BAST, Nota Pesanan &amp; Faktur Belanja
            </p>
          </div>
          <div className="divide-y divide-blue-50 max-h-[680px] overflow-y-auto">
            {spjList.map((item) => {
              const active = item.id === selectedSpj.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSpj(item.id)}
                  className={`w-full px-4 py-3.5 text-left transition-colors ${
                    active ? 'bg-[#eaf4ff] ring-1 ring-inset ring-sky-200' : 'hover:bg-sky-50/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#07265c]">
                      {item.noBuktiBku}
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#055ac8]">
                      {formatRupiah(item.jumlahBruto)}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-1 text-sm font-bold text-[#07265c]">
                    {item.penerima}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-xs text-[#4a628a]">
                    {item.uraianKegiatan}
                  </p>
                  <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold">
                    {item.pdfSavedAt ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#0f8f79]" />
                        <span className="text-[#0f8f79]">Arsip PDF Tersimpan</span>
                      </>
                    ) : (
                      <>
                        <FileText className="h-3.5 w-3.5 text-[#0284e8]" />
                        <span className="text-[#055ac8]">Siap Cetak PDF</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Right Document Toolbar + F4 Sheet */}
      <section className="space-y-4 lg:col-span-8">
        <div className="no-print rounded-2xl border border-blue-100 bg-white p-4 shadow-[0_6px_22px_rgba(12,42,92,0.05)] sm:p-5">
          <div className="flex flex-col gap-3">
            <div className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-full border border-blue-100 bg-[#eef4fc] p-1">
              {(
                [
                  { id: 'kuitansi', label: 'Kuitansi' },
                  { id: 'bast', label: 'Berita Acara (BAST)' },
                  { id: 'nota_pesanan', label: 'Nota Pesanan' },
                  {
                    id: 'faktur',
                    label:
                      effectiveFakturFormat === 'honorarium'
                        ? 'Daftar Honorarium'
                        : effectiveFakturFormat === 'sppd'
                          ? 'Daftar SPPD'
                          : effectiveFakturFormat === 'jasa_upah'
                            ? 'Daftar Jasa / Upah'
                            : 'Faktur Belanja',
                  },
                  { id: 'kuitansi_faktur', label: 'Kuitansi + Faktur' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveDocTab(tab.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
                    activeDocTab === tab.id
                      ? 'bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0552b5] text-white shadow-xs'
                      : 'text-[#1c396b] hover:bg-white/80 hover:text-[#07265c]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadPdf(activeDocTab)}
                disabled={exporting !== null}
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-4 py-2 text-xs font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-50 whitespace-nowrap transition-colors"
              >
                <Download className="h-3.5 w-3.5 text-[#0284e8]" />
                {exporting === activeDocTab ? 'Menyusun...' : 'Unduh PDF Ini'}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadPdf('paket_lengkap')}
                disabled={exporting !== null}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#07327e] to-[#04235e] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(4,35,94,0.28)] hover:brightness-110 whitespace-nowrap transition-all"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                {exporting === 'paket_lengkap' ? 'Menyimpan...' : 'Simpan Paket PDF (4-in-1)'}
              </button>
              <button
                type="button"
                onClick={() => setDriveModalOpen(true)}
                disabled={exporting !== null}
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-[#f4f9ff] px-4 py-2 text-xs font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-100 whitespace-nowrap transition-colors disabled:opacity-60"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                Ekspor ke Drive
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                aria-label="Cetak dokumen"
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-3.5 py-2 text-xs font-medium text-[#055ac8] shadow-2xs hover:bg-sky-50 transition-colors"
              >
                <Printer className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-blue-100 pt-3 text-xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#0f8f79]" />
                <span className="font-medium text-[#0f766e]">
                  Siap Cetak PDF (F4 215×330 mm · Margin Kanan &amp; Bawah 1,75 cm, Atas &amp; Kiri 2,54 cm)
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-slate-500">{selectedSpj.nomorKuitansi}</span>
              </div>
              {selectedSpj.pdfSavedAt && (
                <p className="text-xs text-[#0f766e]">
                  Arsip PDF tersimpan ({new Date(selectedSpj.pdfSavedAt).toLocaleString('id-ID')})
                </p>
              )}
            </div>

            {onUpdateTransaction && editingTxForPreview && (
              <button
                type="button"
                onClick={() => setEditModalOpen(true)}
                disabled={exporting !== null}
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 whitespace-nowrap transition-colors disabled:opacity-60"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Transaksi
              </button>
            )}
          </div>

          {exportSuccess && (
            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
              {exportSuccess}
            </div>
          )}
          {exportError && (
            <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800">
              {exportError}
            </div>
          )}
        </div>

        {/* Printable F4 (215 x 330 mm) Sheet Preview */}
        <article
          className={`print-sheet rounded-xl border border-black bg-white text-black shadow-sm ${
            isCombined ? 'p-6 sm:p-8' : 'p-8 sm:p-11'
          }`}
        >
          {/* Kop Surat Resmi Sekolah */}
          {(activeDocTab === 'kuitansi' ||
            activeDocTab === 'bast' ||
            activeDocTab === 'nota_pesanan' ||
            activeDocTab === 'kuitansi_faktur' ||
            (activeDocTab === 'faktur' && effectiveFakturFormat !== 'faktur_belanja')) &&
            renderKopSuratHeader(isCombined)}

          {(activeDocTab === 'kuitansi' || activeDocTab === 'kuitansi_faktur') &&
            renderKuitansiBody(isCombined)}

          {activeDocTab === 'bast' && (
            <div className="mt-6 space-y-5 text-[10pt] text-black">
              <div className="text-center">
                <h3 className="text-lg font-bold tracking-wide text-black underline underline-offset-4">
                  BERITA ACARA SERAH TERIMA BARANG / JASA
                </h3>
                <p className="mt-1 font-mono text-[8pt] text-black">
                  Nomor: {selectedSpj.nomorBast}
                </p>
              </div>

              <p className="leading-relaxed text-black">
                Pada hari ini <strong>{hariIndonesia(selectedSpj.tanggalBast)}</strong>, tanggal{' '}
                <strong>{parseIsoDateParts(selectedSpj.tanggalBast).day}</strong>, bulan{' '}
                <strong>{bulanIndonesia(selectedSpj.tanggalBast)}</strong> tahun{' '}
                <strong>{parseIsoDateParts(selectedSpj.tanggalBast).year}</strong>, kami yang
                bertanda tangan di bawah ini:
              </p>

              <div className="space-y-3 rounded-lg border border-black bg-neutral-50 p-4 text-[10pt] text-black">
                <div className="grid grid-cols-[18px_125px_10px_1fr] gap-y-0.5 text-black">
                  <span>1.</span>
                  <span>Nama Penyedia</span>
                  <span>:</span>
                  <span className="font-semibold text-black">
                    {resolveNamaPenyedia(selectedSpj) || '\u00A0'}
                  </span>
                  <span />
                  <span>Alamat</span>
                  <span>:</span>
                  <span className="text-black">{selectedSpj.alamatPenerima || '-'}</span>
                  <span />
                  <span className="col-span-3 pt-0.5 text-black">
                    Selanjutnya disebut sebagai <strong>PIHAK PERTAMA</strong> (Yang Menyerahkan).
                  </span>
                </div>
                <div className="grid grid-cols-[18px_125px_10px_1fr] gap-y-0.5 text-black">
                  <span>2.</span>
                  <span>Nama Penerima</span>
                  <span>:</span>
                  <span className="font-semibold text-black">
                    {selectedSpj.sekolah.namaPengurusBarang}
                  </span>
                  <span />
                  <span>Jabatan</span>
                  <span>:</span>
                  <span className="text-black">
                    Pengurus Barang {selectedSpj.sekolah.namaSekolah}
                  </span>
                  <span />
                  <span>NIP</span>
                  <span>:</span>
                  <span className="font-mono text-black">
                    {selectedSpj.sekolah.nipPengurusBarang}
                  </span>
                  <span />
                  <span className="col-span-3 pt-0.5 text-black">
                    Selanjutnya disebut sebagai <strong>PIHAK KEDUA</strong> (Yang Menerima).
                  </span>
                </div>
              </div>

              <p className="text-black">
                Berdasarkan Nota Pesanan Nomor{' '}
                <span className="font-mono font-medium">{selectedSpj.nomorNotaPesanan}</span>, PIHAK
                PERTAMA telah menyerahkan kepada PIHAK KEDUA dalam keadaan baik dan lengkap:
              </p>

              <div className="overflow-x-auto">
                <table className="w-full table-auto border-collapse border border-black text-[10pt] text-black">
                  <thead className="bg-neutral-100 text-black">
                    <tr>
                      <th className="w-[1%] border border-black px-2 py-2 text-center whitespace-nowrap">No</th>
                      <th className="border border-black px-2.5 py-2 text-left">Uraian Barang / Jasa</th>
                      <th className="border border-black px-2.5 py-2 text-left">Spesifikasi</th>
                      <th className="w-[1%] border border-black px-2 py-2 text-center">Vol</th>
                      <th className="w-[1%] border border-black px-2.5 py-2 text-right">Harga Satuan (Rp)</th>
                      <th className="w-[1%] border border-black px-2.5 py-2 text-right">Jumlah (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedSpj.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="w-[1%] border border-black px-2 py-2 text-center tabular-nums whitespace-nowrap">
                          {idx + 1}
                        </td>
                        <td className="border border-black px-2.5 py-2 font-medium text-black">
                          {it.namaBarang}
                        </td>
                        <td className="border border-black px-2.5 py-2 text-black">
                          {it.spesifikasi}
                        </td>
                        <td className="w-[1%] border border-black px-2 py-2 text-center tabular-nums whitespace-nowrap">
                          {it.volume} {it.satuan}
                        </td>
                        <td className="w-[1%] border border-black px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatNominalId(it.hargaSatuan)}
                        </td>
                        <td className="w-[1%] border border-black px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatNominalId(it.jumlah)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-neutral-100 font-semibold text-black">
                      <td colSpan={5} className="border border-black px-2.5 py-2 text-right">
                        TOTAL NILAI SERAH TERIMA
                      </td>
                      <td className="w-[1%] border border-black px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatNominalId(selectedSpj.jumlahBruto)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <p className="pt-3 leading-relaxed text-black">
                Demikian Berita Acara Serah Terima ini dibuat untuk dipergunakan sebagai dasar
                pembayaran dana BOS.
              </p>

              <div className="grid grid-cols-1 gap-6 pt-4 sm:grid-cols-3">
                {renderSignatureSlot(
                  'PIHAK PERTAMA (Penyedia),',
                  selectedSpj.penerima,
                  '-'
                )}
                {renderSignatureSlot(
                  'PIHAK KEDUA (Penerima),',
                  selectedSpj.sekolah.namaPengurusBarang,
                  selectedSpj.sekolah.nipPengurusBarang
                )}
                {renderSignatureSlot(
                  'Mengetahui, Kepala Sekolah',
                  selectedSpj.sekolah.namaKepalaSekolah,
                  selectedSpj.sekolah.nipKepalaSekolah
                )}
              </div>
            </div>
          )}

          {activeDocTab === 'nota_pesanan' && (
            <div className="mt-6 space-y-5 text-[10pt] text-black">
              <div className="text-center">
                <h3 className="text-lg font-bold tracking-wide text-black underline underline-offset-4">
                  NOTA PESANAN BARANG / JASA
                </h3>
                <p className="mt-1 font-mono text-[8pt] text-black">
                  Nomor: {selectedSpj.nomorNotaPesanan}
                </p>
              </div>

              <div className="flex flex-wrap justify-between gap-4 text-[10pt] text-black">
                <div>
                  <p className="text-black">Kepada Yth.</p>
                  <p className="font-semibold text-black">
                    {resolveNamaPenyedia(selectedSpj) || '\u00A0'}
                  </p>
                  <p className="text-black">{selectedSpj.alamatPenerima}</p>
                </div>
                <div className="text-right">
                  <p className="text-black">
                    Tanggal Pesanan: <strong>{formatTanggalIndonesia(selectedSpj.tanggalNotaPesanan)}</strong>
                  </p>
                  <p className="text-black">
                    Batas Pengiriman: <strong>{formatTanggalIndonesia(selectedSpj.batasPengiriman)}</strong>
                  </p>
                </div>
              </div>

              <p className="text-black">
                Mohon dikirimkan barang/jasa untuk keperluan{' '}
                <strong>{selectedSpj.uraianKegiatan}</strong> (Sumber Dana BOS TA{' '}
                {selectedSpj.sekolah.tahunAnggaran}) dengan rincian berikut:
              </p>

              <div className="overflow-x-auto">
                <table className="w-full table-auto border-collapse border border-black text-[10pt] text-black">
                  <thead className="bg-neutral-100 text-black">
                    <tr>
                      <th className="w-[1%] border border-black px-2 py-2 text-center whitespace-nowrap">No</th>
                      <th className="border border-black px-2.5 py-2 text-left">Nama Barang/Jasa</th>
                      <th className="border border-black px-2.5 py-2 text-left">Spesifikasi</th>
                      <th className="w-[1%] border border-black px-2.5 py-2 text-center">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedSpj.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="w-[1%] border border-black px-2 py-2 text-center tabular-nums whitespace-nowrap">
                          {idx + 1}
                        </td>
                        <td className="border border-black px-2.5 py-2 font-medium text-black">
                          {it.namaBarang}
                        </td>
                        <td className="border border-black px-2.5 py-2 text-black">
                          {it.spesifikasi}
                        </td>
                        <td className="w-[1%] border border-black px-2.5 py-2 text-center font-medium tabular-nums whitespace-nowrap">
                          {it.volume} {it.satuan}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-[10pt] text-black">
                Pembayaran dilakukan secara non-tunai/tunai setelah barang/jasa diterima dalam kondisi baik dan lengkap sesuai BAST.
              </p>

              <div className="grid grid-cols-1 gap-6 pt-4 sm:grid-cols-2">
                {renderSignatureSlot(
                  'Pemesan / Kepala Sekolah,',
                  selectedSpj.sekolah.namaKepalaSekolah,
                  selectedSpj.sekolah.nipKepalaSekolah
                )}
                {renderSignatureSlot(
                  'Bendahara Dana BOS,',
                  selectedSpj.sekolah.namaBendahara,
                  selectedSpj.sekolah.nipBendahara
                )}
              </div>
            </div>
          )}

          {(activeDocTab === 'faktur' || activeDocTab === 'kuitansi_faktur') && (
            <div
              className={`text-[10pt] text-black ${
                isCombined
                  ? 'mt-10 space-y-4 border-t-2 border-black pt-8'
                  : 'space-y-5'
              }`}
            >
              {/* Switcher Format Faktur (tidak tercetak saat print PDF) */}
              <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-medium text-slate-600">Format Faktur / Daftar:</span>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'faktur_belanja', label: 'Faktur Belanja' },
                      { id: 'honorarium', label: 'Daftar Honorarium' },
                      { id: 'sppd', label: 'Daftar SPPD' },
                      { id: 'jasa_upah', label: 'Daftar Jasa / Upah' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFakturFormatOverride(opt.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        effectiveFakturFormat === opt.id
                          ? 'bg-teal-700 text-white shadow-sm'
                          : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {effectiveFakturFormat === 'honorarium' &&
                (() => {
                  const tanggalDoc =
                    selectedSpj.tanggalLunasBayar ||
                    selectedSpj.tanggalFaktur ||
                    selectedSpj.tanggalKuitansi;
                  const itemBrutoSum = selectedSpj.items.reduce(
                    (sum, it) => sum + Math.round(it.jumlah || 0),
                    0
                  );
                  const itemPph21Sum = selectedSpj.items.reduce(
                    (sum, it) => sum + Math.max(0, Math.round(Number(it.pajakPph21) || 0)),
                    0
                  );
                  const totalBruto = itemBrutoSum > 0 ? itemBrutoSum : selectedSpj.jumlahBruto;
                  const totalPph21 = itemPph21Sum > 0 ? itemPph21Sum : selectedSpj.pph21;
                  const totalNetto = Math.max(0, totalBruto - totalPph21);

                  return (
                    <div className="mt-5 space-y-5 text-[10pt] text-black">
                      <div className="text-center">
                        <h3 className="text-lg font-bold tracking-wide text-black uppercase underline underline-offset-4">
                          DAFTAR PENERIMAAN HONORARIUM
                        </h3>
                        <p className="mt-1 font-mono text-[8pt] text-black">
                          Nomor: {resolveNomorFaktur(selectedSpj)} · No. Bukti BKU:{' '}
                          {selectedSpj.noBuktiBku}
                        </p>
                      </div>

                      <div className="space-y-1 rounded-lg border border-black bg-neutral-50 p-3.5 text-[10pt] text-black">
                        <div className="grid grid-cols-[175px_10px_1fr]">
                          <span className="text-black">Kegiatan / Uraian</span>
                          <span>:</span>
                          <span className="font-semibold text-black">
                            {selectedSpj.uraianKegiatan}
                          </span>
                        </div>
                        <div className="grid grid-cols-[175px_10px_1fr] text-[8pt]">
                          <span className="text-black">Kode Keg. / Rek.</span>
                          <span>:</span>
                          <span className="font-mono text-black">
                            {selectedSpj.kodeKegiatan} · {selectedSpj.kodeRekening} (TA{' '}
                            {selectedSpj.sekolah.tahunAnggaran})
                          </span>
                        </div>
                        <div className="grid grid-cols-[175px_10px_1fr] text-[8pt]">
                          <span className="text-black">Tanggal Pembayaran</span>
                          <span>:</span>
                          <span className="font-medium text-black">
                            {formatTanggalIndonesia(tanggalDoc)}
                          </span>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full table-auto border-collapse border border-black text-[10pt] text-black">
                          <thead className="bg-neutral-100 text-black">
                            <tr>
                              <th className="w-[1%] border border-black px-1.5 py-2 text-center whitespace-nowrap">No</th>
                              <th className="border border-black px-2 py-2 text-left">
                                Nama Penerima
                              </th>
                              <th className="border border-black px-2 py-2 text-left">
                                Jabatan / Tugas
                              </th>
                              <th className="w-[1%] border border-black px-1.5 py-2 text-center">Vol</th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right whitespace-nowrap">
                                Besaran (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right whitespace-nowrap">
                                Bruto (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right whitespace-nowrap">
                                PPh 21 (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right whitespace-nowrap">
                                Netto (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-center">
                                Tanda Tangan
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedSpj.items.map((it, idx) => {
                              const rowBruto = Math.max(0, Math.round(it.jumlah || 0));
                              const rowPph21 = Math.max(0, Math.round(Number(it.pajakPph21) || 0));
                              const rowNetto = Math.max(0, rowBruto - rowPph21);
                              return (
                                <tr key={idx}>
                                  <td className="w-[1%] border border-black px-1.5 py-2 text-center tabular-nums whitespace-nowrap">
                                    {idx + 1}
                                  </td>
                                  <td className="border border-black px-2 py-2 font-medium text-black">
                                    {it.namaBarang || selectedSpj.penerima}
                                  </td>
                                  <td className="border border-black px-2 py-2 text-black">
                                    <p>{it.jabatanPeran?.trim() || '-'}</p>
                                    {it.spesifikasi && it.spesifikasi !== '-' && (
                                      <p className="text-[10pt] text-black">{it.spesifikasi}</p>
                                    )}
                                  </td>
                                  <td className="w-[1%] border border-black px-1.5 py-2 text-center tabular-nums whitespace-nowrap">
                                    {it.volume} {it.satuan}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatNominalId(it.hargaSatuan)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatNominalId(rowBruto)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap text-black">
                                    {formatNominalId(rowPph21)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-black">
                                    {formatNominalId(rowNetto)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 align-bottom font-mono text-[10pt] text-black whitespace-nowrap">
                                    <div
                                      className={`flex ${
                                        idx % 2 === 0 ? 'justify-start' : 'justify-end'
                                      }`}
                                    >
                                      <span>{idx + 1}. ............</span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-neutral-100 font-bold text-black">
                              <td
                                colSpan={5}
                                className="border border-black px-2.5 py-2 text-right"
                              >
                                JUMLAH TOTAL
                              </td>
                              <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatNominalId(totalBruto)}
                              </td>
                              <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap text-black">
                                {formatNominalId(totalPph21)}
                              </td>
                              <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap text-black">
                                {formatNominalId(totalNetto)}
                              </td>
                              <td className="border border-black px-1.5 py-2" />
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      <div className="space-y-1 text-[10pt] text-black">
                        <p className="italic text-black">
                          <strong>Terbilang:</strong> {terbilang(totalBruto)}
                        </p>
                        <p className="text-[10pt] text-black">
                          Total Diterima Bersih (Netto):{' '}
                          <strong className="font-mono text-black">
                            {formatRupiah(totalNetto)}
                          </strong>{' '}
                          (Potongan PPh 21: {formatRupiah(totalPph21)})
                        </p>
                      </div>

                      <div
                        className={`grid grid-cols-1 sm:grid-cols-2 ${
                          isCombined ? 'gap-4 pt-2' : 'gap-6 pt-4'
                        }`}
                      >
                        {renderTwoLineSignatureSlot(
                          'Mengetahui / Setuju Bayar,',
                          'Kepala Sekolah',
                          selectedSpj.sekolah.namaKepalaSekolah,
                          selectedSpj.sekolah.nipKepalaSekolah,
                          isCombined
                        )}
                        {renderTwoLineSignatureSlot(
                          `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},`,
                          'Bendahara BOSP',
                          selectedSpj.sekolah.namaBendahara,
                          selectedSpj.sekolah.nipBendahara,
                          isCombined,
                          true
                        )}
                      </div>
                    </div>
                  );
                })()}

              {effectiveFakturFormat === 'sppd' &&
                (() => {
                  const tanggalDoc =
                    selectedSpj.tanggalLunasBayar ||
                    selectedSpj.tanggalFaktur ||
                    selectedSpj.tanggalKuitansi;
                  const itemSum = selectedSpj.items.reduce(
                    (sum, it) => sum + Math.round(it.jumlah || 0),
                    0
                  );
                  const totalSppd = itemSum > 0 ? itemSum : selectedSpj.jumlahBruto;

                  return (
                    <div className="mt-5 space-y-5 text-[10pt] text-black">
                      <div className="text-center">
                        <h3 className="text-lg font-bold tracking-wide text-black uppercase underline underline-offset-4">
                          DAFTAR PENERIMAAN BIAYA PERJALANAN DINAS (SPPD)
                        </h3>
                        <p className="mt-1 font-mono text-[8pt] text-black">
                          Nomor: {resolveNomorFaktur(selectedSpj)} · No. Bukti BKU:{' '}
                          {selectedSpj.noBuktiBku}
                        </p>
                      </div>

                      <div className="space-y-1 rounded-lg border border-black bg-neutral-50 p-3.5 text-[10pt] text-black">
                        <div className="grid grid-cols-[175px_10px_1fr]">
                          <span className="text-black">Keperluan / Tugas</span>
                          <span>:</span>
                          <span className="font-semibold text-black">
                            {selectedSpj.uraianKegiatan}
                          </span>
                        </div>
                        <div className="grid grid-cols-[175px_10px_1fr] text-[8pt]">
                          <span className="text-black">Kode Keg. / Rek.</span>
                          <span>:</span>
                          <span className="font-mono text-black">
                            {selectedSpj.kodeKegiatan} · {selectedSpj.kodeRekening} (TA{' '}
                            {selectedSpj.sekolah.tahunAnggaran})
                          </span>
                        </div>
                        <div className="grid grid-cols-[175px_10px_1fr] text-[8pt]">
                          <span className="text-black">Tanggal Pembayaran</span>
                          <span>:</span>
                          <span className="font-medium text-black">
                            {formatTanggalIndonesia(tanggalDoc)}
                          </span>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full table-auto border-collapse border border-black text-[10pt] text-black">
                          <thead className="bg-neutral-100 text-black">
                            <tr>
                              <th className="w-[1%] border border-black px-1.5 py-2 text-center whitespace-nowrap">No</th>
                              <th className="border border-black px-2 py-2 text-left">
                                Nama Pelaksana / NIP
                              </th>
                              <th className="border border-black px-2 py-2 text-left">
                                Tujuan &amp; Rincian Biaya
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-center">
                                Lama / Vol
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right">
                                Tarif Satuan (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right">
                                Jumlah Diterima (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-center">
                                Tanda Tangan
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedSpj.items.map((it, idx) => {
                              const cleanNip = (it.nipGolongan || '')
                                .replace(/^NIP(?:\/Gol)?\s*:\s*/i, '')
                                .trim();
                              return (
                                <tr key={idx}>
                                  <td className="w-[1%] border border-black px-1.5 py-2 text-center tabular-nums whitespace-nowrap">
                                    {idx + 1}
                                  </td>
                                  <td className="border border-black px-2 py-2">
                                    <p className="font-medium text-black">
                                      {it.namaBarang || selectedSpj.penerima}
                                    </p>
                                    {cleanNip && (
                                      <p
                                        className={`text-[9pt] text-black ${
                                          cleanNip.includes(' ') ? '' : 'whitespace-nowrap'
                                        }`}
                                      >
                                        {cleanNip}
                                      </p>
                                    )}
                                  </td>
                                  <td className="border border-black px-2 py-2 text-black">
                                    <p className="font-medium text-black">
                                      {it.tujuanTanggal?.trim() || selectedSpj.uraianKegiatan}
                                    </p>
                                    {it.spesifikasi && it.spesifikasi !== '-' && (
                                      <p className="text-[10pt] text-black">{it.spesifikasi}</p>
                                    )}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-center tabular-nums whitespace-nowrap">
                                    {it.volume} {it.satuan}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatNominalId(it.hargaSatuan)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-black">
                                    {formatNominalId(it.jumlah)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 align-bottom font-mono text-[10pt] text-black whitespace-nowrap">
                                    <div
                                      className={`flex ${
                                        idx % 2 === 0 ? 'justify-start' : 'justify-end'
                                      }`}
                                    >
                                      <span>{idx + 1}. ............</span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-neutral-100 font-bold text-black">
                              <td
                                colSpan={5}
                                className="border border-black px-2.5 py-2 text-right"
                              >
                                TOTAL BIAYA PERJALANAN DINAS (SPPD)
                              </td>
                              <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap text-black">
                                {formatNominalId(totalSppd)}
                              </td>
                              <td className="border border-black px-2 py-2" />
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      <div className="space-y-1 text-[10pt] text-black">
                        <p className="italic text-black">
                          <strong>Terbilang:</strong> {terbilang(totalSppd)}
                        </p>
                        <p className="text-[10pt] text-black">
                          Biaya perjalanan dinas telah dibayarkan sesuai bukti pengeluaran riil / surat tugas (bebas potongan pajak).
                        </p>
                      </div>

                      <div
                        className={`grid grid-cols-1 sm:grid-cols-2 ${
                          isCombined ? 'gap-4 pt-2' : 'gap-6 pt-4'
                        }`}
                      >
                        {renderTwoLineSignatureSlot(
                          'Mengetahui / Setuju Bayar,',
                          'Kepala Sekolah',
                          selectedSpj.sekolah.namaKepalaSekolah,
                          selectedSpj.sekolah.nipKepalaSekolah,
                          isCombined
                        )}
                        {renderTwoLineSignatureSlot(
                          `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},`,
                          'Bendahara BOSP',
                          selectedSpj.sekolah.namaBendahara,
                          selectedSpj.sekolah.nipBendahara,
                          isCombined,
                          true
                        )}
                      </div>
                    </div>
                  );
                })()}

              {effectiveFakturFormat === 'jasa_upah' &&
                (() => {
                  const tanggalDoc =
                    selectedSpj.tanggalLunasBayar ||
                    selectedSpj.tanggalFaktur ||
                    selectedSpj.tanggalKuitansi;
                  const itemBrutoSum = selectedSpj.items.reduce(
                    (sum, it) => sum + Math.round(it.jumlah || 0),
                    0
                  );
                  const itemPphSum = selectedSpj.items.reduce(
                    (sum, it) => sum + Math.max(0, Math.round(Number(it.pajakPph21) || 0)),
                    0
                  );
                  const fallbackPph =
                    selectedSpj.pph21 + selectedSpj.pph23 + selectedSpj.pph22;
                  const totalBruto = itemBrutoSum > 0 ? itemBrutoSum : selectedSpj.jumlahBruto;
                  const totalPph = itemPphSum > 0 ? itemPphSum : fallbackPph;
                  const totalNetto = Math.max(0, totalBruto - totalPph);

                  return (
                    <div className="mt-5 space-y-5 text-[10pt] text-black">
                      <div className="text-center">
                        <h3 className="text-lg font-bold tracking-wide text-black uppercase underline underline-offset-4">
                          DAFTAR PENERIMAAN JASA / UPAH
                        </h3>
                        <p className="mt-1 font-mono text-[8pt] text-black">
                          Nomor: {resolveNomorFaktur(selectedSpj)} · No. Bukti BKU:{' '}
                          {selectedSpj.noBuktiBku}
                        </p>
                      </div>

                      <div className="space-y-1 rounded-lg border border-black bg-neutral-50 p-3.5 text-[10pt] text-black">
                        <div className="grid grid-cols-[175px_10px_1fr]">
                          <span className="text-black">Pekerjaan / Jasa</span>
                          <span>:</span>
                          <span className="font-semibold text-black">
                            {selectedSpj.uraianKegiatan}
                          </span>
                        </div>
                        <div className="grid grid-cols-[175px_10px_1fr]">
                          <span className="text-black">Penerima / Koordinator</span>
                          <span>:</span>
                          <span className="font-medium text-black">
                            {selectedSpj.penerima}
                            {selectedSpj.alamatPenerima && selectedSpj.alamatPenerima !== '-'
                              ? ` (${selectedSpj.alamatPenerima})`
                              : ''}
                          </span>
                        </div>
                        <div className="grid grid-cols-[175px_10px_1fr] text-[8pt]">
                          <span className="text-black">Kode Keg. / Rek.</span>
                          <span>:</span>
                          <span className="font-mono text-black">
                            {selectedSpj.kodeKegiatan} · {selectedSpj.kodeRekening} (TA{' '}
                            {selectedSpj.sekolah.tahunAnggaran})
                          </span>
                        </div>
                        <div className="grid grid-cols-[175px_10px_1fr] text-[8pt]">
                          <span className="text-black">Tanggal Pembayaran</span>
                          <span>:</span>
                          <span className="font-medium text-black">
                            {formatTanggalIndonesia(tanggalDoc)}
                          </span>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full table-auto border-collapse border border-black text-[10pt] text-black">
                          <thead className="bg-neutral-100 text-black">
                            <tr>
                              <th className="w-[1%] border border-black px-1.5 py-2 text-center whitespace-nowrap">
                                No
                              </th>
                              <th className="border border-black px-2 py-2 text-left">
                                Nama Penerima / Pekerja
                              </th>
                              <th className="border border-black px-2 py-2 text-left">
                                Uraian Jasa / Pekerjaan
                              </th>
                              <th className="w-[1%] border border-black px-1.5 py-2 text-center">
                                Vol
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right whitespace-nowrap">
                                Upah / Tarif (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right whitespace-nowrap">
                                Bruto (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right whitespace-nowrap">
                                Pot. PPh (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-right whitespace-nowrap">
                                Netto (Rp)
                              </th>
                              <th className="w-[1%] border border-black px-2 py-2 text-center">
                                Tanda Tangan
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedSpj.items.map((it, idx) => {
                              const rowBruto = Math.max(0, Math.round(it.jumlah || 0));
                              const rowPph = Math.max(
                                0,
                                Math.round(Number(it.pajakPph21) || 0)
                              );
                              const rowNetto = Math.max(0, rowBruto - rowPph);
                              return (
                                <tr key={idx}>
                                  <td className="w-[1%] border border-black px-1.5 py-2 text-center tabular-nums whitespace-nowrap">
                                    {idx + 1}
                                  </td>
                                  <td className="border border-black px-2 py-2 font-medium text-black">
                                    {it.namaBarang || selectedSpj.penerima}
                                  </td>
                                  <td className="border border-black px-2 py-2 text-black">
                                    <p>{it.jabatanPeran?.trim() || selectedSpj.uraianKegiatan}</p>
                                    {it.spesifikasi && it.spesifikasi !== '-' && (
                                      <p className="text-[10pt] text-black">{it.spesifikasi}</p>
                                    )}
                                  </td>
                                  <td className="w-[1%] border border-black px-1.5 py-2 text-center tabular-nums whitespace-nowrap">
                                    {it.volume} {it.satuan}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatNominalId(it.hargaSatuan)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                    {formatNominalId(rowBruto)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap text-black">
                                    {formatNominalId(rowPph)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-black">
                                    {formatNominalId(rowNetto)}
                                  </td>
                                  <td className="w-[1%] border border-black px-2 py-2 align-bottom font-mono text-[10pt] text-black whitespace-nowrap">
                                    <div
                                      className={`flex ${
                                        idx % 2 === 0 ? 'justify-start' : 'justify-end'
                                      }`}
                                    >
                                      <span>{idx + 1}. ............</span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-neutral-100 font-bold text-black">
                              <td
                                colSpan={5}
                                className="border border-black px-2.5 py-2 text-right"
                              >
                                JUMLAH TOTAL
                              </td>
                              <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatNominalId(totalBruto)}
                              </td>
                              <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap text-black">
                                {formatNominalId(totalPph)}
                              </td>
                              <td className="w-[1%] border border-black px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap text-black">
                                {formatNominalId(totalNetto)}
                              </td>
                              <td className="border border-black px-1.5 py-2" />
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      <div className="space-y-1 text-[10pt] text-black">
                        <p className="italic text-black">
                          <strong>Terbilang:</strong> {terbilang(totalBruto)}
                        </p>
                        <p className="text-[10pt] text-black">
                          Total Diterima Bersih (Netto):{' '}
                          <strong className="font-mono text-black">
                            {formatRupiah(totalNetto)}
                          </strong>{' '}
                          (Potongan PPh: {formatRupiah(totalPph)})
                        </p>
                      </div>

                      <div
                        className={`grid grid-cols-1 sm:grid-cols-2 ${
                          isCombined ? 'gap-4 pt-2' : 'gap-6 pt-4'
                        }`}
                      >
                        {renderTwoLineSignatureSlot(
                          'Mengetahui / Setuju Bayar,',
                          'Kepala Sekolah',
                          selectedSpj.sekolah.namaKepalaSekolah,
                          selectedSpj.sekolah.nipKepalaSekolah,
                          isCombined
                        )}
                        {renderTwoLineSignatureSlot(
                          `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},`,
                          'Bendahara BOSP',
                          selectedSpj.sekolah.namaBendahara,
                          selectedSpj.sekolah.nipBendahara,
                          isCombined,
                          true
                        )}
                      </div>
                    </div>
                  );
                })()}

              {effectiveFakturFormat === 'faktur_belanja' && (
                <>
                  {/* Header Rekanan / Toko & Nomor Faktur */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-black pb-4 text-[10pt] text-black">
                    <div>
                      <p className="text-[10pt] font-bold tracking-widest uppercase text-black">
                        Penyedia Barang / Jasa
                      </p>
                      <h3 className="mt-0.5 text-[10pt] font-extrabold tracking-tight text-black uppercase">
                        {resolveNamaPenyedia(selectedSpj) || '\u00A0'}
                      </h3>
                      <p className="mt-0.5 text-[8pt] text-black">
                        {selectedSpj.alamatPenerima}
                      </p>
                      <p className="mt-0.5 font-mono text-[8pt] text-black">
                        NPWP:{' '}
                        {selectedSpj.npwpPenerima && selectedSpj.npwpPenerima !== '-'
                          ? selectedSpj.npwpPenerima
                          : 'Non-NPWP'}
                      </p>
                    </div>

                    <div className="text-right text-black">
                      <h4 className="text-xl font-extrabold tracking-wider text-black uppercase">
                        FAKTUR BELANJA
                      </h4>
                      <div className="mt-1.5 space-y-0.5 text-[8pt] text-black">
                        <p>
                          No. Faktur:{' '}
                          <span className="font-mono font-semibold text-black">
                            {resolveNomorFaktur(selectedSpj)}
                          </span>
                        </p>
                        <p>
                          Tanggal:{' '}
                          <strong>
                            {formatTanggalIndonesia(
                              selectedSpj.tanggalFaktur || selectedSpj.tanggalBast
                            )}
                          </strong>
                        </p>
                        <p>
                          Ref. Nota Pesanan:{' '}
                          <span className="font-mono">{selectedSpj.nomorNotaPesanan}</span>
                        </p>
                        <p>
                          No. Bukti BKU:{' '}
                          <span className="font-mono">{selectedSpj.noBuktiBku}</span>
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Blok Kepada Yth. & Info Kegiatan */}
                  <div className="grid grid-cols-1 gap-4 rounded-lg border border-black bg-neutral-50 p-4 text-[10pt] text-black sm:grid-cols-2">
                    <div>
                      <p className="text-[10pt] font-semibold uppercase tracking-wide text-black">
                        Kepada Yth.
                      </p>
                      <p className="mt-0.5 font-bold text-black">
                        Bendahara BOSP {selectedSpj.sekolah.namaSekolah}
                      </p>
                      <p className="text-[8pt] text-black">
                        {selectedSpj.sekolah.alamat}
                        {selectedSpj.sekolah.kabupaten ? `, ${selectedSpj.sekolah.kabupaten}` : ''}
                      </p>
                      <p className="mt-0.5 font-mono text-[8pt] text-black">
                        NPSN: {selectedSpj.sekolah.npsn} · TA {selectedSpj.sekolah.tahunAnggaran}
                      </p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-[10pt] font-semibold uppercase tracking-wide text-black">
                        Keperluan / Uraian Transaksi
                      </p>
                      <p className="mt-0.5 font-medium text-black">
                        {selectedSpj.uraianKegiatan}
                      </p>
                      <p className="mt-1 font-mono text-[8pt] text-black">
                        Keg: {selectedSpj.kodeKegiatan} · Rek: {selectedSpj.kodeRekening}
                      </p>
                    </div>
                  </div>

                  {/* Tabel Rincian Belanja Barang / Transaksi */}
                  <div className="overflow-x-auto">
                    <table className="w-full table-auto border-collapse border border-black text-[10pt] text-black">
                      <thead className="bg-neutral-100 text-black">
                        <tr>
                          <th className="w-[1%] border border-black px-2 py-2 text-center whitespace-nowrap">No</th>
                          <th className="border border-black px-2.5 py-2 text-left">
                            Uraian Barang / Jasa
                          </th>
                          <th className="border border-black px-2.5 py-2 text-left">
                            Spesifikasi
                          </th>
                          <th className="w-[1%] border border-black px-2 py-2 text-center">Vol</th>
                          <th className="w-[1%] border border-black px-2.5 py-2 text-right">
                            Harga Satuan (Rp)
                          </th>
                          <th className="w-[1%] border border-black px-2.5 py-2 text-right">
                            Jumlah (Rp)
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedSpj.items.map((it, idx) => (
                          <tr key={idx}>
                            <td className="w-[1%] border border-black px-2 py-2 text-center tabular-nums whitespace-nowrap">
                              {idx + 1}
                            </td>
                            <td className="border border-black px-2.5 py-2 font-medium text-black">
                              {it.namaBarang}
                            </td>
                            <td className="border border-black px-2.5 py-2 text-black">
                              {it.spesifikasi}
                            </td>
                            <td className="w-[1%] border border-black px-2 py-2 text-center tabular-nums whitespace-nowrap">
                              {it.volume} {it.satuan}
                            </td>
                            <td className="w-[1%] border border-black px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                              {formatNominalId(it.hargaSatuan)}
                            </td>
                            <td className="w-[1%] border border-black px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                              {formatNominalId(it.jumlah)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-neutral-100 font-bold text-black">
                          <td
                            colSpan={5}
                            className="border border-black px-2.5 py-2 text-right"
                          >
                            TOTAL NILAI TRANSAKSI
                          </td>
                          <td className="w-[1%] border border-black px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatNominalId(selectedSpj.jumlahBruto)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* Ringkasan Total, Pajak & Terbilang */}
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start text-[10pt] text-black">
                    <div className="max-w-md space-y-1 text-[10pt]">
                      <p className="italic text-black">
                        <strong>Terbilang:</strong> {selectedSpj.terbilang}
                      </p>
                      <p className="text-[10pt] text-black">
                        Barang/jasa sebagaimana tercantum pada faktur ini telah diserahkan sesuai pesanan.
                      </p>
                    </div>

                    <div className="w-full max-w-xs space-y-1.5 rounded-lg border border-black bg-neutral-50 p-3 text-[8pt] text-black">
                      <div className="flex items-center justify-between">
                        <span className="text-black">Subtotal / Nilai Bruto</span>
                        <span className="font-mono font-semibold tabular-nums text-black">
                          {formatRupiah(selectedSpj.jumlahBruto)}
                        </span>
                      </div>
                      {selectedSpj.ppn > 0 && (
                        <div className="flex items-center justify-between text-black">
                          <span>PPN (11%)</span>
                          <span className="font-mono tabular-nums">
                            {formatRupiah(selectedSpj.ppn)}
                          </span>
                        </div>
                      )}
                      {selectedSpj.pph22 > 0 && (
                        <div className="flex items-center justify-between text-black">
                          <span>PPh Pasal 22</span>
                          <span className="font-mono tabular-nums">
                            {formatRupiah(selectedSpj.pph22)}
                          </span>
                        </div>
                      )}
                      {selectedSpj.pph23 > 0 && (
                        <div className="flex items-center justify-between text-black">
                          <span>PPh Pasal 23</span>
                          <span className="font-mono tabular-nums">
                            {formatRupiah(selectedSpj.pph23)}
                          </span>
                        </div>
                      )}
                      {selectedSpj.pph21 > 0 && (
                        <div className="flex items-center justify-between text-black">
                          <span>PPh Pasal 21</span>
                          <span className="font-mono tabular-nums">
                            {formatRupiah(selectedSpj.pph21)}
                          </span>
                        </div>
                      )}
                      {(selectedSpj.ppd || 0) > 0 && (
                        <div className="flex items-center justify-between text-black">
                          <span>PPD (Pajak Daerah)</span>
                          <span className="font-mono tabular-nums">
                            {formatRupiah(selectedSpj.ppd || 0)}
                          </span>
                        </div>
                      )}
                      {selectedSpj.ppn +
                        selectedSpj.pph21 +
                        selectedSpj.pph22 +
                        selectedSpj.pph23 +
                        (selectedSpj.ppd || 0) >
                        0 && (
                        <div className="flex items-center justify-between border-t border-black pt-1 font-medium text-black">
                          <span>Total Potongan Pajak</span>
                          <span className="font-mono tabular-nums">
                            {formatRupiah(
                              selectedSpj.ppn +
                                selectedSpj.pph21 +
                                selectedSpj.pph22 +
                                selectedSpj.pph23 +
                                (selectedSpj.ppd || 0)
                            )}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between border-t border-black pt-1.5 font-bold text-black">
                        <span>
                          {selectedSpj.jumlahNetto !== selectedSpj.jumlahBruto
                            ? 'Total Dibayar (Netto)'
                            : 'Total Tagihan Faktur'}
                        </span>
                        <span className="font-mono text-[8pt] tabular-nums text-black">
                          {formatRupiah(
                            selectedSpj.jumlahNetto !== selectedSpj.jumlahBruto
                              ? selectedSpj.jumlahNetto
                              : selectedSpj.jumlahBruto
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Blok Tanda Tangan Faktur */}
                  <div
                    className={`grid grid-cols-1 sm:grid-cols-2 print:break-inside-avoid ${
                      isCombined ? 'gap-4 pt-2' : 'gap-6 pt-4'
                    }`}
                  >
                    {renderSignatureSlot(
                      'Penerima / Bendahara BOSP,',
                      selectedSpj.sekolah.namaBendahara,
                      selectedSpj.sekolah.nipBendahara,
                      isCombined,
                      isCombined
                    )}
                    {renderSignatureSlot(
                      'Hormat Kami / Penyedia,',
                      selectedSpj.penerima,
                      '-',
                      isCombined,
                      isCombined
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </article>
      </section>

      <GoogleDriveExportModal
        open={driveModalOpen}
        onClose={() => setDriveModalOpen(false)}
        spjList={spjList}
        activeSpj={selectedSpj}
        activeDocTab={activeDocTab}
        activeFakturFormat={effectiveFakturFormat}
        defaultScope="single_bundle"
        onSavePdfArchive={onSavePdfArchive}
      />

      {onUpdateTransaction && editingTxForPreview && (
        <TransactionFormModal
          open={editModalOpen}
          editingTx={editingTxForPreview}
          linkedSpj={selectedSpj}
          rapbs={rapbs}
          vendors={vendors}
          onClose={() => setEditModalOpen(false)}
          onUpdateTransaction={onUpdateTransaction}
          onSaved={() => {
            setFakturFormatOverride(null);
            setExportSuccess('Data transaksi & pratinjau dokumen SPJ berhasil diperbarui.');
          }}
        />
      )}
    </div>
  );
};
