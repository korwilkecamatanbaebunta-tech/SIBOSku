import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Calculator,
  FileCheck2,
  FileUp,
  HardDriveDownload,
  Printer,
  Settings,
  Store,
} from 'lucide-react';
import type {
  ActiveView,
  BkuTransaction,
  RapbsItem,
  SchoolProfile,
  SpjDocumentPackage,
  VendorPartner,
} from '../types/bos';
import { formatRupiah } from '../utils/bosLogic';

interface HomeWelcomePageProps {
  school: SchoolProfile;
  rapbs: RapbsItem[];
  transactions: BkuTransaction[];
  spjPackages: SpjDocumentPackage[];
  vendors?: VendorPartner[];
  onNavigate: (view: ActiveView, spjId?: string) => void;
}

const CORE_CAPABILITIES: Array<{
  title: string;
  description: string;
  detail: string;
  icon: React.ReactNode;
}> = [
  {
    title: 'Impor Otomatis BKU & RAPBS ARKAS',
    description:
      'Unggah satu atau beberapa file PDF Buku Kas Umum (BKU) bulanan dan RAPBS/RKAS secara langsung tanpa perlu mengetik ulang baris belanja satu per satu.',
    detail:
      'Kode kegiatan, kode rekening, tanggal transaksi, nama penerima, dan nilai pagu anggaran terbaca otomatis untuk dicocokkan dengan realisasi kas.',
    icon: <FileUp className="h-5 w-5 text-teal-700" />,
  },
  {
    title: 'Pengelolaan Buku Kas, Rincian & Pajak',
    description:
      'Catat dan perbarui transaksi belanja sekolah dengan pilihan cepat pos RAPBS yang rapi serta dukungan rincian item barang/jasa beserta volume, satuan, dan harga.',
    detail:
      'Perhitungan pajak belanja (PPN, PPh 21, PPh 22, dan PPh 23) tersedia terintegrasi sehingga nominal bruto hingga netto tersaji akurat.',
    icon: <Calculator className="h-5 w-5 text-teal-700" />,
  },
  {
    title: 'Paket Dokumen SPJ Lengkap Siap Cetak',
    description:
      'Setiap transaksi menghasilkan satu paket dokumen SPJ terpadu yang terdiri dari Kuitansi, Berita Acara Serah Terima (BAST), Nota Pesanan, dan Faktur.',
    detail:
      'Mendukung format Faktur Belanja Toko/Penyedia, Daftar Penerimaan Honorarium, serta Daftar Penerimaan SPPD dengan ukuran F4 (215 × 330 mm) margin 2,54 cm dan ruang tanda tangan basah.',
    icon: <Printer className="h-5 w-5 text-teal-700" />,
  },
  {
    title: 'Database Lokal Offline (PWA) & Google Drive',
    description:
      'Seluruh data transaksi dan identitas sekolah tersimpan otomatis di database lokal perangkat (IndexedDB) sehingga aplikasi tetap lancar digunakan meskipun tanpa koneksi internet.',
    detail:
      'Mendukung instalasi aplikasi ke perangkat desktop maupun ponsel, cadangan serta pemulihan data format JSON, dan penyimpanan dokumen PDF langsung ke Google Drive.',
    icon: <HardDriveDownload className="h-5 w-5 text-teal-700" />,
  },
];

