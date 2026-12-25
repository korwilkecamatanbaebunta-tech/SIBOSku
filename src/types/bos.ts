export type ActiveView =
  | 'home'
  | 'overview'
  | 'ledger'
  | 'taxes'
  | 'importer'
  | 'documents'
  | 'downloads'
  | 'vendors'
  | 'settings'
  | 'backup';

export type UserRole = 'bendahara' | 'kepala_sekolah' | 'verifikator';

export type SpjStatus =
  | 'draft'
  | 'menunggu_verifikasi'
  | 'terverifikasi'
  | 'perlu_revisi';

export type JenisBelanja = 'barang' | 'jasa' | 'modal';

export type FakturFormat = 'faktur_belanja' | 'honorarium' | 'sppd' | 'jasa_upah';

export interface SchoolProfile {
  namaSekolah: string;
  npsn: string;
  jenjang: 'SD' | 'SMP' | 'SMA' | 'SMK';
  statusSekolah: 'Negeri' | 'Swasta';
  alamat: string;
  kecamatan: string;
  kabupaten: string;
  provinsi: string;
  kodePos: string;
  telepon: string;
  email: string;
  kopDinas: string;
  tahunAnggaran: string;
  tahapBos: 'Tahap 1 (Jan–Jun)' | 'Tahap 2 (Jul–Des)';
  paguTotalBos: number;
  namaKepalaSekolah: string;
  nipKepalaSekolah: string;
  namaBendahara: string;
  nipBendahara: string;
  namaPengurusBarang: string;
  nipPengurusBarang: string;
  ttdKepalaSekolah?: string;
  ttdBendahara?: string;
  stempelSekolah?: string;
  logoKiri?: string;
  logoKanan?: string;
}

export interface RapbsItem {
  id: string;
  kodeKegiatan: string;
  namaKegiatan: string;
  kodeRekening: string;
  uraian: string;
  volume: number;
  satuan: string;
  hargaSatuan: number;
  jumlahPagu: number;
  sumberDana: string;
  tahap: string;
}

export interface SpjLineItem {
  namaBarang: string;
  spesifikasi: string;
  volume: number;
  satuan: string;
  hargaSatuan: number;
  jumlah: number;
  jabatanPeran?: string;
  nipGolongan?: string;
  tujuanTanggal?: string;
  pajakPph21?: number;
}

export interface BkuTransaction {
  id: string;
  tanggal: string; // YYYY-MM-DD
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
  ppn: number;
  pph21: number;
  pph22: number;
  pph23: number;
  ppd?: number;
  pajakManual?: boolean;
  jumlahNetto: number;
  jenisBelanja: JenisBelanja;
  fakturFormat?: FakturFormat;
  items: SpjLineItem[];
  source: 'bku_pdf' | 'rapbs_pdf' | 'manual' | 'seed';
  spjId?: string;
  rapbsMatchId?: string;
  nomorNotaPesanan?: string;
  tanggalNotaPesanan?: string;
  nomorFaktur?: string;
  tanggalFaktur?: string;
  nomorBast?: string;
  tanggalBast?: string;
  tanggalLunasBayar?: string;
}

export interface DigitalSignature {
  role: UserRole | 'penyedia';
  namaPenandatangan: string;
  nip: string;
  jabatan: string;
  signatureDataUrl: string;
  signedAt: string;
  certificateHash: string;
  verificationCode: string;
}

export interface SpjDocumentPackage {
  id: string;
  transactionId: string;
  noBuktiBku: string;
  nomorNotaPesanan: string;
  nomorFaktur?: string;
  nomorBast: string;
  nomorKuitansi: string;
  tanggalNotaPesanan: string;
  tanggalFaktur?: string;
  tanggalBast: string;
  tanggalKuitansi: string;
  tanggalLunasBayar?: string;
  batasPengiriman: string;
  sekolah: SchoolProfile;
  penerima: string;
  namaPenyedia?: string;
  vendorId?: string;
  alamatPenerima: string;
  npwpPenerima: string;
  kodeKegiatan: string;
  kodeRekening: string;
  uraianKegiatan: string;
  jenisBelanja: JenisBelanja;
  fakturFormat?: FakturFormat;
  items: SpjLineItem[];
  jumlahBruto: number;
  ppn: number;
  pph21: number;
  pph22: number;
  pph23: number;
  ppd?: number;
  pajakManual?: boolean;
  jumlahNetto: number;
  terbilang: string;
  status: SpjStatus;
  signatures: {
    bendahara?: DigitalSignature;
    kepalaSekolah?: DigitalSignature;
    penyedia?: DigitalSignature;
    verifikator?: DigitalSignature;
  };
  catatanRevisi?: string;
  createdAt: string;
  updatedAt: string;
  pdfSavedAt?: string;
  documentHash: string;
}

export interface VerificationNotification {
  id: string;
  spjId: string;
  nomorKuitansi: string;
  judul: string;
  pesan: string;
  status: SpjStatus;
  actorName: string;
  actorRole: UserRole;
  createdAt: string;
  read: boolean;
}

export interface RapbsMatchSummary {
  rapbsItem: RapbsItem;
  realisasi: number;
  sisaPagu: number;
  persenSerapan: number;
  melebihiPagu: boolean;
  transactionCount: number;
  mergedCount?: number;
}

export interface VendorPartner {
  id: string;
  namaUsaha: string;
  namaPenerima: string;
  alamat: string;
  npwp: string;
}

export interface BosAppState {
  school: SchoolProfile;
  rapbs: RapbsItem[];
  transactions: BkuTransaction[];
  spjPackages: SpjDocumentPackage[];
  vendors?: VendorPartner[];
  notifications: VerificationNotification[];
  activeRole: UserRole;
}

export interface BkuCashSummary {
  bulan?: string;
  tahun?: string;
  saldoAwal?: number;
  totalPenerimaan?: number;
  totalPengeluaran?: number;
  saldoAkhir?: number;
  saldoBank?: number;
  saldoTunai?: number;
  taxEntriesCount: number;
}

export interface PdfFileExtractionReport {
  fileName: string;
  detectedType: 'bku' | 'rapbs' | 'unknown';
  rapbsCount: number;
  transactionCount: number;
  totalNilai: number;
  periode?: string;
  warnings: string[];
}

export interface ArkasExtractResult {
  documentType: 'bku' | 'rapbs' | 'bundle';
  schoolPatch: Partial<SchoolProfile>;
  rapbsItems: RapbsItem[];
  transactions: BkuTransaction[];
  bkuSummary?: BkuCashSummary;
  bkuSummaries?: BkuCashSummary[];
  fileReports?: PdfFileExtractionReport[];
  warnings: string[];
}
