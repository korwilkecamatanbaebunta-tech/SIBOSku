import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MONTH_FILTER_OPTIONS,
  calculateBosTaxes,
  computeDocumentFingerprint,
  countTransactionsByMonth,
  createSpjPackageFromTransaction,
  deduplicateRapbsOptions,
  extractKuitansiShortNumber,
  filterTransactionsByMonth,
  formatRupiah,
  formatRupiahDot,
  formatTanggalIndonesia,
  formatTanggalSlash,
  generateDocumentNumbers,
  getMonthLabel,
  getTransactionMonthKey,
  matchBkuWithRapbs,
  parseBkuAndRapbsText,
  splitKopDinasLines,
  terbilang,
} from './bosLogic';
import type { BkuTransaction, RapbsItem, SchoolProfile } from '../types/bos';

const mockSchool: SchoolProfile = {
  namaSekolah: 'SDN 01 Harapan Nusantara',
  npsn: '20109988',
  jenjang: 'SD',
  statusSekolah: 'Negeri',
  alamat: 'Jl. Merdeka Pendidikan No. 14',
  kecamatan: 'Kebayoran Baru',
  kabupaten: 'Jakarta Selatan',
  provinsi: 'DKI Jakarta',
  kodePos: '12160',
  telepon: '(021) 7201122',
  email: 'sdn01harapan@sekolah.sch.id',
  kopDinas: 'DINAS PENDIDIKAN PROVINSI DKI JAKARTA',
  tahunAnggaran: '2026',
  tahapBos: 'Tahap 1 (Jan–Jun)',
  paguTotalBos: 180000000,
  namaKepalaSekolah: 'Drs. H. Ahmad Fauzi, M.Pd.',
  nipKepalaSekolah: '197104121998031004',
  namaBendahara: 'Siti Rahmawati, S.Pd.',
  nipBendahara: '198608172010012018',
  namaPengurusBarang: 'Budi Santoso, S.Kom.',
  nipPengurusBarang: '199002142019031009',
};

test('terbilang converts Indonesian numbers accurately', () => {
  assert.equal(terbilang(0), 'Nol Rupiah');
  assert.equal(terbilang(11), 'Sebelas Rupiah');
  assert.equal(terbilang(1000), 'Seribu Rupiah');
  assert.equal(terbilang(1250000), 'Satu Juta Dua Ratus Lima Puluh Ribu Rupiah');
  assert.equal(terbilang(15750500), 'Lima Belas Juta Tujuh Ratus Lima Puluh Ribu Lima Ratus Rupiah');
});

test('formatTanggalIndonesia, formatTanggalSlash, and formatRupiahDot format Kuitansi values cleanly', () => {
  assert.equal(formatTanggalIndonesia('2026-03-14'), '14 Maret 2026');
  assert.equal(formatTanggalSlash('2026-01-07'), '07/01/2026');
  assert.equal(formatRupiah(2500000), 'Rp\u00a02.500.000');
  assert.equal(formatRupiahDot(2500000), 'Rp. 2.500.000');
});

test('extractKuitansiShortNumber and splitKopDinasLines format Kuitansi header & metadata', () => {
  assert.equal(extractKuitansiShortNumber('BPU03/BOS/III/2026', 'BPU03'), '003');
  assert.equal(extractKuitansiShortNumber('KWT/012/BOS/III/2026', 'BKU-012'), '012');
  assert.equal(extractKuitansiShortNumber('TANPA-ANGKA', undefined), '001');

  assert.deepEqual(
    splitKopDinasLines({
      kopDinas: 'Pemerintah Kab. Luwu Utara · Dinas Pendidikan',
      kabupaten: 'Kab. Luwu Utara',
    }),
    ['PEMERINTAH KABUPATEN LUWU UTARA', 'DINAS PENDIDIKAN DAN KEBUDAYAAN']
  );

  assert.deepEqual(
    splitKopDinasLines({
      kopDinas: 'DINAS PENDIDIKAN PROVINSI DKI JAKARTA',
      kabupaten: 'Jakarta Selatan',
    }),
    ['DINAS PENDIDIKAN PROVINSI DKI JAKARTA', 'DINAS PENDIDIKAN DAN KEBUDAYAAN']
  );
});

test('calculateBosTaxes applies PPN 11% and PPh 22 for goods above 2 million', () => {
  const smallGoods = calculateBosTaxes(1500000, 'barang', true, true);
  assert.equal(smallGoods.ppn, 0);
  assert.equal(smallGoods.pph22, 0);
  assert.equal(smallGoods.netto, 1500000);

  const largeGoods = calculateBosTaxes(3330000, 'barang', true, true);
  assert.equal(largeGoods.ppn, 330000);
  assert.equal(largeGoods.pph22, 45000);
  assert.equal(largeGoods.netto, 2955000);

  const serviceTx = calculateBosTaxes(2000000, 'jasa', true, true);
  assert.equal(serviceTx.pph23, 40000);
  assert.equal(serviceTx.netto, 1960000);
});

test('generateDocumentNumbers creates consistent Nota Pesanan, BAST, and Kuitansi numbers', () => {
  const nums = generateDocumentNumbers('BKU-004', '2026-03-20', 4);
  assert.equal(nums.nomorNotaPesanan, 'NP/004/BOS/III/2026');
  assert.equal(nums.nomorBast, 'BAST/004/BOS/III/2026');
  assert.equal(nums.nomorKuitansi, 'BKU-004/BOS/III/2026');
});

test('matchBkuWithRapbs calculates realization, remaining budget, and over-budget flag', () => {
  const rapbs: RapbsItem[] = [
    {
      id: 'r1',
      kodeKegiatan: '03.03.01',
      namaKegiatan: 'Pengadaan ATK Pembelajaran',
      kodeRekening: '5.1.02.01.0001',
      uraian: 'Belanja Alat Tulis Kantor',
      volume: 1,
      satuan: 'Paket',
      hargaSatuan: 5000000,
      jumlahPagu: 5000000,
      sumberDana: 'BOS Reguler',
      tahap: 'Tahap 1',
    },
  ];
  const txs: BkuTransaction[] = [
    {
      id: 't1',
      tanggal: '2026-02-10',
      noBukti: 'BKU-001',
      kodeKegiatan: '03.03.01',
      kodeRekening: '5.1.02.01.0001',
      uraian: 'Pembelian Kertas & Spidol',
      penerima: 'Toko Jaya Abadi',
      alamatPenerima: 'Jl. Melati No. 1',
      npwpPenerima: '01.111.222.3-444.000',
      jumlahBruto: 2500000,
      ppn: 0,
      pph21: 0,
      pph22: 0,
      pph23: 0,
      jumlahNetto: 2500000,
      jenisBelanja: 'barang',
      items: [],
      source: 'seed',
    },
  ];

  const summary = matchBkuWithRapbs(txs, rapbs);
  assert.equal(summary.length, 1);
  assert.equal(summary[0].realisasi, 2500000);
  assert.equal(summary[0].sisaPagu, 2500000);
  assert.equal(summary[0].persenSerapan, 50);
  assert.equal(summary[0].melebihiPagu, false);
});

test('parseBkuAndRapbsText extracts structured BKU and RAPBS lines cleanly', () => {
  const bkuSample = `
BUKU KAS UMUM BOS REGULER
14-02-2026 | BKU-010 | 03.03.01 | 5.1.02.01.0001 | Pengadaan Kertas HVS F4 & Tinta Printer | CV Pustaka Mandiri | Rp 2.775.000
18-02-2026 | BKU-011 | 05.08.02 | 5.1.02.03.0002 | Servis AC Ruang Guru | CV Sejuk Teknik | Rp 1.500.000
  `;
  const parsedBku = parseBkuAndRapbsText(bkuSample, 'bku');
  assert.equal(parsedBku.transactions.length, 2);
  assert.equal(parsedBku.transactions[0].noBukti, 'BKU-010');
  assert.equal(parsedBku.transactions[0].jumlahBruto, 2775000);
  assert.equal(parsedBku.transactions[1].jenisBelanja, 'jasa');

  const rapbsSample = `
RAPBS BOS REGULER TAHUN 2026
03.03.01 | 5.1.02.01.0001 | Kegiatan Penilaian Siswa | Belanja ATK & Cetak Soal | Rp 12.000.000
  `;
  const parsedRapbs = parseBkuAndRapbsText(rapbsSample, 'rapbs');
  assert.equal(parsedRapbs.rapbsItems.length, 1);
  assert.equal(parsedRapbs.rapbsItems[0].jumlahPagu, 12000000);
});

test('parseBkuAndRapbsText rejoins wrapped PDF lines and ignores kode rekening digits', () => {
  const wrappedBku = `
BUKU KAS UMUM (BKU) DANA BOS REGULER
15-03-2026 | BKU-005 | 03.03.01 | 5.1.02.01.0001 | Belanja Spidol Papan Tulis & Penghapus Kelas | Toko ATK
Cerdas | Rp 1.450.000
18-03-2026 | BKU-006 | 06.07.01 | 5.1.02.02.0005 | Langganan Internet Fiber | PT Telkom Edukasi | Rp 1.250.000
  `;
  const parsed = parseBkuAndRapbsText(wrappedBku, 'bku');
  assert.equal(parsed.transactions.length, 2);
  assert.equal(parsed.transactions[0].penerima, 'Toko ATK Cerdas');
  assert.equal(parsed.transactions[0].jumlahBruto, 1450000);
  assert.equal(parsed.transactions[1].jumlahBruto, 1250000);
});

test('createSpjPackageFromTransaction builds deterministic SPJ package with fingerprint', () => {
  const tx: BkuTransaction = {
    id: 't99',
    tanggal: '2026-03-10',
    noBukti: 'BKU-009',
    kodeKegiatan: '03.03.01',
    kodeRekening: '5.1.02.01.0001',
    uraian: 'Pengadaan Paket Buku Perpustakaan',
    penerima: 'PT Penerbit Pelita',
    alamatPenerima: 'Jl. Ilmu No. 88',
    npwpPenerima: '02.345.678.9-012.000',
    jumlahBruto: 4440000,
    ppn: 440000,
    pph21: 0,
    pph22: 60000,
    pph23: 0,
    jumlahNetto: 3940000,
    jenisBelanja: 'barang',
    items: [
      {
        namaBarang: 'Buku Referensi IPA SD',
        spesifikasi: 'Kurikulum Merdeka, Full Color',
        volume: 60,
        satuan: 'Eks',
        hargaSatuan: 74000,
        jumlah: 4440000,
      },
    ],
    source: 'seed',
  };

  const pkg = createSpjPackageFromTransaction(tx, mockSchool, 9);
  assert.equal(pkg.nomorNotaPesanan, 'NP/009/BOS/III/2026');
  assert.equal(pkg.tanggalNotaPesanan, '2026-03-07');
  assert.equal(pkg.tanggalBast, '2026-03-09');
  assert.equal(pkg.tanggalKuitansi, '2026-03-10');
  assert.equal(pkg.terbilang, 'Empat Juta Empat Ratus Empat Puluh Ribu Rupiah');
  assert.ok(pkg.documentHash.startsWith('TTE-'));
  assert.equal(
    pkg.documentHash,
    computeDocumentFingerprint({
      id: pkg.id,
      nomorNotaPesanan: pkg.nomorNotaPesanan,
      nomorBast: pkg.nomorBast,
      nomorKuitansi: pkg.nomorKuitansi,
      jumlahBruto: pkg.jumlahBruto,
      penerima: pkg.penerima,
      tanggalKuitansi: pkg.tanggalKuitansi,
    })
  );
});

test('extractArkasOrFallback accurately parses real ARKAS RAPBS and BKU Bulanan PDFs', async () => {
  const fs = await import('node:fs');
  const { extractText, getDocumentProxy } = await import('unpdf');
  const { extractArkasOrFallback } = await import('./arkasPdfExtractor');

  async function readTokens(filePath: string) {
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    const pagesTokens = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const tokens = [];
      for (const item of content.items as Array<{ str?: string; transform: number[] }>) {
        const str = (item.str || '').trim();
        if (!str) continue;
        tokens.push({ x: Math.round(item.transform[4]), y: Math.round(item.transform[5]), str });
      }
      pagesTokens.push(tokens);
    }
    return { pagesTokens, flatText: text || '' };
  }

  const rapbsData = await readTokens('public/assets/aistudio/Januari_2026_060a4fcc.pdf');
  const rapbsRes = extractArkasOrFallback(rapbsData.pagesTokens, rapbsData.flatText);
  assert.equal(rapbsRes.documentType, 'rapbs');
  assert.equal(rapbsRes.schoolPatch.npsn, '40307113');
  assert.equal(rapbsRes.schoolPatch.namaSekolah, 'UPT SD NEGERI 029 BENTENNA');
  assert.equal(rapbsRes.rapbsItems.length, 17);
  assert.equal(
    rapbsRes.rapbsItems.reduce((sum, item) => sum + item.jumlahPagu, 0),
    7459650
  );
  assert.equal(rapbsRes.rapbsItems[0].tahap, 'Januari 2026');

  const bkuData = await readTokens('public/assets/aistudio/KAS_UMU_MART_2026_613e228c.pdf');
  const bkuRes = extractArkasOrFallback(bkuData.pagesTokens, bkuData.flatText, undefined, {
    groupByNoBukti: true,
  });
  assert.equal(bkuRes.documentType, 'bku');
  assert.equal(bkuRes.schoolPatch.npsn, '40307113');
  assert.equal(
    bkuRes.transactions.reduce((sum, tx) => sum + tx.jumlahBruto, 0),
    32373450
  );
  const bpu01 = bkuRes.transactions.find((t) => t.noBukti === 'BPU01');
  assert.ok(bpu01);
  assert.equal(bpu01.items.length, 5);
  assert.equal(bpu01.jumlahBruto, 1325000);
});

