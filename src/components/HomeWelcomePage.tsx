import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Calculator,
  ExternalLink,
  FileCheck2,
  FileUp,
  HardDriveDownload,
  Printer,
  Settings,
  ShieldCheck,
  Store,
} from 'lucide-react';
import heroSchoolCampusImg from '../assets/images/hero_school_campus_1796827845375.jpg';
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
    icon: <FileUp className="h-5 w-5 text-[#0284e8]" />,
  },
  {
    title: 'Pengelolaan Buku Kas, Rincian & Pajak',
    description:
      'Catat dan perbarui transaksi belanja sekolah dengan pilihan cepat pos RAPBS yang rapi serta dukungan rincian item barang/jasa beserta volume, satuan, dan harga.',
    detail:
      'Perhitungan pajak belanja (PPN, PPh 21, PPh 22, PPh 23, dan PPD) tersedia terintegrasi sehingga nominal bruto hingga netto tersaji akurat.',
    icon: <Calculator className="h-5 w-5 text-[#0284e8]" />,
  },
  {
    title: 'Paket Dokumen SPJ Lengkap Siap Cetak',
    description:
      'Setiap transaksi menghasilkan satu paket dokumen SPJ terpadu yang terdiri dari Kuitansi, Berita Acara Serah Terima (BAST), Nota Pesanan, dan Faktur.',
    detail:
      'Mendukung format Faktur Belanja Toko/Penyedia, Daftar Penerimaan Honorarium, SPPD, serta Jasa/Upah ukuran F4 (215 × 330 mm) siap cetak dan tanda tangan basah.',
    icon: <Printer className="h-5 w-5 text-[#0284e8]" />,
  },
  {
    title: 'Database Lokal Offline (PWA) & Google Drive',
    description:
      'Seluruh data transaksi dan identitas sekolah tersimpan otomatis di database lokal perangkat (IndexedDB) sehingga aplikasi tetap lancar digunakan meskipun tanpa koneksi internet.',
    detail:
      'Mendukung instalasi aplikasi ke perangkat desktop maupun ponsel, cadangan serta pemulihan data format JSON, dan penyimpanan dokumen PDF langsung ke Google Drive.',
    icon: <HardDriveDownload className="h-5 w-5 text-[#0284e8]" />,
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
      'Sesuaikan rincian barang/jasa, potongan pajak, nomor dokumen, serta pilih format faktur yang dibutuhkan (Belanja, Honorarium, SPPD, atau Jasa/Upah).',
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
    <div className="space-y-6">
      {/* Hero Banner matching SIAP-BOSku design */}
      <section className="relative overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_12px_32px_rgba(6,42,111,0.08)]">
        {/* Right-side sunlit campus backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 hidden w-[60%] bg-gradient-to-br from-sky-50 via-blue-50 to-amber-50 lg:block"
        >
          <img
            src={heroSchoolCampusImg}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-center opacity-70"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-white via-white/85 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-white/75 via-transparent to-white/30" />
        </div>

        {/* Top-left blue corner sweep */}
        <svg
          aria-hidden="true"
          viewBox="0 0 280 90"
          fill="none"
          className="pointer-events-none absolute top-0 left-0 h-16 w-48 sm:h-20 sm:w-64"
          preserveAspectRatio="none"
        >
          <path d="M0 0H260C190 22 105 32 0 74V0Z" fill="url(#heroTopWave)" opacity="0.92" />
          <defs>
            <linearGradient id="heroTopWave" x1="0" y1="0" x2="260" y2="70" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0270d6" />
              <stop offset="1" stopColor="#38bdf8" stopOpacity="0.15" />
            </linearGradient>
          </defs>
        </svg>

        {/* Bottom-right royal blue + amber wave ribbon */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 130"
          fill="none"
          className="pointer-events-none absolute right-0 bottom-0 h-24 w-full sm:h-28 lg:w-[75%]"
          preserveAspectRatio="none"
        >
          <path
            d="M110 130C240 112 420 74 600 18V130H110Z"
            fill="url(#heroBottomWave1)"
          />
          <path
            d="M200 130C335 112 470 76 600 40V130H200Z"
            fill="url(#heroBottomWave2)"
            opacity="0.88"
          />
          <path
            d="M275 124C395 104 510 72 600 46"
            stroke="#f59e0b"
            strokeWidth="4"
            strokeLinecap="round"
            opacity="0.95"
          />
          <defs>
            <linearGradient id="heroBottomWave1" x1="150" y1="130" x2="600" y2="20" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0ea5e9" stopOpacity="0.55" />
              <stop offset="1" stopColor="#0260c4" stopOpacity="0.95" />
            </linearGradient>
            <linearGradient id="heroBottomWave2" x1="220" y1="130" x2="600" y2="40" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38bdf8" stopOpacity="0.45" />
              <stop offset="1" stopColor="#062e78" stopOpacity="0.95" />
            </linearGradient>
          </defs>
        </svg>

        <div className="relative z-10 flex flex-col-reverse gap-8 px-6 pt-8 pb-9 sm:px-10 sm:pt-10 sm:pb-11 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-blue-200/90 bg-white/95 px-3.5 py-1.5 text-left text-xs font-medium text-[#0c3270] shadow-2xs transition-colors hover:border-[#0284e8] hover:bg-sky-50/70"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0284e8]" />
              <span className="truncate">
                <strong className="font-bold">SIAP-BOSku</strong> · {school.namaSekolah} · NPSN{' '}
                <span className="font-mono">{school.npsn}</span> · Tahun Anggaran{' '}
                <span className="font-mono">{school.tahunAnggaran}</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>

            <h2
              className="mt-5 max-w-2xl font-display text-2xl font-extrabold tracking-tight text-[#07265c] sm:text-[2.5rem] sm:leading-[1.12]"
              style={{ textWrap: 'balance' }}
            >
              Aplikasi Administrasi &amp; Pelaporan Dokumen
            </h2>
            <div className="mt-2.5">
              <span className="inline-block rounded-full bg-gradient-to-r from-[#0284e8] via-[#055ac8] to-[#08419c] px-5 py-1.5 font-display text-xl font-extrabold tracking-tight text-white shadow-[0_8px_20px_rgba(2,102,214,0.3)] sm:text-[2.15rem] sm:leading-tight">
                SPJ Dana BOS Sekolah
              </span>
            </div>

            <div className="mt-5 max-w-[60ch] space-y-3 text-[15px] leading-relaxed text-[#243b61]">
              <p>
                <strong className="font-bold text-[#07265c]">SIAP-BOSku</strong> adalah aplikasi kerja
                administrasi keuangan sekolah yang membantu Bendahara Dana BOS, Kepala Sekolah, dan
                Pengurus Barang menyusun dokumen Surat Pertanggungjawaban (SPJ) belanja secara tertib,
                seragam, dan siap cetak.
              </p>
              <div className="h-0.5 w-14 rounded-full bg-[#0284e8]/75" aria-hidden="true" />
              <p>
                Aplikasi ini menggabungkan pembacaan data Buku Kas Umum (BKU) dan RAPBS/RKAS dari file
                PDF ARKAS, pencatatan transaksi beserta perhitungan pajaknya, pemantauan serapan anggaran,
                hingga pembuatan otomatis paket dokumen Kuitansi, BAST, Nota Pesanan, dan Faktur dalam
                format resmi berstandar margin cetak{' '}
                <span className="font-mono font-semibold text-[#07265c]">2,54 cm</span>.
              </p>
            </div>

            <div className="mt-7 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('overview')}
                  className="inline-flex items-center gap-2.5 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] py-2.5 pr-5 pl-3 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(2,102,214,0.34)] transition-all hover:brightness-105 whitespace-nowrap shrink-0"
                >
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#064ab3]">
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                  <span>Buka Ringkasan Keuangan</span>
                  <ArrowRight className="h-4 w-4 opacity-85" />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('importer')}
                  className="inline-flex items-center gap-2 rounded-full border border-sky-400/80 bg-white/95 px-5 py-2.5 text-sm font-semibold text-[#07265c] shadow-xs transition-colors hover:bg-sky-50 whitespace-nowrap shrink-0"
                >
                  <FileUp className="h-4 w-4 text-[#0284e8]" />
                  <span>Impor PDF BKU / RAPBS</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('vendors')}
                  className="inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-white/95 px-4 py-2 text-xs font-semibold text-[#07265c] shadow-2xs transition-colors hover:border-sky-300 hover:bg-sky-50/70 whitespace-nowrap shrink-0 sm:text-sm"
                >
                  <Store className="h-4 w-4 text-[#0284e8]" />
                  <span>Input Penyedia / Rekanan</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-white/95 px-4 py-2 text-xs font-semibold text-[#0f766e] shadow-2xs transition-colors hover:border-teal-300 hover:bg-teal-50/60 whitespace-nowrap shrink-0 sm:text-sm"
                >
                  <ExternalLink className="h-4 w-4 text-[#0f8f79]" />
                  <span>Pratinjau Dokumen SPJ</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-center lg:w-[40%] xl:w-[42%] lg:justify-center">
            <div className="relative flex w-full flex-col items-center justify-center rounded-2xl bg-white/60 p-4 backdrop-blur-[2px] lg:bg-transparent lg:p-0">
              <img
                src="/assets/aistudio/Logo_SIAP-BOSku_dengan_Ikon_Laporan_Keuangan__1__051a2f7f.png"
                alt="Logo Aplikasi SIAP-BOSku"
                className="h-48 w-full max-w-[440px] object-contain scale-[1.18] drop-shadow-[0_12px_24px_rgba(255,255,255,0.95)] sm:h-60 lg:h-[260px] lg:max-w-none xl:h-[300px]"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Live Workspace Summary Strip */}
      <section
        aria-label="Kondisi Data Tersimpan Saat Ini"
        className="grid grid-cols-1 divide-y divide-blue-100 rounded-2xl border border-blue-100 bg-white shadow-[0_4px_20px_rgba(12,42,92,0.04)] sm:grid-cols-2 lg:grid-cols-4 sm:divide-x sm:divide-y-0 overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="group p-5 text-left transition-colors hover:bg-sky-50/60"
        >
          <p className="text-xs font-medium text-slate-500">Pos Anggaran RAPBS</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#07265c]">
            {rapbs.length} Pos · {formatRupiah(totalPaguRapbs)}
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#0284e8] group-hover:underline">
            <span>Pantau serapan anggaran</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ledger')}
          className="group p-5 text-left transition-colors hover:bg-sky-50/60"
        >
          <p className="text-xs font-medium text-slate-500">Transaksi Buku Kas Umum</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#07265c]">
            {transactions.length} Transaksi · {formatRupiah(totalRealisasi)}
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#0284e8] group-hover:underline">
            <span>Kelola transaksi &amp; rincian belanja</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('vendors')}
          className="group p-5 text-left transition-colors hover:bg-sky-50/60"
        >
          <p className="text-xs font-medium text-slate-500">Penyedia &amp; Rekanan</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#07265c]">
            {vendors.length} Rekanan
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#0284e8] group-hover:underline">
            <span>Input PT/CV/Toko, Alamat &amp; NPWP</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="group p-5 text-left transition-colors hover:bg-sky-50/60"
        >
          <p className="text-xs font-medium text-slate-500">Paket Dokumen SPJ</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#0f766e]">
            {spjPackages.length} Paket Siap Cetak
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#0f766e] group-hover:underline">
            <span>Cetak Kuitansi, BAST &amp; Faktur</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </p>
        </button>
      </section>

      {/* Core Capabilities Explanation */}
      <section aria-label="Penjelasan Fitur Aplikasi" className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-bold text-[#07265c]">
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
              className="rounded-2xl border border-blue-100 bg-white p-6 shadow-[0_4px_20px_rgba(12,42,92,0.04)]"
            >
              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 shrink-0 rounded-xl border border-sky-100 bg-[#f4f8fd] p-2.5">
                  {item.icon}
                </div>
                <div className="min-w-0 space-y-2">
                  <h4 className="font-display text-base font-bold text-[#07265c]">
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
        className="rounded-2xl border border-blue-100 bg-white shadow-[0_4px_20px_rgba(12,42,92,0.04)]"
      >
        <div className="border-b border-blue-100 px-6 py-5">
          <h3 className="font-display text-lg font-bold text-[#07265c]">
            Alur Penggunaan Singkat
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Ikuti empat langkah berikut untuk menyiapkan dokumen SPJ yang rapi dan siap ditandatangani.
          </p>
        </div>

        <div className="divide-y divide-blue-50">
          {WORKFLOW_STEPS.map((item) => (
            <div
              key={item.step}
              className="flex flex-col justify-between gap-4 px-6 py-5 sm:flex-row sm:items-center"
            >
              <div className="flex items-start gap-4">
                <span className="pt-0.5 font-mono text-sm font-bold tabular-nums text-[#0284e8]">
                  {item.step}
                </span>
                <div className="max-w-[65ch]">
                  <h4 className="text-sm font-bold text-[#07265c]">{item.title}</h4>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate(item.targetView)}
                className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-semibold text-[#07265c] transition-colors hover:border-[#0284e8] hover:bg-sky-50 whitespace-nowrap sm:self-center"
              >
                {item.targetView === 'settings' && <Settings className="h-3.5 w-3.5 text-[#0284e8]" />}
                {item.targetView === 'importer' && <FileUp className="h-3.5 w-3.5 text-[#0284e8]" />}
                {item.targetView === 'ledger' && <BookOpen className="h-3.5 w-3.5 text-[#0284e8]" />}
                {item.targetView === 'documents' && <FileCheck2 className="h-3.5 w-3.5 text-[#0f8f79]" />}
                <span>{item.actionLabel}</span>
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
