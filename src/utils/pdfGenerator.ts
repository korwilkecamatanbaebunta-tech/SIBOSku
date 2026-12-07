import { jsPDF } from 'jspdf';
import type { FakturFormat, SpjDocumentPackage } from '../types/bos';
import {
  extractKuitansiShortNumber,
  formatRupiah,
  formatRupiahDot,
  formatTanggalIndonesia,
  formatTanggalSlash,
  hariIndonesia,
  parseIsoDateParts,
  resolveFakturFormat,
  resolveNomorFaktur,
  splitKopDinasLines,
  terbilang,
} from './bosLogic';

export type SpjDocType =
  | 'nota_pesanan'
  | 'faktur'
  | 'bast'
  | 'kuitansi'
  | 'kuitansi_faktur'
  | 'paket_lengkap';

// Standar margin cetak 2,54 cm = 25,4 mm pada seluruh sisi halaman
export const PDF_MARGIN_MM = 25.4;

// Ukuran kertas F4 / Folio standar Indonesia: 215 x 330 mm
export const PDF_PAGE_SIZE_F4: [number, number] = [215, 330];

async function dataUrlToPng(dataUrl: string, width = 260, height = 90): Promise<string | null> {
  if (!dataUrl) return null;
  if (dataUrl.startsWith('data:image/png') || dataUrl.startsWith('data:image/jpeg')) {
    return dataUrl;
  }
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function drawKopSurat(doc: jsPDF, spj: SpjDocumentPackage): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const topY = PDF_MARGIN_MM;
  const s = spj.sekolah;
  const [kopLine1, kopLine2] = splitKopDinasLines(s);

  const logoSize = 19;
  if (s.logoKiri) {
    const leftImg = await dataUrlToPng(s.logoKiri, 180, 180);
    if (leftImg) {
      doc.addImage(leftImg, 'PNG', leftX, topY, logoSize, logoSize);
    }
  }
  if (s.logoKanan) {
    const rightImg = await dataUrlToPng(s.logoKanan, 180, 180);
    if (rightImg) {
      doc.addImage(rightImg, 'PNG', rightX - logoSize, topY, logoSize, logoSize);
    }
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.2);
  doc.setTextColor(0, 0, 0);
  doc.text(kopLine1, pageWidth / 2, topY + 3.2, { align: 'center' });
  doc.text(kopLine2, pageWidth / 2, topY + 8.0, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(0, 0, 0);
  doc.text(s.namaSekolah.toUpperCase(), pageWidth / 2, topY + 13.6, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(0, 0, 0);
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

  if (addrLine1) {
    doc.text(`Alamat : ${addrLine1}`, pageWidth / 2, topY + 18.0, { align: 'center' });
  }
  if (addrLine2) {
    doc.text(addrLine2, pageWidth / 2, topY + 21.8, { align: 'center' });
  }

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.95);
  doc.line(leftX, topY + 24.5, rightX, topY + 24.5);
  doc.setLineWidth(0.35);
  doc.line(leftX, topY + 25.6, rightX, topY + 25.6);

  return topY + 32.5;
}

function drawItemsTable(
  doc: jsPDF,
  spj: SpjDocumentPackage,
  startY: number,
  variant: 'default' | 'nota_pesanan' = 'default'
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const contentWidth = pageWidth - PDF_MARGIN_MM * 2; // 164.2 mm pada F4
  const maxContentBottomY = pageHeight - PDF_MARGIN_MM - 22;

  const isNotaPesanan = variant === 'nota_pesanan';
  const cols = isNotaPesanan
    ? [
        { label: 'No', x: leftX, w: 10, align: 'center' as const },
        {
          label: 'Nama Barang/Jasa',
          x: leftX + 10,
          w: contentWidth - 10 - 48 - 30,
          align: 'left' as const,
        },
        { label: 'Spesifikasi', x: leftX + contentWidth - 78, w: 48, align: 'left' as const },
        { label: 'Jumlah', x: leftX + contentWidth - 30, w: 30, align: 'center' as const },
      ]
    : [
        { label: 'No', x: leftX, w: 9, align: 'center' as const },
        {
          label: 'Uraian Barang / Jasa',
          x: leftX + 9,
          w: contentWidth - 9 - 28 - 20 - 28 - 28,
          align: 'left' as const,
        },
        {
          label: 'Spesifikasi',
          x: leftX + contentWidth - 104,
          w: 28,
          align: 'left' as const,
        },
        { label: 'Vol', x: leftX + contentWidth - 76, w: 20, align: 'center' as const },
        {
          label: 'Harga Satuan',
          x: leftX + contentWidth - 56,
          w: 28,
          align: 'right' as const,
        },
        { label: 'Jumlah', x: leftX + contentWidth - 28, w: 28, align: 'right' as const },
      ];

  const drawTableHeader = (headerY: number) => {
    const headerH = 10.5;
    doc.setFillColor(242, 242, 242);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(leftX, headerY, contentWidth, headerH, 'FD');

    let hcx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      hcx += cols[i].w;
      doc.line(hcx, headerY, hcx, headerY + headerH);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    for (const c of cols) {
      const tx =
        c.align === 'center'
          ? c.x + c.w / 2
          : c.align === 'right'
            ? c.x + c.w - 1.5
            : c.x + 2;
      doc.text(c.label, tx, headerY + 6.9, { align: c.align, maxWidth: c.w - 2.5 });
    }
    return headerY + headerH;
  };

  let y = drawTableHeader(startY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);

  spj.items.forEach((item, index) => {
    const nameLines = doc.splitTextToSize(item.namaBarang, cols[1].w - 4) as string[];
    const specLines = doc.splitTextToSize(item.spesifikasi || '-', cols[2].w - 4) as string[];
    const qtyLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, cols[3].w - 2) as string[];
    const rowLines = Math.max(nameLines.length, specLines.length, qtyLines.length, 1);
    const rowHeight = Math.max(10.5, rowLines * 4.9 + 4.2);

    if (y + rowHeight > maxContentBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawTableHeader(PDF_MARGIN_MM);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
    }

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    doc.rect(leftX, y, contentWidth, rowHeight);

    let cx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      cx += cols[i].w;
      doc.line(cx, y, cx, y + rowHeight);
    }

    doc.setTextColor(0, 0, 0);
    doc.text(String(index + 1), cols[0].x + cols[0].w / 2, y + 6.5, { align: 'center' });
    doc.text(nameLines, cols[1].x + 2, y + 6.2);
    doc.text(specLines, cols[2].x + 2, y + 6.2);
    doc.text(qtyLines, cols[3].x + cols[3].w / 2, y + 6.2, { align: 'center' });
    if (!isNotaPesanan) {
      doc.text(formatRupiah(item.hargaSatuan), cols[4].x + cols[4].w - 1.5, y + 6.5, {
        align: 'right',
        maxWidth: cols[4].w - 2.5,
      });
      doc.text(formatRupiah(item.jumlah), cols[5].x + cols[5].w - 1.5, y + 6.5, {
        align: 'right',
        maxWidth: cols[5].w - 2.5,
      });
    }

    y += rowHeight;
  });

  if (isNotaPesanan) {
    return y + 7.5;
  }

  if (y + 10.5 > maxContentBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM;
  }

  // Total row
  doc.setFillColor(245, 245, 245);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, contentWidth, 10.5, 'FD');
  doc.line(cols[5].x, y, cols[5].x, y + 10.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('TOTAL NILAI TRANSAKSI', cols[4].x + cols[4].w - 1.5, y + 6.9, { align: 'right' });
  doc.text(formatRupiah(spj.jumlahBruto), cols[5].x + cols[5].w - 1.5, y + 6.9, {
    align: 'right',
    maxWidth: cols[5].w - 2.5,
  });

  return y + 12.5;
}

function drawSignatureBlock(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  title: string,
  name: string,
  nip: string
) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const titleLines = doc.splitTextToSize(title, width + 4) as string[];
  doc.text(titleLines, x + width / 2, y, { align: 'center' });
  const extraTitleH = Math.max(0, titleLines.length - 1) * 4.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const nameY = y + 26.5 + extraTitleH;
  doc.text(name, x + width / 2, nameY, { align: 'center', maxWidth: width });
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(x + 3, nameY + 1.2, x + width - 3, nameY + 1.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(nip && nip !== '-' ? `NIP. ${nip}` : 'Rekanan / Penyedia', x + width / 2, nameY + 5.8, {
    align: 'center',
    maxWidth: width + 4,
  });
}