test('extractMultipleArkasPdfs handles multiple selected PDFs with auto-detection and unique IDs', async () => {
  const fs = await import('node:fs');
  const { extractText, getDocumentProxy } = await import('unpdf');
  const { extractMultipleArkasPdfs } = await import('./arkasPdfExtractor');

  async function readTokens(filePath: string) {
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    const pagesTokens = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const tokens = [];
      for (const item of content.items as Array<{ str?: string; transform: number[] }>) {
        const str = (item.str || '').trim();
        if (!str) continue;
        tokens.push({ x: Math.round(item.transform[4]), y: Math.round(item.transform[5]), str });
      }
      pagesTokens.push(tokens);
    }
    return { pagesTokens, flatText: text || '' };
  }

  const rapbsData = await readTokens('public/assets/aistudio/Januari_2026_060a4fcc.pdf');
  const bkuData = await readTokens('public/assets/aistudio/KAS_UMU_MART_2026_613e228c.pdf');

  // Test passing multiple files including repeated month/duplicate entries
  const batch = extractMultipleArkasPdfs(
    [
      { name: 'BKU_Maret_2026.pdf', ...bkuData, hint: 'auto' },
      { name: 'RAPBS_Januari_2026.pdf', ...rapbsData, hint: 'auto' },
      { name: 'RAPBS_Januari_Copy.pdf', ...rapbsData, hint: 'auto' },
    ],
    { groupByNoBukti: true }
  );

  assert.equal(batch.documentType, 'bundle');
  assert.equal(batch.fileReports?.length, 3);
  assert.equal(batch.schoolPatch.npsn, '40307113');
  assert.equal(batch.schoolPatch.namaKepalaSekolah, 'Yanto Priyatmo, S.Pd.');
  assert.equal(batch.schoolPatch.paguTotalBos, 225150000);
  assert.equal(batch.rapbsItems.length, 34);
  assert.equal(batch.transactions.length, 44);
  assert.equal(batch.bkuSummaries?.length, 1);

  const uniqueRapbsIds = new Set(batch.rapbsItems.map((r) => r.id));
  const uniqueTxIds = new Set(batch.transactions.map((t) => t.id));
  assert.equal(uniqueRapbsIds.size, 34);
  assert.equal(uniqueTxIds.size, 44);
});

test('safeParseJsonResponse handles non-JSON proxy errors and HTTP 404 ApiUnavailableError cleanly', async () => {
  const { ApiUnavailableError, isApiUnavailableError, safeParseJsonResponse } = await import(
    './httpUtils'
  );

  const proxyErrorResp = new Response('The page cannot be displayed due to payload size.', {
    status: 413,
    headers: { 'content-type': 'text/plain' },
  });
  await assert.rejects(
    () => safeParseJsonResponse(proxyErrorResp),
    /Ukuran file PDF melebihi batas permintaan server/
  );

  const notFoundHtmlResp = new Response('<html><body>404 Not Found</body></html>', {
    status: 404,
    headers: { 'content-type': 'text/html' },
  });
  await assert.rejects(
    () => safeParseJsonResponse(notFoundHtmlResp),
    (err: unknown) => err instanceof ApiUnavailableError && isApiUnavailableError(err)
  );

  const notFoundJsonResp = new Response(JSON.stringify({ error: 'Endpoint API tidak ditemukan.' }), {
    status: 404,
    headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(
    () => safeParseJsonResponse(notFoundJsonResp),
    (err: unknown) => err instanceof ApiUnavailableError && isApiUnavailableError(err)
  );

  const genericNonJsonResp = new Response('The page could not be loaded', {
    status: 502,
    headers: { 'content-type': 'text/html' },
  });
  await assert.rejects(
    () => safeParseJsonResponse(genericNonJsonResp),
    /Respons server tidak valid \(HTTP 502\)/
  );

  const jsonErrorResp = new Response(JSON.stringify({ error: 'File PDF kosong.' }), {
    status: 400,
    headers: { 'content-type': 'application/json' },
  });
  await assert.rejects(() => safeParseJsonResponse(jsonErrorResp), /File PDF kosong\./);

  const okResp = new Response(JSON.stringify({ ok: true, count: 5 }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  const parsed = await safeParseJsonResponse<{ ok: boolean; count: number }>(okResp);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.count, 5);
});

test('localBosStore commits imports, signs SPJ, and syncs Kop Surat logos cleanly without backend API', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const {
    applyImportCommitToState,
    applySaveSchoolToState,
    applySignSpjToState,
  } = await import('./localBosStore');

  const initial = createInitialAppState();
  const committed = applyImportCommitToState(initial, {
    schoolPatch: {
      npsn: '40307113',
      namaSekolah: 'UPT SD NEGERI 029 BENTENNA',
      namaKepalaSekolah: 'Yanto Priyatmo, S.Pd.',
      namaBendahara: 'Silviah, SE.',
    },
    transactions: [
      {
        id: 'tx-local-1',
        tanggal: '2026-03-16',
        noBukti: 'BPU03',
        kodeKegiatan: '06.05.09',
        kodeRekening: '5.1.02.01.01.0030',
        uraian: 'Sapu Dan Sikat',
        penerima: 'Toko Kebersihan',
        alamatPenerima: 'Baebunta',
        npwpPenerima: '-',
        jumlahBruto: 800000,
        ppn: 0,
        pph21: 0,
        pph22: 0,
        pph23: 0,
        jumlahNetto: 800000,
        jenisBelanja: 'barang',
        items: [],
        source: 'bku_pdf',
      },
    ],
    rapbsItems: [
      {
        id: 'rapbs-local-1',
        kodeKegiatan: '06.05.09',
        namaKegiatan: 'Kebersihan Sekolah',
        kodeRekening: '5.1.02.01.01.0030',
        uraian: 'Alat Kebersihan',
        volume: 1,
        satuan: 'Paket',
        hargaSatuan: 800000,
        jumlahPagu: 800000,
        sumberDana: 'BOSP Reguler',
        tahap: 'Januari 2026',
      },
    ],
    autoGenerateSpj: true,
    replaceExisting: true,
  });

  assert.equal(committed.nextState.school.namaSekolah, 'UPT SD NEGERI 029 BENTENNA');
  assert.equal(committed.nextState.transactions.length, 1);
  assert.equal(committed.nextState.rapbs.length, 1);
  assert.equal(committed.addedSpjs.length, 1);
  assert.equal(committed.addedSpjs[0].noBuktiBku, 'BPU03');

  const signed = applySignSpjToState(committed.nextState, committed.addedSpjs[0].id, {
    role: 'kepala_sekolah',
    namaPenandatangan: 'Yanto Priyatmo, S.Pd.',
    nip: '198008302005021004',
    jabatan: 'Kepala Sekolah',
    signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    action: 'approve',
  });
  assert.equal(signed.spjPackage?.status, 'terverifikasi');
  assert.ok(signed.spjPackage?.signatures.kepalaSekolah);

  const withLogos = applySaveSchoolToState(signed.nextState, {
    ...signed.nextState.school,
    logoKiri: 'data:image/png;base64,LEFT',
    logoKanan: 'data:image/png;base64,RIGHT',
  });
  assert.equal(withLogos.spjPackages[0].sekolah.logoKiri, 'data:image/png;base64,LEFT');
  assert.equal(withLogos.spjPackages[0].sekolah.logoKanan, 'data:image/png;base64,RIGHT');
});

test('applyUpdateTransactionToState recalculates taxes and syncs linked SPJ Kuitansi/BAST/Nota Pesanan', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { applyUpdateTransactionToState } = await import('./localBosStore');

  const initial = createInitialAppState();
  const targetTx = initial.transactions[0];
  const updated = applyUpdateTransactionToState(initial, targetTx.id, {
    noBukti: 'BPU99',
    tanggal: '2026-04-10',
    uraian: 'Pengadaan Printer LaserJet Sekolah',
    penerima: 'CV Mitra Solusi Digital',
    npwpPenerima: '01.999.888.7-011.000',
    jumlahBruto: 3330000,
    jenisBelanja: 'barang',
  });

  assert.ok(updated.transaction);
  assert.equal(updated.transaction.noBukti, 'BPU99');
  assert.equal(updated.transaction.penerima, 'CV Mitra Solusi Digital');
  assert.equal(updated.transaction.ppn, 330000);
  assert.equal(updated.transaction.pph22, 45000);
  assert.equal(updated.transaction.jumlahNetto, 2955000);

  assert.ok(updated.spjPackage);
  assert.equal(updated.spjPackage.noBuktiBku, 'BPU99');
  assert.equal(updated.spjPackage.nomorKuitansi, 'BPU99/BOS/IV/2026');
  assert.equal(updated.spjPackage.tanggalKuitansi, '2026-04-10');
  assert.equal(updated.spjPackage.uraianKegiatan, 'Pengadaan Printer LaserJet Sekolah');
  assert.equal(updated.spjPackage.penerima, 'CV Mitra Solusi Digital');
  assert.equal(updated.spjPackage.terbilang, 'Tiga Juta Tiga Ratus Tiga Puluh Ribu Rupiah');
});

test('applyUpdateTransactionToState updates Nota Pesanan, BAST, Tanggal Transaksi, and Tanggal Lunas Bayar', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { applyUpdateTransactionToState } = await import('./localBosStore');

  const initial = createInitialAppState();
  const targetTx = initial.transactions[0];
  const updated = applyUpdateTransactionToState(initial, targetTx.id, {
    tanggal: '2026-05-12',
    tanggalLunasBayar: '2026-05-15',
    nomorNotaPesanan: 'NP/777/BOS/V/2026',
    tanggalNotaPesanan: '2026-05-08',
    nomorBast: 'BAST/777/BOS/V/2026',
    tanggalBast: '2026-05-11',
  });

  assert.ok(updated.transaction);
  assert.equal(updated.transaction.tanggal, '2026-05-12');
  assert.equal(updated.transaction.tanggalLunasBayar, '2026-05-15');
  assert.equal(updated.transaction.nomorNotaPesanan, 'NP/777/BOS/V/2026');
  assert.equal(updated.transaction.tanggalNotaPesanan, '2026-05-08');
  assert.equal(updated.transaction.nomorBast, 'BAST/777/BOS/V/2026');
  assert.equal(updated.transaction.tanggalBast, '2026-05-11');

  assert.ok(updated.spjPackage);
  assert.equal(updated.spjPackage.tanggalKuitansi, '2026-05-12');
  assert.equal(updated.spjPackage.tanggalLunasBayar, '2026-05-15');
  assert.equal(updated.spjPackage.nomorNotaPesanan, 'NP/777/BOS/V/2026');
  assert.equal(updated.spjPackage.tanggalNotaPesanan, '2026-05-08');
  assert.equal(updated.spjPackage.nomorBast, 'BAST/777/BOS/V/2026');
  assert.equal(updated.spjPackage.tanggalBast, '2026-05-11');
  assert.equal(updated.spjPackage.batasPengiriman, '2026-05-11');
});

test('applyDeleteTransactionToState and applyClearAllDataToState delete single or all data cleanly', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { applyClearAllDataToState, applyDeleteTransactionToState } = await import('./localBosStore');

  const initial = createInitialAppState();
  const initialTxCount = initial.transactions.length;
  const initialSpjCount = initial.spjPackages.length;
  const initialRapbsCount = initial.rapbs.length;
  const targetTx = initial.transactions[0];

  const afterSingle = applyDeleteTransactionToState(initial, targetTx.id);
  assert.equal(afterSingle.transactions.length, initialTxCount - 1);
  assert.equal(afterSingle.spjPackages.length, initialSpjCount - 1);
  assert.ok(!afterSingle.transactions.some((t) => t.id === targetTx.id));
  assert.ok(!afterSingle.spjPackages.some((s) => s.transactionId === targetTx.id));

  const clearedBkuOnly = applyClearAllDataToState(afterSingle, false);
  assert.equal(clearedBkuOnly.nextState.transactions.length, 0);
  assert.equal(clearedBkuOnly.nextState.spjPackages.length, 0);
  assert.equal(clearedBkuOnly.nextState.rapbs.length, initialRapbsCount);

  const clearedAll = applyClearAllDataToState(afterSingle, true);
  assert.equal(clearedAll.nextState.transactions.length, 0);
  assert.equal(clearedAll.nextState.spjPackages.length, 0);
  assert.equal(clearedAll.nextState.rapbs.length, 0);
});

