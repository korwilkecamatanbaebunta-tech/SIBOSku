import type {
  BkuTransaction,
  FakturFormat,
  JenisBelanja,
  RapbsItem,
  RapbsMatchSummary,
  SchoolProfile,
  SpjDocumentPackage,
  SpjLineItem,
} from '../types/bos';

const SATUAN_WORDS = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function terbilangRaw(n: number): string {
  const num = Math.floor(Math.abs(n));
  if (num === 0) return '';
  if (num < 12) return SATUAN_WORDS[num];
  if (num < 20) return `${terbilangRaw(num - 10)} Belas`;
  if (num < 100) {
    const puluh = Math.floor(num / 10);
    const sisa = num % 10;
    return `${terbilangRaw(puluh)} Puluh${sisa ? ' ' + terbilangRaw(sisa) : ''}`;
  }
  if (num < 200) {
    const sisa = num - 100;
    return `Seratus${sisa ? ' ' + terbilangRaw(sisa) : ''}`;
  }
  if (num < 1000) {
    const ratus = Math.floor(num / 100);
    const sisa = num % 100;
    return `${terbilangRaw(ratus)} Ratus${sisa ? ' ' + terbilangRaw(sisa) : ''}`;
  }
  if (num < 2000) {
    const sisa = num - 1000;
    return `Seribu${sisa ? ' ' + terbilangRaw(sisa) : ''}`;
  }
  if (num < 1_000_000) {
    const ribu = Math.floor(num / 1000);
    const sisa = num % 1000;
    return `${terbilangRaw(ribu)} Ribu${sisa ? ' ' + terbilangRaw(sisa) : ''}`;
  }
  if (num < 1_000_000_000) {
    const juta = Math.floor(num / 1_000_000);
    const sisa = num % 1_000_000;
    return `${terbilangRaw(juta)} Juta${sisa ? ' ' + terbilangRaw(sisa) : ''}`;
  }
  if (num < 1_000_000_000_000) {
    const milyar = Math.floor(num / 1_000_000_000);
    const sisa = num % 1_000_000_000;
    return `${terbilangRaw(milyar)} Miliar${sisa ? ' ' + terbilangRaw(sisa) : ''}`;
  }
  const triliun = Math.floor(num / 1_000_000_000_000);
  const sisa = num % 1_000_000_000_000;
  return `${terbilangRaw(triliun)} Triliun${sisa ? ' ' + terbilangRaw(sisa) : ''}`;
}

export function terbilang(angka: number): string {
  const rounded = Math.round(angka);
  if (!Number.isFinite(rounded) || rounded === 0) {
    return 'Nol Rupiah';
  }
  const prefix = rounded < 0 ? 'Minus ' : '';
  return `${prefix}${terbilangRaw(rounded).trim()} Rupiah`;
}

export function formatRupiah(angka: number): string {
  const safe = Number.isFinite(angka) ? Math.round(angka) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatNominalId(angka: number): string {
  const safe = Number.isFinite(angka) ? Math.round(angka) : 0;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

const BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const HARI_ID = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

const ROMAN_MONTHS = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
];

export function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) {
    const now = new Date();
    return {
      year: now.getUTCFullYear(),
      month: now.getUTCMonth() + 1,
      day: now.getUTCDate(),
    };
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function formatTanggalIndonesia(isoDate: string): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const monthName = BULAN_ID[Math.max(0, Math.min(11, month - 1))];
  return `${day} ${monthName} ${year}`;
}

export function bulanIndonesia(isoDate: string): string {
  const { month } = parseIsoDateParts(isoDate);
  return BULAN_ID[Math.max(0, Math.min(11, month - 1))];
}

export function hariIndonesia(isoDate: string): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return HARI_ID[dt.getUTCDay()];
}

export function formatTanggalSlash(isoDate: string): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export function formatRupiahDot(angka: number): string {
  const safe = Number.isFinite(angka) ? Math.round(angka) : 0;
  return `Rp. ${new Intl.NumberFormat('id-ID').format(safe)}`;
}

export function extractKuitansiShortNumber(nomorKuitansi: string, noBuktiBku?: string): string {
  const kwtMatch = /KWT\/(\d+)/i.exec(nomorKuitansi);
  if (kwtMatch) return kwtMatch[1].padStart(3, '0');
  const bpuMatch = /(\d+)/.exec(noBuktiBku || nomorKuitansi);
  if (bpuMatch) return bpuMatch[1].padStart(3, '0');
  return '001';
}

