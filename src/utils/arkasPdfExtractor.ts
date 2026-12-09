import type {
  ArkasExtractResult,
  BkuCashSummary,
  BkuTransaction,
  JenisBelanja,
  PdfFileExtractionReport,
  RapbsItem,
  SchoolProfile,
  SpjLineItem,
} from '../types/bos';
import {
  calculateBosTaxes,
  enrichBkuTransactionsWithRapbs,
  parseBkuAndRapbsText,
  sortBkuTransactions,
} from './bosLogic';

let arkasIdSeq = 0;
function nextArkasId(prefix: string): string {
  arkasIdSeq += 1;
  return `${prefix}-${Date.now()}-${arkasIdSeq}`;
}

export interface PdfTextToken {
  x: number;
  y: number;
  str: string;
}

export interface PdfRowBucket {
  y: number;
  tokens: PdfTextToken[];
}

export function groupTokensIntoRows(tokens: PdfTextToken[], yTolerance = 3): PdfRowBucket[] {
  const buckets: PdfRowBucket[] = [];
  for (const t of tokens) {
    const str = t.str.trim();
    if (!str) continue;
    let matched = buckets.find((b) => Math.abs(b.y - t.y) <= yTolerance);
    if (!matched) {
      matched = { y: t.y, tokens: [] };
      buckets.push(matched);
    }
    matched.tokens.push({ ...t, str });
  }
  buckets.sort((a, b) => b.y - a.y);
  for (const b of buckets) {
    b.tokens.sort((a, b2) => a.x - b2.x);
  }
  return buckets;
}