test('applyUpdateTransactionToState updates rincian items (volume, satuan, hargaSatuan) and reflects them on SPJ Nota Pesanan & BAST', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { applyUpdateTransactionToState } = await import('./localBosStore');

  const initial = createInitialAppState();
  const targetTx = initial.transactions[0];
  const updated = applyUpdateTransactionToState(initial, targetTx.id, {
    items: [
      {
        namaBarang: 'Fotokopi Soal Ujian',
        spesifikasi: 'Kertas HVS 70gr',
        volume: 500,
        satuan: 'Lembar',
        hargaSatuan: 300,
        jumlah: 150000,
      },
      {
        namaBarang: 'Honor Narasumber Workshop',
        spesifikasi: '2 Orang x 2 Hari',
        volume: 4,
        satuan: 'Orang',
        hargaSatuan: 250000,
        jumlah: 1000000,
      },
    ],
  });

  assert.ok(updated.transaction);
  assert.equal(updated.transaction.jumlahBruto, 1150000);
  assert.equal(updated.transaction.items.length, 2);
  assert.equal(updated.transaction.items[0].volume, 500);
  assert.equal(updated.transaction.items[0].satuan, 'Lembar');
  assert.equal(updated.transaction.items[0].hargaSatuan, 300);
  assert.equal(updated.transaction.items[0].jumlah, 150000);
  assert.equal(updated.transaction.items[1].satuan, 'Orang');

  assert.ok(updated.spjPackage);
  assert.equal(updated.spjPackage.jumlahBruto, 1150000);
  assert.equal(updated.spjPackage.items.length, 2);
  assert.equal(updated.spjPackage.items[0].volume, 500);
  assert.equal(updated.spjPackage.items[0].satuan, 'Lembar');
  assert.equal(updated.spjPackage.items[1].hargaSatuan, 250000);
  assert.equal(updated.spjPackage.terbilang, 'Satu Juta Seratus Lima Puluh Ribu Rupiah');
});

test('Faktur Belanja numbering and custom nomorFaktur/tanggalFaktur sync cleanly', async () => {
  const { resolveNomorFaktur } = await import('./bosLogic');
  const { createInitialAppState } = await import('../data/seedData');
  const { applyUpdateTransactionToState } = await import('./localBosStore');

  const initial = createInitialAppState();
  const targetTx = initial.transactions[0];
  const fallbackFaktur = resolveNomorFaktur(initial.spjPackages[0]);
  assert.equal(fallbackFaktur, 'FKT/001/BOS/II/2026');

  const updated = applyUpdateTransactionToState(initial, targetTx.id, {
    nomorFaktur: 'INV/TOKO-029/2026',
    tanggalFaktur: '2026-04-08',
  });

  assert.equal(updated.transaction?.nomorFaktur, 'INV/TOKO-029/2026');
  assert.equal(updated.transaction?.tanggalFaktur, '2026-04-08');
  assert.equal(updated.spjPackage?.nomorFaktur, 'INV/TOKO-029/2026');
  assert.equal(updated.spjPackage?.tanggalFaktur, '2026-04-08');
  assert.equal(resolveNomorFaktur(updated.spjPackage!), 'INV/TOKO-029/2026');
});

test('localDatabase backup JSON export and restore validation round-trips cleanly', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { buildDatabaseBackupJson, parseDatabaseBackupJson } = await import('./localDatabase');

  const initial = createInitialAppState();
  const { json, fileName } = buildDatabaseBackupJson(initial);
  assert.ok(fileName.endsWith('.json'));

  const parsed = parseDatabaseBackupJson(json);
  assert.equal(parsed.state.school.namaSekolah, initial.school.namaSekolah);
  assert.equal(parsed.state.transactions.length, initial.transactions.length);
  assert.equal(parsed.state.spjPackages.length, initial.spjPackages.length);

  assert.throws(() => parseDatabaseBackupJson('{invalid json'), /bukan format JSON yang valid/i);
  assert.throws(() => parseDatabaseBackupJson('{"foo":"bar"}'), /tidak sesuai/i);
});

test('Honorarium & SPPD fakturFormat auto-detection, tax computation, and state sync work accurately', async () => {
  const { resolveFakturFormat, computeTransactionTaxes } = await import('./bosLogic');
  const { createInitialAppState } = await import('../data/seedData');
  const { applyUpdateTransactionToState } = await import('./localBosStore');

  assert.equal(
    resolveFakturFormat({ fakturFormat: undefined, uraian: 'Honorarium Guru Honorer Maret' }),
    'honorarium'
  );
  assert.equal(
    resolveFakturFormat({ fakturFormat: undefined, uraian: 'Biaya Perjalanan Dinas (SPPD) Rakor' }),
    'sppd'
  );
  assert.equal(
    resolveFakturFormat({ fakturFormat: 'faktur_belanja', uraian: 'Honorarium Guru Honorer' }),
    'faktur_belanja'
  );

  const honorTaxes = computeTransactionTaxes(
    1500000,
    'jasa',
    true,
    'honorarium',
    [
      {
        namaBarang: 'Andi Rahmawati, S.Pd.',
        spesifikasi: 'Maret 2026',
        jabatanPeran: 'Guru Honorer',
        volume: 1,
        satuan: 'Bulan',
        hargaSatuan: 1000000,
        jumlah: 1000000,
        pajakPph21: 50000,
      },
      {
        namaBarang: 'Budi Pratama',
        spesifikasi: 'Maret 2026',
        jabatanPeran: 'Tenaga Administrasi',
        volume: 1,
        satuan: 'Bulan',
        hargaSatuan: 500000,
        jumlah: 500000,
        pajakPph21: 25000,
      },
    ]
  );
  assert.equal(honorTaxes.ppn, 0);
  assert.equal(honorTaxes.pph21, 75000);
  assert.equal(honorTaxes.pph22, 0);
  assert.equal(honorTaxes.pph23, 0);
  assert.equal(honorTaxes.netto, 1425000);

  const sppdTaxes = computeTransactionTaxes(900000, 'jasa', false, 'sppd', [
    {
      namaBarang: 'Yanto Priyatmo, S.Pd.',
      spesifikasi: 'Transport + Uang Harian',
      nipGolongan: '198008302005021004 / III.c',
      tujuanTanggal: 'Dinas Pendidikan Kab. Luwu Utara (12-13 Mar 2026)',
      volume: 2,
      satuan: 'Hari',
      hargaSatuan: 450000,
      jumlah: 900000,
    },
  ]);
  assert.equal(sppdTaxes.ppn, 0);
  assert.equal(sppdTaxes.pph21, 0);
  assert.equal(sppdTaxes.pph22, 0);
  assert.equal(sppdTaxes.pph23, 0);
  assert.equal(sppdTaxes.netto, 900000);

  const initial = createInitialAppState();
  const targetTx = initial.transactions[0];
  const updated = applyUpdateTransactionToState(initial, targetTx.id, {
    fakturFormat: 'honorarium',
    jenisBelanja: 'jasa',
    uraian: 'Pembayaran Honorarium Narasumber',
    items: [
      {
        namaBarang: 'Dr. Suryadi, M.Pd.',
        spesifikasi: 'Workshop Kurikulum',
        jabatanPeran: 'Narasumber',
        volume: 2,
        satuan: 'Jam',
        hargaSatuan: 400000,
        jumlah: 800000,
        pajakPph21: 40000,
      },
    ],
  });

  assert.equal(updated.transaction?.fakturFormat, 'honorarium');
  assert.equal(updated.transaction?.pph21, 40000);
  assert.equal(updated.transaction?.jumlahNetto, 760000);
  assert.equal(updated.transaction?.items[0].jabatanPeran, 'Narasumber');
  assert.equal(updated.spjPackage?.fakturFormat, 'honorarium');
  assert.equal(updated.spjPackage?.pph21, 40000);
  assert.equal(updated.spjPackage?.items[0].jabatanPeran, 'Narasumber');
  assert.equal(updated.spjPackage?.items[0].pajakPph21, 40000);
});

test('buildSpjPdf builds Honorarium and SPPD PDF documents cleanly with 2.54 cm margins', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { buildSpjPdf, PDF_MARGIN_MM } = await import('./pdfGenerator');

  assert.equal(PDF_MARGIN_MM, 25.4);
  const initial = createInitialAppState();
  const baseSpj = initial.spjPackages[0];

  const honorRes = await buildSpjPdf(
    {
      ...baseSpj,
      fakturFormat: 'honorarium',
      items: [
        {
          namaBarang: 'Andi Rahmawati, S.Pd.',
          spesifikasi: 'Maret 2026',
          jabatanPeran: 'Guru Honorer',
          volume: 1,
          satuan: 'Bulan',
          hargaSatuan: 1000000,
          jumlah: 1000000,
          pajakPph21: 50000,
        },
      ],
    },
    'faktur',
    { fakturFormat: 'honorarium' }
  );
  assert.ok(honorRes.fileName.startsWith('DAFTAR-HONORARIUM-'));
  assert.ok(honorRes.base64.length > 500);

  const sppdRes = await buildSpjPdf(
    {
      ...baseSpj,
      fakturFormat: 'sppd',
      items: [
        {
          namaBarang: 'Yanto Priyatmo, S.Pd.',
          spesifikasi: 'Transport + Uang Saku',
          nipGolongan: '198008302005021004 / III.c',
          tujuanTanggal: 'Masamba (15 Mar 2026)',
          volume: 1,
          satuan: 'Hari',
          hargaSatuan: 350000,
          jumlah: 350000,
        },
      ],
    },
    'faktur',
    { fakturFormat: 'sppd' }
  );
  assert.ok(sppdRes.fileName.startsWith('DAFTAR-SPPD-'));
  assert.ok(sppdRes.base64.length > 500);
});

test('deduplicateRapbsOptions collapses duplicate kodeKegiatan and kodeRekening into a single option', () => {
  const sample: RapbsItem[] = [
    {
      id: 'r1',
      kodeKegiatan: '06.05.08',
      namaKegiatan: 'administrasi sekolah (termasuk ATK, Tinta Printer, Kabel Ekstension)',
      kodeRekening: '5.1.02.01.01.0024',
      uraian: 'Kertas HVS',
      volume: 5,
      satuan: 'Rim',
      hargaSatuan: 60000,
      jumlahPagu: 300000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Tahap 1',
    },
    {
      id: 'r2',
      kodeKegiatan: '06.05.08',
      namaKegiatan: 'administrasi sekolah (termasuk ATK, Tinta Printer, Kabel Ekstension)',
      kodeRekening: '5.1.02.01.01.0024',
      uraian: 'Tinta Printer',
      volume: 4,
      satuan: 'Botol',
      hargaSatuan: 100000,
      jumlahPagu: 400000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Tahap 1',
    },
    {
      id: 'r3',
      kodeKegiatan: ' 06.07.09 ',
      namaKegiatan: 'Pembayaran langganan koran dan majalah',
      kodeRekening: ' 5.1.02.02.01.0062 ',
      uraian: 'Langganan Koran',
      volume: 6,
      satuan: 'Bulan',
      hargaSatuan: 100000,
      jumlahPagu: 600000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Tahap 1',
    },
    {
      id: 'r4',
      kodeKegiatan: '06.07.09',
      namaKegiatan: 'Pembayaran langganan koran dan majalah',
      kodeRekening: '5.1.02.02.01.0062',
      uraian: 'Langganan Majalah',
      volume: 6,
      satuan: 'Bulan',
      hargaSatuan: 50000,
      jumlahPagu: 300000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Tahap 1',
    },
  ];

  const unique = deduplicateRapbsOptions(sample);
  assert.equal(unique.length, 2);
  assert.equal(unique[0].kodeKegiatan, '06.05.08');
  assert.equal(unique[0].kodeRekening, '5.1.02.01.01.0024');
  assert.equal(unique[1].kodeKegiatan, '06.07.09');
  assert.equal(unique[1].kodeRekening, '5.1.02.02.01.0062');
});