async function renderNotaPesananPage(doc: jsPDF, spj: SpjDocumentPackage) {
  let y = await drawKopSurat(doc, spj);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const contentWidth = rightX - leftX;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(0, 0, 0);
  doc.text('NOTA PESANAN BARANG / JASA', pageWidth / 2, y, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${spj.nomorNotaPesanan}`, pageWidth / 2, y + 5.2, { align: 'center' });

  y += 13.0;
  doc.setFontSize(10);
  doc.text(`Tanggal Pesanan : ${formatTanggalIndonesia(spj.tanggalNotaPesanan)}`, leftX, y);
  doc.text(`Batas Pengiriman : ${formatTanggalIndonesia(spj.batasPengiriman)}`, rightX, y, {
    align: 'right',
  });
  y += 6.8;
  doc.text('Kepada Yth.', leftX, y);
  y += 5.2;
  doc.setFont('helvetica', 'bold');
  const penerimaLines = doc.splitTextToSize(spj.penerima, contentWidth) as string[];
  doc.text(penerimaLines, leftX, y);
  doc.setFont('helvetica', 'normal');
  y += penerimaLines.length * 5.0;
  const alamatLines = doc.splitTextToSize(spj.alamatPenerima || '-', contentWidth) as string[];
  doc.text(alamatLines, leftX, y);
  y += alamatLines.length * 5.0 + 2.5;
  const introLines = doc.splitTextToSize(
    `Mohon dikirimkan barang/jasa untuk keperluan ${spj.uraianKegiatan} (Dana BOS ${spj.sekolah.tahunAnggaran}) dengan rincian:`,
    contentWidth
  ) as string[];
  doc.text(introLines, leftX, y);

  y += introLines.length * 5.0 + 3.5;
  y = drawItemsTable(doc, spj, y, 'nota_pesanan');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const closingLines = doc.splitTextToSize(
    'Pembayaran dilakukan secara non-tunai/tunai setelah barang/jasa diterima dalam kondisi baik dan lengkap sesuai BAST.',
    contentWidth
  ) as string[];
  doc.text(closingLines, leftX, y);

  y += closingLines.length * 5.0 + 7.5;
  if (y + 38 > pageHeight - PDF_MARGIN_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  drawSignatureBlock(
    doc,
    leftX,
    y,
    70,
    'Pemesan / Kepala Sekolah,',
    spj.sekolah.namaKepalaSekolah,
    spj.sekolah.nipKepalaSekolah
  );
  drawSignatureBlock(
    doc,
    rightX - 70,
    y,
    70,
    'Bendahara Dana BOS,',
    spj.sekolah.namaBendahara,
    spj.sekolah.nipBendahara
  );
}

async function renderBastPage(doc: jsPDF, spj: SpjDocumentPackage) {
  let y = await drawKopSurat(doc, spj);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const contentWidth = rightX - leftX;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(0, 0, 0);
  doc.text('BERITA ACARA SERAH TERIMA BARANG / JASA', pageWidth / 2, y, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${spj.nomorBast}`, pageWidth / 2, y + 5.2, { align: 'center' });

  y += 12.5;
  const parts = parseIsoDateParts(spj.tanggalBast);
  const hari = hariIndonesia(spj.tanggalBast);
  const tanggalTeks = formatTanggalIndonesia(spj.tanggalBast);

  doc.setFontSize(10);
  const pembukaLines = doc.splitTextToSize(
    `Pada hari ini ${hari}, tanggal ${tanggalTeks} (tahun ${parts.year}), kami yang bertanda tangan di bawah ini:`,
    contentWidth
  ) as string[];
  doc.text(pembukaLines, leftX, y);
  y += pembukaLines.length * 5.0 + 2.5;

  const p1NamaLines = doc.splitTextToSize(
    `1. Nama / Penyedia : ${spj.penerima}`,
    contentWidth - 2
  ) as string[];
  doc.text(p1NamaLines, leftX + 2, y);
  y += p1NamaLines.length * 5.0;

  const p1AlamatLines = doc.splitTextToSize(
    `   Alamat : ${spj.alamatPenerima || '-'}`,
    contentWidth - 2
  ) as string[];
  doc.text(p1AlamatLines, leftX + 2, y);
  y += p1AlamatLines.length * 5.0;

  const p1KetLines = doc.splitTextToSize(
    '   Selanjutnya disebut sebagai PIHAK PERTAMA (Yang Menyerahkan).',
    contentWidth - 2
  ) as string[];
  doc.text(p1KetLines, leftX + 2, y);
  y += p1KetLines.length * 5.0 + 2.5;

  const p2NamaLines = doc.splitTextToSize(
    `2. Nama / Jabatan : ${spj.sekolah.namaPengurusBarang} / Pengurus Barang ${spj.sekolah.namaSekolah}`,
    contentWidth - 2
  ) as string[];
  doc.text(p2NamaLines, leftX + 2, y);
  y += p2NamaLines.length * 5.0;

  doc.text(`   NIP : ${spj.sekolah.nipPengurusBarang}`, leftX + 2, y, {
    maxWidth: contentWidth - 2,
  });
  y += 5.0;

  const p2KetLines = doc.splitTextToSize(
    '   Selanjutnya disebut sebagai PIHAK KEDUA (Yang Menerima).',
    contentWidth - 2
  ) as string[];
  doc.text(p2KetLines, leftX + 2, y);
  y += p2KetLines.length * 5.0 + 3.0;

  const dasarLines = doc.splitTextToSize(
    `Berdasarkan Nota Pesanan Nomor ${spj.nomorNotaPesanan}, PIHAK PERTAMA menyerahkan kepada PIHAK KEDUA barang/jasa dalam keadaan baik, lengkap, dan sesuai spesifikasi sebagai berikut:`,
    contentWidth
  ) as string[];
  doc.text(dasarLines, leftX, y);

  y += dasarLines.length * 5.0 + 3.5;
  y = drawItemsTable(doc, spj, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const penutupLines = doc.splitTextToSize(
    'Demikian Berita Acara Serah Terima ini dibuat untuk dipergunakan sebagai dasar pembayaran dana BOS.',
    contentWidth
  ) as string[];
  doc.text(penutupLines, leftX, y);

  y += penutupLines.length * 5.0 + 6.5;
  if (y + 42 > pageHeight - PDF_MARGIN_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  const colW = 52;
  const colGap = (contentWidth - colW * 3) / 2;
  drawSignatureBlock(
    doc,
    leftX,
    y,
    colW,
    'PIHAK PERTAMA (Penyedia),',
    spj.penerima,
    '-'
  );
  drawSignatureBlock(
    doc,
    leftX + colW + colGap,
    y,
    colW,
    'PIHAK KEDUA (Penerima),',
    spj.sekolah.namaPengurusBarang,
    spj.sekolah.nipPengurusBarang
  );
  drawSignatureBlock(
    doc,
    rightX - colW,
    y,
    colW,
    'Mengetahui, Kepala Sekolah',
    spj.sekolah.namaKepalaSekolah,
    spj.sekolah.nipKepalaSekolah
  );
}

function drawDashedLine(doc: jsPDF, x1: number, y: number, x2: number) {
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.setLineDashPattern([1.6, 1.2], 0);
  doc.line(x1, y, x2, y);
  doc.setLineDashPattern([], 0);
}

async function renderKuitansiPage(doc: jsPDF, spj: SpjDocumentPackage) {
  let y = await drawKopSurat(doc, spj);
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const s = spj.sekolah;

  // Title: K U I T A N S I
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(0, 0, 0);
  doc.text('K U I T A N S I', pageWidth / 2, y + 1, { align: 'center' });

  // Top-left metadata block
  y += 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const metaRows: Array<[string, string]> = [
    ['Nomor', extractKuitansiShortNumber(spj.nomorKuitansi, spj.noBuktiBku)],
    ['Tahun Anggaran', s.tahunAnggaran],
    ['Nomor Bukti', spj.noBuktiBku],
    ['Kode Rekening', spj.kodeRekening],
  ];
  for (const [label, val] of metaRows) {
    doc.text(label, leftX, y);
    doc.text(':', leftX + 36, y);
    doc.text(val, leftX + 40, y);
    y += 5.6;
  }
  drawDashedLine(doc, leftX, y - 1.4, leftX + 82);

  // Body lines with dashed underlines
  y += 9.5;
  doc.setFontSize(10);
  const colonX = leftX + 38;
  const valX = leftX + 42;
  const valMaxW = rightX - valX - 2;

  doc.text('Telah terima dari', leftX, y);
  doc.text(':', colonX, y);
  const terimaLines = doc.splitTextToSize(`Bendahara BOS ${s.namaSekolah}`, valMaxW) as string[];
  doc.text(terimaLines, valX, y);
  const terimaEndY = y + (terimaLines.length - 1) * 5.0 + 2.0;
  drawDashedLine(doc, valX, terimaEndY, rightX);

  y = terimaEndY + 7.5;
  doc.text('Uang sejumlah', leftX, y);
  doc.text(':', colonX, y);
  doc.setFont('helvetica', 'bolditalic');
  const terbilangLines = doc.splitTextToSize(spj.terbilang, valMaxW) as string[];
  doc.text(terbilangLines, valX, y);
  const terbilangEndY = y + (terbilangLines.length - 1) * 5.0 + 2.0;
  drawDashedLine(doc, valX, terbilangEndY, rightX);

  y = terbilangEndY + 7.5;
  doc.setFont('helvetica', 'normal');
  doc.text('Untuk Pembayaran', leftX, y);
  doc.text(':', colonX, y);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, valMaxW) as string[];
  doc.text(uraianLines, valX, y);
  const uraianEndY = y + (uraianLines.length - 1) * 5.0 + 2.0;
  drawDashedLine(doc, valX, uraianEndY, rightX);

  // Skewed Parallelogram Amount Box: Terbilang : [ Rp. 2.500.000 ]
  y = uraianEndY + 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Terbilang', leftX, y + 6.8);
  doc.text(':', leftX + 22, y + 6.8);

  const boxX = leftX + 27;
  const boxW = 54;
  const boxH = 10.5;
  const skew = 2.8;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.lines(
    [
      [boxW, 0],
      [-skew, boxH],
      [-boxW, 0],
    ],
    boxX + skew,
    y,
    [1, 1],
    'S',
    true
  );
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(formatRupiahDot(spj.jumlahBruto), boxX + boxW / 2 + skew / 2, y + 7.0, {
    align: 'center',
  });

  // 3-Column Signatures within 25.4 mm margins (contentWidth = 164.2 mm)
  y += 22;
  const col1X = leftX;
  const col2X = leftX + 56;
  const col3X = leftX + 112;

  const kotaTtd = (s.kecamatan || s.kabupaten || '')
    .replace(/^(Kecamatan|Kec\.)\s+/i, '')
    .replace(/^Kab\.\s*/i, '');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`${kotaTtd}, ${formatTanggalSlash(spj.tanggalKuitansi)}`, col3X, y, {
    maxWidth: rightX - col3X,
  });

  y += 8.5;
  doc.text('Setuju bayar', col1X, y);
  doc.text(/UPT/i.test(s.namaSekolah) ? 'Kepala UPT,' : 'Kepala Sekolah,', col1X, y + 5.2);

  doc.text(
    `Lunas Bayar : ${formatTanggalSlash(spj.tanggalLunasBayar || spj.tanggalKuitansi)}`,
    col2X,
    y
  );
  doc.text('Bendahara BOSP,', col2X, y + 5.2);

  doc.text('Yang Menerima,', col3X, y + 5.2);

  const nameY = y + 27;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  doc.text(s.namaKepalaSekolah, col1X, nameY, { maxWidth: 52 });
  doc.setLineWidth(0.35);
  doc.line(
    col1X,
    nameY + 1.2,
    col1X + Math.min(52, Math.max(38, doc.getTextWidth(s.namaKepalaSekolah))),
    nameY + 1.2
  );

  doc.text(s.namaBendahara, col2X, nameY, { maxWidth: 52 });
  doc.line(
    col2X,
    nameY + 1.2,
    col2X + Math.min(52, Math.max(38, doc.getTextWidth(s.namaBendahara))),
    nameY + 1.2
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(spj.penerima, col3X, nameY, { maxWidth: rightX - col3X });
  drawDashedLine(doc, col3X, nameY + 1.6, rightX);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`NIP. ${s.nipKepalaSekolah}`, col1X, nameY + 5.6, { maxWidth: 52 });
  doc.text(`NIP. ${s.nipBendahara}`, col2X, nameY + 5.6, { maxWidth: 52 });
}