function parseIdrNumber(raw: string): number {
  const cleaned = raw
    .replace(/Rp\.?/gi, '')
    .replace(/\s+/g, '')
    .replace(/,\d{1,2}$/, '')
    .replace(/\./g, '')
    .replace(/[^\d]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeKodeProgram(raw: string): string {
  return raw
    .replace(/\s+/g, '')
    .replace(/\.+$/, '');
}

function normalizeDateDmyToIso(raw: string): string | null {
  const m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(raw.trim());
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function inferJenisAndVendor(uraian: string, kodeRekening: string): {
  jenisBelanja: JenisBelanja;
  penerima: string;
} {
  const lower = uraian.toLowerCase();
  if (
    kodeRekening.startsWith('5.1.02.02.01.0027') ||
    kodeRekening.startsWith('5.1.02.02.01.0030') ||
    kodeRekening.startsWith('5.1.02.02.01.0031') ||
    /honorarium|proktor|teknisi|marwia|ophin|tommi/i.test(lower)
  ) {
    return { jenisBelanja: 'jasa', penerima: uraian };
  }
  if (/perjalanan dinas|uang harian|transportasi/i.test(lower)) {
    return { jenisBelanja: 'jasa', penerima: 'Pelaksana Perjalanan Dinas Sekolah' };
  }
  if (/listrik|pln/i.test(lower)) {
    return { jenisBelanja: 'jasa', penerima: 'PT PLN (Persero)' };
  }
  if (/koran|majalah|metro pendidikan|java news|lintera/i.test(lower)) {
    return { jenisBelanja: 'barang', penerima: 'Agen / Penerbit Media Pendidikan' };
  }
  if (/registrasi|workshop|pelatihan/i.test(lower)) {
    return { jenisBelanja: 'jasa', penerima: 'Penyelenggara Kegiatan Diklat' };
  }
  if (/nasi kotak/i.test(lower)) {
    return { jenisBelanja: 'barang', penerima: 'Penyedia Konsumsi / Katering' };
  }
  if (/fotocopy|kertas|tinta|gunting|lakban|pulpen|spidol|amplop|selotip|map/i.test(lower)) {
    return { jenisBelanja: 'barang', penerima: 'Toko ATK Mitra Sekolah' };
  }
  if (/sapu|keset|pel|ember|porstex|kebersihan/i.test(lower)) {
    return { jenisBelanja: 'barang', penerima: 'Toko Perlengkapan Kebersihan' };
  }
  if (/buku/i.test(lower)) {
    return { jenisBelanja: 'barang', penerima: 'Penerbit / Toko Buku Pendidikan' };
  }
  return {
    jenisBelanja: kodeRekening.startsWith('5.2') ? 'modal' : 'barang',
    penerima: 'Rekanan / Penyedia Terdaftar',
  };
}

function extractSchoolMetadataFromPages(pagesTokens: PdfTextToken[][]): {
  schoolPatch: Partial<SchoolProfile>;
  paguPenerimaan?: number;
  bkuMeta: { bulan?: string; tahun?: string };
} {
  const schoolPatch: Partial<SchoolProfile> = {};
  const bkuMeta: { bulan?: string; tahun?: string } = {};
  let paguPenerimaan: number | undefined;

  for (const pageTokens of pagesTokens) {
    const rows = groupTokensIntoRows(pageTokens, 3);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const fullLine = row.tokens.map((t) => t.str).join(' ');

      const taMatch = /TAHUN ANGGARAN\s*:\s*(\d{4})/i.exec(fullLine);
      if (taMatch) schoolPatch.tahunAnggaran = taMatch[1];

      const bkuPeriodMatch = /BULAN\s*:\s*([A-Z]+)\s+TAHUN\s*:\s*(\d{4})/i.exec(fullLine);
      if (bkuPeriodMatch) {
        bkuMeta.bulan = bkuPeriodMatch[1];
        bkuMeta.tahun = bkuPeriodMatch[2];
        schoolPatch.tahunAnggaran = bkuPeriodMatch[2];
      }

      const labelText = row.tokens
        .filter((t) => t.x < 120)
        .map((t) => t.str)
        .join(' ')
        .toLowerCase();
      const valText = row.tokens
        .filter((t) => t.x >= 120 && t.x < 680)
        .map((t) => t.str.replace(/^:\s*/, ''))
        .join(' ')
        .trim();

      if (labelText.includes('npsn') && /^\d{6,10}$/.test(valText)) {
        schoolPatch.npsn = valText;
      } else if (labelText.includes('nama sekolah') && valText) {
        schoolPatch.namaSekolah = valText;
      } else if ((labelText.includes('alamat') || labelText.includes('desa/kecamatan')) && valText) {
        schoolPatch.alamat = valText;
        const kecMatch = /Kec\.\s*([^,]+)/i.exec(valText);
        if (kecMatch) schoolPatch.kecamatan = kecMatch[1].trim();
      } else if (labelText.includes('kabupaten') && valText) {
        schoolPatch.kabupaten = valText;
      } else if (labelText.includes('provinsi') && valText) {
        schoolPatch.provinsi = valText;
      }

      if (/Total Penerimaan/i.test(fullLine)) {
        const moneyToken = row.tokens.find((t) => /^\d{1,3}(\.\d{3})+$/.test(t.str));
        if (moneyToken) paguPenerimaan = parseIdrNumber(moneyToken.str);
      }

      // Signature page detection (Kepala Sekolah & Bendahara)
      if (/Kepala Sekolah/i.test(fullLine) && /Bendahara/i.test(fullLine)) {
        // Look down for names and NIPs on the same page
        for (let j = i + 1; j < Math.min(rows.length, i + 8); j++) {
          const sigRow = rows[j];
          for (const tok of sigRow.tokens) {
            if (/^NIP[:.\s]/i.test(tok.str)) {
              const nipVal = tok.str.replace(/^NIP[:.\s]*/i, '').trim();
              if (tok.x < 560 && tok.x > 250) {
                schoolPatch.nipKepalaSekolah = nipVal;
              } else if (tok.x >= 560) {
                schoolPatch.nipBendahara = nipVal;
              }
            } else if (
              tok.str.length > 3 &&
              !/^(Komite|Kepala|Bendahara|Kec\.|Menyetujui|Halaman|Kertas|BKU)/i.test(tok.str)
            ) {
              if (tok.x >= 280 && tok.x < 560 && !schoolPatch.namaKepalaSekolah) {
                schoolPatch.namaKepalaSekolah = tok.str;
              } else if (tok.x >= 560 && !schoolPatch.namaBendahara) {
                schoolPatch.namaBendahara = tok.str;
              }
            }
          }
        }
      }
    }
  }

  if (paguPenerimaan) {
    schoolPatch.paguTotalBos = paguPenerimaan;
  }
  if (schoolPatch.provinsi || schoolPatch.kabupaten) {
    const daerah = (schoolPatch.kabupaten || schoolPatch.provinsi || '').toUpperCase();
    schoolPatch.kopDinas = `PEMERINTAH ${daerah} · DINAS PENDIDIKAN`;
  }

  return { schoolPatch, paguPenerimaan, bkuMeta };
}

export function parseArkasRapbsPages(pagesTokens: PdfTextToken[][]): {
  schoolPatch: Partial<SchoolProfile>;
  rapbsItems: RapbsItem[];
  warnings: string[];
} {
  const { schoolPatch, bkuMeta } = extractSchoolMetadataFromPages(pagesTokens);
  const rapbsItems: RapbsItem[] = [];
  const warnings: string[] = [];

  let currentBulan = bkuMeta.bulan || 'Januari 2026';
  for (const pageTokens of pagesTokens) {
    const rows = groupTokensIntoRows(pageTokens, 3);
    const bulanRow = rows.find((r) =>
      r.tokens.some((t) => t.x < 120 && /^Bulan$/i.test(t.str))
    );
    if (bulanRow) {
      const val = bulanRow.tokens
        .filter((t) => t.x >= 120)
        .map((t) => t.str.replace(/^:\s*/, ''))
        .join(' ')
        .trim();
      if (val) currentBulan = val;
    }
  }

  let currentKegiatanName = 'Kegiatan Operasional Sekolah';
  let seq = 1;

  for (const pageTokens of pagesTokens) {
    const rows = groupTokensIntoRows(pageTokens, 3);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const fullLine = row.tokens.map((t) => t.str).join(' ');
      if (/^(Kertas Kerja perBulan|No\.|Urut|Rincian Perhitungan|Jumlah\s+\d)/i.test(fullLine)) {
        continue;
      }

      const noUrutTok = row.tokens.find((t) => t.x < 68 && /^\d+\.$/.test(t.str));
      const kodeRekTok = row.tokens.find(
        (t) => t.x >= 68 && t.x < 160 && /^5\.\d(\.\d{2})+/.test(t.str)
      );
      const kodeProgParts = row.tokens
        .filter((t) => t.x >= 160 && t.x < 214 && /^\d{2}\.$/.test(t.str))
        .map((t) => t.str);
      const uraianParts = row.tokens
        .filter((t) => t.x >= 214 && t.x < 565)
        .map((t) => t.str);

      // Summary/category row (has No. Urut + Kode Program, NO Kode Rekening)
      if (noUrutTok && !kodeRekTok && kodeProgParts.length >= 1) {
        const extraAbove =
          i > 0 &&
          Math.abs(rows[i - 1].y - row.y) <= 10 &&
          !rows[i - 1].tokens.some((t) => t.x < 160)
            ? rows[i - 1].tokens
                .filter((t) => t.x >= 214 && t.x < 565)
                .map((t) => t.str)
                .join(' ')
            : '';
        const extraBelow =
          i + 1 < rows.length &&
          Math.abs(row.y - rows[i + 1].y) <= 10 &&
          !rows[i + 1].tokens.some((t) => t.x < 160)
            ? rows[i + 1].tokens
                .filter((t) => t.x >= 214 && t.x < 565)
                .map((t) => t.str)
                .join(' ')
            : '';
        const fullName = [extraAbove, ...uraianParts, extraBelow]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (fullName) currentKegiatanName = fullName;
        continue;
      }

      // Detail line item (has Kode Rekening starting with 5.)
      if (kodeRekTok) {
        const kodeRekening = kodeRekTok.str.trim();
        const kodeKegiatan = normalizeKodeProgram(kodeProgParts.join('')) || '03.03.01';

        // Check wrapped uraian lines directly above (within 8pt) or below (within 8pt) without No. Urut
        const extraUraianAbove: string[] = [];
        const extraUraianBelow: string[] = [];
        if (i > 0) {
          const prev = rows[i - 1];
          const prevHasNum = prev.tokens.some((t) => t.x < 160);
          if (Math.abs(prev.y - row.y) <= 9 && !prevHasNum) {
            const txt = prev.tokens
              .filter((t) => t.x >= 214 && t.x < 565)
              .map((t) => t.str)
              .join(' ')
              .trim();
            if (txt) extraUraianAbove.push(txt);
          }
        }
        if (i + 1 < rows.length) {
          const next = rows[i + 1];
          const nextHasNum = next.tokens.some((t) => t.x < 160);
          if (Math.abs(row.y - next.y) <= 9 && !nextHasNum) {
            const txt = next.tokens
              .filter((t) => t.x >= 214 && t.x < 565)
              .map((t) => t.str)
              .join(' ')
              .trim();
            if (txt) extraUraianBelow.push(txt);
          }
        }

        const uraian = [...extraUraianAbove, ...uraianParts, ...extraUraianBelow]
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

        const volTokens = row.tokens.filter((t) => t.x >= 565 && t.x < 698);
        const volRaw = volTokens.map((t) => t.str).join(' ').trim();
        const volMatch = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(volRaw);
        const volume = volMatch ? Number(volMatch[1].replace(',', '.')) || 1 : 1;
        const satuan = volMatch && volMatch[2] ? volMatch[2].trim() : 'Paket';

        const tarifTok = row.tokens.find((t) => t.x >= 698 && t.x < 810);
        const jumlahTok = row.tokens.find((t) => t.x >= 810);

        const jumlahPagu = jumlahTok ? parseIdrNumber(jumlahTok.str) : 0;
        const hargaSatuan = tarifTok
          ? parseIdrNumber(tarifTok.str)
          : volume > 0
            ? Math.round(jumlahPagu / volume)
            : jumlahPagu;

        if (jumlahPagu > 0) {
          rapbsItems.push({
            id: nextArkasId('arkas-rapbs'),
            kodeKegiatan,
            namaKegiatan: currentKegiatanName,
            kodeRekening,
            uraian: uraian || currentKegiatanName,
            volume,
            satuan,
            hargaSatuan,
            jumlahPagu,
            sumberDana: 'BOSP Reguler',
            tahap: currentBulan,
          });
          seq++;
        }
      }
    }
  }

  if (rapbsItems.length === 0) {
    warnings.push('Tidak ditemukan rincian belanja pada PDF RAPBS.');
  }

  return { schoolPatch, rapbsItems, warnings };
}

interface RawBkuRow {
  tanggal: string;
  kodeKegiatan: string;
  kodeRekening: string;
  noBukti: string;
  uraian: string;
  penerima: string;
  pengeluaran: number;
  saldo: number;
  jenisBelanja: JenisBelanja;
}

export function parseArkasBkuPages(
  pagesTokens: PdfTextToken[][],
  options: { groupByNoBukti?: boolean } = { groupByNoBukti: true }
): {
  schoolPatch: Partial<SchoolProfile>;
  transactions: BkuTransaction[];
  bkuSummary: BkuCashSummary;
  warnings: string[];
} {
  const { schoolPatch, bkuMeta } = extractSchoolMetadataFromPages(pagesTokens);
  const warnings: string[] = [];
  const rawRows: RawBkuRow[] = [];

  let taxEntriesCount = 0;
  let totalPenerimaan: number | undefined;
  let totalPengeluaran: number | undefined;
  let saldoAkhir: number | undefined;
  let saldoBank: number | undefined;
  let saldoTunai: number | undefined;
  let saldoAwal: number | undefined;

  for (const pageTokens of pagesTokens) {
    const rows = groupTokensIntoRows(pageTokens, 3);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const fullLine = row.tokens.map((t) => t.str).join(' ');

      if (/^Jumlah\s+[\d.]+/i.test(fullLine)) {
        const nums = row.tokens
          .filter((t) => t.x >= 600 && /^[\d.]+$/.test(t.str))
          .map((t) => parseIdrNumber(t.str));
        if (nums.length >= 3) {
          totalPenerimaan = nums[0];
          totalPengeluaran = nums[1];
          saldoAkhir = nums[2];
        }
        continue;
      }
      if (/^-\s*Saldo Bank/i.test(fullLine)) {
        const m = /Rp\.?\s*([\d.]+)/i.exec(fullLine);
        if (m) saldoBank = parseIdrNumber(m[1]);
        continue;
      }
      if (/^-\s*Saldo Kas Tunai/i.test(fullLine)) {
        const m = /Rp\.?\s*([\d.]+)/i.exec(fullLine);
        if (m) saldoTunai = parseIdrNumber(m[1]);
        continue;
      }

      const dateTok = row.tokens.find(
        (t) => t.x < 85 && /^\d{2}[-/]\d{2}[-/]\d{4}$/.test(t.str)
      );
      if (!dateTok) continue;

      const tanggal = normalizeDateDmyToIso(dateTok.str);
      if (!tanggal) continue;

      const kodeKegTok = row.tokens.find((t) => t.x >= 85 && t.x < 134);
      const kodeKegiatan = kodeKegTok ? normalizeKodeProgram(kodeKegTok.str) : '';

      // Reconstruct wrapped 2-line Kode Rekening (x in 134..195 within ±8pt of row.y)
      const rekFragments: Array<{ y: number; str: string }> = [];
      for (const offset of [-1, 0, 1]) {
        const r = rows[i + offset];
        if (!r || Math.abs(r.y - row.y) > 8) continue;
        // Do not borrow from another dated row!
        if (offset !== 0 && r.tokens.some((t) => t.x < 85 && /^\d{2}[-/]\d{2}[-/]\d{4}$/.test(t.str))) {
          continue;
        }
        for (const tok of r.tokens) {
          if (tok.x >= 134 && tok.x < 195 && /^[\d.]+$/.test(tok.str)) {
            rekFragments.push({ y: r.y, str: tok.str });
          }
        }
      }
      rekFragments.sort((a, b) => b.y - a.y);
      const kodeRekening = rekFragments.map((f) => f.str).join('').trim();

      const noBuktiTok = row.tokens.find((t) => t.x >= 195 && t.x < 240);
      const noBukti = noBuktiTok ? noBuktiTok.str.trim() : '';

      // Reconstruct wrapped Uraian (x in 240..605)
      const uraianParts = row.tokens
        .filter((t) => t.x >= 240 && t.x < 605)
        .map((t) => t.str);
      if (i + 1 < rows.length) {
        const nextRow = rows[i + 1];
        const nextHasDate = nextRow.tokens.some(
          (t) => t.x < 85 && /^\d{2}[-/]\d{2}[-/]\d{4}$/.test(t.str)
        );
        if (!nextHasDate && Math.abs(row.y - nextRow.y) <= 9) {
          const extra = nextRow.tokens
            .filter((t) => t.x >= 240 && t.x < 605)
            .map((t) => t.str)
            .join(' ')
            .trim();
          if (extra) uraianParts.push(extra);
        }
      }
      const uraian = uraianParts.join(' ').replace(/\s+/g, ' ').trim();

      const penTok = row.tokens.find((t) => t.x >= 605 && t.x < 680);
      const pengTok = row.tokens.find((t) => t.x >= 680 && t.x < 755);
      const saldoTok = row.tokens.find((t) => t.x >= 755);

      const penerimaan = penTok ? parseIdrNumber(penTok.str) : 0;
      const pengeluaran = pengTok ? parseIdrNumber(pengTok.str) : 0;
      const saldo = saldoTok ? parseIdrNumber(saldoTok.str) : 0;

      if (/Saldo Bank Bulan/i.test(uraian) && penerimaan > 0 && saldoAwal === undefined) {
        saldoAwal = penerimaan;
        continue;
      }

      // Skip cash transfers, bank interest, and tax withholding/deposit lines
      if (/^(Terima|Setor)\s+(PPh|PPN|SSPD)/i.test(uraian)) {
        taxEntriesCount++;
        continue;
      }
      if (
        !noBukti &&
        /Saldo|Tarik Tunai|Pergeseran Uang|Bunga Bank|Pajak Bunga/i.test(uraian)
      ) {
        continue;
      }

      if (pengeluaran <= 0) continue;

      const { jenisBelanja, penerima } = inferJenisAndVendor(uraian, kodeRekening);
      rawRows.push({
        tanggal,
        kodeKegiatan: kodeKegiatan || '03.03.01',
        kodeRekening: kodeRekening || '5.1.02.01.0001',
        noBukti: noBukti || `BKU-${rawRows.length + 1}`,
        uraian,
        penerima,
        pengeluaran,
        saldo,
        jenisBelanja,
      });
    }
  }

  const transactions: BkuTransaction[] = [];
  const shouldGroup = options.groupByNoBukti !== false;

  if (shouldGroup) {
    const grouped = new Map<string, RawBkuRow[]>();
    for (const r of rawRows) {
      // Group rows sharing same NO. BUKTI + TANGGAL (e.g. BPU01, BPU43, BPU45, BPU03, BPU24)
      const key = `${r.noBukti}|${r.tanggal}`;
      const arr = grouped.get(key) || [];
      arr.push(r);
      grouped.set(key, arr);
    }

    let seq = 1;
    for (const group of grouped.values()) {
      const first = group[0];
      const totalBruto = group.reduce((s, r) => s + r.pengeluaran, 0);
      const items: SpjLineItem[] = group.map((r) => ({
        namaBarang: r.uraian,
        spesifikasi: `Kode ${r.kodeKegiatan} · ${r.kodeRekening}`,
        volume: 1,
        satuan: 'Paket',
        hargaSatuan: r.pengeluaran,
        jumlah: r.pengeluaran,
      }));
      const combinedUraian =
        group.length === 1
          ? first.uraian
          : `${first.uraian} (+${group.length - 1} rincian lainnya)`;
      const tax = calculateBosTaxes(totalBruto, first.jenisBelanja, true, true);

      transactions.push({
        id: nextArkasId('arkas-bku'),
        tanggal: first.tanggal,
        noBukti: first.noBukti,
        kodeKegiatan: first.kodeKegiatan,
        kodeRekening: first.kodeRekening,
        uraian: combinedUraian,
        penerima: first.penerima,
        alamatPenerima: schoolPatch.alamat || 'Alamat Rekanan Terdaftar',
        npwpPenerima: '-',
        jumlahBruto: totalBruto,
        ppn: tax.ppn,
        pph21: tax.pph21,
        pph22: tax.pph22,
        pph23: tax.pph23,
        jumlahNetto: tax.netto,
        jenisBelanja: first.jenisBelanja,
        items,
        source: 'bku_pdf',
      });
      seq++;
    }
  } else {
    rawRows.forEach((r) => {
      const tax = calculateBosTaxes(r.pengeluaran, r.jenisBelanja, true, true);
      transactions.push({
        id: nextArkasId('arkas-bku'),
        tanggal: r.tanggal,
        noBukti: r.noBukti,
        kodeKegiatan: r.kodeKegiatan,
        kodeRekening: r.kodeRekening,
        uraian: r.uraian,
        penerima: r.penerima,
        alamatPenerima: schoolPatch.alamat || 'Alamat Rekanan Terdaftar',
        npwpPenerima: '-',
        jumlahBruto: r.pengeluaran,
        ppn: tax.ppn,
        pph21: tax.pph21,
        pph22: tax.pph22,
        pph23: tax.pph23,
        jumlahNetto: tax.netto,
        jenisBelanja: r.jenisBelanja,
        items: [
          {
            namaBarang: r.uraian,
            spesifikasi: `Kode ${r.kodeKegiatan} · ${r.kodeRekening}`,
            volume: 1,
            satuan: 'Paket',
            hargaSatuan: r.pengeluaran,
            jumlah: r.pengeluaran,
          },
        ],
        source: 'bku_pdf',
      });
    });
  }

  if (transactions.length === 0) {
    warnings.push('Tidak ditemukan transaksi belanja BKU pada PDF ini.');
  }

  const sortedTransactions = sortBkuTransactions(transactions);

  return {
    schoolPatch,
    transactions: sortedTransactions,
    bkuSummary: {
      bulan: bkuMeta.bulan,
      tahun: bkuMeta.tahun,
      saldoAwal,
      totalPenerimaan,
      totalPengeluaran,
      saldoAkhir,
      saldoBank,
      saldoTunai,
      taxEntriesCount,
    },
    warnings,
  };
}