test('sortBkuTransactions and state mutations automatically order tanggal and noBukti from BKU01 onward after import and save', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const {
    applyCreateTransactionToState,
    applyImportCommitToState,
    applyUpdateTransactionToState,
  } = await import('./localBosStore');
  const { sortBkuTransactions } = await import('./bosLogic');

  const baseTx = createInitialAppState().transactions[0];
  const unordered = [
    { ...baseTx, id: 'u10', tanggal: '2026-01-25', noBukti: 'BKU10' },
    { ...baseTx, id: 'u02b', tanggal: '2026-01-10', noBukti: 'BKU12' },
    { ...baseTx, id: 'u02', tanggal: '2026-01-10', noBukti: 'BKU02' },
    { ...baseTx, id: 'u01', tanggal: '2026-01-10', noBukti: 'BKU01' },
    { ...baseTx, id: 'u11', tanggal: '2026-02-05', noBukti: 'BKU11' },
    { ...baseTx, id: 'u03', tanggal: '2026-01-15', noBukti: 'BKU03' },
  ];

  const sorted = sortBkuTransactions(unordered);
  assert.deepEqual(
    sorted.map((t) => t.noBukti),
    ['BKU01', 'BKU02', 'BKU12', 'BKU03', 'BKU10', 'BKU11']
  );

  // Auto-sort after import commit
  const initial = createInitialAppState();
  const imported = applyImportCommitToState(initial, {
    transactions: [
      { ...baseTx, id: 'imp-3', tanggal: '2026-02-03', noBukti: 'BKU03' },
      { ...baseTx, id: 'imp-1', tanggal: '2026-01-05', noBukti: 'BKU01' },
      { ...baseTx, id: 'imp-10', tanggal: '2026-02-03', noBukti: 'BKU10' },
      { ...baseTx, id: 'imp-2', tanggal: '2026-01-05', noBukti: 'BKU02' },
    ],
    rapbsItems: [],
    autoGenerateSpj: true,
    replaceExisting: true,
  });

  assert.deepEqual(
    imported.nextState.transactions.map((t) => t.noBukti),
    ['BKU01', 'BKU02', 'BKU03', 'BKU10']
  );
  assert.deepEqual(
    imported.nextState.spjPackages.map((s) => s.noBuktiBku),
    ['BKU01', 'BKU02', 'BKU03', 'BKU10']
  );

  // Auto-sort after creating a new transaction
  const created = applyCreateTransactionToState(imported.nextState, {
    tanggal: '2026-01-20',
    noBukti: 'BKU02B',
    kodeKegiatan: '03.03.01',
    kodeRekening: '5.1.02.01.0001',
    uraian: 'Belanja Tambahan Januari',
    penerima: 'Toko Baru',
    alamatPenerima: 'Baebunta',
    npwpPenerima: '-',
    jumlahBruto: 250000,
    jenisBelanja: 'barang',
    autoCreateSpj: true,
  });

  assert.deepEqual(
    created.nextState.transactions.map((t) => t.noBukti),
    ['BKU01', 'BKU02', 'BKU02B', 'BKU03', 'BKU10']
  );
  assert.deepEqual(
    created.nextState.spjPackages.map((s) => s.noBuktiBku),
    ['BKU01', 'BKU02', 'BKU02B', 'BKU03', 'BKU10']
  );

  // Auto-sort after editing & saving tanggal/noBukti
  const edited = applyUpdateTransactionToState(created.nextState, 'imp-10', {
    tanggal: '2026-01-02',
    noBukti: 'BKU00',
  });
  assert.deepEqual(
    edited.nextState.transactions.map((t) => t.noBukti),
    ['BKU00', 'BKU01', 'BKU02', 'BKU02B', 'BKU03']
  );
  assert.deepEqual(
    edited.nextState.spjPackages.map((s) => s.noBuktiBku),
    ['BKU00', 'BKU01', 'BKU02', 'BKU02B', 'BKU03']
  );
});

test('VendorPartner CRUD and sync-from-BKU deduplicate and persist across imports', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const {
    applyCreateVendorToState,
    applyDeleteVendorToState,
    applyImportCommitToState,
    applySyncVendorsFromBkuToState,
    applyUpdateVendorToState,
  } = await import('./localBosStore');

  const initial = createInitialAppState();
  const baseCount = initial.vendors?.length || 0;
  assert.ok(baseCount >= 1);

  const created = applyCreateVendorToState(initial, {
    namaUsaha: 'CV Pustaka Edukasi Mandiri',
    namaPenerima: 'Hendra Wijaya',
    alamat: 'Jl. Pendidikan No. 45, Baebunta',
    npwp: '',
  });
  assert.equal(created.vendor.npwp, '-');
  assert.equal(created.nextState.vendors?.length, baseCount + 1);

  const updated = applyUpdateVendorToState(created.nextState, created.vendor.id, {
    npwp: '09.123.456.7-801.000',
    alamat: 'Jl. Pendidikan No. 99, Luwu Utara',
  });
  assert.equal(updated.vendor?.npwp, '09.123.456.7-801.000');
  assert.equal(updated.vendor?.alamat, 'Jl. Pendidikan No. 99, Luwu Utara');

  // Ensure importing BKU/RAPBS preserves vendors
  const afterImport = applyImportCommitToState(updated.nextState, {
    transactions: [
      {
        ...initial.transactions[0],
        id: 'tx-sync-1',
        noBukti: 'BKU90',
        penerima: 'CV Pustaka Edukasi Mandiri',
        alamatPenerima: 'Jl. Lain',
        npwpPenerima: '-',
      },
      {
        ...initial.transactions[0],
        id: 'tx-sync-2',
        noBukti: 'BKU91',
        penerima: 'Toko Sinar Baru',
        alamatPenerima: 'Jl. Poros Trans Sulawesi',
        npwpPenerima: '12.345.678.9-801.000',
      },
    ],
    rapbsItems: [],
    autoGenerateSpj: false,
    replaceExisting: false,
  });
  assert.equal(afterImport.nextState.vendors?.length, baseCount + 1);

  const synced = applySyncVendorsFromBkuToState(afterImport.nextState);
  assert.equal(synced.addedCount, 1);
  const sinarBaru = synced.nextState.vendors?.find((v) => v.namaUsaha === 'Toko Sinar Baru');
  assert.ok(sinarBaru);
  assert.equal(sinarBaru.alamat, 'Jl. Poros Trans Sulawesi');

  const deleted = applyDeleteVendorToState(synced.nextState, created.vendor.id);
  assert.ok(!deleted.vendors?.some((v) => v.id === created.vendor.id));
});

test('Manual PPh and PPD tax inputs auto-sum accurately, persist across edits, and render in PDF', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { computeTransactionTaxes, sumTransactionTaxes } = await import('./bosLogic');
  const { applyCreateTransactionToState, applyUpdateTransactionToState } = await import(
    './localBosStore'
  );
  const { buildSpjPdf } = await import('./pdfGenerator');

  const manualCalc = computeTransactionTaxes(1000000, 'jasa', true, 'faktur_belanja', [], {
    pajakManual: true,
    pph23: 20000,
    ppd: 100000,
    ppn: 0,
  });
  assert.equal(manualCalc.pph23, 20000);
  assert.equal(manualCalc.ppd, 100000);
  assert.equal(manualCalc.totalPajak, 120000);
  assert.equal(manualCalc.netto, 880000);

  const initial = createInitialAppState();
  const created = applyCreateTransactionToState(initial, {
    tanggal: '2026-04-12',
    noBukti: 'BKU77',
    kodeKegiatan: '03.03.01',
    kodeRekening: '5.1.02.01.0055',
    uraian: 'Belanja Konsumsi Rapat Komite',
    penerima: 'Warung Makan Sederhana',
    alamatPenerima: 'Jl. Poros Baebunta',
    npwpPenerima: '01.555.444.3-801.000',
    jumlahBruto: 1500000,
    jenisBelanja: 'barang',
    fakturFormat: 'faktur_belanja',
    autoCreateSpj: true,
    pajakManual: true,
    pph22: 22500,
    ppd: 150000,
    ppn: 0,
  });

  const createdTx = created.nextState.transactions.find((t) => t.noBukti === 'BKU77');
  assert.ok(createdTx);
  assert.equal(createdTx.pajakManual, true);
  assert.equal(createdTx.pph22, 22500);
  assert.equal(createdTx.ppd, 150000);
  assert.equal(sumTransactionTaxes(createdTx), 172500);
  assert.equal(createdTx.jumlahNetto, 1327500);

  assert.ok(created.spjPackage);
  assert.equal(created.spjPackage.ppd, 150000);
  assert.equal(created.spjPackage.pph22, 22500);
  assert.equal(created.spjPackage.jumlahNetto, 1327500);

  // Editing non-tax fields preserves manual PPh & PPD
  const editedMeta = applyUpdateTransactionToState(created.nextState, createdTx.id, {
    uraian: 'Belanja Konsumsi Rapat Komite Sekolah',
  });
  assert.equal(editedMeta.transaction?.pajakManual, true);
  assert.equal(editedMeta.transaction?.pph22, 22500);
  assert.equal(editedMeta.transaction?.ppd, 150000);
  assert.equal(editedMeta.transaction?.jumlahNetto, 1327500);

  // Build Faktur Belanja PDF with PPD
  const pdf = await buildSpjPdf(editedMeta.spjPackage!, 'faktur');
  assert.ok(pdf.base64.length > 500);

  // Switching back to automatic BOS tax recalculates and resets PPD to 0
  const switchedAuto = applyUpdateTransactionToState(editedMeta.nextState, createdTx.id, {
    pajakManual: false,
    ppd: 0,
    jumlahBruto: 3330000,
    jenisBelanja: 'barang',
  });
  assert.equal(switchedAuto.transaction?.pajakManual, false);
  assert.equal(switchedAuto.transaction?.ppd, 0);
  assert.equal(switchedAuto.transaction?.ppn, 330000);
  assert.equal(switchedAuto.transaction?.pph22, 45000);
  assert.equal(switchedAuto.transaction?.jumlahNetto, 2955000);
});

test('Nota Pesanan PDF and combined Kuitansi + Faktur PDF build cleanly on a single F4 sheet', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { buildSpjPdf, PDF_PAGE_SIZE_F4 } = await import('./pdfGenerator');

  assert.deepEqual(PDF_PAGE_SIZE_F4, [215, 330]);
  const initial = createInitialAppState();
  const baseSpj = initial.spjPackages[0];
  const safeCode = baseSpj.noBuktiBku.replace(/[^a-zA-Z0-9_-]/g, '-');

  const notaRes = await buildSpjPdf(baseSpj, 'nota_pesanan');
  assert.equal(notaRes.fileName, `NOTA_PESANAN-${safeCode}.pdf`);
  assert.equal(Math.round(notaRes.doc.internal.pageSize.getWidth()), 215);
  assert.equal(Math.round(notaRes.doc.internal.pageSize.getHeight()), 330);
  assert.ok(notaRes.base64.length > 500);

  const combinedRes = await buildSpjPdf(baseSpj, 'kuitansi_faktur', {
    fakturFormat: 'faktur_belanja',
  });
  assert.equal(combinedRes.fileName, `KUITANSI-FAKTUR-${safeCode}.pdf`);
  assert.equal(combinedRes.doc.getNumberOfPages(), 1);
  assert.equal(Math.round(combinedRes.doc.internal.pageSize.getWidth()), 215);
  assert.equal(Math.round(combinedRes.doc.internal.pageSize.getHeight()), 330);
  assert.ok(combinedRes.base64.length > 500);

  const combinedHonor = await buildSpjPdf(baseSpj, 'kuitansi_faktur', {
    fakturFormat: 'honorarium',
  });
  assert.equal(combinedHonor.fileName, `KUITANSI-DAFTAR-HONORARIUM-${safeCode}.pdf`);
  assert.equal(combinedHonor.doc.getNumberOfPages(), 1);

  const combinedSppd = await buildSpjPdf(baseSpj, 'kuitansi_faktur', {
    fakturFormat: 'sppd',
  });
  assert.equal(combinedSppd.fileName, `KUITANSI-DAFTAR-SPPD-${safeCode}.pdf`);
  assert.equal(combinedSppd.doc.getNumberOfPages(), 1);

  const manyItemsSpj = {
    ...baseSpj,
    items: Array.from({ length: 8 }, (_, idx) => ({
      ...baseSpj.items[0],
      id: `item-${idx + 1}`,
      namaBarang: `Barang Belanja Operasional Sekolah Item ke-${idx + 1} dengan spesifikasi lengkap`,
      spesifikasi: `Spesifikasi teknis standar paket ${idx + 1}`,
    })),
  };
  const overflowCombined = await buildSpjPdf(manyItemsSpj, 'kuitansi_faktur', {
    fakturFormat: 'faktur_belanja',
  });
  assert.ok(
    overflowCombined.doc.getNumberOfPages() >= 2,
    'Combined Kuitansi + Faktur should spill cleanly to page 2+ when items exceed single sheet'
  );
});