async function renderFakturBelanjaPage(doc: jsPDF, spj: SpjDocumentPackage) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const contentWidth = rightX - leftX; // 164.2 mm pada F4
  const topY = PDF_MARGIN_MM;
  const nomorFaktur = resolveNomorFaktur(spj);
  const tanggalFaktur = spj.tanggalFaktur || spj.tanggalBast;

  // Header Penyedia (kiri) & Identitas Faktur (kanan)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('PENYEDIA BARANG / JASA', leftX, topY + 2.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const vendorLines = doc.splitTextToSize(spj.penerima.toUpperCase(), 76) as string[];
  doc.text(vendorLines, leftX, topY + 8.0);
  const vendorEndY = topY + 8.0 + (vendorLines.length - 1) * 5.0;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const addrLines = doc.splitTextToSize(spj.alamatPenerima || '-', 76) as string[];
  doc.text(addrLines, leftX, vendorEndY + 4.4);
  const addrEndY = vendorEndY + 4.4 + (addrLines.length - 1) * 4.0;
  doc.text(
    `NPWP: ${spj.npwpPenerima && spj.npwpPenerima !== '-' ? spj.npwpPenerima : 'Non-NPWP'}`,
    leftX,
    addrEndY + 4.2
  );

  // Kanan: Judul FAKTUR BELANJA & metadata (anak judul 8pt)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 0, 0);
  doc.text('FAKTUR BELANJA', rightX, topY + 4.2, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(`No. Faktur : ${nomorFaktur}`, rightX, topY + 9.8, { align: 'right' });
  doc.text(`Tanggal : ${formatTanggalIndonesia(tanggalFaktur)}`, rightX, topY + 14.2, {
    align: 'right',
  });
  doc.text(`Ref. Nota Pesanan : ${spj.nomorNotaPesanan}`, rightX, topY + 18.6, {
    align: 'right',
  });
  doc.text(`No. Bukti BKU : ${spj.noBuktiBku}`, rightX, topY + 23.0, { align: 'right' });

  let y = Math.max(addrEndY + 8.0, topY + 26.8);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.85);
  doc.line(leftX, y, rightX, y);

  // Kotak Kepada Yth & Keperluan Transaksi
  y += 5.5;
  doc.setFillColor(248, 248, 248);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  const kepadaNameLines = doc.splitTextToSize(
    `Bendahara BOSP ${spj.sekolah.namaSekolah}`,
    contentWidth / 2 - 6
  ) as string[];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth / 2 - 6) as string[];
  doc.setFontSize(8);
  const schoolAddr = [spj.sekolah.alamat, spj.sekolah.kabupaten].filter(Boolean).join(', ');
  const schoolAddrLines = doc.splitTextToSize(schoolAddr, contentWidth / 2 - 6) as string[];
  const rightMetaLines = doc.splitTextToSize(
    `Keg: ${spj.kodeKegiatan}  |  Rek: ${spj.kodeRekening}`,
    contentWidth / 2 - 6
  ) as string[];

  const addrStartOffset = 10.6 + kepadaNameLines.length * 4.5;
  const leftBlockH = addrStartOffset + schoolAddrLines.length * 3.8 + 6.5;
  const rightBlockH = 10.6 + uraianLines.length * 4.5 + rightMetaLines.length * 3.8 + 3.2;
  const infoBoxH = Math.max(28, leftBlockH, rightBlockH);
  doc.rect(leftX, y, contentWidth, infoBoxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('KEPADA YTH.', leftX + 3, y + 5.5);
  doc.text('KEPERLUAN / URAIAN TRANSAKSI', leftX + contentWidth / 2 + 2, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(kepadaNameLines, leftX + 3, y + 10.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(schoolAddrLines, leftX + 3, y + addrStartOffset);
  doc.text(
    `NPSN: ${spj.sekolah.npsn}  |  TA ${spj.sekolah.tahunAnggaran}`,
    leftX + 3,
    y + infoBoxH - 2.8
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(uraianLines, leftX + contentWidth / 2 + 2, y + 10.6);
  doc.setFontSize(8);
  doc.text(
    rightMetaLines,
    leftX + contentWidth / 2 + 2,
    y + infoBoxH - 2.8 - (rightMetaLines.length - 1) * 3.8
  );

  y += infoBoxH + 6.5;
  y = drawItemsTable(doc, spj, y);

  // Ringkasan Total, Pajak & Terbilang
  const summaryW = 82;
  const summaryX = rightX - summaryW;
  const taxLines: Array<[string, number]> = [];
  if (spj.ppn > 0) taxLines.push(['PPN (11%)', spj.ppn]);
  if (spj.pph22 > 0) taxLines.push(['PPh Pasal 22', spj.pph22]);
  if (spj.pph23 > 0) taxLines.push(['PPh Pasal 23', spj.pph23]);
  if (spj.pph21 > 0) taxLines.push(['PPh Pasal 21', spj.pph21]);
  if ((spj.ppd || 0) > 0) taxLines.push(['PPD (Pajak Daerah)', spj.ppd || 0]);
  if (taxLines.length > 1) {
    const totalPajakPdf =
      spj.ppn + spj.pph21 + spj.pph22 + spj.pph23 + (spj.ppd || 0);
    taxLines.push(['Total Potongan Pajak', totalPajakPdf]);
  }

  const summaryH = 15.5 + taxLines.length * 4.4;
  if (y + summaryH + 38 > pageHeight - PDF_MARGIN_MM - 20) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  // Kiri: Terbilang
  const leftNoteMaxW = contentWidth - summaryW - 6;
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const terbilangNoteLines = doc.splitTextToSize(`Terbilang: ${spj.terbilang}`, leftNoteMaxW) as string[];
  doc.text(terbilangNoteLines, leftX, y + 5.0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const noteStartY = y + 5.0 + terbilangNoteLines.length * 4.8 + 2.2;
  const noteLines = doc.splitTextToSize(
    'Barang/jasa sebagaimana tercantum pada faktur ini telah diserahkan sesuai pesanan.',
    leftNoteMaxW
  ) as string[];
  doc.text(noteLines, leftX, noteStartY);
  const leftNoteTotalH = noteStartY - y + noteLines.length * 4.8;

  // Kanan: Kotak Total (seluruh tulisan 8pt)
  doc.setFillColor(248, 248, 248);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(summaryX, y, summaryW, summaryH, 'FD');

  let sy = y + 5.0;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text('Subtotal / Bruto', summaryX + 3, sy);
  doc.text(formatRupiah(spj.jumlahBruto), rightX - 3, sy, { align: 'right' });

  for (const [label, val] of taxLines) {
    sy += 4.4;
    doc.text(label, summaryX + 3, sy);
    doc.text(formatRupiah(val), rightX - 3, sy, { align: 'right' });
  }

  sy += 2.6;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(summaryX + 2, sy, rightX - 2, sy);
  sy += 4.4;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const hasNettoDiff = spj.jumlahNetto !== spj.jumlahBruto;
  doc.text(hasNettoDiff ? 'Total Dibayar (Netto)' : 'Total Tagihan Faktur', summaryX + 3, sy);
  doc.text(formatRupiah(hasNettoDiff ? spj.jumlahNetto : spj.jumlahBruto), rightX - 3, sy, {
    align: 'right',
  });

  y += Math.max(summaryH, leftNoteTotalH, 22) + 12;
  if (y + 38 > pageHeight - PDF_MARGIN_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  drawSignatureBlock(
    doc,
    leftX,
    y,
    70,
    'Penerima / Bendahara BOSP,',
    spj.sekolah.namaBendahara,
    spj.sekolah.nipBendahara
  );
  drawSignatureBlock(
    doc,
    rightX - 70,
    y,
    70,
    'Hormat Kami / Penyedia,',
    spj.penerima,
    '-'
  );
}

async function renderFakturHonorariumPage(doc: jsPDF, spj: SpjDocumentPackage) {
  let y = await drawKopSurat(doc, spj);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const contentWidth = rightX - leftX; // 164.2 mm pada F4
  const maxContentBottomY = pageHeight - PDF_MARGIN_MM - 4;
  const nomorDoc = resolveNomorFaktur(spj);
  const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(0, 0, 0);
  doc.text('DAFTAR PENERIMAAN HONORARIUM', pageWidth / 2, y, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${nomorDoc}  |  No. Bukti BKU: ${spj.noBuktiBku}`, pageWidth / 2, y + 5.2, {
    align: 'center',
  });

  y += 12.0;
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
  doc.text('Kegiatan / Uraian', leftX, y);
  doc.text(':', leftX + 36, y);
  doc.setFont('helvetica', 'bold');
  doc.text(uraianLines, leftX + 40, y);
  y += uraianLines.length * 4.9 + 1.8;

  doc.setFont('helvetica', 'normal');
  doc.text('Kode Keg. / Rek.', leftX, y);
  doc.text(':', leftX + 36, y);
  doc.text(
    `${spj.kodeKegiatan}  /  ${spj.kodeRekening}  (TA ${spj.sekolah.tahunAnggaran})`,
    leftX + 40,
    y,
    { maxWidth: contentWidth - 40 }
  );
  y += 5.4;

  doc.text('Tanggal Bayar', leftX, y);
  doc.text(':', leftX + 36, y);
  doc.text(formatTanggalIndonesia(tanggalDoc), leftX + 40, y);
  y += 7.5;

  const fixedHonW = 7.5 + 18 + 13 + 21.5 + 22.5 + 18 + 22.5 + 18; // 141.0
  const namaHonW = contentWidth - fixedHonW; // 23.2 mm pada F4
  const cols = [
    { label: 'No', x: leftX, w: 7.5, align: 'center' as const },
    { label: 'Nama Penerima', x: leftX + 7.5, w: namaHonW, align: 'left' as const },
    { label: 'Jabatan / Tugas', x: leftX + 7.5 + namaHonW, w: 18, align: 'left' as const },
    { label: 'Vol', x: leftX + 25.5 + namaHonW, w: 13, align: 'center' as const },
    { label: 'Besaran', x: leftX + 38.5 + namaHonW, w: 21.5, align: 'right' as const },
    { label: 'Bruto', x: leftX + 60 + namaHonW, w: 22.5, align: 'right' as const },
    { label: 'PPh 21', x: leftX + 82.5 + namaHonW, w: 18, align: 'right' as const },
    { label: 'Netto', x: leftX + 100.5 + namaHonW, w: 22.5, align: 'right' as const },
    { label: 'Tanda Tangan', x: leftX + 123 + namaHonW, w: 18, align: 'center' as const },
  ];

  const drawHeader = (headerY: number) => {
    const headerH = 14;
    doc.setFillColor(242, 242, 242);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(leftX, headerY, contentWidth, headerH, 'FD');
    let hcx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      hcx += cols[i].w;
      doc.line(hcx, headerY, hcx, headerY + headerH);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    for (const c of cols) {
      const tx =
        c.align === 'center'
          ? c.x + c.w / 2
          : c.align === 'right'
            ? c.x + c.w - 1.2
            : c.x + 1.2;
      const lines = doc.splitTextToSize(c.label, c.w - 2) as string[];
      const startLineY = lines.length > 1 ? headerY + 5.6 : headerY + 8.6;
      doc.text(lines, tx, startLineY, { align: c.align });
    }
    return headerY + headerH;
  };

  y = drawHeader(y);
  doc.setFontSize(10);

  let sumItemBruto = 0;
  let sumItemPph21 = 0;

  spj.items.forEach((item, idx) => {
    const namaLines = doc.splitTextToSize(
      item.namaBarang || spj.penerima,
      cols[1].w - 2.4
    ) as string[];
    const jabatanText = item.jabatanPeran?.trim()
      ? item.spesifikasi && item.spesifikasi !== '-'
        ? `${item.jabatanPeran} (${item.spesifikasi})`
        : item.jabatanPeran
      : item.spesifikasi && item.spesifikasi !== '-'
        ? item.spesifikasi
        : '-';
    const jabLines = doc.splitTextToSize(jabatanText, cols[2].w - 2.4) as string[];
    const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, cols[3].w - 1.5) as string[];
    const rowLines = Math.max(namaLines.length, jabLines.length, volLines.length, 1);
    const rowHeight = Math.max(12.5, rowLines * 4.8 + 4.2);

    if (y + rowHeight > maxContentBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawHeader(PDF_MARGIN_MM);
      doc.setFontSize(10);
    }

    const rowBruto = Math.max(0, Math.round(item.jumlah || 0));
    const rowPph21 = Math.max(0, Math.round(Number(item.pajakPph21) || 0));
    const rowNetto = Math.max(0, rowBruto - rowPph21);
    sumItemBruto += rowBruto;
    sumItemPph21 += rowPph21;

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    doc.rect(leftX, y, contentWidth, rowHeight);
    let cx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      cx += cols[i].w;
      doc.line(cx, y, cx, y + rowHeight);
    }

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 6.2, { align: 'center' });
    doc.text(namaLines, cols[1].x + 1.2, y + 5.8);
    doc.text(jabLines, cols[2].x + 1.2, y + 5.8);
    doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.8, { align: 'center' });
    doc.text(formatRupiah(item.hargaSatuan), cols[4].x + cols[4].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: cols[4].w - 2.2,
    });
    doc.text(formatRupiah(rowBruto), cols[5].x + cols[5].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: cols[5].w - 2.2,
    });
    doc.text(formatRupiah(rowPph21), cols[6].x + cols[6].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: cols[6].w - 2.2,
    });
    doc.setFont('helvetica', 'bold');
    doc.text(formatRupiah(rowNetto), cols[7].x + cols[7].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: cols[7].w - 2.2,
    });

    // Tanda tangan zig-zag (1. ..... kiri, 2. ..... kanan)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const sigX = idx % 2 === 0 ? cols[8].x + 1.2 : cols[8].x + 5.5;
    doc.text(`${idx + 1}. ...`, sigX, y + rowHeight - 2.6, { maxWidth: cols[8].w - 2 });

    y += rowHeight;
  });

  if (y + 10.5 > maxContentBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM;
  }

  const totalBruto = sumItemBruto > 0 ? sumItemBruto : spj.jumlahBruto;
  const totalPph21 = sumItemPph21 > 0 ? sumItemPph21 : spj.pph21;
  const totalNetto = Math.max(0, totalBruto - totalPph21);

  doc.setFillColor(245, 245, 245);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, contentWidth, 10.5, 'FD');
  let tcx = leftX;
  for (let i = 0; i < cols.length - 1; i++) {
    tcx += cols[i].w;
    if (i >= 4) doc.line(tcx, y, tcx, y + 10.5);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('JUMLAH TOTAL', cols[4].x + cols[4].w - 1.2, y + 6.9, { align: 'right' });
  doc.text(formatRupiah(totalBruto), cols[5].x + cols[5].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: cols[5].w - 2.2,
  });
  doc.text(formatRupiah(totalPph21), cols[6].x + cols[6].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: cols[6].w - 2.2,
  });
  doc.text(formatRupiah(totalNetto), cols[7].x + cols[7].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: cols[7].w - 2.2,
  });

  y += 14.5;
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const honTerbLines = doc.splitTextToSize(`Terbilang: ${terbilang(totalBruto)}`, contentWidth) as string[];
  doc.text(honTerbLines, leftX, y);
  y += honTerbLines.length * 5.0 + 1.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const honNetLines = doc.splitTextToSize(
    `Total Diterima Bersih (Netto): ${formatRupiah(totalNetto)} (Potongan PPh 21: ${formatRupiah(totalPph21)})`,
    contentWidth
  ) as string[];
  doc.text(honNetLines, leftX, y);

  y += honNetLines.length * 5.0 + 8;
  if (y + 40 > pageHeight - PDF_MARGIN_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  drawSignatureBlock(
    doc,
    leftX,
    y,
    70,
    'Mengetahui / Setuju Bayar, Kepala Sekolah',
    spj.sekolah.namaKepalaSekolah,
    spj.sekolah.nipKepalaSekolah
  );
  drawSignatureBlock(
    doc,
    rightX - 70,
    y,
    70,
    `Lunas Bayar ${formatTanggalSlash(tanggalDoc)}, Bendahara BOSP`,
    spj.sekolah.namaBendahara,
    spj.sekolah.nipBendahara
  );
}

async function renderFakturSppdPage(doc: jsPDF, spj: SpjDocumentPackage) {
  let y = await drawKopSurat(doc, spj);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const contentWidth = rightX - leftX; // 164.2 mm pada F4
  const maxContentBottomY = pageHeight - PDF_MARGIN_MM - 4;
  const nomorDoc = resolveNomorFaktur(spj);
  const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text('DAFTAR PENERIMAAN BIAYA PERJALANAN DINAS (SPPD)', pageWidth / 2, y, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${nomorDoc}  |  No. Bukti BKU: ${spj.noBuktiBku}`, pageWidth / 2, y + 5.2, {
    align: 'center',
  });

  y += 12.0;
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
  doc.text('Keperluan / Tugas', leftX, y);
  doc.text(':', leftX + 36, y);
  doc.setFont('helvetica', 'bold');
  doc.text(uraianLines, leftX + 40, y);
  y += uraianLines.length * 4.9 + 1.8;

  doc.setFont('helvetica', 'normal');
  doc.text('Kode Keg. / Rek.', leftX, y);
  doc.text(':', leftX + 36, y);
  doc.text(
    `${spj.kodeKegiatan}  /  ${spj.kodeRekening}  (TA ${spj.sekolah.tahunAnggaran})`,
    leftX + 40,
    y,
    { maxWidth: contentWidth - 40 }
  );
  y += 5.4;

  doc.text('Tanggal Bayar', leftX, y);
  doc.text(':', leftX + 36, y);
  doc.text(formatTanggalIndonesia(tanggalDoc), leftX + 40, y);
  y += 7.5;

  const fixedSppdW = 8 + 33 + 16 + 23 + 25 + 22; // 127
  const tujuanSppdW = contentWidth - fixedSppdW; // 37.2 mm pada F4
  const cols = [
    { label: 'No', x: leftX, w: 8, align: 'center' as const },
    { label: 'Nama Pelaksana / NIP', x: leftX + 8, w: 33, align: 'left' as const },
    {
      label: 'Tujuan & Rincian Biaya',
      x: leftX + 41,
      w: tujuanSppdW,
      align: 'left' as const,
    },
    {
      label: 'Lama / Vol',
      x: leftX + 41 + tujuanSppdW,
      w: 16,
      align: 'center' as const,
    },
    {
      label: 'Tarif Satuan',
      x: leftX + 57 + tujuanSppdW,
      w: 23,
      align: 'right' as const,
    },
    {
      label: 'Jumlah Diterima',
      x: leftX + 80 + tujuanSppdW,
      w: 25,
      align: 'right' as const,
    },
    {
      label: 'Tanda Tangan',
      x: leftX + 105 + tujuanSppdW,
      w: 22,
      align: 'center' as const,
    },
  ];

  const drawHeader = (headerY: number) => {
    const headerH = 14;
    doc.setFillColor(242, 242, 242);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(leftX, headerY, contentWidth, headerH, 'FD');
    let hcx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      hcx += cols[i].w;
      doc.line(hcx, headerY, hcx, headerY + headerH);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    for (const c of cols) {
      const tx =
        c.align === 'center'
          ? c.x + c.w / 2
          : c.align === 'right'
            ? c.x + c.w - 1.5
            : c.x + 1.5;
      const lines = doc.splitTextToSize(c.label, c.w - 2) as string[];
      const startLineY = lines.length > 1 ? headerY + 5.6 : headerY + 8.6;
      doc.text(lines, tx, startLineY, { align: c.align });
    }
    return headerY + headerH;
  };

  y = drawHeader(y);
  doc.setFontSize(10);

  let sumSppd = 0;

  spj.items.forEach((item, idx) => {
    const pelaksanaText = item.nipGolongan?.trim()
      ? `${item.namaBarang || spj.penerima}\nNIP/Gol: ${item.nipGolongan}`
      : item.namaBarang || spj.penerima;
    const tujuanParts = [
      item.tujuanTanggal?.trim() || '',
      item.spesifikasi && item.spesifikasi !== '-' ? item.spesifikasi : '',
    ].filter(Boolean);
    const tujuanText = tujuanParts.length > 0 ? tujuanParts.join(' — ') : spj.uraianKegiatan;

    const pelaksanaLines = doc.splitTextToSize(pelaksanaText, cols[1].w - 3) as string[];
    const tujuanLines = doc.splitTextToSize(tujuanText, cols[2].w - 3) as string[];
    const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, cols[3].w - 2) as string[];
    const rowLines = Math.max(pelaksanaLines.length, tujuanLines.length, volLines.length, 1);
    const rowHeight = Math.max(12.5, rowLines * 4.8 + 4.2);

    if (y + rowHeight > maxContentBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawHeader(PDF_MARGIN_MM);
      doc.setFontSize(10);
    }

    const rowAmount = Math.max(0, Math.round(item.jumlah || 0));
    sumSppd += rowAmount;

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    doc.rect(leftX, y, contentWidth, rowHeight);
    let cx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      cx += cols[i].w;
      doc.line(cx, y, cx, y + rowHeight);
    }

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 6.2, { align: 'center' });
    doc.text(pelaksanaLines, cols[1].x + 1.5, y + 5.8);
    doc.text(tujuanLines, cols[2].x + 1.5, y + 5.8);
    doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.8, { align: 'center' });
    doc.text(formatRupiah(item.hargaSatuan), cols[4].x + cols[4].w - 1.5, y + 6.2, {
      align: 'right',
      maxWidth: cols[4].w - 2.5,
    });
    doc.setFont('helvetica', 'bold');
    doc.text(formatRupiah(rowAmount), cols[5].x + cols[5].w - 1.5, y + 6.2, {
      align: 'right',
      maxWidth: cols[5].w - 2.5,
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const sigX = idx % 2 === 0 ? cols[6].x + 1.5 : cols[6].x + 7.0;
    doc.text(`${idx + 1}. ...`, sigX, y + rowHeight - 2.6, { maxWidth: cols[6].w - 2 });

    y += rowHeight;
  });

  if (y + 10.5 > maxContentBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM;
  }

  const totalSppd = sumSppd > 0 ? sumSppd : spj.jumlahBruto;

  doc.setFillColor(245, 245, 245);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, contentWidth, 10.5, 'FD');
  let tcx = leftX;
  for (let i = 0; i < cols.length - 1; i++) {
    tcx += cols[i].w;
    if (i >= 4) doc.line(tcx, y, tcx, y + 10.5);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('TOTAL BIAYA PERJALANAN DINAS (SPPD)', cols[4].x + cols[4].w - 1.5, y + 6.9, {
    align: 'right',
  });
  doc.text(formatRupiah(totalSppd), cols[5].x + cols[5].w - 1.5, y + 6.9, {
    align: 'right',
    maxWidth: cols[5].w - 2.5,
  });

  y += 14.5;
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const sppdTerbLines = doc.splitTextToSize(`Terbilang: ${terbilang(totalSppd)}`, contentWidth) as string[];
  doc.text(sppdTerbLines, leftX, y);
  y += sppdTerbLines.length * 5.0 + 1.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const sppdNoteLines = doc.splitTextToSize(
    'Biaya perjalanan dinas telah dibayarkan sesuai bukti pengeluaran riil / surat tugas (bebas potongan pajak).',
    contentWidth
  ) as string[];
  doc.text(sppdNoteLines, leftX, y);

  y += sppdNoteLines.length * 5.0 + 8;
  if (y + 40 > pageHeight - PDF_MARGIN_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  drawSignatureBlock(
    doc,
    leftX,
    y,
    70,
    'Mengetahui / KPA, Kepala Sekolah',
    spj.sekolah.namaKepalaSekolah,
    spj.sekolah.nipKepalaSekolah
  );
  drawSignatureBlock(
    doc,
    rightX - 70,
    y,
    70,
    `Lunas Bayar ${formatTanggalSlash(tanggalDoc)}, Bendahara BOSP`,
    spj.sekolah.namaBendahara,
    spj.sekolah.nipBendahara
  );
}

async function drawKopSuratCompact(
  doc: jsPDF,
  spj: SpjDocumentPackage,
  topY = 18
): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const s = spj.sekolah;
  const [kopLine1, kopLine2] = splitKopDinasLines(s);

  const logoSize = 16;
  if (s.logoKiri) {
    const leftImg = await dataUrlToPng(s.logoKiri, 180, 180);
    if (leftImg) {
      doc.addImage(leftImg, 'PNG', leftX, topY, logoSize, logoSize);
    }
  }
  if (s.logoKanan) {
    const rightImg = await dataUrlToPng(s.logoKanan, 180, 180);
    if (rightImg) {
      doc.addImage(rightImg, 'PNG', rightX - logoSize, topY, logoSize, logoSize);
    }
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.0);
  doc.setTextColor(0, 0, 0);
  doc.text(kopLine1, pageWidth / 2, topY + 2.6, { align: 'center' });
  doc.text(kopLine2, pageWidth / 2, topY + 6.5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.8);
  doc.setTextColor(0, 0, 0);
  doc.text(s.namaSekolah.toUpperCase(), pageWidth / 2, topY + 11.2, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(0, 0, 0);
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

  if (addrLine1) {
    doc.text(`Alamat : ${addrLine1}`, pageWidth / 2, topY + 14.9, { align: 'center' });
  }
  if (addrLine2) {
    doc.text(addrLine2, pageWidth / 2, topY + 18.2, { align: 'center' });
  }

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.8);
  doc.line(leftX, topY + 20.6, rightX, topY + 20.6);
  doc.setLineWidth(0.3);
  doc.line(leftX, topY + 21.5, rightX, topY + 21.5);

  return topY + 24.8;
}

function drawSignatureBlockCompact(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  title: string,
  name: string,
  nip: string
) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const titleLines = doc.splitTextToSize(title, width + 6) as string[];
  doc.text(titleLines, x + width / 2, y, { align: 'center' });
  const extraTitleH = Math.max(0, titleLines.length - 1) * 4.2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const nameY = y + 20.5 + extraTitleH;
  doc.text(name, x + width / 2, nameY, { align: 'center', maxWidth: width });
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(x + 3, nameY + 1.1, x + width - 3, nameY + 1.1);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(nip && nip !== '-' ? `NIP. ${nip}` : 'Rekanan / Penyedia', x + width / 2, nameY + 5.2, {
    align: 'center',
    maxWidth: width + 6,
  });
}

async function renderKuitansiFakturSinglePage(
  doc: jsPDF,
  spj: SpjDocumentPackage,
  fmt: FakturFormat
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const contentWidth = rightX - leftX; // 164.2 mm pada F4
  const maxBottomY = pageHeight - 12; // 318 mm pada F4 agar muat tanda tangan penuh 1 lembar
  const s = spj.sekolah;

  // =========================================================
  // BAGIAN ATAS: KUITANSI (dengan Kop Surat ringkas)
  // =========================================================
  let y = await drawKopSuratCompact(doc, spj, 12);

  // Garis tipis pemisah di atas judul KUITANSI
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.line(leftX, y - 0.8, rightX, y - 0.8);

  y += 3.8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text('K U I T A N S I', pageWidth / 2, y, { align: 'center' });

  y += 6.0;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const metaRows: Array<[string, string]> = [
    ['Nomor', extractKuitansiShortNumber(spj.nomorKuitansi, spj.noBuktiBku)],
    ['Tahun Anggaran', s.tahunAnggaran],
    ['Nomor Bukti', spj.noBuktiBku],
    ['Kode Rekening', spj.kodeRekening],
  ];
  for (const [label, val] of metaRows) {
    doc.text(label, leftX, y);
    doc.text(':', leftX + 34, y);
    doc.text(val, leftX + 38, y);
    y += 4.4;
  }
  drawDashedLine(doc, leftX, y - 1.0, leftX + 78);

  y += 4.5;
  doc.setFontSize(10);
  const colonX = leftX + 38;
  const valX = leftX + 42;
  const valMaxW = rightX - valX - 1;

  doc.text('Telah terima dari', leftX, y);
  doc.text(':', colonX, y);
  const terimaLines = doc.splitTextToSize(`Bendahara BOS ${s.namaSekolah}`, valMaxW) as string[];
  doc.text(terimaLines, valX, y);
  const terimaEndY = y + (terimaLines.length - 1) * 4.4 + 1.5;
  drawDashedLine(doc, valX, terimaEndY, rightX);

  y = terimaEndY + 4.5;
  doc.text('Uang sejumlah', leftX, y);
  doc.text(':', colonX, y);
  doc.setFont('helvetica', 'bolditalic');
  const terbilangLines = doc.splitTextToSize(spj.terbilang, valMaxW) as string[];
  doc.text(terbilangLines, valX, y);
  const terbilangEndY = y + (terbilangLines.length - 1) * 4.4 + 1.5;
  drawDashedLine(doc, valX, terbilangEndY, rightX);

  y = terbilangEndY + 4.5;
  doc.setFont('helvetica', 'normal');
  doc.text('Untuk Pembayaran', leftX, y);
  doc.text(':', colonX, y);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, valMaxW) as string[];
  doc.text(uraianLines, valX, y);
  const uraianEndY = y + (uraianLines.length - 1) * 4.4 + 1.5;
  drawDashedLine(doc, valX, uraianEndY, rightX);

  // Kotak Terbilang Rp
  y = uraianEndY + 3.8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Terbilang', leftX, y + 5.6);
  doc.text(':', leftX + 21, y + 5.6);

  const boxX = leftX + 26;
  const boxW = 50;
  const boxH = 8.4;
  const skew = 2.2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.lines(
    [
      [boxW, 0],
      [-skew, boxH],
      [-boxW, 0],
    ],
    boxX + skew,
    y,
    [1, 1],
    'S',
    true
  );
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(formatRupiahDot(spj.jumlahBruto), boxX + boxW / 2 + skew / 2, y + 5.8, {
    align: 'center',
  });

  // Tanda tangan Kuitansi (3 kolom, ruang tanda tangan diperlebar)
  y += boxH + 4.5;
  const col1X = leftX;
  const col2X = leftX + 55;
  const col3X = leftX + 112;
  const kotaTtd = (s.kecamatan || s.kabupaten || '')
    .replace(/^(Kecamatan|Kec\.)\s+/i, '')
    .replace(/^Kab\.\s*/i, '');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`${kotaTtd}, ${formatTanggalSlash(spj.tanggalKuitansi)}`, col3X, y, {
    maxWidth: rightX - col3X,
  });

  y += 4.5;
  doc.text('Setuju bayar', col1X, y);
  doc.text(/UPT/i.test(s.namaSekolah) ? 'Kepala UPT,' : 'Kepala Sekolah,', col1X, y + 4.3);

  doc.text(
    `Lunas Bayar : ${formatTanggalSlash(spj.tanggalLunasBayar || spj.tanggalKuitansi)}`,
    col2X,
    y
  );
  doc.text('Bendahara BOSP,', col2X, y + 4.3);
  doc.text('Yang Menerima,', col3X, y + 4.3);

  const kuitansiNameY = y + 24.0;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  doc.text(s.namaKepalaSekolah, col1X, kuitansiNameY, { maxWidth: 52 });
  doc.setLineWidth(0.35);
  doc.line(
    col1X,
    kuitansiNameY + 1.0,
    col1X + Math.min(52, Math.max(36, doc.getTextWidth(s.namaKepalaSekolah))),
    kuitansiNameY + 1.0
  );

  doc.text(s.namaBendahara, col2X, kuitansiNameY, { maxWidth: 52 });
  doc.line(
    col2X,
    kuitansiNameY + 1.0,
    col2X + Math.min(52, Math.max(36, doc.getTextWidth(s.namaBendahara))),
    kuitansiNameY + 1.0
  );

  doc.text(spj.penerima, col3X, kuitansiNameY, { maxWidth: rightX - col3X });
  drawDashedLine(doc, col3X, kuitansiNameY + 1.3, rightX);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`NIP. ${s.nipKepalaSekolah}`, col1X, kuitansiNameY + 4.5, { maxWidth: 52 });
  doc.text(`NIP. ${s.nipBendahara}`, col2X, kuitansiNameY + 4.5, { maxWidth: 52 });

  // =========================================================
  // GARIS PEMISAH ANTARA KUITANSI (ATAS) & FAKTUR (BAWAH)
  // =========================================================
  const dividerY = kuitansiNameY + 6.8;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.line(leftX, dividerY, rightX, dividerY);

  y = dividerY + 4.5;

  // =========================================================
  // BAGIAN BAWAH: FAKTUR (di lembar yang sama)
  // =========================================================
  const nomorFaktur = resolveNomorFaktur(spj);

  if (fmt === 'honorarium') {
    const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text('DAFTAR PENERIMAAN HONORARIUM', pageWidth / 2, y, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`Nomor: ${nomorFaktur}  |  No. Bukti BKU: ${spj.noBuktiBku}`, pageWidth / 2, y + 4.5, {
      align: 'center',
    });

    y += 9.2;
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const hUraian = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
    doc.text('Kegiatan / Uraian :', leftX, y);
    doc.setFont('helvetica', 'bold');
    doc.text(hUraian, leftX + 38, y);
    y += hUraian.length * 4.5 + 1.2;
    doc.setFont('helvetica', 'normal');
    const hMetaLines = doc.splitTextToSize(
      `Kode: ${spj.kodeKegiatan} / ${spj.kodeRekening} (TA ${s.tahunAnggaran})   |   Tgl Bayar: ${formatTanggalIndonesia(tanggalDoc)}`,
      contentWidth
    ) as string[];
    doc.text(hMetaLines, leftX, y);
    y += hMetaLines.length * 4.5 + 1.5;

    const fixedHonW = 7.5 + 18 + 13 + 21.5 + 22.5 + 18 + 22.5 + 18; // 141.0
    const namaHonW = contentWidth - fixedHonW; // 23.2 mm pada F4
    const cols = [
      { label: 'No', x: leftX, w: 7.5, align: 'center' as const },
      { label: 'Nama Penerima', x: leftX + 7.5, w: namaHonW, align: 'left' as const },
      { label: 'Jabatan / Tugas', x: leftX + 7.5 + namaHonW, w: 18, align: 'left' as const },
      { label: 'Vol', x: leftX + 25.5 + namaHonW, w: 13, align: 'center' as const },
      { label: 'Besaran', x: leftX + 38.5 + namaHonW, w: 21.5, align: 'right' as const },
      { label: 'Bruto', x: leftX + 60 + namaHonW, w: 22.5, align: 'right' as const },
      { label: 'PPh 21', x: leftX + 82.5 + namaHonW, w: 18, align: 'right' as const },
      { label: 'Netto', x: leftX + 100.5 + namaHonW, w: 22.5, align: 'right' as const },
      { label: 'Tanda Tangan', x: leftX + 123 + namaHonW, w: 18, align: 'center' as const },
    ];

    const drawHonHeader = (hy: number) => {
      const headerH = 12.5;
      doc.setFillColor(242, 242, 242);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.rect(leftX, hy, contentWidth, headerH, 'FD');
      let hcx = leftX;
      for (let i = 0; i < cols.length - 1; i++) {
        hcx += cols[i].w;
        doc.line(hcx, hy, hcx, hy + headerH);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      for (const c of cols) {
        const tx =
          c.align === 'center'
            ? c.x + c.w / 2
            : c.align === 'right'
              ? c.x + c.w - 1.2
              : c.x + 1.2;
        const lines = doc.splitTextToSize(c.label, c.w - 2) as string[];
        const startLineY = lines.length > 1 ? hy + 5.0 : hy + 7.8;
        doc.text(lines, tx, startLineY, { align: c.align });
      }
      return hy + headerH;
    };

    y = drawHonHeader(y);
    doc.setFontSize(10);
    let sumBruto = 0;
    let sumPph21 = 0;

    spj.items.forEach((item, idx) => {
      const namaLines = doc.splitTextToSize(item.namaBarang || spj.penerima, cols[1].w - 2.4) as string[];
      const jabText = item.jabatanPeran?.trim() || (item.spesifikasi && item.spesifikasi !== '-' ? item.spesifikasi : '-');
      const jabLines = doc.splitTextToSize(jabText, cols[2].w - 2.4) as string[];
      const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, cols[3].w - 1.5) as string[];
      const rowLines = Math.max(namaLines.length, jabLines.length, volLines.length, 1);
      const rowH = Math.max(10.5, rowLines * 4.5 + 3.5);

      if (y + rowH > maxBottomY - 6) {
        doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
        y = drawHonHeader(PDF_MARGIN_MM);
        doc.setFontSize(10);
      }

      const rBruto = Math.max(0, Math.round(item.jumlah || 0));
      const rPph21 = Math.max(0, Math.round(Number(item.pajakPph21) || 0));
      const rNetto = Math.max(0, rBruto - rPph21);
      sumBruto += rBruto;
      sumPph21 += rPph21;

      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.28);
      doc.rect(leftX, y, contentWidth, rowH);
      let cx = leftX;
      for (let i = 0; i < cols.length - 1; i++) {
        cx += cols[i].w;
        doc.line(cx, y, cx, y + rowH);
      }

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 5.8, { align: 'center' });
      doc.text(namaLines, cols[1].x + 1.2, y + 5.5);
      doc.text(jabLines, cols[2].x + 1.2, y + 5.5);
      doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.5, { align: 'center' });
      doc.text(formatRupiah(item.hargaSatuan), cols[4].x + cols[4].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: cols[4].w - 2.2,
      });
      doc.text(formatRupiah(rBruto), cols[5].x + cols[5].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: cols[5].w - 2.2,
      });
      doc.text(formatRupiah(rPph21), cols[6].x + cols[6].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: cols[6].w - 2.2,
      });
      doc.setFont('helvetica', 'bold');
      doc.text(formatRupiah(rNetto), cols[7].x + cols[7].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: cols[7].w - 2.2,
      });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      const sigX = idx % 2 === 0 ? cols[8].x + 1.2 : cols[8].x + 5.5;
      doc.text(`${idx + 1}. ...`, sigX, y + rowH - 2.2, { maxWidth: cols[8].w - 2 });
      y += rowH;
    });

    const totalBruto = sumBruto > 0 ? sumBruto : spj.jumlahBruto;
    const totalPph21 = sumPph21 > 0 ? sumPph21 : spj.pph21;
    const totalNetto = Math.max(0, totalBruto - totalPph21);

    if (y + 9.2 > maxBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = PDF_MARGIN_MM;
    }

    doc.setFillColor(245, 245, 245);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(leftX, y, contentWidth, 9.2, 'FD');
    let tcx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      tcx += cols[i].w;
      if (i >= 4) doc.line(tcx, y, tcx, y + 9.2);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text('JUMLAH TOTAL', cols[4].x + cols[4].w - 1.2, y + 6.2, { align: 'right' });
    doc.text(formatRupiah(totalBruto), cols[5].x + cols[5].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: cols[5].w - 2.2,
    });
    doc.text(formatRupiah(totalPph21), cols[6].x + cols[6].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: cols[6].w - 2.2,
    });
    doc.text(formatRupiah(totalNetto), cols[7].x + cols[7].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: cols[7].w - 2.2,
    });

    y += 14.0;
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const honTerbLines = doc.splitTextToSize(
      `Terbilang: ${terbilang(totalBruto)} | Netto: ${formatRupiah(totalNetto)} (PPh 21: ${formatRupiah(totalPph21)})`,
      contentWidth
    ) as string[];
    doc.text(honTerbLines, leftX, y);

    y += honTerbLines.length * 4.8 + 4.5;
    if (y + 30 > maxBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = PDF_MARGIN_MM + 4;
    }
    drawSignatureBlockCompact(
      doc,
      leftX,
      y,
      70,
      'Mengetahui / Setuju Bayar, Kepala Sekolah',
      s.namaKepalaSekolah,
      s.nipKepalaSekolah
    );
    drawSignatureBlockCompact(
      doc,
      rightX - 70,
      y,
      70,
      `Lunas Bayar ${formatTanggalSlash(tanggalDoc)}, Bendahara BOSP`,
      s.namaBendahara,
      s.nipBendahara
    );
    return;
  }

  if (fmt === 'sppd') {
    const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text('DAFTAR PENERIMAAN BIAYA PERJALANAN DINAS (SPPD)', pageWidth / 2, y, {
      align: 'center',
    });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`Nomor: ${nomorFaktur}  |  No. Bukti BKU: ${spj.noBuktiBku}`, pageWidth / 2, y + 4.5, {
      align: 'center',
    });

    y += 9.2;
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const sUraian = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
    doc.text('Keperluan / Tugas :', leftX, y);
    doc.setFont('helvetica', 'bold');
    doc.text(sUraian, leftX + 38, y);
    y += sUraian.length * 4.5 + 1.2;
    doc.setFont('helvetica', 'normal');
    const sMetaLines = doc.splitTextToSize(
      `Kode: ${spj.kodeKegiatan} / ${spj.kodeRekening} (TA ${s.tahunAnggaran})   |   Tgl Bayar: ${formatTanggalIndonesia(tanggalDoc)}`,
      contentWidth
    ) as string[];
    doc.text(sMetaLines, leftX, y);
    y += sMetaLines.length * 4.5 + 1.5;

    const fixedSppdW = 8 + 33 + 16 + 23 + 25 + 22; // 127
    const tujuanSppdW = contentWidth - fixedSppdW; // 37.2 mm pada F4
    const cols = [
      { label: 'No', x: leftX, w: 8, align: 'center' as const },
      { label: 'Nama Pelaksana / NIP', x: leftX + 8, w: 33, align: 'left' as const },
      {
        label: 'Tujuan & Rincian Biaya',
        x: leftX + 41,
        w: tujuanSppdW,
        align: 'left' as const,
      },
      {
        label: 'Lama / Vol',
        x: leftX + 41 + tujuanSppdW,
        w: 16,
        align: 'center' as const,
      },
      {
        label: 'Tarif Satuan',
        x: leftX + 57 + tujuanSppdW,
        w: 23,
        align: 'right' as const,
      },
      {
        label: 'Jumlah Diterima',
        x: leftX + 80 + tujuanSppdW,
        w: 25,
        align: 'right' as const,
      },
      {
        label: 'Tanda Tangan',
        x: leftX + 105 + tujuanSppdW,
        w: 22,
        align: 'center' as const,
      },
    ];

    const drawSppdHeader = (hy: number) => {
      const headerH = 12.5;
      doc.setFillColor(242, 242, 242);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.rect(leftX, hy, contentWidth, headerH, 'FD');
      let hcx = leftX;
      for (let i = 0; i < cols.length - 1; i++) {
        hcx += cols[i].w;
        doc.line(hcx, hy, hcx, hy + headerH);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      for (const c of cols) {
        const tx =
          c.align === 'center'
            ? c.x + c.w / 2
            : c.align === 'right'
              ? c.x + c.w - 1.5
              : c.x + 1.5;
        const lines = doc.splitTextToSize(c.label, c.w - 2) as string[];
        const startLineY = lines.length > 1 ? hy + 5.0 : hy + 7.8;
        doc.text(lines, tx, startLineY, { align: c.align });
      }
      return hy + headerH;
    };

    y = drawSppdHeader(y);
    doc.setFontSize(10);
    let sumSppd = 0;

    spj.items.forEach((item, idx) => {
      const pelaksanaText = item.nipGolongan?.trim()
        ? `${item.namaBarang || spj.penerima} (${item.nipGolongan})`
        : item.namaBarang || spj.penerima;
      const tujuanParts = [
        item.tujuanTanggal?.trim() || '',
        item.spesifikasi && item.spesifikasi !== '-' ? item.spesifikasi : '',
      ].filter(Boolean);
      const tujuanText = tujuanParts.length > 0 ? tujuanParts.join(' — ') : spj.uraianKegiatan;

      const pelaksanaLines = doc.splitTextToSize(pelaksanaText, cols[1].w - 2.5) as string[];
      const tujuanLines = doc.splitTextToSize(tujuanText, cols[2].w - 2.5) as string[];
      const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, cols[3].w - 2) as string[];
      const rowLines = Math.max(pelaksanaLines.length, tujuanLines.length, volLines.length, 1);
      const rowH = Math.max(10.5, rowLines * 4.5 + 3.5);

      if (y + rowH > maxBottomY - 6) {
        doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
        y = drawSppdHeader(PDF_MARGIN_MM);
        doc.setFontSize(10);
      }

      const rowAmount = Math.max(0, Math.round(item.jumlah || 0));
      sumSppd += rowAmount;

      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.28);
      doc.rect(leftX, y, contentWidth, rowH);
      let cx = leftX;
      for (let i = 0; i < cols.length - 1; i++) {
        cx += cols[i].w;
        doc.line(cx, y, cx, y + rowH);
      }

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 5.8, { align: 'center' });
      doc.text(pelaksanaLines, cols[1].x + 1.5, y + 5.5);
      doc.text(tujuanLines, cols[2].x + 1.5, y + 5.5);
      doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.5, { align: 'center' });
      doc.text(formatRupiah(item.hargaSatuan), cols[4].x + cols[4].w - 1.5, y + 5.8, {
        align: 'right',
        maxWidth: cols[4].w - 2.5,
      });
      doc.setFont('helvetica', 'bold');
      doc.text(formatRupiah(rowAmount), cols[5].x + cols[5].w - 1.5, y + 5.8, {
        align: 'right',
        maxWidth: cols[5].w - 2.5,
      });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      const sigX = idx % 2 === 0 ? cols[6].x + 1.5 : cols[6].x + 7.0;
      doc.text(`${idx + 1}. ...`, sigX, y + rowH - 2.2, { maxWidth: cols[6].w - 2 });
      y += rowH;
    });

    const totalSppd = sumSppd > 0 ? sumSppd : spj.jumlahBruto;

    if (y + 9.2 > maxBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = PDF_MARGIN_MM;
    }

    doc.setFillColor(245, 245, 245);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(leftX, y, contentWidth, 9.2, 'FD');
    let tcx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      tcx += cols[i].w;
      if (i >= 4) doc.line(tcx, y, tcx, y + 9.2);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text('TOTAL BIAYA SPPD', cols[4].x + cols[4].w - 1.5, y + 6.2, { align: 'right' });
    doc.text(formatRupiah(totalSppd), cols[5].x + cols[5].w - 1.5, y + 6.2, {
      align: 'right',
      maxWidth: cols[5].w - 2.5,
    });

    y += 14.0;
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const sppdTerbLines = doc.splitTextToSize(`Terbilang: ${terbilang(totalSppd)}`, contentWidth) as string[];
    doc.text(sppdTerbLines, leftX, y);

    y += sppdTerbLines.length * 4.8 + 4.5;
    if (y + 30 > maxBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = PDF_MARGIN_MM + 4;
    }
    drawSignatureBlockCompact(
      doc,
      leftX,
      y,
      70,
      'Mengetahui / KPA, Kepala Sekolah',
      s.namaKepalaSekolah,
      s.nipKepalaSekolah
    );
    drawSignatureBlockCompact(
      doc,
      rightX - 70,
      y,
      70,
      `Lunas Bayar ${formatTanggalSlash(tanggalDoc)}, Bendahara BOSP`,
      s.namaBendahara,
      s.nipBendahara
    );
    return;
  }

  // Format standar: Faktur Belanja (di bagian bawah lembar yang sama)
  const tanggalFaktur = spj.tanggalFaktur || spj.tanggalBast;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('PENYEDIA BARANG / JASA', leftX, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const vendorLines = doc.splitTextToSize(spj.penerima.toUpperCase(), 76) as string[];
  doc.text(vendorLines, leftX, y + 4.6);
  const vendorEndY = y + 4.6 + (vendorLines.length - 1) * 4.4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const addrLines = doc.splitTextToSize(spj.alamatPenerima || '-', 76) as string[];
  doc.text(addrLines, leftX, vendorEndY + 4.0);
  const addrEndY = vendorEndY + 4.0 + (addrLines.length - 1) * 3.8;
  doc.text(
    `NPWP: ${spj.npwpPenerima && spj.npwpPenerima !== '-' ? spj.npwpPenerima : 'Non-NPWP'}`,
    leftX,
    addrEndY + 3.8
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(0, 0, 0);
  doc.text('FAKTUR BELANJA', rightX, y + 2.4, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(`No. Faktur : ${nomorFaktur}`, rightX, y + 6.6, { align: 'right' });
  doc.text(`Tanggal : ${formatTanggalIndonesia(tanggalFaktur)}`, rightX, y + 10.4, {
    align: 'right',
  });
  doc.text(`Ref. Nota Pesanan : ${spj.nomorNotaPesanan}`, rightX, y + 14.2, {
    align: 'right',
  });
  doc.text(`No. Bukti BKU : ${spj.noBuktiBku}`, rightX, y + 18.0, {
    align: 'right',
  });

  y = Math.max(addrEndY + 5.8, y + 20.5);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.75);
  doc.line(leftX, y, rightX, y);

  y += 3.0;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  const kepadaNameLines = doc.splitTextToSize(
    `Bendahara BOSP ${s.namaSekolah}`,
    contentWidth / 2 - 5
  ) as string[];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const uraianFakturLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth / 2 - 5) as string[];
  doc.setFontSize(8);
  const schoolAddr = [s.alamat, s.kabupaten].filter(Boolean).join(', ');
  const schoolAddrLines = doc.splitTextToSize(schoolAddr, contentWidth / 2 - 5) as string[];
  const rightMetaFakturLines = doc.splitTextToSize(
    `Keg: ${spj.kodeKegiatan}  |  Rek: ${spj.kodeRekening}`,
    contentWidth / 2 - 5
  ) as string[];

  const addrStartOffset = 8.8 + kepadaNameLines.length * 4.2;
  const leftBlockH = addrStartOffset + schoolAddrLines.length * 3.6 + 5.2;
  const rightBlockH = 8.8 + uraianFakturLines.length * 4.2 + rightMetaFakturLines.length * 3.6 + 2.4;
  const infoBoxH = Math.max(22, leftBlockH, rightBlockH);

  doc.setFillColor(248, 248, 248);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, contentWidth, infoBoxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('KEPADA YTH.', leftX + 2.8, y + 4.6);
  doc.text('KEPERLUAN / URAIAN TRANSAKSI', leftX + contentWidth / 2 + 2, y + 4.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(kepadaNameLines, leftX + 2.8, y + 8.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(schoolAddrLines, leftX + 2.8, y + addrStartOffset);
  doc.text(`NPSN: ${s.npsn}  |  TA ${s.tahunAnggaran}`, leftX + 2.8, y + infoBoxH - 2.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(uraianFakturLines, leftX + contentWidth / 2 + 2, y + 8.8);
  doc.setFontSize(8);
  doc.text(
    rightMetaFakturLines,
    leftX + contentWidth / 2 + 2,
    y + infoBoxH - 2.2 - (rightMetaFakturLines.length - 1) * 3.6
  );

  y += infoBoxH + 3.2;

  // Tabel Item Faktur + Baris TOTAL NILAI TRANSAKSI (menyesuaikan lebar F4 164.2 mm)
  const fixedFakturW = 9 + 28 + 20 + 28 + 28; // 113
  const uraianFakturW = contentWidth - fixedFakturW; // 51.2 mm pada F4
  const fCols = [
    { label: 'No', x: leftX, w: 9, align: 'center' as const },
    { label: 'Uraian Barang / Jasa', x: leftX + 9, w: uraianFakturW, align: 'left' as const },
    {
      label: 'Spesifikasi',
      x: leftX + 9 + uraianFakturW,
      w: 28,
      align: 'left' as const,
    },
    { label: 'Vol', x: leftX + 37 + uraianFakturW, w: 20, align: 'center' as const },
    {
      label: 'Harga Satuan',
      x: leftX + 57 + uraianFakturW,
      w: 28,
      align: 'right' as const,
    },
    { label: 'Jumlah', x: leftX + 85 + uraianFakturW, w: 28, align: 'right' as const },
  ];

  const drawFakturTableHead = (hy: number) => {
    const headerH = 8.6;
    doc.setFillColor(242, 242, 242);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.rect(leftX, hy, contentWidth, headerH, 'FD');
    let hcx = leftX;
    for (let i = 0; i < fCols.length - 1; i++) {
      hcx += fCols[i].w;
      doc.line(hcx, hy, hcx, hy + headerH);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    for (const c of fCols) {
      const tx =
        c.align === 'center'
          ? c.x + c.w / 2
          : c.align === 'right'
            ? c.x + c.w - 1.5
            : c.x + 1.5;
      doc.text(c.label, tx, hy + 5.8, { align: c.align, maxWidth: c.w - 2.2 });
    }
    return hy + headerH;
  };

  y = drawFakturTableHead(y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);

  spj.items.forEach((item, index) => {
    const nameLines = doc.splitTextToSize(item.namaBarang, fCols[1].w - 3) as string[];
    const specLines = doc.splitTextToSize(item.spesifikasi || '-', fCols[2].w - 3) as string[];
    const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, fCols[3].w - 2) as string[];
    const rowLines = Math.max(nameLines.length, specLines.length, volLines.length, 1);
    const rowH = Math.max(8.5, rowLines * 4.2 + 2.8);

    if (y + rowH > maxBottomY - 6) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawFakturTableHead(PDF_MARGIN_MM);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
    }

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    doc.rect(leftX, y, contentWidth, rowH);
    let cx = leftX;
    for (let i = 0; i < fCols.length - 1; i++) {
      cx += fCols[i].w;
      doc.line(cx, y, cx, y + rowH);
    }

    doc.setTextColor(0, 0, 0);
    doc.text(String(index + 1), fCols[0].x + fCols[0].w / 2, y + 5.4, { align: 'center' });
    doc.text(nameLines, fCols[1].x + 1.5, y + 5.1);
    doc.text(specLines, fCols[2].x + 1.5, y + 5.1);
    doc.text(volLines, fCols[3].x + fCols[3].w / 2, y + 5.1, { align: 'center' });
    doc.text(formatRupiah(item.hargaSatuan), fCols[4].x + fCols[4].w - 1.5, y + 5.4, {
      align: 'right',
      maxWidth: fCols[4].w - 2.2,
    });
    doc.text(formatRupiah(item.jumlah), fCols[5].x + fCols[5].w - 1.5, y + 5.4, {
      align: 'right',
      maxWidth: fCols[5].w - 2.2,
    });

    y += rowH;
  });

  if (y + 8.6 > maxBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM;
  }

  // Baris TOTAL NILAI TRANSAKSI di bagian bawah tabel Faktur
  doc.setFillColor(245, 245, 245);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, contentWidth, 8.6, 'FD');
  doc.line(fCols[5].x, y, fCols[5].x, y + 8.6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('TOTAL NILAI TRANSAKSI', fCols[4].x + fCols[4].w - 1.5, y + 5.8, {
    align: 'right',
  });
  doc.text(formatRupiah(spj.jumlahBruto), fCols[5].x + fCols[5].w - 1.5, y + 5.8, {
    align: 'right',
    maxWidth: fCols[5].w - 2.2,
  });

  y += 10.8;

  // Ringkasan Total, Pajak & Terbilang (tanpa duplikasi blok tanda tangan)
  const summaryW = 82;
  const summaryX = rightX - summaryW;
  const taxLines: Array<[string, number]> = [];
  if (spj.ppn > 0) taxLines.push(['PPN (11%)', spj.ppn]);
  if (spj.pph22 > 0) taxLines.push(['PPh Pasal 22', spj.pph22]);
  if (spj.pph23 > 0) taxLines.push(['PPh Pasal 23', spj.pph23]);
  if (spj.pph21 > 0) taxLines.push(['PPh Pasal 21', spj.pph21]);
  if ((spj.ppd || 0) > 0) taxLines.push(['PPD (Pajak Daerah)', spj.ppd || 0]);
  if (taxLines.length > 1) {
    const totalPajakPdf = spj.ppn + spj.pph21 + spj.pph22 + spj.pph23 + (spj.ppd || 0);
    taxLines.push(['Total Potongan Pajak', totalPajakPdf]);
  }

  const summaryH = 14.0 + taxLines.length * 4.0;
  if (y + summaryH > maxBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  const leftNoteMaxW = contentWidth - summaryW - 6;
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const leftTerbLines = doc.splitTextToSize(`Terbilang: ${spj.terbilang}`, leftNoteMaxW) as string[];
  doc.text(leftTerbLines, leftX, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const noteStartY = y + 4.5 + leftTerbLines.length * 4.4 + 1.8;
  const leftNoteLines = doc.splitTextToSize(
    'Barang/jasa sebagaimana tercantum pada faktur ini telah diserahkan sesuai pesanan.',
    leftNoteMaxW
  ) as string[];
  doc.text(leftNoteLines, leftX, noteStartY);
  const leftNoteTotalH = noteStartY - y + leftNoteLines.length * 4.4;

  // Kotak Total Faktur (seluruh tulisan 8pt)
  doc.setFillColor(248, 248, 248);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(summaryX, y, summaryW, summaryH, 'FD');

  let sy = y + 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text('Subtotal / Bruto', summaryX + 3.0, sy);
  doc.text(formatRupiah(spj.jumlahBruto), rightX - 3.0, sy, { align: 'right' });

  for (const [label, val] of taxLines) {
    sy += 4.0;
    doc.text(label, summaryX + 3.0, sy);
    doc.text(formatRupiah(val), rightX - 3.0, sy, { align: 'right' });
  }

  sy += 2.2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(summaryX + 2, sy, rightX - 2, sy);
  sy += 4.0;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const hasNettoDiff = spj.jumlahNetto !== spj.jumlahBruto;
  doc.text(hasNettoDiff ? 'Total Dibayar (Netto)' : 'Total Tagihan Faktur', summaryX + 3.0, sy);
  doc.text(formatRupiah(hasNettoDiff ? spj.jumlahNetto : spj.jumlahBruto), rightX - 3.0, sy, {
    align: 'right',
  });

  y += Math.max(summaryH, leftNoteTotalH, 16) + 5.0;
  if (y + 28 > maxBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  drawSignatureBlockCompact(
    doc,
    leftX,
    y,
    70,
    'Penerima / Bendahara BOSP,',
    s.namaBendahara,
    s.nipBendahara
  );
  drawSignatureBlockCompact(
    doc,
    rightX - 70,
    y,
    70,
    'Hormat Kami / Penyedia,',
    spj.penerima,
    '-'
  );
}

async function renderFakturPage(
  doc: jsPDF,
  spj: SpjDocumentPackage,
  formatOverride?: FakturFormat
) {
  const fmt = formatOverride || resolveFakturFormat(spj);
  if (fmt === 'honorarium') {
    await renderFakturHonorariumPage(doc, spj);
    return;
  }
  if (fmt === 'sppd') {
    await renderFakturSppdPage(doc, spj);
    return;
  }
  await renderFakturBelanjaPage(doc, spj);
}

export async function buildSpjPdf(
  spj: SpjDocumentPackage,
  kind: SpjDocType,
  options?: { fakturFormat?: FakturFormat }
): Promise<{ doc: jsPDF; base64: string; fileName: string }> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: PDF_PAGE_SIZE_F4 });
  const fmt = options?.fakturFormat || resolveFakturFormat(spj);

  if (kind === 'nota_pesanan') {
    await renderNotaPesananPage(doc, spj);
  } else if (kind === 'faktur') {
    await renderFakturPage(doc, spj, fmt);
  } else if (kind === 'bast') {
    await renderBastPage(doc, spj);
  } else if (kind === 'kuitansi') {
    await renderKuitansiPage(doc, spj);
  } else if (kind === 'kuitansi_faktur') {
    await renderKuitansiFakturSinglePage(doc, spj, fmt);
  } else {
    await renderNotaPesananPage(doc, spj);
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    await renderFakturPage(doc, spj, fmt);
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    await renderBastPage(doc, spj);
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    await renderKuitansiPage(doc, spj);
  }

  const safeCode = spj.noBuktiBku.replace(/[^a-zA-Z0-9_-]/g, '-');
  const fakturFilePrefix =
    fmt === 'honorarium'
      ? 'DAFTAR-HONORARIUM'
      : fmt === 'sppd'
        ? 'DAFTAR-SPPD'
        : 'FAKTUR';
  const fileName =
    kind === 'paket_lengkap'
      ? `SPJ-Lengkap-${safeCode}.pdf`
      : kind === 'kuitansi_faktur'
        ? `KUITANSI-${fakturFilePrefix}-${safeCode}.pdf`
        : kind === 'faktur'
          ? `${fakturFilePrefix}-${safeCode}.pdf`
          : `${kind.toUpperCase()}-${safeCode}.pdf`;
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';

  return { doc, base64, fileName };
}

export function generateSampleBkuPdf(): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: PDF_PAGE_SIZE_F4 });
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const contentWidth = rightX - leftX;

  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('BUKU KAS UMUM (BKU) DANA BOS REGULER - TAHAP 1 2026', leftX, PDF_MARGIN_MM + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text('UPT SD NEGERI 029 BENTENNA (NPSN: 40307113) - Format ARKAS', leftX, PDF_MARGIN_MM + 10);
  doc.line(leftX, PDF_MARGIN_MM + 13, rightX, PDF_MARGIN_MM + 13);

  doc.setFont('courier', 'normal');
  doc.setFontSize(11);
  const rows = [
    '15-03-2026 | BKU-005 | 03.03.01 | 5.1.02.01.0001 | Belanja Spidol & Penghapus Kelas | Toko ATK Cerdas | Rp 1.450.000',
    '18-03-2026 | BKU-006 | 06.07.01 | 5.1.02.02.0005 | Langganan Internet Fiber Maret | PT Telkom Edukasi | Rp 1.250.000',
    '22-03-2026 | BKU-007 | 05.05.01 | 5.2.05.01.0001 | Pengadaan Rak Buku Perpustakaan | CV Karya Furnitur | Rp 3.885.000',
  ];
  let y = PDF_MARGIN_MM + 22;
  for (const r of rows) {
    doc.text(r, leftX, y, { maxWidth: contentWidth });
    y += 12;
  }
  doc.save('Contoh-BKU-ARKAS-2026.pdf');
}

export function generateSampleRapbsPdf(): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: PDF_PAGE_SIZE_F4 });
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_MM;
  const contentWidth = rightX - leftX;

  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('RAPBS / RKAS DANA BOS REGULER TAHUN ANGGARAN 2026', leftX, PDF_MARGIN_MM + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text('UPT SD NEGERI 029 BENTENNA (NPSN: 40307113)', leftX, PDF_MARGIN_MM + 10);
  doc.line(leftX, PDF_MARGIN_MM + 13, rightX, PDF_MARGIN_MM + 13);

  doc.setFont('courier', 'normal');
  doc.setFontSize(11);
  const rows = [
    '07.12.01 | 5.1.02.04.0001 | Ekstrakurikuler Pramuka & Seni | Pengadaan Perlengkapan Lomba Siswa | Rp 6.500.000',
    '04.06.01 | 5.1.02.01.0012 | Kebersihan & UKS Sekolah | Belanja Alat Kesehatan UKS & Disinfektan | Rp 4.200.000',
  ];
  let y = PDF_MARGIN_MM + 22;
  for (const r of rows) {
    doc.text(r, leftX, y, { maxWidth: contentWidth });
    y += 12;
  }
  doc.save('Contoh-RAPBS-2026.pdf');
}