export function detectArkasPdfKind(pagesTokens: PdfTextToken[][]): 'rapbs' | 'bku' | 'unknown' {
  const firstPageText = (pagesTokens[0] || []).map((t) => t.str).join(' ').toUpperCase();
  if (
    firstPageText.includes('RINCIAN KERTAS KERJA PERBULAN') ||
    firstPageText.includes('RENCANA ANGGARAN') ||
    firstPageText.includes('RAPBS') ||
    firstPageText.includes('TARIF HARGA')
  ) {
    return 'rapbs';
  }
  if (
    firstPageText.includes('B U K U K A S U M U M') ||
    firstPageText.includes('BUKU KAS UMUM') ||
    (firstPageText.includes('NO. BUKTI') && firstPageText.includes('PENGELUARAN'))
  ) {
    return 'bku';
  }
  return 'unknown';
}

export function extractArkasOrFallback(
  pagesTokens: PdfTextToken[][],
  flatText: string,
  docTypeHint?: 'bku' | 'rapbs',
  options?: { groupByNoBukti?: boolean }
): ArkasExtractResult {
  const detected = detectArkasPdfKind(pagesTokens);
  const kind = detected !== 'unknown' ? detected : docTypeHint || 'bku';

  if (detected === 'rapbs') {
    const res = parseArkasRapbsPages(pagesTokens);
    return {
      documentType: 'rapbs',
      schoolPatch: res.schoolPatch,
      rapbsItems: res.rapbsItems,
      transactions: [],
      warnings: res.warnings,
    };
  }

  if (detected === 'bku') {
    const res = parseArkasBkuPages(pagesTokens, options);
    return {
      documentType: 'bku',
      schoolPatch: res.schoolPatch,
      rapbsItems: [],
      transactions: res.transactions,
      bkuSummary: res.bkuSummary,
      warnings: res.warnings,
    };
  }

  // Fallback for non-ARKAS custom PDFs (like Contoh-BKU-ARKAS-2026.pdf)
  const fallback = parseBkuAndRapbsText(flatText, kind);
  return {
    documentType: fallback.documentType,
    schoolPatch: {},
    rapbsItems: fallback.rapbsItems,
    transactions: sortBkuTransactions(fallback.transactions),
    warnings: fallback.warnings,
  };
}