const WORKFLOW_STEPS: Array<{
  step: string;
  title: string;
  description: string;
  actionLabel: string;
  targetView: ActiveView;
}> = [
  {
    step: '01.',
    title: 'Atur Identitas Sekolah & Penandatangan',
    description:
      'Pastikan kop dinas, nama sekolah, NPSN, tahun anggaran, logo daerah/sekolah, serta nama dan NIP Kepala Sekolah, Bendahara, dan Pengurus Barang sudah sesuai.',
    actionLabel: 'Buka Pengaturan',
    targetView: 'settings',
  },
  {
    step: '02.',
    title: 'Impor PDF BKU & RAPBS atau Tambah Transaksi',
    description:
      'Gunakan menu Impor BKU/RAPBS untuk membaca laporan PDF dari ARKAS, atau tambahkan transaksi baru langsung melalui Buku Kas & SPJ.',
    actionLabel: 'Impor BKU/RAPBS',
    targetView: 'importer',
  },
  {
    step: '03.',
    title: 'Lengkapi Rincian Item, Pajak & Jenis Faktur',
    description:
      'Sesuaikan rincian barang/jasa, potongan pajak, nomor dokumen, serta pilih format faktur yang dibutuhkan (Belanja, Honorarium, atau SPPD).',
    actionLabel: 'Kelola Buku Kas',
    targetView: 'ledger',
  },
  {
    step: '04.',
    title: 'Pratinjau, Cetak PDF, atau Ekspor ke Google Drive',
    description:
      'Buka menu Dokumen SPJ untuk memeriksa kesesuaian Kuitansi, BAST, Nota Pesanan, dan Faktur sebelum dicetak, diunduh sebagai PDF, atau diarsipkan ke Drive.',
    actionLabel: 'Lihat Dokumen SPJ',
    targetView: 'documents',
  },
];