export function splitKopDinasLines(school: Pick<SchoolProfile, 'kopDinas' | 'kabupaten'>): [string, string] {
  const parts = school.kopDinas
    .split(/[·|/\n]/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const line1 = parts[0].replace(/\bKAB\.\s*/gi, 'KABUPATEN ').toUpperCase();
    const line2 = /DINAS PENDIDIKAN$/i.test(parts[1])
      ? 'DINAS PENDIDIKAN DAN KEBUDAYAAN'
      : parts[1].toUpperCase();
    return [line1, line2];
  }

  const kab = (school.kabupaten || '').replace(/\bKAB\.\s*/gi, 'KABUPATEN ').trim();
  const line1 =
    parts[0]?.toUpperCase() ||
    (kab ? `PEMERINTAH ${kab.toUpperCase()}` : 'PEMERINTAH DAERAH');
  return [line1, 'DINAS PENDIDIKAN DAN KEBUDAYAAN'];
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function calculateBosTaxes(
  bruto: number,
  jenisBelanja: JenisBelanja,
  hasNpwp: boolean,
  isPkp = true
): { ppn: number; pph21: number; pph22: number; pph23: number; netto: number } {
  const safeBruto = Math.max(0, Math.round(bruto));
  let ppn = 0;
  let pph21 = 0;
  let pph22 = 0;
  let pph23 = 0;

  if (jenisBelanja === 'barang' || jenisBelanja === 'modal') {
    if (safeBruto > 2_000_000 && isPkp) {
      // PPN 11% dari DPP (100/111 * Bruto)
      const dpp = Math.round((safeBruto * 100) / 111);
      ppn = Math.round(dpp * 0.11);
      // PPh Pasal 22 sebesar 1.5% (ber-NPWP) atau 3% (non-NPWP)
      pph22 = Math.round(dpp * (hasNpwp ? 0.015 : 0.03));
    }
  } else if (jenisBelanja === 'jasa') {
    // PPh Pasal 23 jasa 2% (ber-NPWP) atau 4% (non-NPWP)
    pph23 = Math.round(safeBruto * (hasNpwp ? 0.02 : 0.04));
  }

  const netto = Math.max(0, safeBruto - ppn - pph21 - pph22 - pph23);
  return { ppn, pph21, pph22, pph23, netto };
}

export function generateDocumentNumbers(
  noBukti: string,
  tanggal: string,
  seq: number
): {
  nomorNotaPesanan: string;
  nomorFaktur: string;
  nomorBast: string;
  nomorKuitansi: string;
} {
  const { year, month } = parseIsoDateParts(tanggal);
  const roman = ROMAN_MONTHS[Math.max(0, Math.min(11, month - 1))];
  const paddedSeq = String(Math.max(1, seq)).padStart(3, '0');
  const cleanBukti = noBukti.trim();

  return {
    nomorNotaPesanan: `NP/${paddedSeq}/BOS/${roman}/${year}`,
    nomorFaktur: `FKT/${paddedSeq}/BOS/${roman}/${year}`,
    nomorBast: `BAST/${paddedSeq}/BOS/${roman}/${year}`,
    nomorKuitansi: cleanBukti
      ? `${cleanBukti}/BOS/${roman}/${year}`
      : `KWT/${paddedSeq}/BOS/${roman}/${year}`,
  };
}

export function resolveNomorFaktur(
  spj: Pick<SpjDocumentPackage, 'nomorFaktur' | 'nomorBast' | 'noBuktiBku' | 'tanggalKuitansi'>
): string {
  if (spj.nomorFaktur?.trim()) return spj.nomorFaktur.trim();
  const seqMatch = /\/(\d+)\//.exec(spj.nomorBast || '');
  const seq = seqMatch ? Number(seqMatch[1]) : 1;
  return generateDocumentNumbers(spj.noBuktiBku, spj.tanggalKuitansi, seq).nomorFaktur;
}

export function resolveFakturFormat(
  record: Pick<SpjDocumentPackage, 'fakturFormat' | 'uraianKegiatan'> | Pick<BkuTransaction, 'fakturFormat' | 'uraian'>
): FakturFormat {
  if (
    record.fakturFormat === 'honorarium' ||
    record.fakturFormat === 'sppd' ||
    record.fakturFormat === 'jasa_upah' ||
    record.fakturFormat === 'faktur_belanja'
  ) {
    return record.fakturFormat;
  }
  const text =
    'uraianKegiatan' in record
      ? record.uraianKegiatan
      : record.uraian;
  if (/\b(sppd|perjalanan\s+dinas|uang\s+saku|transport\s+lokal)\b/i.test(text || '')) {
    return 'sppd';
  }
  if (/\b(honorarium|honor|insentif|narasumber|upah\s+mengajar)\b/i.test(text || '')) {
    return 'honorarium';
  }
  if (
    /\b(upah\s+(kerja|tukang|pekerja|harian|buruh|tenaga|pengecatan|perbaikan|kebersihan)|daftar\s+(penerimaan\s+)?(jasa|upah)|tenaga\s+harian|tukang|borongan|ongkos\s+(kerja|tukang)|jasa\s+(perbaikan|servis|service|kebersihan|pemeliharaan|pengecatan|tukang|listrik|air|bangunan|rehab|angkut))\b/i.test(
      text || ''
    )
  ) {
    return 'jasa_upah';
  }
  return 'faktur_belanja';
}

export interface ManualTaxInput {
  pajakManual?: boolean;
  ppn?: number;
  pph21?: number;
  pph22?: number;
  pph23?: number;
  ppd?: number;
}

export function sumTransactionTaxes(
  tx: Pick<BkuTransaction, 'ppn' | 'pph21' | 'pph22' | 'pph23' | 'ppd'>
): number {
  return (
    Math.max(0, Math.round(Number(tx.ppn) || 0)) +
    Math.max(0, Math.round(Number(tx.pph21) || 0)) +
    Math.max(0, Math.round(Number(tx.pph22) || 0)) +
    Math.max(0, Math.round(Number(tx.pph23) || 0)) +
    Math.max(0, Math.round(Number(tx.ppd) || 0))
  );
}

export interface MonthlyTaxRecap {
  monthKey: MonthKey;
  label: string;
  transactionCount: number;
  taxableCount: number;
  bruto: number;
  ppn: number;
  pph21: number;
  pph22: number;
  pph23: number;
  ppd: number;
  totalPajak: number;
  netto: number;
}

export interface TaxRecapSummary {
  totalTransactions: number;
  taxableTransactions: number;
  totalBruto: number;
  totalPpn: number;
  totalPph21: number;
  totalPph22: number;
  totalPph23: number;
  totalPpd: number;
  totalPajak: number;
  totalNetto: number;
  byMonth: MonthlyTaxRecap[];
}

export function computeTaxRecapSummary(transactions: BkuTransaction[]): TaxRecapSummary {
  let taxableTransactions = 0;
  let totalBruto = 0;
  let totalPpn = 0;
  let totalPph21 = 0;
  let totalPph22 = 0;
  let totalPph23 = 0;
  let totalPpd = 0;
  let totalPajak = 0;
  let totalNetto = 0;

  const monthBuckets = new Map<MonthKey, MonthlyTaxRecap>();

  for (const tx of transactions) {
    const bruto = Math.max(0, Math.round(Number(tx.jumlahBruto) || 0));
    const ppn = Math.max(0, Math.round(Number(tx.ppn) || 0));
    const pph21 = Math.max(0, Math.round(Number(tx.pph21) || 0));
    const pph22 = Math.max(0, Math.round(Number(tx.pph22) || 0));
    const pph23 = Math.max(0, Math.round(Number(tx.pph23) || 0));
    const ppd = Math.max(0, Math.round(Number(tx.ppd) || 0));
    const taxSum = ppn + pph21 + pph22 + pph23 + ppd;
    const netto =
      Number.isFinite(Number(tx.jumlahNetto)) && Number(tx.jumlahNetto) >= 0
        ? Math.round(Number(tx.jumlahNetto))
        : Math.max(0, bruto - taxSum);

    if (taxSum > 0) taxableTransactions += 1;
    totalBruto += bruto;
    totalPpn += ppn;
    totalPph21 += pph21;
    totalPph22 += pph22;
    totalPph23 += pph23;
    totalPpd += ppd;
    totalPajak += taxSum;
    totalNetto += netto;

    const mk = getTransactionMonthKey(tx.tanggal);
    if (!mk) continue;
    let bucket = monthBuckets.get(mk);
    if (!bucket) {
      bucket = {
        monthKey: mk,
        label: getMonthLabel(mk),
        transactionCount: 0,
        taxableCount: 0,
        bruto: 0,
        ppn: 0,
        pph21: 0,
        pph22: 0,
        pph23: 0,
        ppd: 0,
        totalPajak: 0,
        netto: 0,
      };
      monthBuckets.set(mk, bucket);
    }
    bucket.transactionCount += 1;
    if (taxSum > 0) bucket.taxableCount += 1;
    bucket.bruto += bruto;
    bucket.ppn += ppn;
    bucket.pph21 += pph21;
    bucket.pph22 += pph22;
    bucket.pph23 += pph23;
    bucket.ppd += ppd;
    bucket.totalPajak += taxSum;
    bucket.netto += netto;
  }

  const byMonth = MONTH_FILTER_OPTIONS.map((m) => monthBuckets.get(m.key)).filter(
    (entry): entry is MonthlyTaxRecap => Boolean(entry)
  );

  return {
    totalTransactions: transactions.length,
    taxableTransactions,
    totalBruto,
    totalPpn,
    totalPph21,
    totalPph22,
    totalPph23,
    totalPpd,
    totalPajak,
    totalNetto,
    byMonth,
  };
}

export function computeTransactionTaxes(
  bruto: number,
  jenisBelanja: JenisBelanja,
  hasNpwp: boolean,
  fakturFormat: FakturFormat,
  items: SpjLineItem[],
  manualTaxes?: ManualTaxInput
): {
  ppn: number;
  pph21: number;
  pph22: number;
  pph23: number;
  ppd: number;
  totalPajak: number;
  netto: number;
} {
  const safeBruto = Math.max(0, Math.round(bruto));
  if (manualTaxes?.pajakManual) {
    const ppn = Math.max(0, Math.round(Number(manualTaxes.ppn) || 0));
    const pph21 = Math.max(0, Math.round(Number(manualTaxes.pph21) || 0));
    const pph22 = Math.max(0, Math.round(Number(manualTaxes.pph22) || 0));
    const pph23 = Math.max(0, Math.round(Number(manualTaxes.pph23) || 0));
    const ppd = Math.max(0, Math.round(Number(manualTaxes.ppd) || 0));
    const totalPajak = ppn + pph21 + pph22 + pph23 + ppd;
    return {
      ppn,
      pph21,
      pph22,
      pph23,
      ppd,
      totalPajak,
      netto: Math.max(0, safeBruto - totalPajak),
    };
  }
  if (fakturFormat === 'sppd') {
    return { ppn: 0, pph21: 0, pph22: 0, pph23: 0, ppd: 0, totalPajak: 0, netto: safeBruto };
  }
  if (fakturFormat === 'honorarium' || fakturFormat === 'jasa_upah') {
    const itemPph21 = items.reduce(
      (sum, it) => sum + Math.max(0, Math.round(Number(it.pajakPph21) || 0)),
      0
    );
    const pph21 = Math.min(safeBruto, itemPph21);
    return {
      ppn: 0,
      pph21,
      pph22: 0,
      pph23: 0,
      ppd: 0,
      totalPajak: pph21,
      netto: Math.max(0, safeBruto - pph21),
    };
  }
  const auto = calculateBosTaxes(safeBruto, jenisBelanja, hasNpwp, true);
  const totalPajak = auto.ppn + auto.pph21 + auto.pph22 + auto.pph23;
  return {
    ...auto,
    ppd: 0,
    totalPajak,
  };
}

export function computeDocumentFingerprint(input: {
  id: string;
  nomorNotaPesanan: string;
  nomorBast: string;
  nomorKuitansi: string;
  jumlahBruto: number;
  penerima: string;
  tanggalKuitansi: string;
}): string {
  const serialized = [
    input.id,
    input.nomorNotaPesanan,
    input.nomorBast,
    input.nomorKuitansi,
    String(input.jumlahBruto),
    input.penerima,
    input.tanggalKuitansi,
  ].join('|');

  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < serialized.length; i++) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0').toUpperCase();
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0').toUpperCase();
  return `TTE-${part1}-${part2}`;
}