test('Jasa / Upah fakturFormat auto-detection, tax computation, edit state sync, and PDFs work accurately', async () => {
  const { resolveFakturFormat, computeTransactionTaxes } = await import('./bosLogic');
  const { createInitialAppState } = await import('../data/seedData');
  const { applyUpdateTransactionToState } = await import('./localBosStore');
  const { buildSpjPdf } = await import('./pdfGenerator');

  assert.equal(
    resolveFakturFormat({ fakturFormat: undefined, uraian: 'Upah Kerja Tukang Pengecatan Ruang Kelas' }),
    'jasa_upah'
  );
  assert.equal(
    resolveFakturFormat({ fakturFormat: undefined, uraian: 'Jasa Perbaikan Atap Sekolah' }),
    'jasa_upah'
  );
  assert.equal(
    resolveFakturFormat({ fakturFormat: undefined, uraian: 'Upah Mengajar Ekstrakurikuler' }),
    'honorarium'
  );
  assert.equal(
    resolveFakturFormat({ fakturFormat: 'jasa_upah', uraian: 'Pembelian Barang Lain' }),
    'jasa_upah'
  );

  const jasaTaxes = computeTransactionTaxes(
    1200000,
    'jasa',
    false,
    'jasa_upah',
    [
      {
        namaBarang: 'Muh. Yusuf',
        jabatanPeran: 'Kepala Tukang',
        spesifikasi: 'Pengecatan Ruang Kelas',
        volume: 4,
        satuan: 'Hari',
        hargaSatuan: 175000,
        jumlah: 700000,
        pajakPph21: 14000,
      },
      {
        namaBarang: 'Rahmat',
        jabatanPeran: 'Pekerja Harian',
        spesifikasi: 'Pengecatan Ruang Kelas',
        volume: 4,
        satuan: 'Hari',
        hargaSatuan: 125000,
        jumlah: 500000,
        pajakPph21: 0,
      },
    ]
  );
  assert.equal(jasaTaxes.ppn, 0);
  assert.equal(jasaTaxes.pph21, 14000);
  assert.equal(jasaTaxes.pph22, 0);
  assert.equal(jasaTaxes.pph23, 0);
  assert.equal(jasaTaxes.netto, 1186000);

  const initial = createInitialAppState();
  const targetTx = initial.transactions[0];
  const updated = applyUpdateTransactionToState(initial, targetTx.id, {
    fakturFormat: 'jasa_upah',
    jenisBelanja: 'jasa',
    uraian: 'Upah Tukang Perbaikan Plafon Kelas',
    penerima: 'Muh. Yusuf (Koord. Tukang)',
    items: [
      {
        namaBarang: 'Muh. Yusuf',
        jabatanPeran: 'Tukang Kayu',
        spesifikasi: 'Perbaikan Plafon',
        volume: 3,
        satuan: 'Hari',
        hargaSatuan: 150000,
        jumlah: 450000,
        pajakPph21: 0,
      },
      {
        namaBarang: 'Ardiansyah',
        jabatanPeran: 'Pembantu Tukang',
        spesifikasi: 'Perbaikan Plafon',
        volume: 3,
        satuan: 'Hari',
        hargaSatuan: 100000,
        jumlah: 300000,
        pajakPph21: 0,
      },
    ],
  });

  assert.equal(updated.transaction?.fakturFormat, 'jasa_upah');
  assert.equal(updated.transaction?.jumlahBruto, 750000);
  assert.equal(updated.transaction?.jumlahNetto, 750000);
  assert.equal(updated.spjPackage?.fakturFormat, 'jasa_upah');
  assert.equal(updated.spjPackage?.items[0].jabatanPeran, 'Tukang Kayu');

  const safeCode = updated.spjPackage!.noBuktiBku.replace(/[^a-zA-Z0-9_-]/g, '-');
  const standaloneRes = await buildSpjPdf(updated.spjPackage!, 'faktur', {
    fakturFormat: 'jasa_upah',
  });
  assert.equal(standaloneRes.fileName, `DAFTAR-JASA-UPAH-${safeCode}.pdf`);
  assert.ok(standaloneRes.base64.length > 500);

  const combinedRes = await buildSpjPdf(updated.spjPackage!, 'kuitansi_faktur', {
    fakturFormat: 'jasa_upah',
  });
  assert.equal(combinedRes.fileName, `KUITANSI-DAFTAR-JASA-UPAH-${safeCode}.pdf`);
  assert.equal(combinedRes.doc.getNumberOfPages(), 1);
  assert.ok(combinedRes.base64.length > 500);
});

test('Kop Surat PDF renders long school names and addresses cleanly without vertical text overlap', async () => {
  const { getDocumentProxy } = await import('unpdf');
  const { createInitialAppState } = await import('../data/seedData');
  const { buildSpjPdf } = await import('./pdfGenerator');

  const initial = createInitialAppState();
  const baseSpj = initial.spjPackages[0];
  const longKopSpj = {
    ...baseSpj,
    sekolah: {
      ...baseSpj.sekolah,
      kopDinas: 'Pemerintah Kabupaten Luwu Utara · Dinas Pendidikan dan Kebudayaan',
      namaSekolah: 'UPT SD NEGERI 029 BENTENNA',
      alamat: 'JL. Trans Sulawesi Km. 444, Dusun Baebunta, Desa Baebunta, Kec. Baebunta',
      kecamatan: 'Baebunta',
      kabupaten: 'Kab. Luwu Utara',
      provinsi: 'Prov. Sulawesi Selatan',
      kodePos: '92965',
    },
  };

  async function assertKopLinesDoNotOverlap(pdfBytes: ArrayBuffer) {
    const pdf = await getDocumentProxy(new Uint8Array(pdfBytes));
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    const kopItems = (content.items as Array<{ str?: string; transform: number[] }>)
      .map((item) => ({
        str: (item.str || '').trim(),
        y: item.transform[5],
      }))
      .filter((item) => item.str.length > 0)
      .slice(0, 7);

    // Ensure address lines & Kode Pos are distinct Y rows (no collision within 5pt)
    const baebuntaRow = kopItems.find((i) => /Baebunta$/i.test(i.str) && !/Alamat/i.test(i.str));
    const provRow = kopItems.find((i) => /Kode Pos/i.test(i.str));
    assert.ok(provRow, 'Kode Pos line should be present in Kop Surat');
    if (baebuntaRow) {
      assert.ok(
        Math.abs(baebuntaRow.y - provRow.y) >= 6,
        `Wrapped address line y=${baebuntaRow.y} overlaps Provinsi/Kode Pos line y=${provRow.y}`
      );
    }
  }

  const kuitansiRes = await buildSpjPdf(longKopSpj, 'kuitansi');
  await assertKopLinesDoNotOverlap(kuitansiRes.doc.output('arraybuffer'));

  const combinedRes = await buildSpjPdf(longKopSpj, 'kuitansi_faktur', {
    fakturFormat: 'faktur_belanja',
  });
  assert.equal(combinedRes.doc.getNumberOfPages(), 1);
  await assertKopLinesDoNotOverlap(combinedRes.doc.output('arraybuffer'));
});

test('Honorarium, SPPD, and Jasa/Upah PDFs render two-line left-aligned signature titles above centered names', async () => {
  const { getDocumentProxy } = await import('unpdf');
  const { createInitialAppState } = await import('../data/seedData');
  const { buildSpjPdf } = await import('./pdfGenerator');

  const initial = createInitialAppState();
  const baseSpj = initial.spjPackages[0];

  for (const fmt of ['honorarium', 'sppd', 'jasa_upah'] as const) {
    const res = await buildSpjPdf({ ...baseSpj, fakturFormat: fmt }, 'faktur', {
      fakturFormat: fmt,
    });
    const pdf = await getDocumentProxy(new Uint8Array(res.doc.output('arraybuffer')));
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    const items = (content.items as Array<{ str?: string; transform: number[] }>).map((it) => ({
      str: (it.str || '').trim(),
      x: Math.round(it.transform[4]),
      y: Math.round(it.transform[5]),
    }));

    const leftLine1 = items.find((i) => i.str === 'Mengetahui / Setuju Bayar,');
    const leftLine2 = items.find((i) => i.str === 'Kepala Sekolah');
    const rightLine1 = items.find((i) => /^Lunas Bayar \d{2}\/\d{2}\/\d{4},$/.test(i.str));
    const rightLine2 = items.find((i) => i.str === 'Bendahara BOSP');

    assert.ok(leftLine1 && leftLine2, `Expected 2-line left signature title on ${fmt}`);
    assert.ok(rightLine1 && rightLine2, `Expected 2-line right signature title on ${fmt}`);
    assert.equal(leftLine1.x, leftLine2.x, `Left title lines should share X on ${fmt}`);
    assert.equal(rightLine1.x, rightLine2.x, `Right title lines should share X on ${fmt}`);
    assert.ok(leftLine1.y > leftLine2.y, `Left line 1 should be above line 2 on ${fmt}`);
    assert.ok(rightLine1.y > rightLine2.y, `Right line 1 should be above line 2 on ${fmt}`);
  }
});

test('BAST PDF formats date opening cleanly, aligns colons vertically, and separates closing sentence from table', async () => {
  const { getDocumentProxy } = await import('unpdf');
  const { bulanIndonesia } = await import('./bosLogic');
  const { createInitialAppState } = await import('../data/seedData');
  const { buildSpjPdf } = await import('./pdfGenerator');

  assert.equal(bulanIndonesia('2026-01-14'), 'Januari');

  const initial = createInitialAppState();
  const bastSpj = {
    ...initial.spjPackages[0],
    tanggalBast: '2026-01-14',
  };

  const res = await buildSpjPdf(bastSpj, 'bast');
  const pdf = await getDocumentProxy(new Uint8Array(res.doc.output('arraybuffer')));
  const page = await pdf.getPage(1);
  const content = await page.getTextContent();
  const items = (content.items as Array<{ str?: string; transform: number[] }>).map((it) => ({
    str: (it.str || '').trim(),
    x: Math.round(it.transform[4]),
    y: Math.round(it.transform[5]),
  }));

  const fullJoined = items.map((i) => i.str).join(' ');
  assert.ok(
    fullJoined.includes('Pada hari ini Rabu, tanggal 14, bulan Januari tahun 2026, kami yang bertanda tangan di bawah ini:'),
    'BAST PDF should render updated opening sentence format'
  );

  // Check aligned colons (':' items on the 5 aligned party rows)
  const colonItems = items.filter((i) => i.str === ':');
  assert.ok(colonItems.length >= 5, 'Expected at least 5 aligned colon items for BAST party details');
  const firstColonX = colonItems[0].x;
  for (const c of colonItems.slice(0, 5)) {
    assert.equal(c.x, firstColonX, 'All 5 colons in Pihak Pertama & Kedua should share exact X coordinate');
  }

  // Check generous gap below table total row before Demikian closing sentence
  const totalRow = items.find((i) => i.str === 'TOTAL NILAI TRANSAKSI');
  const closingRow = items.find((i) => i.str.startsWith('Demikian Berita Acara Serah Terima'));
  assert.ok(totalRow && closingRow, 'Expected both TOTAL NILAI TRANSAKSI and closing sentence');
  assert.ok(
    totalRow.y - closingRow.y >= 30,
    `Expected comfortable spacing below table (got ${totalRow.y - closingRow.y}pt)`
  );

  // Check BAST table column headers show (Rp) and cell/total amounts omit Rp prefix
  const { formatNominalId } = await import('./bosLogic');
  const normalizedJoined = fullJoined.replace(/\s+/g, ' ');
  assert.ok(normalizedJoined.includes('Harga Satuan (Rp)'), 'BAST PDF should show Harga Satuan (Rp)');
  assert.ok(normalizedJoined.includes('Jumlah (Rp)'), 'BAST PDF should show Jumlah (Rp)');
  const expectedBruto = formatNominalId(bastSpj.jumlahBruto);
  assert.ok(items.some((i) => i.str === expectedBruto), `BAST PDF should show ${expectedBruto} without Rp`);
  assert.ok(
    !items.some((i) => new RegExp(`^Rp\\s*${expectedBruto.replace(/\./g, '\\.')}$`).test(i.str)),
    'BAST PDF table/total should not show Rp prefix'
  );
});

test('offlineLicense signs, encrypts, unlocks, and enforces NPSN lock & expiry cleanly offline', async () => {
  const {
    generateOfflineActivationCode,
    generateTestLicenseKeyPair,
    parseActivationCode,
    unlockIssuerSigningKey,
    verifyOfflineActivationCode,
  } = await import('./offlineLicense');

  const testPassphrase = 'unit-test-ephemeral-passphrase';
  const { publicJwk, encryptedIssuerKey } = await generateTestLicenseKeyPair(testPassphrase);
  assert.ok(encryptedIssuerKey);

  // Wrong passphrase must fail
  await assert.rejects(
    () => unlockIssuerSigningKey('wrong-passphrase', encryptedIssuerKey),
    /Kata sandi Master Admin salah/
  );

  // Correct passphrase unlocks private signing key
  const unlockedKey = await unlockIssuerSigningKey(testPassphrase, encryptedIssuerKey);

  // 1. Permanent code locked to NPSN 40307113
  const permCode = await generateOfflineActivationCode({
    npsn: '40307113',
    expiresAt: null,
    privateKey: unlockedKey,
  });
  const parsedPerm = parseActivationCode(permCode.toLowerCase());
  assert.ok(parsedPerm);
  assert.equal(parsedPerm.npsn, '40307113');
  assert.equal(parsedPerm.expiresAt, null);

  const okMatch = await verifyOfflineActivationCode(permCode, '40307113', { publicJwk });
  assert.equal(okMatch.valid, true);
  if (okMatch.valid) {
    assert.equal(okMatch.npsn, '40307113');
    assert.equal(okMatch.expiresAt, null);
  }

  // Reject another school's NPSN
  const wrongNpsn = await verifyOfflineActivationCode(permCode, '40309999', { publicJwk });
  assert.equal(wrongNpsn.valid, false);
  if (!wrongNpsn.valid) {
    assert.match(wrongNpsn.reason, /40307113/);
  }

  // Reject tampered code (altered NPSN or altered signature)
  const alteredNpsnCode = permCode.replace('40307113', '40307114');
  const tamperedRes = await verifyOfflineActivationCode(alteredNpsnCode, '40307114', { publicJwk });
  assert.equal(tamperedRes.valid, false);

  // 2. Expiry date enforcement
  const datedCode = await generateOfflineActivationCode({
    npsn: '40307113',
    expiresAt: '2026-12-31',
    privateKey: unlockedKey,
  });
  const validBeforeExpiry = await verifyOfflineActivationCode(datedCode, '40307113', {
    publicJwk,
    nowIsoDate: '2026-12-31',
  });
  assert.equal(validBeforeExpiry.valid, true);

  const expiredRes = await verifyOfflineActivationCode(datedCode, '40307113', {
    publicJwk,
    nowIsoDate: '2027-01-01',
  });
  assert.equal(expiredRes.valid, false);
  if (!expiredRes.valid) {
    assert.match(expiredRes.reason, /2026-12-31/);
  }
});