export const HomeWelcomePage: React.FC<HomeWelcomePageProps> = ({
  school,
  rapbs,
  transactions,
  spjPackages,
  vendors = [],
  onNavigate,
}) => {
  const totalPaguRapbs = rapbs.reduce((sum, item) => sum + item.jumlahPagu, 0);
  const totalRealisasi = transactions.reduce((sum, tx) => sum + tx.jumlahBruto, 0);

  return (
    <div className="space-y-8">
      {/* Editorial Introduction & Primary Navigation */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-10">
        <div className="flex flex-col-reverse gap-6 lg:flex-row lg:items-center lg:justify-between lg:gap-10">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium tracking-wide text-slate-500">
              SI-BOSku · {school.namaSekolah} · NPSN {school.npsn} · Tahun Anggaran {school.tahunAnggaran}
            </p>

            <h2
              className="mt-3 max-w-3xl font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl"
              style={{ textWrap: 'balance' }}
            >
              Aplikasi Administrasi &amp; Pelaporan Dokumen SPJ Dana BOS Sekolah
            </h2>

            <div className="mt-5 max-w-[68ch] space-y-3 text-[15px] leading-relaxed text-slate-600">
              <p>
                <strong className="font-semibold text-slate-900">SI-BOSku</strong> adalah aplikasi kerja
                administrasi keuangan sekolah yang membantu Bendahara Dana BOS, Kepala Sekolah, dan
                Pengurus Barang menyusun dokumen Surat Pertanggungjawaban (SPJ) belanja secara tertib,
                seragam, dan siap cetak.
              </p>
              <p>
                Aplikasi ini menggabungkan pembacaan data Buku Kas Umum (BKU) dan RAPBS/RKAS dari file
                PDF ARKAS, pencatatan transaksi beserta perhitungan pajaknya, pemantauan serapan anggaran,
                hingga pembuatan otomatis paket dokumen Kuitansi, BAST, Nota Pesanan, dan Faktur dalam
                format resmi berstandar margin cetak <span className="font-mono text-slate-800">2,54 cm</span>.
              </p>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('overview')}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <span>Buka Ringkasan Keuangan</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('importer')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <FileUp className="h-4 w-4 text-teal-700" />
                <span>Impor PDF BKU / RAPBS</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('vendors')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Store className="h-4 w-4 text-teal-700" />
                <span>Input Penyedia / Rekanan</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-teal-700 transition-colors hover:text-teal-900 whitespace-nowrap shrink-0"
              >
                <span>Pratinjau Dokumen SPJ</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-start lg:justify-end">
            <img
              src="/assets/aistudio/Logo_Profesional_SI-BOSku_bf797031.png"
              alt="Logo Aplikasi SI-BOSku"
              className="h-28 w-auto object-contain sm:h-36 lg:h-44"
            />
          </div>
        </div>
      </section>

      {/* Live Workspace Summary Strip (Single-level hairline divided) */}
      <section
        aria-label="Kondisi Data Tersimpan Saat Ini"
        className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 lg:grid-cols-4 sm:divide-x sm:divide-y-0"
      >
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="group p-5 text-left transition-colors hover:bg-slate-50/80"
        >
          <p className="text-xs font-medium text-slate-500">Pos Anggaran RAPBS</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900">
            {rapbs.length} Pos · {formatRupiah(totalPaguRapbs)}
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 group-hover:underline">
            <span>Pantau serapan anggaran</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ledger')}
          className="group p-5 text-left transition-colors hover:bg-slate-50/80"
        >
          <p className="text-xs font-medium text-slate-500">Transaksi Buku Kas Umum</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900">
            {transactions.length} Transaksi · {formatRupiah(totalRealisasi)}
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 group-hover:underline">
            <span>Kelola transaksi &amp; rincian belanja</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('vendors')}
          className="group p-5 text-left transition-colors hover:bg-slate-50/80"
        >
          <p className="text-xs font-medium text-slate-500">Penyedia &amp; Rekanan</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900">
            {vendors.length} Rekanan
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 group-hover:underline">
            <span>Input PT/CV/Toko, Alamat &amp; NPWP</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="group p-5 text-left transition-colors hover:bg-slate-50/80"
        >
          <p className="text-xs font-medium text-slate-500">Paket Dokumen SPJ</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-emerald-700">
            {spjPackages.length} Paket Siap Cetak
          </p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 group-hover:underline">
            <span>Cetak Kuitansi, BAST &amp; Faktur</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>
      </section>

      {/* Core Capabilities Explanation */}
      <section aria-label="Penjelasan Fitur Aplikasi" className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-900">
            Tentang Fitur &amp; Kemampuan Aplikasi
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Dirancang untuk menyederhanakan alur administrasi Dana BOS dari pencatatan hingga
            pengarsipan dokumen pertanggungjawaban.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {CORE_CAPABILITIES.map((item) => (
            <article
              key={item.title}
              className="rounded-xl border border-slate-200 bg-white p-6"
            >
              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  {item.icon}
                </div>
                <div className="min-w-0 space-y-2">
                  <h4 className="font-display text-base font-bold text-slate-900">
                    {item.title}
                  </h4>
                  <p className="text-sm leading-relaxed text-slate-700">{item.description}</p>
                  <p className="text-xs leading-relaxed text-slate-500">{item.detail}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 4-Step Practical Workflow */}
      <section
        aria-label="Panduan Alur Penggunaan"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="border-b border-slate-200 px-6 py-5">
          <h3 className="font-display text-lg font-bold text-slate-900">
            Alur Penggunaan Singkat
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Ikuti empat langkah berikut untuk menyiapkan dokumen SPJ yang rapi dan siap ditandatangani.
          </p>
        </div>

        <div className="divide-y divide-slate-200">
          {WORKFLOW_STEPS.map((item) => (
            <div
              key={item.step}
              className="flex flex-col justify-between gap-4 px-6 py-5 sm:flex-row sm:items-center"
            >
              <div className="flex items-start gap-4">
                <span className="font-mono text-sm font-bold tabular-nums text-teal-700 pt-0.5">
                  {item.step}
                </span>
                <div className="max-w-[65ch]">
                  <h4 className="text-sm font-bold text-slate-900">{item.title}</h4>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate(item.targetView)}
                className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-600 hover:text-teal-800 whitespace-nowrap sm:self-center"
              >
                {item.targetView === 'settings' && <Settings className="h-3.5 w-3.5" />}
                {item.targetView === 'importer' && <FileUp className="h-3.5 w-3.5" />}
                {item.targetView === 'ledger' && <BookOpen className="h-3.5 w-3.5" />}
                {item.targetView === 'documents' && <FileCheck2 className="h-3.5 w-3.5" />}
                <span>{item.actionLabel}</span>
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