export function matchBkuWithRapbs(
  transactions: BkuTransaction[],
  rapbs: RapbsItem[]
): RapbsMatchSummary[] {
  const groups = new Map<
    string,
    {
      representative: RapbsItem;
      totalPagu: number;
      mergedCount: number;
      kodeKegiatan: string;
      rekeningSet: Set<string>;
    }
  >();

  for (const item of rapbs) {
    const keg = (item.kodeKegiatan || '').trim();
    const rek = (item.kodeRekening || '').trim();
    const normName = (item.namaKegiatan || '').trim().toLowerCase();
    const groupKey = keg
      ? `keg:${keg}`
      : rek
        ? `rek:${rek}`
        : `name:${normName || item.id}`;

    const existing = groups.get(groupKey);
    if (!existing) {
      const rekeningSet = new Set<string>();
      if (rek) rekeningSet.add(rek);
      groups.set(groupKey, {
        representative: {
          ...item,
          kodeKegiatan: keg,
          kodeRekening: rek,
        },
        totalPagu: Math.max(0, Number(item.jumlahPagu) || 0),
        mergedCount: 1,
        kodeKegiatan: keg,
        rekeningSet,
      });
    } else {
      existing.totalPagu += Math.max(0, Number(item.jumlahPagu) || 0);
      existing.mergedCount += 1;
      if (rek) existing.rekeningSet.add(rek);
      if (
        (!existing.representative.namaKegiatan ||
          existing.representative.namaKegiatan === 'Kegiatan Operasional Sekolah') &&
        item.namaKegiatan &&
        item.namaKegiatan !== 'Kegiatan Operasional Sekolah'
      ) {
        existing.representative.namaKegiatan = item.namaKegiatan;
      }
    }
  }

  const groupList = Array.from(groups.values());
  const rekGroupCount = new Map<string, number>();
  for (const g of groupList) {
    for (const rek of g.rekeningSet) {
      rekGroupCount.set(rek, (rekGroupCount.get(rek) || 0) + 1);
    }
  }

  const matchedTxIds = new Set<string>();

  return groupList.map((group) => {
    const keg = group.kodeKegiatan;
    const matched = transactions.filter((tx) => {
      if (matchedTxIds.has(tx.id)) return false;
      const txKeg = (tx.kodeKegiatan || '').trim();
      const txRek = (tx.kodeRekening || '').trim();

      if (keg) {
        if (txKeg === keg) return true;
        if (!txKeg && txRek && group.rekeningSet.has(txRek)) {
          return (rekGroupCount.get(txRek) || 0) <= 1;
        }
        return false;
      }

      return Boolean(txRek && group.rekeningSet.has(txRek));
    });

    for (const tx of matched) {
      matchedTxIds.add(tx.id);
    }

    const realisasi = matched.reduce((sum, tx) => sum + tx.jumlahBruto, 0);
    const totalPagu = group.totalPagu;
    const sisaPagu = totalPagu - realisasi;
    const persenSerapan =
      totalPagu > 0 ? Math.round((realisasi / totalPagu) * 1000) / 10 : 0;

    return {
      rapbsItem: {
        ...group.representative,
        jumlahPagu: totalPagu,
      },
      realisasi,
      sisaPagu,
      persenSerapan,
      melebihiPagu: realisasi > totalPagu,
      transactionCount: matched.length,
      mergedCount: group.mergedCount,
    };
  });
}

export function createSpjPackageFromTransaction(
  tx: BkuTransaction,
  school: SchoolProfile,
  seq: number
): SpjDocumentPackage {
  const nums = generateDocumentNumbers(tx.noBukti, tx.tanggal, seq);
  const nomorNotaPesanan = tx.nomorNotaPesanan?.trim() || nums.nomorNotaPesanan;
  const nomorFaktur = tx.nomorFaktur?.trim() || nums.nomorFaktur;
  const nomorBast = tx.nomorBast?.trim() || nums.nomorBast;
  const nomorKuitansi = nums.nomorKuitansi;
  const tanggalNotaPesanan = tx.tanggalNotaPesanan?.trim() || shiftIsoDate(tx.tanggal, -3);
  const tanggalBast = tx.tanggalBast?.trim() || shiftIsoDate(tx.tanggal, -1);
  const tanggalFaktur = tx.tanggalFaktur?.trim() || tanggalBast;
  const tanggalLunasBayar = tx.tanggalLunasBayar?.trim() || tx.tanggal;
  const batasPengiriman = tanggalBast;
  const nowIso = new Date().toISOString();
  const id = tx.spjId || `spj-${tx.id}`;

  const items: SpjLineItem[] =
    tx.items && tx.items.length > 0
      ? tx.items
      : [
          {
            namaBarang: tx.uraian,
            spesifikasi: 'Sesuai standar kebutuhan operasional sekolah',
            volume: 1,
            satuan: 'Paket',
            hargaSatuan: tx.jumlahBruto,
            jumlah: tx.jumlahBruto,
          },
        ];

  const documentHash = computeDocumentFingerprint({
    id,
    nomorNotaPesanan,
    nomorBast,
    nomorKuitansi,
    jumlahBruto: tx.jumlahBruto,
    penerima: tx.penerima,
    tanggalKuitansi: tx.tanggal,
  });

  return {
    id,
    transactionId: tx.id,
    noBuktiBku: tx.noBukti,
    nomorNotaPesanan,
    nomorFaktur,
    nomorBast,
    nomorKuitansi,
    tanggalNotaPesanan,
    tanggalFaktur,
    tanggalBast,
    tanggalKuitansi: tx.tanggal,
    tanggalLunasBayar,
    batasPengiriman,
    sekolah: { ...school },
    penerima: tx.penerima,
    ...(tx.namaPenyedia !== undefined ? { namaPenyedia: tx.namaPenyedia } : {}),
    ...(tx.vendorId !== undefined ? { vendorId: tx.vendorId } : {}),
    alamatPenerima: tx.alamatPenerima || 'Jl. Raya Pendidikan No. 10',
    npwpPenerima: tx.npwpPenerima || '-',
    kodeKegiatan: tx.kodeKegiatan,
    kodeRekening: tx.kodeRekening,
    uraianKegiatan: tx.uraian,
    jenisBelanja: tx.jenisBelanja,
    fakturFormat: tx.fakturFormat || resolveFakturFormat(tx),
    items,
    jumlahBruto: tx.jumlahBruto,
    ppn: tx.ppn,
    pph21: tx.pph21,
    pph22: tx.pph22,
    pph23: tx.pph23,
    ppd: Math.max(0, Math.round(Number(tx.ppd) || 0)),
    ...(tx.pajakManual ? { pajakManual: true } : {}),
    jumlahNetto: tx.jumlahNetto,
    terbilang: terbilang(tx.jumlahBruto),
    status: 'draft',
    signatures: {},
    createdAt: nowIso,
    updatedAt: nowIso,
    documentHash,
  };
}

export function resolveNamaPenyedia(record: {
  namaPenyedia?: string;
  penerima?: string;
}): string {
  if (record.namaPenyedia !== undefined) {
    return record.namaPenyedia;
  }
  return record.penerima || '';
}