test('Honorarium, SPPD & Jasa/Upah PDFs apply 1.75 cm right/bottom margins and 8pt font for kode rekening & tanggal lunas/bayar', async () => {
  const { getDocumentProxy } = await import('unpdf');
  const { createInitialAppState } = await import('../data/seedData');
  const { formatNominalId } = await import('./bosLogic');
  const { buildSpjPdf, PDF_MARGIN_MM, PDF_MARGIN_RIGHT_MM, PDF_MARGIN_BOTTOM_MM } = await import(
    './pdfGenerator'
  );

  assert.equal(PDF_MARGIN_MM, 25.4);
  assert.equal(PDF_MARGIN_RIGHT_MM, 17.5);
  assert.equal(PDF_MARGIN_BOTTOM_MM, 17.5);
  assert.equal(formatNominalId(1350000), '1.350.000');
  assert.equal(formatNominalId(0), '0');

  const initial = createInitialAppState();
  const baseSpj = initial.spjPackages[0];

  async function extractLastPageText(pdfBytes: ArrayBuffer) {
    const pdf = await getDocumentProxy(new Uint8Array(pdfBytes));
    const page = await pdf.getPage(pdf.numPages);
    const content = await page.getTextContent();
    return (content.items as Array<{ str?: string; transform: number[] }>)
      .map((it) => ({
        str: (it.str || '').trim(),
        xMm: (it.transform[4] * 25.4) / 72,
        fontPt: Math.abs(it.transform[0] || it.transform[3] || 0),
      }))
      .filter((it) => it.str.length > 0);
  }

  // 1. Standalone & Combined Honorarium
  const honorSpj = {
    ...baseSpj,
    fakturFormat: 'honorarium' as const,
    jumlahBruto: 2700000,
    ppn: 0,
    pph21: 0,
    pph22: 0,
    pph23: 0,
    jumlahNetto: 2700000,
    items: [
      {
        namaBarang: 'Marwia Aulia Zulkifli',
        jabatanPeran: 'Operator Sekolah',
        spesifikasi: '-',
        volume: 2,
        satuan: 'Bln',
        hargaSatuan: 1350000,
        jumlah: 2700000,
        pajakPph21: 0,
      },
    ],
  };

  for (const docType of ['faktur', 'kuitansi_faktur'] as const) {
    const res = await buildSpjPdf(honorSpj, docType, { fakturFormat: 'honorarium' });
    const items = await extractLastPageText(res.doc.output('arraybuffer'));
    const joined = items.map((i) => i.str).join(' ').replace(/\s+/g, ' ');

    assert.ok(joined.includes('Besaran (Rp)'), `Missing Besaran (Rp) on ${docType}`);
    assert.ok(joined.includes('Bruto (Rp)'), `Missing Bruto (Rp) on ${docType}`);
    assert.ok(joined.includes('PPh 21 (Rp)'), `Missing PPh 21 (Rp) on ${docType}`);
    assert.ok(joined.includes('Netto (Rp)'), `Missing Netto (Rp) on ${docType}`);

    // Table row/footer values omit Rp prefix, while summary line below keeps Rp
    assert.ok(items.some((i) => i.str === '1.350.000'));
    assert.ok(items.some((i) => i.str === '2.700.000'));
    assert.ok(!items.some((i) => /^Rp\s*1\.350\.000$/.test(i.str)));
    assert.ok(!items.some((i) => /^Rp\s*2\.700\.000$/.test(i.str)));
    assert.match(joined, /Netto\)?:\s*Rp\s+2\.700\.000/);

    // Verify 1.75 cm right margin (page width 215mm - 17.5mm = 197.5mm)
    const maxXMm = Math.max(...items.map((i) => i.xMm));
    assert.ok(maxXMm <= 198.0, `Text should stay within 1.75cm right margin (got ${maxXMm.toFixed(1)}mm)`);
    assert.ok(maxXMm > 180, `Right-side content should reach near 197.5mm right boundary (got ${maxXMm.toFixed(1)}mm)`);

    // Verify 8pt font on Kode Keg./Rek., Tanggal Bayar, and Lunas Bayar date
    const kodeItems = items.filter((i) => i.str.includes(honorSpj.kodeRekening));
    const honKodeItem = kodeItems[kodeItems.length - 1];
    assert.ok(honKodeItem && Math.abs(honKodeItem.fontPt - 8) < 0.5, `Expected 8pt for kodeRekening on honorarium ${docType} (got ${honKodeItem?.fontPt})`);
    const tglItem = items.find((i) => i.str === 'Tanggal Bayar' || i.str.includes('Tgl Bayar:') || (i.str.includes('Bayar:') && !i.str.includes('Setuju')));
    assert.ok(tglItem && Math.abs(tglItem.fontPt - 8) < 0.5, `Expected 8pt for tanggal bayar on honorarium ${docType}`);
    const lunasItem = items.find((i) => /^Lunas Bayar \d{2}\/\d{2}\/\d{4},$/.test(i.str));
    assert.ok(lunasItem && Math.abs(lunasItem.fontPt - 8) < 0.5, `Expected 8pt for Lunas Bayar date on honorarium ${docType}`);
  }

  // 2. Standalone & Combined Jasa / Upah
  const jasaSpj = {
    ...baseSpj,
    fakturFormat: 'jasa_upah' as const,
    jumlahBruto: 450000,
    ppn: 0,
    pph21: 0,
    pph22: 0,
    pph23: 0,
    jumlahNetto: 450000,
    items: [
      {
        namaBarang: 'Muh. Yusuf',
        jabatanPeran: 'Tukang Kayu',
        spesifikasi: 'Perbaikan Plafon',
        volume: 3,
        satuan: 'Hari',
        hargaSatuan: 150000,
        jumlah: 450000,
        pajakPph21: 0,
      },
    ],
  };

  for (const docType of ['faktur', 'kuitansi_faktur'] as const) {
    const res = await buildSpjPdf(jasaSpj, docType, { fakturFormat: 'jasa_upah' });
    const items = await extractLastPageText(res.doc.output('arraybuffer'));
    const joined = items.map((i) => i.str).join(' ').replace(/\s+/g, ' ');

    assert.ok(joined.includes('Upah / Tarif (Rp)'), `Missing Upah / Tarif (Rp) on ${docType}`);
    assert.ok(joined.includes('Bruto (Rp)'), `Missing Bruto (Rp) on ${docType}`);
    assert.ok(joined.includes('Pot. PPh (Rp)'), `Missing Pot. PPh (Rp) on ${docType}`);
    assert.ok(joined.includes('Netto (Rp)'), `Missing Netto (Rp) on ${docType}`);

    assert.ok(items.some((i) => i.str === '150.000'));
    assert.ok(items.some((i) => i.str === '450.000'));
    assert.ok(!items.some((i) => /^Rp\s*150\.000$/.test(i.str)));
    assert.ok(!items.some((i) => /^Rp\s*450\.000$/.test(i.str)));
    assert.match(joined, /Netto\)?:\s*Rp\s+450\.000/);

    const kodeItems = items.filter((i) => i.str.includes(jasaSpj.kodeRekening));
    const jasaKodeItem = kodeItems[kodeItems.length - 1];
    assert.ok(jasaKodeItem && Math.abs(jasaKodeItem.fontPt - 8) < 0.5, `Expected 8pt for kodeRekening on jasa_upah ${docType}`);
    const tglItem = items.find((i) => i.str === 'Tanggal Bayar' || i.str.includes('Tgl Bayar:') || (i.str.includes('Bayar:') && !i.str.includes('Setuju')));
    assert.ok(tglItem && Math.abs(tglItem.fontPt - 8) < 0.5, `Expected 8pt for tanggal bayar on jasa_upah ${docType}`);
    const lunasItem = items.find((i) => /^Lunas Bayar \d{2}\/\d{2}\/\d{4},$/.test(i.str));
    assert.ok(lunasItem && Math.abs(lunasItem.fontPt - 8) < 0.5, `Expected 8pt for Lunas Bayar date on jasa_upah ${docType}`);
  }

  // 3. Standalone & Combined SPPD
  const sppdSpj = {
    ...baseSpj,
    fakturFormat: 'sppd' as const,
    jumlahBruto: 170000,
    ppn: 0,
    pph21: 0,
    pph22: 0,
    pph23: 0,
    jumlahNetto: 170000,
    items: [
      {
        namaBarang: 'Yanto Priyatmo, S.Pd.',
        nipGolongan: '197904152008011009',
        tujuanTanggal: 'Aula Dinas Pendidikan dan Kebudayaan. Tanggal 24/02/2026',
        spesifikasi: '-',
        volume: 1,
        satuan: 'Hari',
        hargaSatuan: 170000,
        jumlah: 170000,
      },
    ],
  };

  for (const docType of ['faktur', 'kuitansi_faktur'] as const) {
    const res = await buildSpjPdf(sppdSpj, docType, { fakturFormat: 'sppd' });
    const items = await extractLastPageText(res.doc.output('arraybuffer'));
    const joined = items.map((i) => i.str).join(' ').replace(/\s+/g, ' ');

    assert.ok(joined.includes('Tarif Satuan') && joined.includes('(Rp)'), `Missing Tarif Satuan (Rp) on sppd ${docType}`);
    assert.ok(joined.includes('Jumlah Diterima') && joined.includes('(Rp)'), `Missing Jumlah Diterima (Rp) on sppd ${docType}`);
    assert.ok(!joined.includes('NIP/Gol:'), `Should remove NIP/Gol: prefix on sppd ${docType}`);
    assert.ok(items.some((i) => i.str === '170.000'), `Missing 170.000 on sppd ${docType}`);
    assert.ok(!items.some((i) => /^Rp\s*170\.000$/.test(i.str)), `Should omit Rp in SPPD cells/footer on ${docType}`);

    const nipItem = items.find((i) => i.str.includes('197904152008011009'));
    assert.ok(nipItem && Math.abs(nipItem.fontPt - 9) < 0.5, `Expected 9pt for NIP on sppd ${docType} (got ${nipItem?.fontPt})`);

    const kodeItems = items.filter((i) => i.str.includes(sppdSpj.kodeRekening));
    const sppdKodeItem = kodeItems[kodeItems.length - 1];
    assert.ok(sppdKodeItem && Math.abs(sppdKodeItem.fontPt - 8) < 0.5, `Expected 8pt for kodeRekening on sppd ${docType}`);
    const tglItem = items.find((i) => i.str === 'Tanggal Bayar' || i.str.includes('Tgl Bayar:') || (i.str.includes('Bayar:') && !i.str.includes('Setuju')));
    assert.ok(tglItem && Math.abs(tglItem.fontPt - 8) < 0.5, `Expected 8pt for tanggal bayar on sppd ${docType}`);
    const lunasItem = items.find((i) => /^Lunas Bayar \d{2}\/\d{2}\/\d{4},$/.test(i.str));
    assert.ok(lunasItem && Math.abs(lunasItem.fontPt - 8) < 0.5, `Expected 8pt for Lunas Bayar date on sppd ${docType}`);
  }

  // 4. Standalone & Combined Faktur Belanja
  const fakturBelanjaSpj = {
    ...baseSpj,
    fakturFormat: 'faktur_belanja' as const,
    jumlahBruto: 350000,
    ppn: 0,
    pph21: 0,
    pph22: 0,
    pph23: 0,
    ppd: 0,
    jumlahNetto: 350000,
    items: [
      {
        namaBarang: 'Kertas HVS A4',
        spesifikasi: '70 gr',
        volume: 5,
        satuan: 'Rim',
        hargaSatuan: 70000,
        jumlah: 350000,
      },
    ],
  };

  for (const docType of ['faktur', 'kuitansi_faktur'] as const) {
    const res = await buildSpjPdf(fakturBelanjaSpj, docType, { fakturFormat: 'faktur_belanja' });
    const items = await extractLastPageText(res.doc.output('arraybuffer'));
    const joined = items.map((i) => i.str).join(' ').replace(/\s+/g, ' ');

    assert.ok(joined.includes('Harga Satuan (Rp)'), `Missing Harga Satuan (Rp) on faktur_belanja ${docType}`);
    assert.ok(joined.includes('Jumlah (Rp)'), `Missing Jumlah (Rp) on faktur_belanja ${docType}`);

    // Table body cell (70.000) & total row (350.000) omit Rp, while summary box below keeps Rp 350.000
    assert.ok(items.some((i) => i.str === '70.000'), `Missing 70.000 in faktur_belanja ${docType}`);
    assert.ok(!items.some((i) => /^Rp\s*70\.000$/.test(i.str)), `Should omit Rp prefix on unit price in faktur_belanja ${docType}`);

    const totalRowLabel = items.find((i) => i.str === 'TOTAL NILAI TRANSAKSI');
    assert.ok(totalRowLabel, `Missing TOTAL NILAI TRANSAKSI on faktur_belanja ${docType}`);
    assert.ok(items.some((i) => i.str === '350.000'), `Missing 350.000 without Rp in TOTAL NILAI TRANSAKSI on faktur_belanja ${docType}`);
    assert.ok(items.some((i) => /^Rp\s*350\.000$/.test(i.str)), `Expected Rp 350.000 in summary box below table on faktur_belanja ${docType}`);
  }
});