export interface MultiPdfInputEntry {
  name: string;
  pagesTokens: PdfTextToken[][];
  flatText: string;
  hint?: 'bku' | 'rapbs' | 'auto';
}

export function extractMultipleArkasPdfs(
  entries: MultiPdfInputEntry[],
  options?: { groupByNoBukti?: boolean }
): ArkasExtractResult {
  const schoolPatch: Partial<SchoolProfile> = {};
  const rapbsItems: RapbsItem[] = [];
  const transactions: BkuTransaction[] = [];
  const bkuSummaries: BkuCashSummary[] = [];
  const fileReports: PdfFileExtractionReport[] = [];
  const warningsSet = new Set<string>();

  let hasRapbs = false;
  let hasBku = false;

  // Process RAPBS files first so complete school metadata (Headmaster/Bendahara/Pagu) takes priority
  const resolvedEntries = entries.map((entry) => {
    const autoKind = detectArkasPdfKind(entry.pagesTokens);
    const effectiveHint =
      entry.hint && entry.hint !== 'auto'
        ? entry.hint
        : autoKind !== 'unknown'
          ? autoKind
          : undefined;
    return { entry, effectiveHint, autoKind };
  });

  const orderedEntries = [
    ...resolvedEntries.filter((e) => e.effectiveHint === 'rapbs'),
    ...resolvedEntries.filter((e) => e.effectiveHint !== 'rapbs'),
  ];

  for (const { entry, effectiveHint, autoKind } of orderedEntries) {
    const res = extractArkasOrFallback(
      entry.pagesTokens,
      entry.flatText,
      effectiveHint,
      options
    );

    for (const [k, v] of Object.entries(res.schoolPatch)) {
      if (v === undefined || v === null || String(v).trim() === '') continue;
      if (k === 'paguTotalBos') {
        const currentPagu = Number(schoolPatch.paguTotalBos || 0);
        const incomingPagu = Number(v || 0);
        if (incomingPagu > currentPagu) {
          schoolPatch.paguTotalBos = incomingPagu;
        }
      } else if (!(schoolPatch as Record<string, unknown>)[k]) {
        (schoolPatch as Record<string, unknown>)[k] = v;
      }
    }

    if (res.rapbsItems.length > 0) hasRapbs = true;
    if (res.transactions.length > 0) hasBku = true;

    rapbsItems.push(...res.rapbsItems);
    transactions.push(...res.transactions);
    if (res.bkuSummary) bkuSummaries.push(res.bkuSummary);

    for (const w of res.warnings) {
      warningsSet.add(`${entry.name}: ${w}`);
    }

    const totalRapbs = res.rapbsItems.reduce((s, r) => s + r.jumlahPagu, 0);
    const totalBku = res.transactions.reduce((s, t) => s + t.jumlahBruto, 0);
    const periode =
      res.bkuSummary?.bulan && res.bkuSummary?.tahun
        ? `${res.bkuSummary.bulan} ${res.bkuSummary.tahun}`
        : res.rapbsItems[0]?.tahap;

    fileReports.push({
      fileName: entry.name,
      detectedType:
        effectiveHint || (autoKind !== 'unknown' ? autoKind : res.documentType === 'rapbs' ? 'rapbs' : 'bku'),
      rapbsCount: res.rapbsItems.length,
      transactionCount: res.transactions.length,
      totalNilai: res.transactions.length > 0 ? totalBku : totalRapbs,
      periode,
      warnings: res.warnings,
    });
  }

  const enrichedTransactions = enrichBkuTransactionsWithRapbs(
    sortBkuTransactions(transactions),
    rapbsItems
  );

  return {
    documentType: hasRapbs && hasBku ? 'bundle' : hasRapbs ? 'rapbs' : 'bku',
    schoolPatch,
    rapbsItems,
    transactions: enrichedTransactions,
    bkuSummary: bkuSummaries[bkuSummaries.length - 1],
    bkuSummaries,
    fileReports,
    warnings: Array.from(warningsSet),
  };
}