export interface TransactionUpdateInput {
  tanggal?: string;
  noBukti?: string;
  kodeKegiatan?: string;
  kodeRekening?: string;
  uraian?: string;
  penerima?: string;
  namaPenyedia?: string;
  vendorId?: string;
  alamatPenerima?: string;
  npwpPenerima?: string;
  jumlahBruto?: number;
  jenisBelanja?: JenisBelanja;
  fakturFormat?: FakturFormat;
  items?: SpjLineItem[];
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

export function normalizeSpjLineItems(
  rawItems: SpjLineItem[],
  fallbackUraian: string
): SpjLineItem[] {
  return rawItems
    .filter(Boolean)
    .map((it) => {
      const volume =
        Number.isFinite(Number(it.volume)) && Number(it.volume) > 0
          ? Number(it.volume)
          : 1;
      const hargaSatuan = Math.max(0, Math.round(Number(it.hargaSatuan) || 0));
      const jumlah = Math.round(volume * hargaSatuan);
      const pajakPph21 =
        it.pajakPph21 !== undefined && Number.isFinite(Number(it.pajakPph21))
          ? Math.max(0, Math.round(Number(it.pajakPph21)))
          : undefined;
      return {
        namaBarang: it.namaBarang?.trim() || fallbackUraian,
        spesifikasi: it.spesifikasi?.trim() || '-',
        volume,
        satuan: it.satuan?.trim() || 'Paket',
        hargaSatuan,
        jumlah,
        ...(it.jabatanPeran?.trim() ? { jabatanPeran: it.jabatanPeran.trim() } : {}),
        ...(it.nipGolongan?.trim() ? { nipGolongan: it.nipGolongan.trim() } : {}),
        ...(it.tujuanTanggal?.trim() ? { tujuanTanggal: it.tujuanTanggal.trim() } : {}),
        ...(pajakPph21 !== undefined ? { pajakPph21 } : {}),
      };
    });
}

export function applyTransactionUpdate(
  existingTx: BkuTransaction,
  existingSpj: SpjDocumentPackage | undefined,
  patch: TransactionUpdateInput
): { updatedTx: BkuTransaction; updatedSpj?: SpjDocumentPackage } {
  const tanggal = patch.tanggal?.trim() || existingTx.tanggal;
  const noBukti = patch.noBukti?.trim() || existingTx.noBukti;
  const kodeKegiatan = patch.kodeKegiatan?.trim() || existingTx.kodeKegiatan;
  const kodeRekening = patch.kodeRekening?.trim() || existingTx.kodeRekening;
  const uraian = patch.uraian?.trim() || existingTx.uraian;
  const penerima = patch.penerima !== undefined ? patch.penerima.trim() : existingTx.penerima;
  const namaPenyedia =
    patch.namaPenyedia !== undefined ? patch.namaPenyedia.trim() : existingTx.namaPenyedia;
  const vendorId = patch.vendorId !== undefined ? patch.vendorId.trim() : existingTx.vendorId;
  const alamatPenerima = patch.alamatPenerima?.trim() || existingTx.alamatPenerima;
  const npwpPenerima = patch.npwpPenerima?.trim() || existingTx.npwpPenerima || '-';
  const jenisBelanja = patch.jenisBelanja || existingTx.jenisBelanja;
  const fakturFormat =
    patch.fakturFormat ||
    existingTx.fakturFormat ||
    existingSpj?.fakturFormat ||
    resolveFakturFormat({ fakturFormat: undefined, uraian });

  const hasPatchedItems = Array.isArray(patch.items) && patch.items.length > 0;
  const normalizedPatchedItems = hasPatchedItems
    ? normalizeSpjLineItems(patch.items!, uraian)
    : null;
  const patchedItemsSum = normalizedPatchedItems
    ? normalizedPatchedItems.reduce((sum, it) => sum + it.jumlah, 0)
    : 0;

  const bruto =
    patch.jumlahBruto !== undefined && Number.isFinite(Number(patch.jumlahBruto))
      ? Math.max(0, Math.round(Number(patch.jumlahBruto)))
      : normalizedPatchedItems && patchedItemsSum > 0
        ? patchedItemsSum
        : existingTx.jumlahBruto;

  let items: SpjLineItem[];
  if (normalizedPatchedItems && normalizedPatchedItems.length > 0) {
    items = normalizedPatchedItems;
  } else if (existingTx.items && existingTx.items.length > 1 && bruto === existingTx.jumlahBruto) {
    items = existingTx.items;
  } else if (existingTx.items && existingTx.items.length === 1) {
    const first = existingTx.items[0];
    if (bruto === existingTx.jumlahBruto) {
      items = [{ ...first, namaBarang: uraian }];
    } else {
      items = [
        {
          ...first,
          namaBarang: uraian,
          volume: 1,
          satuan: first.satuan || 'Paket',
          hargaSatuan: bruto,
          jumlah: bruto,
        },
      ];
    }
  } else {
    items = [
      {
        namaBarang: uraian,
        spesifikasi: 'Sesuai transaksi BKU terbarui',
        volume: 1,
        satuan: 'Paket',
        hargaSatuan: bruto,
        jumlah: bruto,
      },
    ];
  }

  const hasNpwp = Boolean(npwpPenerima && npwpPenerima !== '-');
  const hasExplicitTaxPatch =
    patch.ppn !== undefined ||
    patch.pph21 !== undefined ||
    patch.pph22 !== undefined ||
    patch.pph23 !== undefined ||
    patch.ppd !== undefined;
  const useManualTax =
    patch.pajakManual !== undefined
      ? patch.pajakManual
      : hasExplicitTaxPatch
        ? true
        : Boolean(existingTx.pajakManual);

  const tax = computeTransactionTaxes(
    bruto,
    jenisBelanja,
    hasNpwp,
    fakturFormat,
    items,
    useManualTax
      ? {
          pajakManual: true,
          ppn: patch.ppn ?? existingTx.ppn,
          pph21: patch.pph21 ?? existingTx.pph21,
          pph22: patch.pph22 ?? existingTx.pph22,
          pph23: patch.pph23 ?? existingTx.pph23,
          ppd: patch.ppd ?? existingTx.ppd ?? 0,
        }
      : undefined
  );

  const seqMatch = existingSpj ? /\/(\d+)\//.exec(existingSpj.nomorNotaPesanan) : null;
  const seq = seqMatch ? Number(seqMatch[1]) : 1;
  const nums = generateDocumentNumbers(noBukti, tanggal, seq);

  const nomorNotaPesanan =
    patch.nomorNotaPesanan?.trim() ||
    existingSpj?.nomorNotaPesanan ||
    existingTx.nomorNotaPesanan ||
    nums.nomorNotaPesanan;
  const tanggalNotaPesanan =
    patch.tanggalNotaPesanan?.trim() ||
    existingSpj?.tanggalNotaPesanan ||
    existingTx.tanggalNotaPesanan ||
    shiftIsoDate(tanggal, -3);
  const nomorBast =
    patch.nomorBast?.trim() ||
    existingSpj?.nomorBast ||
    existingTx.nomorBast ||
    nums.nomorBast;
  const tanggalBast =
    patch.tanggalBast?.trim() ||
    existingSpj?.tanggalBast ||
    existingTx.tanggalBast ||
    shiftIsoDate(tanggal, -1);
  const nomorFaktur =
    patch.nomorFaktur?.trim() ||
    existingSpj?.nomorFaktur ||
    existingTx.nomorFaktur ||
    nums.nomorFaktur;
  const tanggalFaktur =
    patch.tanggalFaktur?.trim() ||
    existingSpj?.tanggalFaktur ||
    existingTx.tanggalFaktur ||
    tanggalBast;
  const tanggalLunasBayar =
    patch.tanggalLunasBayar?.trim() ||
    existingSpj?.tanggalLunasBayar ||
    existingTx.tanggalLunasBayar ||
    tanggal;

  const updatedTx: BkuTransaction = {
    ...existingTx,
    tanggal,
    noBukti,
    kodeKegiatan,
    kodeRekening,
    uraian,
    penerima,
    ...(namaPenyedia !== undefined ? { namaPenyedia } : {}),
    ...(vendorId !== undefined ? { vendorId } : {}),
    alamatPenerima,
    npwpPenerima,
    jenisBelanja,
    fakturFormat,
    jumlahBruto: bruto,
    ppn: tax.ppn,
    pph21: tax.pph21,
    pph22: tax.pph22,
    pph23: tax.pph23,
    ppd: tax.ppd,
    pajakManual: useManualTax,
    jumlahNetto: tax.netto,
    items,
    nomorNotaPesanan,
    tanggalNotaPesanan,
    nomorFaktur,
    tanggalFaktur,
    nomorBast,
    tanggalBast,
    tanggalLunasBayar,
  };

  if (!existingSpj) {
    return { updatedTx };
  }

  const nowIso = new Date().toISOString();

  const documentHash = computeDocumentFingerprint({
    id: existingSpj.id,
    nomorNotaPesanan,
    nomorBast,
    nomorKuitansi: nums.nomorKuitansi,
    jumlahBruto: bruto,
    penerima,
    tanggalKuitansi: tanggal,
  });

  const updatedSpj: SpjDocumentPackage = {
    ...existingSpj,
    noBuktiBku: noBukti,
    nomorNotaPesanan,
    nomorFaktur,
    nomorBast,
    nomorKuitansi: nums.nomorKuitansi,
    tanggalNotaPesanan,
    tanggalFaktur,
    tanggalBast,
    tanggalKuitansi: tanggal,
    tanggalLunasBayar,
    batasPengiriman: tanggalBast,
    penerima,
    ...(namaPenyedia !== undefined ? { namaPenyedia } : {}),
    ...(vendorId !== undefined ? { vendorId } : {}),
    alamatPenerima,
    npwpPenerima,
    kodeKegiatan,
    kodeRekening,
    uraianKegiatan: uraian,
    jenisBelanja,
    fakturFormat,
    items,
    jumlahBruto: bruto,
    ppn: tax.ppn,
    pph21: tax.pph21,
    pph22: tax.pph22,
    pph23: tax.pph23,
    ppd: tax.ppd,
    pajakManual: useManualTax,
    jumlahNetto: tax.netto,
    terbilang: terbilang(bruto),
    updatedAt: nowIso,
    documentHash,
  };

  return { updatedTx, updatedSpj };
}

function parseIndonesianCurrency(raw: string): number {
  const cleaned = raw
    .replace(/Rp\.?/gi, '')
    .replace(/\s+/g, '')
    .replace(/,-$/, '');
  // Handle Indonesian formatting like 1.500.000,00 or 1.500.000
  const withoutDecimals = cleaned.replace(/,\d{1,2}$/, '');
  const digitsOnly = withoutDecimals.replace(/\./g, '').replace(/[^\d]/g, '');
  const val = Number(digitsOnly);
  return Number.isFinite(val) ? val : 0;
}

function normalizeDateToken(token: string): string | null {
  const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(token.trim());
  if (dmy) {
    return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  }
  const ymd = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(token.trim());
  if (ymd) {
    return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  }
  return null;
}

export interface ParsedBosPdfResult {
  documentType: 'bku' | 'rapbs';
  transactions: BkuTransaction[];
  rapbsItems: RapbsItem[];
  warnings: string[];
}

export function parseBkuAndRapbsText(
  rawText: string,
  docTypeHint?: 'bku' | 'rapbs'
): ParsedBosPdfResult {
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Rejoin wrapped PDF lines where a continuation line lacks a leading date/kode
  const lines: string[] = [];
  for (const rawLine of rawLines) {
    const startsNewRecord =
      /^(\d{2}[-/]\d{2}[-/]\d{4}|\d{4}[-/]\d{2}[-/]\d{2}|\d{2}\.\d{2}\.\d{2}|5\.\d\.\d{2})/.test(
        rawLine
      );
    const prev = lines[lines.length - 1];
    const prevLacksAmount =
      prev && !/(?:Rp\.?\s*)?\d{1,3}(?:\.\d{3})+(?:,\d{2})?$/.test(prev);
    const isHeader = /^(NO|TANGGAL|KODE|URAIAN|BUKU KAS|RAPBS|RKAS|SDN|SMP|SMA)/i.test(rawLine);

    if (!startsNewRecord && !isHeader && prev && prevLacksAmount) {
      lines[lines.length - 1] = `${prev} ${rawLine}`.replace(/\s+/g, ' ');
    } else {
      lines.push(rawLine);
    }
  }

  const upperText = rawText.toUpperCase();
  const inferredType: 'bku' | 'rapbs' =
    docTypeHint ||
    (upperText.includes('RAPBS') || upperText.includes('RKAS') || upperText.includes('PAGU')
      ? 'rapbs'
      : 'bku');

  const transactions: BkuTransaction[] = [];
  const rapbsItems: RapbsItem[] = [];
  const warnings: string[] = [];

  let bkuSeq = 1;
  let rapbsSeq = 1;

  for (const line of lines) {
    // Skip obvious header lines
    if (
      /^(NO|TANGGAL|KODE|URAIAN|BUKU KAS|RAPBS|RKAS|JUMLAH|TOTAL|SALDO)/i.test(line) &&
      !/\d{2}[-/]\d{2}[-/]\d{4}/.test(line) &&
      !/5\.\d\.\d{2}/.test(line)
    ) {
      continue;
    }

    // Check pipe / semicolon / tab separated or space structured lines
    const hasDelimiter = line.includes('|') || line.includes(';') || line.includes('\t');
    if (hasDelimiter) {
      const cols = line.split(/[|;\t]/).map((c) => c.trim());
      if (inferredType === 'bku' && cols.length >= 5) {
        const maybeDate = normalizeDateToken(cols[0]) || normalizeDateToken(cols[1]);
        const kodeRek = cols.find((c) => /^5\.\d/.test(c)) || '5.1.02.01.0001';
        const kodeKeg = cols.find((c) => /^\d{2}\.\d{2}\.\d{2}/.test(c)) || '03.03.01';
        const isCurrencyCol = (c: string) =>
          c !== kodeRek &&
          c !== kodeKeg &&
          !/^\d{2}\.\d{2}\.\d{2}/.test(c) &&
          !/^5\.\d\./.test(c) &&
          /^(Rp\.?\s*)?\d{1,3}(\.\d{3})*(,\d{2})?$/i.test(c);
        const amounts = cols
          .map((c) => (isCurrencyCol(c) ? parseIndonesianCurrency(c) : 0))
          .filter((n) => n >= 1000);
        const amount = amounts[amounts.length - 1] || 0;

        if (maybeDate && amount > 0) {
          const noBukti =
            cols.find((c) => /(BKU|KWT|BP|BNU|SP|00\d)/i.test(c) && c !== maybeDate) ||
            `BKU-${String(bkuSeq).padStart(3, '0')}`;
          const textCols = cols.filter(
            (c) =>
              c !== maybeDate &&
              !normalizeDateToken(c) &&
              c !== noBukti &&
              c !== kodeRek &&
              c !== kodeKeg &&
              !isCurrencyCol(c) &&
              c.length > 2
          );
          const uraian = textCols[0] || 'Belanja Operasional Sekolah';
          const penerima = textCols[1] || 'CV Mitra Pendidikan Nusantara';
          const jenisBelanja: JenisBelanja = /jasa|servis|honor|langganan/i.test(uraian)
            ? 'jasa'
            : kodeRek.startsWith('5.2')
              ? 'modal'
              : 'barang';
          const tax = calculateBosTaxes(amount, jenisBelanja, true, true);

          transactions.push({
            id: `imp-bku-${Date.now()}-${bkuSeq}`,
            tanggal: maybeDate,
            noBukti,
            kodeKegiatan: kodeKeg,
            kodeRekening: kodeRek,
            uraian,
            penerima,
            alamatPenerima: 'Alamat Mitra Terdaftar',
            npwpPenerima: '01.234.567.8-001.000',
            jumlahBruto: amount,
            ppn: tax.ppn,
            pph21: tax.pph21,
            pph22: tax.pph22,
            pph23: tax.pph23,
            jumlahNetto: tax.netto,
            jenisBelanja,
            items: [
              {
                namaBarang: uraian,
                spesifikasi: 'Sesuai bukti transaksi BKU',
                volume: 1,
                satuan: 'Paket',
                hargaSatuan: amount,
                jumlah: amount,
              },
            ],
            source: 'bku_pdf',
          });
          bkuSeq++;
          continue;
        }
      }

      if (inferredType === 'rapbs' && cols.length >= 4) {
        const kodeRek = cols.find((c) => /^5\.\d/.test(c)) || '5.1.02.01.0001';
        const kodeKeg = cols.find((c) => /^\d{2}\.\d{2}/.test(c)) || '03.03.01';
        const isCurrencyCol = (c: string) =>
          c !== kodeRek &&
          c !== kodeKeg &&
          !/^\d{2}\.\d{2}\.\d{2}/.test(c) &&
          !/^5\.\d\./.test(c) &&
          /^(Rp\.?\s*)?\d{1,3}(\.\d{3})*(,\d{2})?$/i.test(c);
        const amounts = cols
          .map((c) => (isCurrencyCol(c) ? parseIndonesianCurrency(c) : 0))
          .filter((n) => n >= 1000);
        const pagu = amounts[amounts.length - 1] || 0;
        const textCols = cols.filter(
          (c) =>
            c !== kodeRek &&
            c !== kodeKeg &&
            !isCurrencyCol(c) &&
            c.length > 2
        );
        if (pagu > 0 && textCols.length > 0) {
          rapbsItems.push({
            id: `imp-rapbs-${Date.now()}-${rapbsSeq}`,
            kodeKegiatan: kodeKeg,
            namaKegiatan: textCols[0],
            kodeRekening: kodeRek,
            uraian: textCols[1] || textCols[0],
            volume: 1,
            satuan: 'Paket',
            hargaSatuan: pagu,
            jumlahPagu: pagu,
            sumberDana: 'BOS Reguler',
            tahap: 'Tahap 1',
          });
          rapbsSeq++;
          continue;
        }
      }
    }

    // Free-form single-line PDF extraction fallback:
    // Strip kode rekening & kode kegiatan before scanning currency tokens so 5.1.02.01.0001 is never matched as money
    const dateMatch = /(\d{2}[-/]\d{2}[-/]\d{4}|\d{4}[-/]\d{2}[-/]\d{2})/.exec(line);
    const rekMatch = /(5\.\d\.\d{2}\.\d{2}\.\d{4}|5\.\d\.\d{2}\.\d{2})/.exec(line);
    const kegMatch = /(\d{2}\.\d{2}\.\d{2})/.exec(line);
    const sanitizedForMoney = line
      .replace(/(5\.\d\.\d{2}\.\d{2}\.\d{4}|5\.\d\.\d{2}\.\d{2})/g, ' ')
      .replace(/\b\d{2}\.\d{2}\.\d{2}\b/g, ' ');
    const moneyMatches = [
      ...sanitizedForMoney.matchAll(/(?:^|\s)(?:Rp\.?\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{2})?)(?=\s|$|\|)/gi),
    ];

    if (inferredType === 'bku' && dateMatch && moneyMatches.length > 0) {
      const tanggal = normalizeDateToken(dateMatch[1]) || '2026-03-01';
      const lastMoney = moneyMatches[moneyMatches.length - 1][1];
      const amount = parseIndonesianCurrency(lastMoney);
      if (amount >= 1000) {
        const buktiMatch = /\b([A-Z]{2,5}[-/]\d{2,4})\b/.exec(line);
        const noBukti = buktiMatch ? buktiMatch[1] : `BKU-${String(bkuSeq).padStart(3, '0')}`;
        const kodeRekening = rekMatch ? rekMatch[1] : '5.1.02.01.0001';
        const kodeKegiatan = kegMatch ? kegMatch[1] : '03.03.01';

        let middle = line
          .replace(dateMatch[0], '')
          .replace(noBukti, '')
          .replace(kodeRekening, '')
          .replace(kodeKegiatan, '')
          .replace(moneyMatches[moneyMatches.length - 1][0], '')
          .replace(/\|/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        const parts = middle.split(/\s{2,}|\s-\s/);
        const uraian = parts[0] || middle || 'Belanja Operasional BOS';
        const penerima = parts[1] || 'Penyedia Barang/Jasa Sekolah';
        const jenisBelanja: JenisBelanja = /jasa|servis|honor|langganan/i.test(uraian)
          ? 'jasa'
          : kodeRekening.startsWith('5.2')
            ? 'modal'
            : 'barang';
        const tax = calculateBosTaxes(amount, jenisBelanja, true, true);

        transactions.push({
          id: `imp-bku-${Date.now()}-${bkuSeq}`,
          tanggal,
          noBukti,
          kodeKegiatan,
          kodeRekening,
          uraian,
          penerima,
          alamatPenerima: 'Alamat Mitra Terdaftar',
          npwpPenerima: '01.234.567.8-001.000',
          jumlahBruto: amount,
          ppn: tax.ppn,
          pph21: tax.pph21,
          pph22: tax.pph22,
          pph23: tax.pph23,
          jumlahNetto: tax.netto,
          jenisBelanja,
          items: [
            {
              namaBarang: uraian,
              spesifikasi: 'Hasil ekstraksi BKU PDF',
              volume: 1,
              satuan: 'Paket',
              hargaSatuan: amount,
              jumlah: amount,
            },
          ],
          source: 'bku_pdf',
        });
        bkuSeq++;
      }
    } else if (inferredType === 'rapbs' && rekMatch && moneyMatches.length > 0) {
      const lastMoney = moneyMatches[moneyMatches.length - 1][1];
      const pagu = parseIndonesianCurrency(lastMoney);
      if (pagu >= 1000) {
        const kodeRekening = rekMatch[1];
        const kodeKegiatan = kegMatch ? kegMatch[1] : '03.03.01';
        const uraian = line
          .replace(kodeRekening, '')
          .replace(kodeKegiatan, '')
          .replace(moneyMatches[moneyMatches.length - 1][0], '')
          .replace(/\|/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        rapbsItems.push({
          id: `imp-rapbs-${Date.now()}-${rapbsSeq}`,
          kodeKegiatan,
          namaKegiatan: uraian || 'Kegiatan Operasional Sekolah',
          kodeRekening,
          uraian: uraian || 'Belanja Operasional BOS',
          volume: 1,
          satuan: 'Paket',
          hargaSatuan: pagu,
          jumlahPagu: pagu,
          sumberDana: 'BOS Reguler',
          tahap: 'Tahap 1',
        });
        rapbsSeq++;
      }
    }
  }

  if (inferredType === 'bku' && transactions.length === 0) {
    warnings.push(
      'Tidak ditemukan baris transaksi BKU standar pada teks PDF. Gunakan Ekstrak Cerdas AI untuk PDF hasil scan atau format tabel kompleks.'
    );
  }
  if (inferredType === 'rapbs' && rapbsItems.length === 0) {
    warnings.push(
      'Tidak ditemukan baris anggaran RAPBS standar pada teks PDF. Gunakan Ekstrak Cerdas AI untuk PDF hasil scan atau format tabel kompleks.'
    );
  }

  return {
    documentType: inferredType,
    transactions,
    rapbsItems,
    warnings,
  };
}

export function deduplicateRapbsOptions(rapbs: RapbsItem[]): RapbsItem[] {
  const byCode = new Map<string, RapbsItem>();
  for (const item of rapbs) {
    const keg = (item.kodeKegiatan || '').trim();
    const rek = (item.kodeRekening || '').trim();
    if (!keg && !rek) continue;
    const key = `${keg}|${rek}`;
    const existing = byCode.get(key);
    if (!existing) {
      byCode.set(key, {
        ...item,
        kodeKegiatan: keg,
        kodeRekening: rek,
      });
    } else if (
      (!existing.namaKegiatan || existing.namaKegiatan === 'Kegiatan Operasional Sekolah') &&
      item.namaKegiatan &&
      item.namaKegiatan !== 'Kegiatan Operasional Sekolah'
    ) {
      byCode.set(key, {
        ...existing,
        namaKegiatan: item.namaKegiatan,
      });
    }
  }
  return Array.from(byCode.values());
}

function tokenizeAlphaNum(value: string): Array<string | number> {
  const matches = value.trim().match(/[a-zA-Z]+|\d+/g);
  if (!matches) return [];
  return matches.map((part) => (/^\d+$/.test(part) ? Number(part) : part.toLowerCase()));
}

export function compareNoBuktiNatural(a: string, b: string): number {
  const tokensA = tokenizeAlphaNum(a || '');
  const tokensB = tokenizeAlphaNum(b || '');
  const len = Math.min(tokensA.length, tokensB.length);

  for (let i = 0; i < len; i++) {
    const ta = tokensA[i];
    const tb = tokensB[i];
    if (ta === tb) continue;

    if (typeof ta === 'number' && typeof tb === 'number') {
      if (ta !== tb) return ta - tb;
    } else if (typeof ta === 'string' && typeof tb === 'string') {
      const cmp = ta.localeCompare(tb, 'id-ID');
      if (cmp !== 0) return cmp;
    } else {
      return typeof ta === 'number' ? -1 : 1;
    }
  }

  if (tokensA.length !== tokensB.length) {
    return tokensA.length - tokensB.length;
  }

  return (a || '').localeCompare(b || '', 'id-ID');
}

export function compareBkuTransactions(
  a: Pick<BkuTransaction, 'tanggal' | 'noBukti'>,
  b: Pick<BkuTransaction, 'tanggal' | 'noBukti'>
): number {
  const dateA = (a.tanggal || '').trim();
  const dateB = (b.tanggal || '').trim();
  const hasDateA = /^\d{4}-\d{2}-\d{2}$/.test(dateA);
  const hasDateB = /^\d{4}-\d{2}-\d{2}$/.test(dateB);

  if (hasDateA && hasDateB) {
    if (dateA !== dateB) return dateA.localeCompare(dateB);
  } else if (hasDateA !== hasDateB) {
    return hasDateA ? -1 : 1;
  } else if (dateA !== dateB) {
    return dateA.localeCompare(dateB);
  }

  return compareNoBuktiNatural(a.noBukti, b.noBukti);
}

export function sortBkuTransactions(transactions: BkuTransaction[]): BkuTransaction[] {
  return [...transactions].sort(compareBkuTransactions);
}

export function sortSpjPackagesByBku(
  spjPackages: SpjDocumentPackage[],
  transactions: BkuTransaction[] = []
): SpjDocumentPackage[] {
  const txById = new Map<string, BkuTransaction>();
  for (const tx of transactions) {
    txById.set(tx.id, tx);
  }

  return [...spjPackages].sort((a, b) => {
    const txA = txById.get(a.transactionId);
    const txB = txById.get(b.transactionId);
    return compareBkuTransactions(
      {
        tanggal: txA?.tanggal || a.tanggalKuitansi,
        noBukti: txA?.noBukti || a.noBuktiBku,
      },
      {
        tanggal: txB?.tanggal || b.tanggalKuitansi,
        noBukti: txB?.noBukti || b.noBuktiBku,
      }
    );
  });
}

export const MONTH_FILTER_OPTIONS = [
  { key: '01', label: 'Januari', shortLabel: 'Jan' },
  { key: '02', label: 'Februari', shortLabel: 'Feb' },
  { key: '03', label: 'Maret', shortLabel: 'Mar' },
  { key: '04', label: 'April', shortLabel: 'Apr' },
  { key: '05', label: 'Mei', shortLabel: 'Mei' },
  { key: '06', label: 'Juni', shortLabel: 'Jun' },
  { key: '07', label: 'Juli', shortLabel: 'Jul' },
  { key: '08', label: 'Agustus', shortLabel: 'Agu' },
  { key: '09', label: 'September', shortLabel: 'Sep' },
  { key: '10', label: 'Oktober', shortLabel: 'Okt' },
  { key: '11', label: 'November', shortLabel: 'Nov' },
  { key: '12', label: 'Desember', shortLabel: 'Des' },
] as const;

export type MonthKey = (typeof MONTH_FILTER_OPTIONS)[number]['key'];
export type MonthFilterKey = 'all' | MonthKey;

export function getTransactionMonthKey(tanggal: string): MonthKey | '' {
  const match = /^\d{4}-(\d{2})-\d{2}/.exec((tanggal || '').trim());
  if (!match) return '';
  const mm = match[1];
  const found = MONTH_FILTER_OPTIONS.find((m) => m.key === mm);
  return found ? found.key : '';
}

export function getMonthLabel(monthKey: MonthFilterKey): string {
  if (monthKey === 'all') return 'Semua Bulan';
  return MONTH_FILTER_OPTIONS.find((m) => m.key === monthKey)?.label || monthKey;
}

export function countTransactionsByMonth(
  transactions: Array<Pick<BkuTransaction, 'tanggal'>>
): Record<MonthFilterKey, number> {
  const counts: Record<MonthFilterKey, number> = {
    all: transactions.length,
    '01': 0,
    '02': 0,
    '03': 0,
    '04': 0,
    '05': 0,
    '06': 0,
    '07': 0,
    '08': 0,
    '09': 0,
    '10': 0,
    '11': 0,
    '12': 0,
  };
  for (const tx of transactions) {
    const key = getTransactionMonthKey(tx.tanggal);
    if (key) {
      counts[key] += 1;
    }
  }
  return counts;
}

export function filterTransactionsByMonth<T extends Pick<BkuTransaction, 'tanggal'>>(
  transactions: T[],
  monthKey: MonthFilterKey
): T[] {
  if (monthKey === 'all') return transactions;
  return transactions.filter((tx) => getTransactionMonthKey(tx.tanggal) === monthKey);
}

function isDefaultPaketPlaceholder(item: SpjLineItem): boolean {
  const satuan = (item.satuan || '').trim().toLowerCase();
  return (
    Number(item.volume) === 1 &&
    satuan === 'paket' &&
    Math.round(Number(item.hargaSatuan) || 0) === Math.round(Number(item.jumlah) || 0)
  );
}

function normalizeUraianForMatch(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/[^\p{L}\p{N}\-/.]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getUraianCoreSuffix(normalized: string): string {
  const idx = normalized.indexOf('-');
  if (idx !== -1 && idx < normalized.length - 2) {
    return normalized.slice(idx + 1).trim();
  }
  return normalized;
}

function extractItemCodes(
  spesifikasi: string | undefined,
  fallbackKeg: string,
  fallbackRek: string
): { kodeKegiatan: string; kodeRekening: string } {
  const spec = (spesifikasi || '').trim();
  const match = /Kode\s+([\d.]+)\s*[·|]\s*([\d.]+)/i.exec(spec);
  if (match) {
    return { kodeKegiatan: match[1].trim(), kodeRekening: match[2].trim() };
  }
  const kegOnly = /\b(\d{2}\.\d{2}\.\d{2})\b/.exec(spec);
  const rekOnly = /\b(5\.\d+(?:\.\d+)+)\b/.exec(spec);
  return {
    kodeKegiatan: kegOnly ? kegOnly[1] : (fallbackKeg || '').trim(),
    kodeRekening: rekOnly ? rekOnly[1] : (fallbackRek || '').trim(),
  };
}

function computeUraianSimilarityScore(
  itemNorm: string,
  itemSuffix: string,
  rapbsNorm: string,
  rapbsSuffix: string
): number {
  if (!itemNorm || !rapbsNorm) return 0;
  if (itemNorm === rapbsNorm) return 1000;
  if (
    itemSuffix.length >= 4 &&
    (itemSuffix === rapbsSuffix || itemSuffix === rapbsNorm || rapbsSuffix === itemNorm)
  ) {
    return 700;
  }
  if (
    (itemNorm.length >= 5 && rapbsNorm.includes(itemNorm)) ||
    (rapbsNorm.length >= 5 && itemNorm.includes(rapbsNorm))
  ) {
    return 450;
  }

  const tokenize = (s: string) =>
    s
      .split(/[\s\-/.]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);
  const itemTokens = new Set(tokenize(itemSuffix || itemNorm));
  const rapbsTokens = new Set(tokenize(rapbsSuffix || rapbsNorm));
  if (itemTokens.size === 0 || rapbsTokens.size === 0) return 0;

  let overlap = 0;
  for (const t of itemTokens) {
    if (rapbsTokens.has(t)) overlap++;
  }
  const minSize = Math.min(itemTokens.size, rapbsTokens.size);
  if (overlap >= 2 && overlap / minSize >= 0.6) {
    return 250 + overlap * 40;
  }
  return 0;
}

function resolveVolumeAndUnitFromRapbs(
  item: SpjLineItem,
  matched: RapbsItem
): { volume: number; satuan: string; hargaSatuan: number } {
  const satuan = (matched.satuan || '').trim() || 'Paket';
  const jumlah = Math.round(Number(item.jumlah) || 0);
  const rapbsVol = Number(matched.volume) || 1;
  const rapbsHarga = Math.round(Number(matched.hargaSatuan) || 0);
  const rapbsPagu = Math.round(Number(matched.jumlahPagu) || 0);

  if (jumlah <= 0) {
    return { volume: rapbsVol > 0 ? rapbsVol : 1, satuan, hargaSatuan: rapbsHarga };
  }

  if (rapbsPagu > 0 && jumlah === rapbsPagu && rapbsVol > 0) {
    const resolvedHarga =
      rapbsHarga > 0 && Math.round(rapbsVol * rapbsHarga) === jumlah
        ? rapbsHarga
        : jumlah % rapbsVol === 0
          ? Math.round(jumlah / rapbsVol)
          : rapbsHarga || Math.round(jumlah / rapbsVol);
    return { volume: rapbsVol, satuan, hargaSatuan: resolvedHarga };
  }

  if (rapbsHarga > 0 && jumlah % rapbsHarga === 0) {
    const derivedVol = Math.max(1, Math.round(jumlah / rapbsHarga));
    return { volume: derivedVol, satuan, hargaSatuan: rapbsHarga };
  }

  if (rapbsVol > 0 && jumlah % rapbsVol === 0) {
    return {
      volume: rapbsVol,
      satuan,
      hargaSatuan: Math.round(jumlah / rapbsVol),
    };
  }

  return { volume: 1, satuan, hargaSatuan: jumlah };
}

export function enrichBkuTransactionsWithRapbs(
  transactions: BkuTransaction[],
  rapbsItems: RapbsItem[]
): BkuTransaction[] {
  if (!Array.isArray(transactions) || transactions.length === 0) return transactions;
  if (!Array.isArray(rapbsItems) || rapbsItems.length === 0) return transactions;

  const validRapbs = rapbsItems
    .filter((r) => (r.satuan || '').trim().length > 0 && Number(r.volume) > 0)
    .map((r) => {
      const uraianNorm = normalizeUraianForMatch(r.uraian);
      return {
        item: r,
        uraianNorm,
        uraianSuffix: getUraianCoreSuffix(uraianNorm),
        kodeKegiatan: (r.kodeKegiatan || '').trim(),
        kodeRekening: (r.kodeRekening || '').trim(),
      };
    });

  if (validRapbs.length === 0) return transactions;

  return transactions.map((tx) => {
    if (!Array.isArray(tx.items) || tx.items.length === 0) return tx;

    let txChanged = false;
    const enrichedItems = tx.items.map((item) => {
      if (!isDefaultPaketPlaceholder(item)) return item;

      const itemNorm = normalizeUraianForMatch(item.namaBarang);
      const itemSuffix = getUraianCoreSuffix(itemNorm);
      const { kodeKegiatan: itemKeg, kodeRekening: itemRek } = extractItemCodes(
        item.spesifikasi,
        tx.kodeKegiatan,
        tx.kodeRekening
      );
      const itemJumlah = Math.round(Number(item.jumlah) || 0);

      let bestMatch: RapbsItem | null = null;
      let bestScore = 0;

      for (const candidate of validRapbs) {
        const uraianScore = computeUraianSimilarityScore(
          itemNorm,
          itemSuffix,
          candidate.uraianNorm,
          candidate.uraianSuffix
        );
        if (uraianScore === 0) continue;

        const sameKeg = Boolean(itemKeg && candidate.kodeKegiatan === itemKeg);
        const sameRek = Boolean(itemRek && candidate.kodeRekening === itemRek);
        if (!sameKeg && !sameRek && uraianScore < 1000) continue;

        const codeScore = sameKeg && sameRek ? 500 : sameRek ? 200 : sameKeg ? 100 : 0;
        const rapbsPagu = Math.round(Number(candidate.item.jumlahPagu) || 0);
        const rapbsHarga = Math.round(Number(candidate.item.hargaSatuan) || 0);
        const rapbsVol = Number(candidate.item.volume) || 0;

        let amountScore = 0;
        if (itemJumlah > 0 && rapbsPagu === itemJumlah) {
          amountScore = 300;
        } else if (itemJumlah > 0 && rapbsHarga > 0 && itemJumlah % rapbsHarga === 0) {
          amountScore = 150;
        } else if (itemJumlah > 0 && rapbsVol > 0 && itemJumlah % rapbsVol === 0) {
          amountScore = 50;
        }

        const totalScore = uraianScore + codeScore + amountScore;
        if (totalScore > bestScore) {
          bestScore = totalScore;
          bestMatch = candidate.item;
        }
      }

      if (!bestMatch || bestScore < 400) return item;

      const resolved = resolveVolumeAndUnitFromRapbs(item, bestMatch);
      const sameAsBefore =
        resolved.volume === item.volume &&
        resolved.satuan === item.satuan &&
        Math.round(resolved.hargaSatuan) === Math.round(item.hargaSatuan);
      if (sameAsBefore) return item;

      txChanged = true;
      return {
        ...item,
        volume: resolved.volume,
        satuan: resolved.satuan,
        hargaSatuan: resolved.hargaSatuan,
      };
    });

    return txChanged ? { ...tx, items: enrichedItems } : tx;
  });
}

export function syncSpjPackagesWithEnrichedTransactions(
  spjPackages: SpjDocumentPackage[],
  transactions: BkuTransaction[]
): SpjDocumentPackage[] {
  if (!Array.isArray(spjPackages) || spjPackages.length === 0) return spjPackages;
  if (!Array.isArray(transactions) || transactions.length === 0) return spjPackages;

  const txById = new Map<string, BkuTransaction>();
  for (const tx of transactions) {
    txById.set(tx.id, tx);
  }

  return spjPackages.map((spj) => {
    const tx = txById.get(spj.transactionId);
    if (!tx || !Array.isArray(tx.items) || tx.items.length === 0) return spj;
    if (!Array.isArray(spj.items) || spj.items.length !== tx.items.length) return spj;

    let spjChanged = false;
    const syncedItems = spj.items.map((spjItem, idx) => {
      const txItem = tx.items[idx];
      if (!txItem) return spjItem;
      if (!isDefaultPaketPlaceholder(spjItem)) return spjItem;
      if (isDefaultPaketPlaceholder(txItem)) return spjItem;
      if (Math.round(Number(spjItem.jumlah) || 0) !== Math.round(Number(txItem.jumlah) || 0)) {
        return spjItem;
      }

      spjChanged = true;
      return {
        ...spjItem,
        volume: txItem.volume,
        satuan: txItem.satuan,
        hargaSatuan: txItem.hargaSatuan,
      };
    });

    return spjChanged ? { ...spj, items: syncedItems } : spj;
  });
}