test('month filter helpers cover Jan-Des and automatically move edited transactions to the updated month', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { applyCreateTransactionToState, applyUpdateTransactionToState } = await import(
    './localBosStore'
  );

  assert.equal(MONTH_FILTER_OPTIONS.length, 12);
  assert.equal(MONTH_FILTER_OPTIONS[0].label, 'Januari');
  assert.equal(MONTH_FILTER_OPTIONS[2].label, 'Maret');
  assert.equal(MONTH_FILTER_OPTIONS[11].label, 'Desember');
  assert.equal(getMonthLabel('all'), 'Semua Bulan');
  assert.equal(getMonthLabel('04'), 'April');
  assert.equal(getTransactionMonthKey('2026-03-14'), '03');

  let state = createInitialAppState();
  state = { ...state, transactions: [], spjPackages: [] };

  const createdJan = applyCreateTransactionToState(state, {
    tanggal: '2026-01-18',
    noBukti: 'BPU01',
    kodeKegiatan: '03.03.01',
    kodeRekening: '5.1.02.01.0001',
    uraian: 'Pembelian ATK Januari',
    penerima: 'CV Sumber Ilmu',
    alamatPenerima: 'Jl. Pendidikan No. 2',
    npwpPenerima: '-',
    jumlahBruto: 500000,
    jenisBelanja: 'barang',
    autoCreateSpj: true,
  });
  state = createdJan.nextState;

  await new Promise((resolve) => setTimeout(resolve, 2));

  const createdMar = applyCreateTransactionToState(state, {
    tanggal: '2026-03-10',
    noBukti: 'BPU02',
    kodeKegiatan: '03.03.01',
    kodeRekening: '5.1.02.01.0001',
    uraian: 'Pembelian Spidol Maret',
    penerima: 'Toko Merdeka',
    alamatPenerima: 'Jl. Merdeka No. 9',
    npwpPenerima: '-',
    jumlahBruto: 350000,
    jenisBelanja: 'barang',
    autoCreateSpj: true,
  });
  state = createdMar.nextState;

  const countsBefore = countTransactionsByMonth(state.transactions);
  assert.equal(countsBefore.all, 2);
  assert.equal(countsBefore['01'], 1);
  assert.equal(countsBefore['03'], 1);
  assert.equal(filterTransactionsByMonth(state.transactions, '01').length, 1);
  assert.equal(filterTransactionsByMonth(state.transactions, '05').length, 0);

  // Edit Januari transaction -> change date to Mei (2026-05-22)
  const targetTxId = createdJan.spjPackage!.transactionId;
  const updated = applyUpdateTransactionToState(state, targetTxId, {
    tanggal: '2026-05-22',
    uraian: 'Pembelian ATK Dipindah ke Mei',
    tanggalLunasBayar: '2026-05-22',
  });
  state = updated.nextState;

  const countsAfter = countTransactionsByMonth(state.transactions);
  assert.equal(countsAfter.all, 2);
  assert.equal(countsAfter['01'], 0);
  assert.equal(countsAfter['03'], 1);
  assert.equal(countsAfter['05'], 1);

  const mayTxs = filterTransactionsByMonth(state.transactions, '05');
  assert.equal(mayTxs.length, 1);
  assert.equal(mayTxs[0].id, targetTxId);
  assert.equal(mayTxs[0].uraian, 'Pembelian ATK Dipindah ke Mei');

  const updatedSpj = state.spjPackages.find((s) => s.transactionId === targetTxId);
  assert.ok(updatedSpj);
  assert.equal(updatedSpj.tanggalKuitansi, '2026-05-22');
  assert.equal(updatedSpj.uraianKegiatan, 'Pembelian ATK Dipindah ke Mei');
});

test('matchBkuWithRapbs merges same kodeKegiatan across different kodeRekening cleanly without double-counting', () => {
  const rapbs: RapbsItem[] = [
    {
      id: 'r-atk-1',
      kodeKegiatan: '06.05.08',
      namaKegiatan: 'Administrasi Sekolah',
      kodeRekening: '5.1.02.01.01.0024',
      uraian: 'Tinta Print Epson 664',
      volume: 1,
      satuan: 'Paket',
      hargaSatuan: 520000,
      jumlahPagu: 520000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Januari 2026',
    },
    {
      id: 'r-atk-2',
      kodeKegiatan: '06.05.08',
      namaKegiatan: 'Administrasi Sekolah',
      kodeRekening: '5.1.02.01.01.0024',
      uraian: 'Kertas HVS A4 75 Gsm',
      volume: 2,
      satuan: 'Rim',
      hargaSatuan: 75000,
      jumlahPagu: 150000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Januari 2026',
    },
    {
      id: 'r-honor-1',
      kodeKegiatan: '07.12.02',
      namaKegiatan: 'Pembayaran honor Tenaga Kependidikan (selain pendidik)',
      kodeRekening: '5.1.02.02.01.0027',
      uraian: 'Marwia Aulia Zulkifli',
      volume: 1,
      satuan: 'Bulan',
      hargaSatuan: 1350000,
      jumlahPagu: 1350000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Januari 2026',
    },
    {
      id: 'r-honor-2',
      kodeKegiatan: '07.12.02',
      namaKegiatan: 'Pembayaran honor Tenaga Kependidikan (selain pendidik)',
      kodeRekening: '5.1.02.02.01.0030',
      uraian: 'Ophin Soedarwan',
      volume: 1,
      satuan: 'Bulan',
      hargaSatuan: 1250000,
      jumlahPagu: 1250000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Januari 2026',
    },
    {
      id: 'r-honor-3',
      kodeKegiatan: '07.12.02',
      namaKegiatan: 'Pembayaran honor Tenaga Kependidikan (selain pendidik)',
      kodeRekening: '5.1.02.02.01.0031',
      uraian: 'Tommi',
      volume: 1,
      satuan: 'Bulan',
      hargaSatuan: 1150000,
      jumlahPagu: 1150000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Januari 2026',
    },
    {
      id: 'r-kurikulum',
      kodeKegiatan: '02.03.01',
      namaKegiatan: 'Penyusunan Kurikulum',
      kodeRekening: '5.1.02.01.01.0024',
      uraian: 'Kertas HVS F4',
      volume: 1,
      satuan: 'Rim',
      hargaSatuan: 80000,
      jumlahPagu: 80000,
      sumberDana: 'BOSP Reguler',
      tahap: 'Januari 2026',
    },
  ];

  const txs: BkuTransaction[] = [
    {
      id: 'tx-1',
      tanggal: '2026-03-05',
      noBukti: 'BPU01',
      kodeKegiatan: '06.05.08',
      kodeRekening: '5.1.02.01.01.0024',
      uraian: 'Belanja Tinta & Kertas',
      penerima: 'Toko Sinar',
      alamatPenerima: 'Baebunta',
      npwpPenerima: '-',
      jumlahBruto: 335000,
      ppn: 0,
      pph21: 0,
      pph22: 0,
      pph23: 0,
      jumlahNetto: 335000,
      jenisBelanja: 'barang',
      items: [],
      source: 'bku_pdf',
    },
    {
      id: 'tx-2',
      tanggal: '2026-03-12',
      noBukti: 'BPU14',
      kodeKegiatan: '07.12.02',
      kodeRekening: '5.1.02.02.01.0027',
      uraian: 'Honor Operator Sekolah',
      penerima: 'Marwia Aulia Zulkifli',
      alamatPenerima: 'Baebunta',
      npwpPenerima: '-',
      jumlahBruto: 1350000,
      ppn: 0,
      pph21: 0,
      pph22: 0,
      pph23: 0,
      jumlahNetto: 1350000,
      jenisBelanja: 'jasa',
      items: [],
      source: 'bku_pdf',
    },
    {
      id: 'tx-3',
      tanggal: '2026-03-12',
      noBukti: 'BPU15',
      kodeKegiatan: '07.12.02',
      kodeRekening: '5.1.02.02.01.0030',
      uraian: 'Honor Penjaga Sekolah',
      penerima: 'Ophin Soedarwan',
      alamatPenerima: 'Baebunta',
      npwpPenerima: '-',
      jumlahBruto: 1250000,
      ppn: 0,
      pph21: 0,
      pph22: 0,
      pph23: 0,
      jumlahNetto: 1250000,
      jenisBelanja: 'jasa',
      items: [],
      source: 'bku_pdf',
    },
  ];

  const summary = matchBkuWithRapbs(txs, rapbs);
  assert.equal(summary.length, 3);

  const atkRow = summary.find((s) => s.rapbsItem.kodeKegiatan === '06.05.08');
  assert.ok(atkRow);
  assert.equal(atkRow.mergedCount, 2);
  assert.equal(atkRow.rapbsItem.jumlahPagu, 670000);
  assert.equal(atkRow.realisasi, 335000);
  assert.equal(atkRow.persenSerapan, 50);
  assert.equal(atkRow.transactionCount, 1);

  const honorRow = summary.find((s) => s.rapbsItem.kodeKegiatan === '07.12.02');
  assert.ok(honorRow);
  assert.equal(honorRow.mergedCount, 3);
  assert.equal(honorRow.rapbsItem.jumlahPagu, 3750000);
  assert.equal(honorRow.realisasi, 2600000);
  assert.equal(honorRow.transactionCount, 2);

  // Different kodeKegiatan sharing same kodeRekening should NOT steal 06.05.08 transactions
  const kurRow = summary.find((s) => s.rapbsItem.kodeKegiatan === '02.03.01');
  assert.ok(kurRow);
  assert.equal(kurRow.mergedCount, 1);
  assert.equal(kurRow.realisasi, 0);
  assert.equal(kurRow.transactionCount, 0);
});

test('validatePasswordStrength, hashOfflinePassword, and verifyOfflinePassword enforce complexity and hash securely', async () => {
  const {
    hashOfflinePassword,
    validatePasswordStrength,
    verifyOfflinePassword,
  } = await import('./offlineLicense');

  // Missing uppercase
  assert.equal(validatePasswordStrength('bossd029@').valid, false);
  // Missing lowercase
  assert.equal(validatePasswordStrength('BOSSD029@').valid, false);
  // Missing digit
  assert.equal(validatePasswordStrength('BosSekolah@').valid, false);
  // Missing unique/special character
  assert.equal(validatePasswordStrength('BosSekolah2026').valid, false);
  // Shorter than 8 characters
  assert.equal(validatePasswordStrength('Bs0@a1').valid, false);

  // Meets all 5 requirements
  const strongPass = 'BosSd029@2026';
  const report = validatePasswordStrength(strongPass);
  assert.equal(report.valid, true);
  assert.equal(report.minLength, true);
  assert.equal(report.hasUppercase, true);
  assert.equal(report.hasLowercase, true);
  assert.equal(report.hasNumber, true);
  assert.equal(report.hasSpecial, true);
  assert.equal(report.message, null);

  // Salted PBKDF2 hash does not store plaintext & uses unique salt per call
  const hashA = await hashOfflinePassword(strongPass);
  const hashB = await hashOfflinePassword(strongPass);
  assert.equal(hashA.v, 1);
  assert.ok(hashA.iter >= 120000);
  assert.notEqual(hashA.salt, hashB.salt);
  assert.notEqual(hashA.hash, hashB.hash);
  assert.ok(!JSON.stringify(hashA).includes(strongPass));

  // Verifies matching password and rejects wrong/empty passwords
  assert.equal(await verifyOfflinePassword(strongPass, hashA), true);
  assert.equal(await verifyOfflinePassword(strongPass, hashB), true);
  assert.equal(await verifyOfflinePassword('BosSd029@2025', hashA), false);
  assert.equal(await verifyOfflinePassword('', hashA), false);
  assert.equal(await verifyOfflinePassword(strongPass, null), false);

  await assert.rejects(() => hashOfflinePassword('lemah123'));
});

test('enrichBkuTransactionsWithRapbs populates volume & satuan from APBS Bulanan Rincian Perhitungan and syncs SPJ packages', async () => {
  const fs = await import('node:fs');
  const { extractText, getDocumentProxy } = await import('unpdf');
  const { extractArkasOrFallback, extractMultipleArkasPdfs } = await import('./arkasPdfExtractor');
  const { createInitialAppState } = await import('../data/seedData');
  const { applyImportCommitToState, applyUpdateTransactionToState } = await import('./localBosStore');
  const { enrichBkuTransactionsWithRapbs } = await import('./bosLogic');

  async function readTokens(filePath: string) {
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    const pagesTokens = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const tokens = [];
      for (const item of content.items as Array<{ str?: string; transform: number[] }>) {
        const str = (item.str || '').trim();
        if (!str) continue;
        tokens.push({ x: Math.round(item.transform[4]), y: Math.round(item.transform[5]), str });
      }
      pagesTokens.push(tokens);
    }
    return { pagesTokens, flatText: text || '' };
  }

  const rapbsData = await readTokens('public/assets/aistudio/Januari_2026_060a4fcc.pdf');
  const bkuData = await readTokens('public/assets/aistudio/KAS_UMU_MART_2026_613e228c.pdf');

  // 1. Bundle extraction enriches BPU01, BPU02, and multiplier items directly
  const bundle = extractMultipleArkasPdfs(
    [
      { name: 'APBS_Januari_2026.pdf', ...rapbsData, hint: 'auto' },
      { name: 'BKU_Maret_2026.pdf', ...bkuData, hint: 'auto' },
    ],
    { groupByNoBukti: true }
  );

  const bpu01 = bundle.transactions.find((t) => t.noBukti === 'BPU01');
  assert.ok(bpu01);
  assert.equal(bpu01.items.length, 5);
  assert.deepEqual(
    bpu01.items.map((it) => ({ volume: it.volume, satuan: it.satuan, hargaSatuan: it.hargaSatuan, jumlah: it.jumlah })),
    [
      { volume: 1, satuan: 'rim', hargaSatuan: 80000, jumlah: 80000 },
      { volume: 4, satuan: 'botol', hargaSatuan: 125000, jumlah: 500000 },
      { volume: 2, satuan: 'rim', hargaSatuan: 75000, jumlah: 150000 },
      { volume: 4, satuan: 'botol', hargaSatuan: 130000, jumlah: 520000 },
      { volume: 3, satuan: 'buah', hargaSatuan: 25000, jumlah: 75000 },
    ]
  );

  const bpu02 = bundle.transactions.find((t) => t.noBukti === 'BPU02');
  assert.ok(bpu02);
  assert.equal(bpu02.items[0].volume, 1899);
  assert.equal(bpu02.items[0].satuan, 'lembar');
  assert.equal(bpu02.items[0].hargaSatuan, 350);

  // Multiplier match: 2 rim @ 80.000 = 160.000 or 17 kotak @ 25.000 = 425.000
  const nasiKotakItem = bundle.transactions
    .flatMap((t) => t.items)
    .find((it) => /nasi kotak/i.test(it.namaBarang) && it.jumlah === 425000);
  if (nasiKotakItem) {
    assert.equal(nasiKotakItem.volume, 17);
    assert.equal(nasiKotakItem.satuan.toLowerCase(), 'kotak');
    assert.equal(nasiKotakItem.hargaSatuan, 25000);
  }

  // 2. Sequential upload: BKU uploaded first, then APBS Bulanan uploaded second -> syncs existing BKU & SPJ
  const rapbsOnly = extractArkasOrFallback(rapbsData.pagesTokens, rapbsData.flatText);
  const bkuOnly = extractArkasOrFallback(bkuData.pagesTokens, bkuData.flatText, undefined, {
    groupByNoBukti: true,
  });

  const baseState = {
    ...createInitialAppState(),
    transactions: [],
    spjPackages: [],
    rapbs: [],
  };

  const afterBku = applyImportCommitToState(baseState, {
    transactions: bkuOnly.transactions,
    rapbsItems: [],
    schoolPatch: bkuOnly.schoolPatch,
    autoGenerateSpj: true,
    replaceExisting: true,
  });

  const preRapbsBpu01 = afterBku.nextState.transactions.find((t) => t.noBukti === 'BPU01');
  assert.ok(preRapbsBpu01);
  assert.equal(preRapbsBpu01.items[0].satuan, 'Paket');

  const afterRapbs = applyImportCommitToState(afterBku.nextState, {
    transactions: [],
    rapbsItems: rapbsOnly.rapbsItems,
    schoolPatch: rapbsOnly.schoolPatch,
    autoGenerateSpj: true,
    replaceExisting: true,
  });

  const postRapbsBpu01 = afterRapbs.nextState.transactions.find((t) => t.noBukti === 'BPU01');
  assert.ok(postRapbsBpu01);
  assert.equal(postRapbsBpu01.items[0].volume, 1);
  assert.equal(postRapbsBpu01.items[0].satuan, 'rim');
  assert.equal(postRapbsBpu01.items[1].volume, 4);
  assert.equal(postRapbsBpu01.items[1].satuan, 'botol');

  const syncedSpj01 = afterRapbs.nextState.spjPackages.find(
    (s) => s.transactionId === postRapbsBpu01.id
  );
  assert.ok(syncedSpj01);
  assert.equal(syncedSpj01.items[1].volume, 4);
  assert.equal(syncedSpj01.items[1].satuan, 'botol');
  assert.equal(syncedSpj01.items[4].volume, 3);
  assert.equal(syncedSpj01.items[4].satuan, 'buah');

  // 3. Manual edit protection: items edited by user must NOT be overwritten by RAPBS enrichment
  const manualEdited = applyUpdateTransactionToState(afterRapbs.nextState, postRapbsBpu01.id, {
    items: postRapbsBpu01.items.map((it, idx) =>
      idx === 0 ? { ...it, volume: 2, satuan: 'Dus', hargaSatuan: 40000, jumlah: 80000 } : it
    ),
  });
  const reEnriched = enrichBkuTransactionsWithRapbs(
    manualEdited.nextState.transactions,
    rapbsOnly.rapbsItems
  );
  const reCheckedBpu01 = reEnriched.find((t) => t.noBukti === 'BPU01');
  assert.equal(reCheckedBpu01?.items[0].volume, 2);
  assert.equal(reCheckedBpu01?.items[0].satuan, 'Dus');
  assert.equal(reCheckedBpu01?.items[0].hargaSatuan, 40000);
});

test('namaPenyedia and penerima signature are decoupled, support clearing to blank, and generate valid PDFs', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { applyCreateTransactionToState, applyUpdateTransactionToState } = await import(
    './localBosStore'
  );
  const { resolveNamaPenyedia } = await import('./bosLogic');
  const { buildSpjPdf } = await import('./pdfGenerator');

  // Legacy fallback when namaPenyedia is undefined
  assert.equal(resolveNamaPenyedia({ penerima: 'Toko Lama' }), 'Toko Lama');
  // Explicit blank stays blank (does not fall back to penerima)
  assert.equal(resolveNamaPenyedia({ namaPenyedia: '', penerima: 'Lestari Putri' }), '');
  // Distinct vendor vs signature recipient
  assert.equal(
    resolveNamaPenyedia({ namaPenyedia: 'Toko Lestari', penerima: 'Lestari Putri' }),
    'Toko Lestari'
  );

  const initial = createInitialAppState();
  const created = applyCreateTransactionToState(initial, {
    tanggal: '2026-04-15',
    noBukti: 'BPU88',
    kodeKegiatan: '03.03.01',
    kodeRekening: '5.1.02.01.0024',
    uraian: 'Belanja ATK Semester Genap',
    namaPenyedia: 'Toko Lestari',
    vendorId: 'vendor-lestari',
    penerima: 'Lestari Putri',
    alamatPenerima: 'Jl. Merdeka No. 12',
    npwpPenerima: '01.222.333.4-801.000',
    jumlahBruto: 1325000,
    jenisBelanja: 'barang',
    fakturFormat: 'faktur_belanja',
    autoCreateSpj: true,
  });

  const createdTx = created.nextState.transactions.find((t) => t.noBukti === 'BPU88');
  assert.ok(createdTx);
  assert.ok(created.spjPackage);
  assert.equal(createdTx.namaPenyedia, 'Toko Lestari');
  assert.equal(createdTx.vendorId, 'vendor-lestari');
  assert.equal(createdTx.penerima, 'Lestari Putri');
  assert.equal(created.spjPackage.namaPenyedia, 'Toko Lestari');
  assert.equal(created.spjPackage.penerima, 'Lestari Putri');

  // Clear ONLY namaPenyedia — signature penerima remains intact
  const clearedPenyedia = applyUpdateTransactionToState(created.nextState, createdTx.id, {
    namaPenyedia: '',
    vendorId: '',
  });
  assert.equal(clearedPenyedia.transaction?.namaPenyedia, '');
  assert.equal(clearedPenyedia.transaction?.vendorId, '');
  assert.equal(clearedPenyedia.transaction?.penerima, 'Lestari Putri');
  assert.equal(resolveNamaPenyedia(clearedPenyedia.spjPackage!), '');
  assert.equal(clearedPenyedia.spjPackage?.penerima, 'Lestari Putri');

  // Clear signature penerima while restoring namaPenyedia
  const clearedSignature = applyUpdateTransactionToState(
    clearedPenyedia.nextState,
    createdTx.id,
    {
      namaPenyedia: 'Toko Lestari',
      vendorId: 'vendor-lestari',
      penerima: '',
    }
  );
  assert.equal(clearedSignature.transaction?.namaPenyedia, 'Toko Lestari');
  assert.equal(clearedSignature.transaction?.penerima, '');
  assert.equal(resolveNamaPenyedia(clearedSignature.spjPackage!), 'Toko Lestari');
  assert.equal(clearedSignature.spjPackage?.penerima, '');

  // Clear BOTH and ensure all PDF documents build cleanly without error
  const clearedBoth = applyUpdateTransactionToState(clearedSignature.nextState, createdTx.id, {
    namaPenyedia: '',
    vendorId: '',
    penerima: '',
  });
  assert.equal(clearedBoth.spjPackage?.namaPenyedia, '');
  assert.equal(clearedBoth.spjPackage?.penerima, '');

  for (const docType of [
    'kuitansi',
    'bast',
    'nota_pesanan',
    'faktur',
    'kuitansi_faktur',
  ] as const) {
    const pdf = await buildSpjPdf(clearedBoth.spjPackage!, docType);
    assert.ok(pdf.base64.length > 500, `PDF ${docType} should generate cleanly when blank`);
  }
});

test('computeTaxRecapSummary, buildBkuLedgerPdf, and buildTaxRecapPdf generate accurate reports for all and monthly scopes', async () => {
  const { createInitialAppState } = await import('../data/seedData');
  const { computeTaxRecapSummary } = await import('./bosLogic');
  const { buildBkuLedgerPdf, buildTaxRecapPdf } = await import('./pdfGenerator');

  const initial = createInitialAppState();
  const sampleTxs = [
    {
      ...initial.transactions[0],
      id: 'tax-tx-1',
      tanggal: '2026-01-12',
      noBukti: 'BPU01',
      uraian: 'Belanja Kertas dan Tinta Januari',
      jumlahBruto: 2000000,
      ppn: 200000,
      pph21: 0,
      pph22: 30000,
      pph23: 0,
      ppd: 0,
      jumlahNetto: 1770000,
    },
    {
      ...initial.transactions[0],
      id: 'tax-tx-2',
      tanggal: '2026-02-18',
      noBukti: 'BPU02',
      uraian: 'Honorarium Narasumber Februari',
      jumlahBruto: 1000000,
      ppn: 0,
      pph21: 50000,
      pph22: 0,
      pph23: 20000,
      ppd: 100000,
      jumlahNetto: 830000,
    },
    {
      ...initial.transactions[0],
      id: 'tax-tx-3',
      tanggal: '2026-02-22',
      noBukti: 'BPU03',
      uraian: 'Pembelian Barang Tanpa Pajak',
      jumlahBruto: 500000,
      ppn: 0,
      pph21: 0,
      pph22: 0,
      pph23: 0,
      ppd: 0,
      jumlahNetto: 500000,
    },
  ];

  const recap = computeTaxRecapSummary(sampleTxs);
  assert.equal(recap.totalTransactions, 3);
  assert.equal(recap.taxableTransactions, 2);
  assert.equal(recap.totalBruto, 3500000);
  assert.equal(recap.totalPpn, 200000);
  assert.equal(recap.totalPph21, 50000);
  assert.equal(recap.totalPph22, 30000);
  assert.equal(recap.totalPph23, 20000);
  assert.equal(recap.totalPpd, 100000);
  assert.equal(recap.totalPajak, 400000);
  assert.equal(recap.totalNetto, 3100000);
  assert.equal(recap.byMonth.length, 2);
  assert.equal(recap.byMonth[0].monthKey, '01');
  assert.equal(recap.byMonth[0].totalPajak, 230000);
  assert.equal(recap.byMonth[1].monthKey, '02');
  assert.equal(recap.byMonth[1].totalPajak, 170000);

  const bkuAll = await buildBkuLedgerPdf(sampleTxs, initial.spjPackages, initial.school, {
    scope: 'all',
  });
  assert.equal(bkuAll.fileName, `BUKU-KAS-UMUM-SEMUA-${initial.school.tahunAnggaran}.pdf`);
  assert.equal(Math.round(bkuAll.doc.internal.pageSize.getWidth()), 330);
  assert.equal(Math.round(bkuAll.doc.internal.pageSize.getHeight()), 215);
  assert.ok(bkuAll.base64.length > 500);

  const bkuFeb = await buildBkuLedgerPdf(sampleTxs, initial.spjPackages, initial.school, {
    scope: 'month',
    monthKey: '02',
  });
  assert.equal(bkuFeb.fileName, `BUKU-KAS-UMUM-FEBRUARI-${initial.school.tahunAnggaran}.pdf`);
  assert.ok(bkuFeb.base64.length > 500);

  const taxAll = await buildTaxRecapPdf(sampleTxs, initial.school, {
    scope: 'all',
    onlyWithTax: true,
  });
  assert.equal(taxAll.fileName, `REKAPITULASI-PAJAK-SEMUA-${initial.school.tahunAnggaran}.pdf`);
  assert.equal(Math.round(taxAll.doc.internal.pageSize.getWidth()), 330);
  assert.ok(taxAll.base64.length > 500);

  const taxEmptyMonth = await buildTaxRecapPdf(sampleTxs, initial.school, {
    scope: 'month',
    monthKey: '08',
    onlyWithTax: true,
  });
  assert.equal(taxEmptyMonth.fileName, `REKAPITULASI-PAJAK-AGUSTUS-${initial.school.tahunAnggaran}.pdf`);
  assert.ok(taxEmptyMonth.base64.length > 500);
});

