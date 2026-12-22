import { jsPDF } from 'jspdf';
import type {
  BkuTransaction,
  FakturFormat,
  SchoolProfile,
  SpjDocumentPackage,
} from '../types/bos';
import {
  bulanIndonesia,
  computeTaxRecapSummary,
  extractKuitansiShortNumber,
  filterTransactionsByMonth,
  formatNominalId,
  formatRupiah,
  formatRupiahDot,
  formatTanggalIndonesia,
  formatTanggalSlash,
  getMonthLabel,
  hariIndonesia,
  parseIsoDateParts,
  resolveFakturFormat,
  resolveNamaPenyedia,
  resolveNomorFaktur,
  sortBkuTransactions,
  splitKopDinasLines,
  sumTransactionTaxes,
  terbilang,
  type MonthFilterKey,
} from './bosLogic';

export type SpjDocType =
  | 'nota_pesanan'
  | 'faktur'
  | 'bast'
  | 'kuitansi'
  | 'kuitansi_faktur'
  | 'paket_lengkap';

// Standar margin cetak: Atas/Kiri 2,54 cm (25,4 mm), Kanan/Bawah 1,75 cm (17,5 mm)
export const PDF_MARGIN_MM = 25.4;
export const PDF_MARGIN_RIGHT_MM = 17.5;
export const PDF_MARGIN_BOTTOM_MM = 17.5;

// Ukuran kertas F4 / Folio standar Indonesia: 215 x 330 mm
export const PDF_PAGE_SIZE_F4: [number, number] = [215, 330];

type PdfFontRole = 'sans' | 'display' | 'mono';
type PdfFontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic';

interface PdfFontSpec {
  fileName: string;
  family: 'DMSans' | 'PlusJakartaSans' | 'JetBrainsMono';
  style: PdfFontStyle;
}

const PDF_FONT_SPECS: PdfFontSpec[] = [
  { fileName: 'DMSans-Regular.ttf', family: 'DMSans', style: 'normal' },
  { fileName: 'DMSans-Bold.ttf', family: 'DMSans', style: 'bold' },
  { fileName: 'DMSans-Italic.ttf', family: 'DMSans', style: 'italic' },
  { fileName: 'DMSans-BoldItalic.ttf', family: 'DMSans', style: 'bolditalic' },
  { fileName: 'PlusJakartaSans-Bold.ttf', family: 'PlusJakartaSans', style: 'bold' },
  { fileName: 'JetBrainsMono-Regular.ttf', family: 'JetBrainsMono', style: 'normal' },
  { fileName: 'JetBrainsMono-Bold.ttf', family: 'JetBrainsMono', style: 'bold' },
];

let pdfFontBinariesPromise: Promise<Record<string, string> | null> | null = null;
const registeredFontDocs = new WeakSet<jsPDF>();

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function loadPdfFontBinaries(): Promise<Record<string, string> | null> {
  if (pdfFontBinariesPromise) return pdfFontBinariesPromise;

  pdfFontBinariesPromise = (async () => {
    try {
      const result: Record<string, string> = {};

      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        await Promise.all(
          PDF_FONT_SPECS.map(async (spec) => {
            const resp = await fetch(`/fonts/${spec.fileName}`);
            if (!resp.ok) {
              throw new Error(`Gagal memuat font ${spec.fileName} (${resp.status})`);
            }
            const buf = await resp.arrayBuffer();
            result[spec.fileName] = arrayBufferToBase64(buf);
          })
        );
        return result;
      }

      const getBuiltin = (
        process as unknown as { getBuiltinModule?: (id: string) => unknown }
      )?.getBuiltinModule;
      const fsPromises = getBuiltin?.('node:fs/promises') as
        | { readFile: (filePath: string) => Promise<{ toString: (enc: string) => string }> }
        | undefined;
      const nodePath = getBuiltin?.('node:path') as
        | { resolve: (...parts: string[]) => string }
        | undefined;

      if (fsPromises && nodePath) {
        await Promise.all(
          PDF_FONT_SPECS.map(async (spec) => {
            const fullPath = nodePath.resolve(process.cwd(), 'public/fonts', spec.fileName);
            const buf = await fsPromises.readFile(fullPath);
            result[spec.fileName] = buf.toString('base64');
          })
        );
        return result;
      }

      return null;
    } catch {
      return null;
    }
  })();

  return pdfFontBinariesPromise;
}

async function ensurePdfFontsLoaded(doc: jsPDF): Promise<void> {
  if (registeredFontDocs.has(doc)) return;
  const binaries = await loadPdfFontBinaries();
  if (!binaries) return;

  try {
    for (const spec of PDF_FONT_SPECS) {
      const base64 = binaries[spec.fileName];
      if (!base64) return;
      doc.addFileToVFS(spec.fileName, base64);
      doc.addFont(spec.fileName, spec.family, spec.style);
    }
    registeredFontDocs.add(doc);
  } catch {
    // Abaikan jika registrasi gagal; setPdfFont akan otomatis fallback ke font bawaan
  }
}

function setPdfFont(doc: jsPDF, role: PdfFontRole, style: PdfFontStyle = 'normal'): void {
  if (registeredFontDocs.has(doc)) {
    if (role === 'display') {
      doc.setFont('PlusJakartaSans', 'bold');
      return;
    }
    if (role === 'mono') {
      doc.setFont(
        'JetBrainsMono',
        style === 'bold' || style === 'bolditalic' ? 'bold' : 'normal'
      );
      return;
    }
    doc.setFont('DMSans', style);
    return;
  }

  if (role === 'mono') {
    doc.setFont('courier', style === 'bold' || style === 'bolditalic' ? 'bold' : 'normal');
    return;
  }
  doc.setFont('helvetica', style);
}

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
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const topY = PDF_MARGIN_MM;
  const s = spj.sekolah;
  const [kopLine1, kopLine2] = splitKopDinasLines(s);

  const logoSize = 24;
  const maxKopTextW = rightX - leftX - logoSize * 2 - 2;
  const centerX = (leftX + rightX) / 2;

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

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(12);
  const kop1Lines = doc.splitTextToSize(kopLine1, maxKopTextW) as string[];
  const kop2Lines = doc.splitTextToSize(kopLine2, maxKopTextW) as string[];

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(16);
  const schoolLines = doc.splitTextToSize(s.namaSekolah.toUpperCase(), maxKopTextW) as string[];

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(9.5);
  const a1Lines = addrLine1
    ? (doc.splitTextToSize(`Alamat : ${addrLine1}`, maxKopTextW) as string[])
    : [];
  const a2Lines = addrLine2 ? (doc.splitTextToSize(addrLine2, maxKopTextW) as string[]) : [];

  let measureY = topY + 4.2;
  measureY += kop1Lines.length * 5.0;
  measureY += kop2Lines.length * 5.0;
  measureY += 1.6;
  measureY += Math.max(0, schoolLines.length - 1) * 6.0 + (schoolLines.length > 0 ? 4.8 : 0);
  measureY += a1Lines.length * 4.0;
  measureY += a2Lines.length * 4.0;

  const lineY = Math.max(topY + logoSize + 2.5, measureY - 1.0);
  const logoTopY = topY + Math.max(0, (lineY - 1.8 - topY - logoSize) / 2);

  if (s.logoKiri) {
    const leftImg = await dataUrlToPng(s.logoKiri, 220, 220);
    if (leftImg) {
      doc.addImage(leftImg, 'PNG', leftX, logoTopY, logoSize, logoSize);
    }
  }
  if (s.logoKanan) {
    const rightImg = await dataUrlToPng(s.logoKanan, 220, 220);
    if (rightImg) {
      doc.addImage(rightImg, 'PNG', rightX - logoSize, logoTopY, logoSize, logoSize);
    }
  }

  let cy = topY + 4.2;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  for (const line of kop1Lines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 5.0;
  }
  for (const line of kop2Lines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 5.0;
  }

  cy += 1.6;
  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(0, 0, 0);
  schoolLines.forEach((line, idx) => {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += idx < schoolLines.length - 1 ? 6.0 : 4.8;
  });

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);
  for (const line of a1Lines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 4.0;
  }
  for (const line of a2Lines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 4.0;
  }

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.95);
  doc.line(leftX, lineY, rightX, lineY);
  doc.setLineWidth(0.35);
  doc.line(leftX, lineY + 1.1, rightX, lineY + 1.1);

  return lineY + 7.9;
}

type AutoColKind = 'index' | 'compact' | 'currency' | 'text';

interface AutoColSpec {
  label: string;
  align: 'left' | 'center' | 'right';
  kind: AutoColKind;
  samples: string[];
  sampleFont?: PdfFontRole;
  isBoldSamples?: boolean;
  padX?: number;
  minFloor?: number;
}

interface ComputedCol {
  label: string;
  align: 'left' | 'center' | 'right';
  x: number;
  w: number;
  padX: number;
}

function computeAutoColumnWidths(
  doc: jsPDF,
  leftX: number,
  totalWidth: number,
  specs: AutoColSpec[],
  fontSize = 10
): ComputedCol[] {
  const measured = specs.map((spec) => {
    const padX = spec.padX ?? 3.4;
    setPdfFont(doc, 'sans', 'bold');
    doc.setFontSize(fontSize);

    const headerFullW = doc.getTextWidth(spec.label) + padX;
    const headerWords = spec.label.split(/\s+/).filter(Boolean);
    const maxHeaderWordW =
      (headerWords.length > 0
        ? Math.max(...headerWords.map((w) => doc.getTextWidth(w)))
        : doc.getTextWidth(spec.label)) + padX;

    const sampleFont: PdfFontRole = spec.sampleFont ?? (spec.kind === 'currency' ? 'mono' : 'sans');
    setPdfFont(
      doc,
      sampleFont,
      spec.isBoldSamples || spec.kind === 'currency' ? 'bold' : 'normal'
    );
    doc.setFontSize(fontSize);

    let cellMaxLineW = 0;
    let longestCellWordW = 0;
    const sampleList = spec.samples.length > 0 ? spec.samples : ['-'];
    for (const raw of sampleList) {
      const text = (raw || '-').trim() || '-';
      const lines = text.split('\n');
      for (const line of lines) {
        const lineTrim = line.trim();
        if (lineTrim) {
          cellMaxLineW = Math.max(cellMaxLineW, doc.getTextWidth(lineTrim) + padX);
        }
      }
      const words = text.split(/\s+/).filter(Boolean);
      for (const word of words) {
        longestCellWordW = Math.max(longestCellWordW, doc.getTextWidth(word) + padX);
      }
    }

    let minW: number;
    let idealW: number;
    if (spec.kind === 'index') {
      minW = Math.max(headerFullW, cellMaxLineW, spec.minFloor ?? 6.5);
      idealW = minW;
    } else if (spec.kind === 'currency') {
      minW = Math.max(maxHeaderWordW, cellMaxLineW, spec.minFloor ?? 12);
      idealW = Math.max(headerFullW, cellMaxLineW, minW);
    } else if (spec.kind === 'compact') {
      minW = Math.max(maxHeaderWordW, Math.min(cellMaxLineW, 24), spec.minFloor ?? 10);
      idealW = Math.max(headerFullW, cellMaxLineW, minW);
    } else {
      minW = Math.max(maxHeaderWordW, Math.min(longestCellWordW, 28), spec.minFloor ?? 14);
      idealW = Math.max(headerFullW, cellMaxLineW, minW);
    }

    const dataWeight = Math.max(2, cellMaxLineW - padX * 0.5);
    return {
      spec,
      padX,
      minW,
      idealW,
      dataWeight,
      w: idealW,
    };
  });

  const sumMin = measured.reduce((acc, c) => acc + c.minW, 0);
  const sumIdeal = measured.reduce((acc, c) => acc + c.idealW, 0);

  if (sumMin > totalWidth) {
    // Pertahankan kolom angka/indeks bila memungkinkan dengan menyusutkan kolom teks lebih dulu
    const textCols = measured.filter((c) => c.spec.kind === 'text');
    const fixedMinSum = measured
      .filter((c) => c.spec.kind !== 'text')
      .reduce((acc, c) => acc + c.minW, 0);
    const availableForText = totalWidth - fixedMinSum;
    const minTextFloor = textCols.length * 11;

    if (textCols.length > 0 && availableForText >= minTextFloor) {
      const textMinSum = textCols.reduce((acc, c) => acc + c.minW, 0);
      for (const c of measured) {
        if (c.spec.kind === 'text') {
          c.w = textMinSum > 0 ? c.minW * (availableForText / textMinSum) : availableForText / textCols.length;
        } else {
          c.w = c.minW;
        }
      }
    } else {
      const scale = totalWidth / sumMin;
      for (const c of measured) {
        c.w = c.minW * scale;
      }
    }
  } else if (sumIdeal <= totalWidth) {
    const leftover = totalWidth - sumIdeal;
    const growCols = measured.filter((c) => c.spec.kind === 'text');
    const fallbackGrowCols = growCols.length > 0 ? growCols : measured.filter((c) => c.spec.kind !== 'index');
    const totalWeight = fallbackGrowCols.reduce((acc, c) => acc + c.dataWeight, 0);

    for (const c of measured) {
      c.w = c.idealW;
    }
    if (leftover > 0 && totalWeight > 0) {
      for (const c of fallbackGrowCols) {
        c.w += leftover * (c.dataWeight / totalWeight);
      }
    } else if (leftover > 0 && fallbackGrowCols.length > 0) {
      const perCol = leftover / fallbackGrowCols.length;
      for (const c of fallbackGrowCols) {
        c.w += perCol;
      }
    }
  } else {
    const extra = totalWidth - sumMin;
    const excessWeights = measured.map((c) => {
      const diff = Math.max(0, c.idealW - c.minW);
      if (c.spec.kind === 'currency' || c.spec.kind === 'compact') {
        return diff * 1.15;
      }
      return diff;
    });
    const sumExcess = excessWeights.reduce((acc, w) => acc + w, 0);

    for (let i = 0; i < measured.length; i++) {
      measured[i].w =
        measured[i].minW + (sumExcess > 0 ? extra * (excessWeights[i] / sumExcess) : 0);
    }
  }

  let cursorX = leftX;
  return measured.map((c, idx) => {
    const isLast = idx === measured.length - 1;
    const width = isLast ? Math.max(4, leftX + totalWidth - cursorX) : c.w;
    const col: ComputedCol = {
      label: c.spec.label,
      align: c.spec.align,
      x: cursorX,
      w: width,
      padX: c.padX,
    };
    cursorX += width;
    return col;
  });
}

function drawDynamicTableHeader(
  doc: jsPDF,
  leftX: number,
  contentWidth: number,
  headerY: number,
  cols: ComputedCol[],
  opts?: { minH?: number; lineHeight?: number; fontSize?: number; padV?: number }
): number {
  const fontSize = opts?.fontSize ?? 10;
  const lineHeight = opts?.lineHeight ?? 4.4;
  const minH = opts?.minH ?? 10.5;
  const padV = opts?.padV ?? 4.2;

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(fontSize);

  const wrappedCols = cols.map((c) => {
    const maxW = Math.max(4, c.w - Math.max(1.8, c.padX * 0.65));
    const lines = doc.splitTextToSize(c.label, maxW) as string[];
    return { ...c, lines };
  });

  const maxLines = Math.max(...wrappedCols.map((c) => c.lines.length), 1);
  const headerH = Math.max(minH, maxLines * lineHeight + padV);

  doc.setFillColor(242, 242, 242);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, headerY, contentWidth, headerH, 'FD');

  let hcx = leftX;
  for (let i = 0; i < cols.length - 1; i++) {
    hcx += cols[i].w;
    doc.line(hcx, headerY, hcx, headerY + headerH);
  }

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(fontSize);
  doc.setTextColor(0, 0, 0);
  for (const c of wrappedCols) {
    const inset = Math.max(1.2, c.padX * 0.42);
    const tx =
      c.align === 'center'
        ? c.x + c.w / 2
        : c.align === 'right'
          ? c.x + c.w - inset
          : c.x + inset;
    const blockH = c.lines.length * lineHeight;
    const firstY = headerY + (headerH - blockH) / 2 + fontSize * 0.34;
    doc.text(c.lines, tx, firstY, { align: c.align });
  }
  return headerY + headerH;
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
  const contentWidth = pageWidth - PDF_MARGIN_MM - PDF_MARGIN_RIGHT_MM; // 172.1 mm pada F4
  const maxContentBottomY = pageHeight - PDF_MARGIN_BOTTOM_MM - 22;

  const isNotaPesanan = variant === 'nota_pesanan';
  const noSamples = spj.items.map((_, idx) => String(idx + 1));
  const nameSamples = spj.items.map((item) => item.namaBarang || '-');
  const specSamples = spj.items.map((item) => item.spesifikasi || '-');
  const volSamples = spj.items.map((item) => `${item.volume} ${item.satuan}`);
  const hargaSamples = spj.items.map((item) => formatNominalId(item.hargaSatuan));
  const jumlahSamples = [
    ...spj.items.map((item) => formatNominalId(item.jumlah)),
    formatNominalId(spj.jumlahBruto),
  ];

  const cols = computeAutoColumnWidths(
    doc,
    leftX,
    contentWidth,
    isNotaPesanan
      ? [
          { label: 'No', align: 'center', kind: 'index', samples: noSamples, padX: 3.6, minFloor: 7.5 },
          { label: 'Nama Barang/Jasa', align: 'left', kind: 'text', samples: nameSamples, padX: 4.2 },
          { label: 'Spesifikasi', align: 'left', kind: 'text', samples: specSamples, padX: 4.2 },
          { label: 'Jumlah', align: 'center', kind: 'compact', samples: volSamples, padX: 3.8 },
        ]
      : [
          { label: 'No', align: 'center', kind: 'index', samples: noSamples, padX: 3.6, minFloor: 7.5 },
          { label: 'Uraian Barang / Jasa', align: 'left', kind: 'text', samples: nameSamples, padX: 4.0 },
          { label: 'Spesifikasi', align: 'left', kind: 'text', samples: specSamples, padX: 4.0 },
          { label: 'Vol', align: 'center', kind: 'compact', samples: volSamples, padX: 3.4 },
          { label: 'Harga Satuan (Rp)', align: 'right', kind: 'currency', samples: hargaSamples, padX: 3.6 },
          { label: 'Jumlah (Rp)', align: 'right', kind: 'currency', samples: jumlahSamples, isBoldSamples: true, padX: 3.6 },
        ]
  );

  const drawTableHeader = (headerY: number) =>
    drawDynamicTableHeader(doc, leftX, contentWidth, headerY, cols, {
      minH: 10.5,
      lineHeight: 4.4,
      fontSize: 10,
      padV: 4.2,
    });

  let y = drawTableHeader(startY);
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);

  spj.items.forEach((item, index) => {
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    const nameLines = doc.splitTextToSize(item.namaBarang, Math.max(6, cols[1].w - 4)) as string[];
    const specLines = doc.splitTextToSize(item.spesifikasi || '-', Math.max(6, cols[2].w - 4)) as string[];
    const qtyLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, Math.max(6, cols[3].w - 2.4)) as string[];
    const rowLines = Math.max(nameLines.length, specLines.length, qtyLines.length, 1);
    const rowHeight = Math.max(10.5, rowLines * 4.9 + 4.2);

    if (y + rowHeight > maxContentBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawTableHeader(PDF_MARGIN_MM);
      setPdfFont(doc, 'sans', 'normal');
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

    setPdfFont(doc, 'sans', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(String(index + 1), cols[0].x + cols[0].w / 2, y + 6.5, { align: 'center' });
    doc.text(nameLines, cols[1].x + 2, y + 6.2);
    doc.text(specLines, cols[2].x + 2, y + 6.2);
    doc.text(qtyLines, cols[3].x + cols[3].w / 2, y + 6.2, { align: 'center' });
    if (!isNotaPesanan) {
      setPdfFont(doc, 'mono', 'normal');
      doc.text(formatNominalId(item.hargaSatuan), cols[4].x + cols[4].w - 1.5, y + 6.5, {
        align: 'right',
        maxWidth: Math.max(4, cols[4].w - 2.5),
      });
      doc.text(formatNominalId(item.jumlah), cols[5].x + cols[5].w - 1.5, y + 6.5, {
        align: 'right',
        maxWidth: Math.max(4, cols[5].w - 2.5),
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
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('TOTAL NILAI TRANSAKSI', cols[4].x + cols[4].w - 1.5, y + 6.9, { align: 'right' });
  setPdfFont(doc, 'mono', 'bold');
  doc.text(formatNominalId(spj.jumlahBruto), cols[5].x + cols[5].w - 1.5, y + 6.9, {
    align: 'right',
    maxWidth: Math.max(4, cols[5].w - 2.5),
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
  nip: string,
  firstLineFontSize?: number
) {
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const hasExplicitLines = title.includes('\n');
  const titleLines = hasExplicitLines
    ? title.split('\n').flatMap((part) => doc.splitTextToSize(part, width + 4) as string[])
    : (doc.splitTextToSize(title, width + 4) as string[]);
  if (hasExplicitLines) {
    const maxTitleLineW = Math.max(
      ...titleLines.map((line, idx) => {
        doc.setFontSize(idx === 0 && firstLineFontSize ? firstLineFontSize : 10);
        return doc.getTextWidth(line);
      }),
      0
    );
    const titleLeftX = Math.max(x, x + width / 2 - maxTitleLineW / 2);
    titleLines.forEach((line, idx) => {
      doc.setFontSize(idx === 0 && firstLineFontSize ? firstLineFontSize : 10);
      doc.text(line, titleLeftX, y + idx * 4.6);
    });
    doc.setFontSize(10);
  } else {
    doc.text(titleLines, x + width / 2, y, { align: 'center' });
  }
  const extraTitleH = Math.max(0, titleLines.length - 1) * 4.6;

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const nameY = y + 26.5 + extraTitleH;
  const cleanName = (name || '').trim();
  const nameLines = cleanName ? (doc.splitTextToSize(cleanName, width) as string[]) : [];
  if (nameLines.length > 0) {
    doc.text(nameLines, x + width / 2, nameY, { align: 'center' });
  }
  const extraNameH = Math.max(0, nameLines.length - 1) * 4.4;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(x + 3, nameY + 1.2 + extraNameH, x + width - 3, nameY + 1.2 + extraNameH);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(
    nip && nip !== '-' ? `NIP. ${nip}` : 'Rekanan / Penyedia',
    x + width / 2,
    nameY + 5.8 + extraNameH,
    {
      align: 'center',
      maxWidth: width + 4,
    }
  );
}

async function renderNotaPesananPage(doc: jsPDF, spj: SpjDocumentPackage) {
  let y = await drawKopSurat(doc, spj);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX;
  const titleCenterX = (leftX + rightX) / 2;

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(0, 0, 0);
  doc.text('NOTA PESANAN BARANG / JASA', titleCenterX, y, { align: 'center' });
  setPdfFont(doc, 'mono', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${spj.nomorNotaPesanan}`, titleCenterX, y + 5.2, { align: 'center' });

  y += 13.0;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.text(`Tanggal Pesanan : ${formatTanggalIndonesia(spj.tanggalNotaPesanan)}`, leftX, y);
  doc.text(`Batas Pengiriman : ${formatTanggalIndonesia(spj.batasPengiriman)}`, rightX, y, {
    align: 'right',
  });
  y += 6.8;
  doc.text('Kepada Yth.', leftX, y);
  y += 5.2;
  setPdfFont(doc, 'sans', 'bold');
  const namaPenyediaNota = resolveNamaPenyedia(spj);
  const penerimaLines = namaPenyediaNota
    ? (doc.splitTextToSize(namaPenyediaNota, contentWidth) as string[])
    : [];
  if (penerimaLines.length > 0) {
    doc.text(penerimaLines, leftX, y);
  }
  setPdfFont(doc, 'sans', 'normal');
  y += Math.max(1, penerimaLines.length) * 5.0;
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

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const closingLines = doc.splitTextToSize(
    'Pembayaran dilakukan secara non-tunai/tunai setelah barang/jasa diterima dalam kondisi baik dan lengkap sesuai BAST.',
    contentWidth
  ) as string[];
  doc.text(closingLines, leftX, y);

  y += closingLines.length * 5.0 + 7.5;
  if (y + 38 > pageHeight - PDF_MARGIN_BOTTOM_MM) {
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
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX;
  const titleCenterX = (leftX + rightX) / 2;

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(0, 0, 0);
  doc.text('BERITA ACARA SERAH TERIMA BARANG / JASA', titleCenterX, y, { align: 'center' });
  setPdfFont(doc, 'mono', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${spj.nomorBast}`, titleCenterX, y + 5.2, { align: 'center' });

  y += 12.5;
  const parts = parseIsoDateParts(spj.tanggalBast);
  const hari = hariIndonesia(spj.tanggalBast);
  const bulan = bulanIndonesia(spj.tanggalBast);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  const pembukaLines = doc.splitTextToSize(
    `Pada hari ini ${hari}, tanggal ${parts.day}, bulan ${bulan} tahun ${parts.year}, kami yang bertanda tangan di bawah ini:`,
    contentWidth
  ) as string[];
  doc.text(pembukaLines, leftX, y);
  y += pembukaLines.length * 5.0 + 3.0;

  const numX = leftX + 2;
  const labelX = leftX + 7;
  const colonX = leftX + 36;
  const valX = leftX + 39.5;
  const valMaxW = rightX - valX;

  const drawAlignedField = (
    num: string | null,
    label: string,
    value: string,
    keepBlank = false
  ) => {
    if (num) {
      doc.text(num, numX, y);
    }
    doc.text(label, labelX, y);
    doc.text(':', colonX, y);
    const cleanVal = keepBlank ? value.trim() : value || '-';
    const valLines = cleanVal ? (doc.splitTextToSize(cleanVal, valMaxW) as string[]) : [];
    if (valLines.length > 0) {
      doc.text(valLines, valX, y);
    }
    y += Math.max(1, valLines.length) * 5.0;
  };

  drawAlignedField('1.', 'Nama Penyedia', resolveNamaPenyedia(spj), true);
  drawAlignedField(null, 'Alamat', spj.alamatPenerima || '-');
  const p1KetLines = doc.splitTextToSize(
    'Selanjutnya disebut sebagai PIHAK PERTAMA (Yang Menyerahkan).',
    rightX - labelX
  ) as string[];
  doc.text(p1KetLines, labelX, y);
  y += p1KetLines.length * 5.0 + 3.0;

  drawAlignedField('2.', 'Nama Penerima', spj.sekolah.namaPengurusBarang);
  drawAlignedField(null, 'Jabatan', `Pengurus Barang ${spj.sekolah.namaSekolah}`);
  drawAlignedField(null, 'NIP', spj.sekolah.nipPengurusBarang);
  const p2KetLines = doc.splitTextToSize(
    'Selanjutnya disebut sebagai PIHAK KEDUA (Yang Menerima).',
    rightX - labelX
  ) as string[];
  doc.text(p2KetLines, labelX, y);
  y += p2KetLines.length * 5.0 + 3.5;

  const dasarLines = doc.splitTextToSize(
    `Berdasarkan Nota Pesanan Nomor ${spj.nomorNotaPesanan}, PIHAK PERTAMA menyerahkan kepada PIHAK KEDUA barang/jasa dalam keadaan baik, lengkap, dan sesuai spesifikasi sebagai berikut:`,
    contentWidth
  ) as string[];
  doc.text(dasarLines, leftX, y);

  y += dasarLines.length * 5.0 + 3.5;
  y = drawItemsTable(doc, spj, y);

  y += 8.0;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const penutupLines = doc.splitTextToSize(
    'Demikian Berita Acara Serah Terima ini dibuat untuk dipergunakan sebagai dasar pembayaran dana BOS.',
    contentWidth
  ) as string[];
  if (y + penutupLines.length * 5.0 + 6.5 > pageHeight - PDF_MARGIN_BOTTOM_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }
  doc.text(penutupLines, leftX, y);

  y += penutupLines.length * 5.0 + 7.5;
  if (y + 42 > pageHeight - PDF_MARGIN_BOTTOM_MM) {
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
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const titleCenterX = (leftX + rightX) / 2;
  const s = spj.sekolah;

  // Title: K U I T A N S I
  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(0, 0, 0);
  doc.text('K U I T A N S I', titleCenterX, y + 1, { align: 'center' });

  // Top-left metadata block
  y += 12;
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const metaRows: Array<[string, string, boolean]> = [
    ['Nomor', extractKuitansiShortNumber(spj.nomorKuitansi, spj.noBuktiBku), true],
    ['Tahun Anggaran', s.tahunAnggaran, false],
    ['Nomor Bukti', spj.noBuktiBku, true],
    ['Kode Rekening', spj.kodeRekening, true],
  ];
  for (const [label, val, isMono] of metaRows) {
    setPdfFont(doc, 'sans', 'normal');
    doc.text(label, leftX, y);
    doc.text(':', leftX + 36, y);
    setPdfFont(doc, isMono ? 'mono' : 'sans', 'normal');
    doc.text(val, leftX + 40, y);
    y += 5.6;
  }
  drawDashedLine(doc, leftX, y - 1.4, leftX + 82);

  // Body lines with dashed underlines
  y += 9.5;
  setPdfFont(doc, 'sans', 'normal');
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
  setPdfFont(doc, 'sans', 'bolditalic');
  const terbilangLines = doc.splitTextToSize(spj.terbilang, valMaxW) as string[];
  doc.text(terbilangLines, valX, y);
  const terbilangEndY = y + (terbilangLines.length - 1) * 5.0 + 2.0;
  drawDashedLine(doc, valX, terbilangEndY, rightX);

  y = terbilangEndY + 7.5;
  setPdfFont(doc, 'sans', 'normal');
  doc.text('Untuk Pembayaran', leftX, y);
  doc.text(':', colonX, y);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, valMaxW) as string[];
  doc.text(uraianLines, valX, y);
  const uraianEndY = y + (uraianLines.length - 1) * 5.0 + 2.0;
  drawDashedLine(doc, valX, uraianEndY, rightX);

  // Skewed Parallelogram Amount Box: Terbilang : [ Rp. 2.500.000 ] (14pt agar lebih jelas)
  y = uraianEndY + 12;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.text('Terbilang', leftX, y + 7.8);
  doc.text(':', leftX + 22, y + 7.8);

  const nominalText = formatRupiahDot(spj.jumlahBruto);
  setPdfFont(doc, 'sans', 'bolditalic');
  doc.setFontSize(14);
  const boxX = leftX + 27;
  const boxW = Math.max(58, doc.getTextWidth(nominalText) + 14);
  const boxH = 12.5;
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
  doc.setTextColor(0, 0, 0);
  doc.text(nominalText, boxX + boxW / 2 + skew / 2, y + 8.3, {
    align: 'center',
  });

  // 3-Column Signatures within left 25.4 mm / right 20 mm margins (contentWidth = 169.6 mm)
  y += 22;
  const col1X = leftX;
  const col2X = leftX + 58;
  const col3X = leftX + 116;

  const kotaTtd = (s.kecamatan || s.kabupaten || '')
    .replace(/^(Kecamatan|Kec\.)\s+/i, '')
    .replace(/^Kab\.\s*/i, '');
  setPdfFont(doc, 'sans', 'normal');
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
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  const ksLines = doc.splitTextToSize(s.namaKepalaSekolah, 52) as string[];
  const ksExtraH = Math.max(0, ksLines.length - 1) * 4.4;
  doc.text(ksLines, col1X, nameY);
  doc.setLineWidth(0.35);
  doc.line(
    col1X,
    nameY + 1.2 + ksExtraH,
    col1X + Math.min(52, Math.max(38, ...ksLines.map((l) => doc.getTextWidth(l)))),
    nameY + 1.2 + ksExtraH
  );

  const benLines = doc.splitTextToSize(s.namaBendahara, 52) as string[];
  const benExtraH = Math.max(0, benLines.length - 1) * 4.4;
  doc.text(benLines, col2X, nameY);
  doc.line(
    col2X,
    nameY + 1.2 + benExtraH,
    col2X + Math.min(52, Math.max(38, ...benLines.map((l) => doc.getTextWidth(l)))),
    nameY + 1.2 + benExtraH
  );

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  const cleanPen = (spj.penerima || '').trim();
  const penLines = cleanPen ? (doc.splitTextToSize(cleanPen, rightX - col3X) as string[]) : [];
  const penExtraH = Math.max(0, penLines.length - 1) * 4.4;
  if (penLines.length > 0) {
    doc.text(penLines, col3X, nameY);
  }
  drawDashedLine(doc, col3X, nameY + 1.6 + penExtraH, rightX);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`NIP. ${s.nipKepalaSekolah}`, col1X, nameY + 5.6 + ksExtraH, { maxWidth: 52 });
  doc.text(`NIP. ${s.nipBendahara}`, col2X, nameY + 5.6 + benExtraH, { maxWidth: 52 });
}

async function renderFakturBelanjaPage(doc: jsPDF, spj: SpjDocumentPackage) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX; // 172.1 mm pada F4
  const topY = PDF_MARGIN_MM;
  const nomorFaktur = resolveNomorFaktur(spj);
  const tanggalFaktur = spj.tanggalFaktur || spj.tanggalBast;

  // Header Penyedia (kiri) & Identitas Faktur (kanan)
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('PENYEDIA BARANG / JASA', leftX, topY + 2.5);

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const namaPenyediaFaktur = resolveNamaPenyedia(spj).toUpperCase();
  const vendorLines = namaPenyediaFaktur
    ? (doc.splitTextToSize(namaPenyediaFaktur, 76) as string[])
    : [];
  if (vendorLines.length > 0) {
    doc.text(vendorLines, leftX, topY + 8.0);
  }
  const vendorEndY = topY + 8.0 + Math.max(0, vendorLines.length - 1) * 5.0;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const addrLines = doc.splitTextToSize(spj.alamatPenerima || '-', 76) as string[];
  doc.text(addrLines, leftX, vendorEndY + 4.4);
  const addrEndY = vendorEndY + 4.4 + (addrLines.length - 1) * 4.0;
  setPdfFont(doc, 'mono', 'normal');
  doc.text(
    `NPWP: ${spj.npwpPenerima && spj.npwpPenerima !== '-' ? spj.npwpPenerima : 'Non-NPWP'}`,
    leftX,
    addrEndY + 4.2
  );

  // Kanan: Judul FAKTUR BELANJA & metadata (anak judul 8pt)
  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(0, 0, 0);
  doc.text('FAKTUR BELANJA', rightX, topY + 4.2, { align: 'right' });

  setPdfFont(doc, 'mono', 'normal');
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

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  const kepadaNameLines = doc.splitTextToSize(
    `Bendahara BOSP ${spj.sekolah.namaSekolah}`,
    contentWidth / 2 - 6
  ) as string[];
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth / 2 - 6) as string[];
  doc.setFontSize(8);
  const schoolAddr = [spj.sekolah.alamat, spj.sekolah.kabupaten].filter(Boolean).join(', ');
  const schoolAddrLines = doc.splitTextToSize(schoolAddr, contentWidth / 2 - 6) as string[];
  setPdfFont(doc, 'mono', 'normal');
  const rightMetaLines = doc.splitTextToSize(
    `Keg: ${spj.kodeKegiatan}  |  Rek: ${spj.kodeRekening}`,
    contentWidth / 2 - 6
  ) as string[];

  const addrStartOffset = 10.6 + kepadaNameLines.length * 4.5;
  const leftBlockH = addrStartOffset + schoolAddrLines.length * 3.8 + 6.5;
  const rightBlockH = 10.6 + uraianLines.length * 4.5 + rightMetaLines.length * 3.8 + 3.2;
  const infoBoxH = Math.max(28, leftBlockH, rightBlockH);
  doc.rect(leftX, y, contentWidth, infoBoxH, 'FD');

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('KEPADA YTH.', leftX + 3, y + 5.5);
  doc.text('KEPERLUAN / URAIAN TRANSAKSI', leftX + contentWidth / 2 + 2, y + 5.5);

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(kepadaNameLines, leftX + 3, y + 10.6);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(schoolAddrLines, leftX + 3, y + addrStartOffset);
  setPdfFont(doc, 'mono', 'normal');
  doc.text(
    `NPSN: ${spj.sekolah.npsn}  |  TA ${spj.sekolah.tahunAnggaran}`,
    leftX + 3,
    y + infoBoxH - 2.8
  );

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(uraianLines, leftX + contentWidth / 2 + 2, y + 10.6);
  setPdfFont(doc, 'mono', 'normal');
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
  if (y + summaryH + 38 > pageHeight - PDF_MARGIN_BOTTOM_MM - 20) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  // Kiri: Terbilang
  const leftNoteMaxW = contentWidth - summaryW - 6;
  setPdfFont(doc, 'sans', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const terbilangNoteLines = doc.splitTextToSize(`Terbilang: ${spj.terbilang}`, leftNoteMaxW) as string[];
  doc.text(terbilangNoteLines, leftX, y + 5.0);
  setPdfFont(doc, 'sans', 'normal');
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
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  setPdfFont(doc, 'sans', 'normal');
  doc.text('Subtotal / Bruto', summaryX + 3, sy);
  setPdfFont(doc, 'mono', 'normal');
  doc.text(formatRupiah(spj.jumlahBruto), rightX - 3, sy, { align: 'right' });

  for (const [label, val] of taxLines) {
    sy += 4.4;
    setPdfFont(doc, 'sans', 'normal');
    doc.text(label, summaryX + 3, sy);
    setPdfFont(doc, 'mono', 'normal');
    doc.text(formatRupiah(val), rightX - 3, sy, { align: 'right' });
  }

  sy += 2.6;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(summaryX + 2, sy, rightX - 2, sy);
  sy += 4.4;

  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const hasNettoDiff = spj.jumlahNetto !== spj.jumlahBruto;
  setPdfFont(doc, 'sans', 'bold');
  doc.text(hasNettoDiff ? 'Total Dibayar (Netto)' : 'Total Tagihan Faktur', summaryX + 3, sy);
  setPdfFont(doc, 'mono', 'bold');
  doc.text(formatRupiah(hasNettoDiff ? spj.jumlahNetto : spj.jumlahBruto), rightX - 3, sy, {
    align: 'right',
  });

  y += Math.max(summaryH, leftNoteTotalH, 22) + 12;
  if (y + 38 > pageHeight - PDF_MARGIN_BOTTOM_MM) {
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
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX; // 172.1 mm pada F4
  const titleCenterX = (leftX + rightX) / 2;
  const maxContentBottomY = pageHeight - PDF_MARGIN_BOTTOM_MM - 4;
  const nomorDoc = resolveNomorFaktur(spj);
  const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(0, 0, 0);
  doc.text('DAFTAR PENERIMAAN HONORARIUM', titleCenterX, y, { align: 'center' });
  setPdfFont(doc, 'mono', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${nomorDoc}  |  No. Bukti BKU: ${spj.noBuktiBku}`, titleCenterX, y + 5.2, {
    align: 'center',
  });

  y += 12.0;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
  doc.text('Kegiatan / Uraian', leftX, y);
  doc.text(':', leftX + 36, y);
  setPdfFont(doc, 'sans', 'bold');
  doc.text(uraianLines, leftX + 40, y);
  y += uraianLines.length * 4.9 + 1.8;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.text('Kode Keg. / Rek.', leftX, y);
  doc.text(':', leftX + 36, y);
  setPdfFont(doc, 'mono', 'normal');
  const kodeMetaLines = doc.splitTextToSize(
    `${spj.kodeKegiatan}  /  ${spj.kodeRekening}  (TA ${spj.sekolah.tahunAnggaran})`,
    contentWidth - 40
  ) as string[];
  doc.text(kodeMetaLines, leftX + 40, y);
  y += kodeMetaLines.length * 4.0 + 0.6;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.text('Tanggal Bayar', leftX, y);
  doc.text(':', leftX + 36, y);
  doc.text(formatTanggalIndonesia(tanggalDoc), leftX + 40, y);
  y += 6.5;

  const getHonJabatanText = (item: SpjDocumentPackage['items'][number]) =>
    item.jabatanPeran?.trim()
      ? item.spesifikasi && item.spesifikasi !== '-'
        ? `${item.jabatanPeran} (${item.spesifikasi})`
        : item.jabatanPeran
      : item.spesifikasi && item.spesifikasi !== '-'
        ? item.spesifikasi
        : '-';

  const honNoSamples = spj.items.map((_, idx) => String(idx + 1));
  const honNamaSamples = spj.items.map((item) => item.namaBarang || spj.penerima || '-');
  const honJabSamples = spj.items.map((item) => getHonJabatanText(item));
  const honVolSamples = spj.items.map((item) => `${item.volume} ${item.satuan}`);
  const honBesaranSamples = spj.items.map((item) => formatNominalId(item.hargaSatuan));
  const honBrutoRowVals = spj.items.map((item) => Math.max(0, Math.round(item.jumlah || 0)));
  const honPphRowVals = spj.items.map((item) => Math.max(0, Math.round(Number(item.pajakPph21) || 0)));
  const honNettoRowVals = spj.items.map((_, i) => Math.max(0, honBrutoRowVals[i] - honPphRowVals[i]));
  const preSumBruto = honBrutoRowVals.reduce((acc, v) => acc + v, 0);
  const preSumPph = honPphRowVals.reduce((acc, v) => acc + v, 0);
  const totalBruto = preSumBruto > 0 ? preSumBruto : spj.jumlahBruto;
  const totalPph21 = preSumPph > 0 ? preSumPph : spj.pph21;
  const totalNetto = Math.max(0, totalBruto - totalPph21);

  const honBrutoSamples = [...honBrutoRowVals.map(formatNominalId), formatNominalId(totalBruto)];
  const honPphSamples = [...honPphRowVals.map(formatNominalId), formatNominalId(totalPph21)];
  const honNettoSamples = [...honNettoRowVals.map(formatNominalId), formatNominalId(totalNetto)];
  const honSigSamples =
    spj.items.length > 0 ? spj.items.map((_, idx) => `${idx + 1}. ...`) : ['1. ...'];

  const cols = computeAutoColumnWidths(doc, leftX, contentWidth, [
    { label: 'No', align: 'center', kind: 'index', samples: honNoSamples, padX: 2.6, minFloor: 6.5 },
    { label: 'Nama Penerima', align: 'left', kind: 'text', samples: honNamaSamples, padX: 2.8 },
    { label: 'Jabatan / Tugas', align: 'left', kind: 'text', samples: honJabSamples, padX: 2.8 },
    { label: 'Vol', align: 'center', kind: 'compact', samples: honVolSamples, padX: 2.6 },
    { label: 'Besaran (Rp)', align: 'right', kind: 'currency', samples: honBesaranSamples, padX: 2.8 },
    { label: 'Bruto (Rp)', align: 'right', kind: 'currency', samples: honBrutoSamples, isBoldSamples: true, padX: 2.8 },
    { label: 'PPh 21 (Rp)', align: 'right', kind: 'currency', samples: honPphSamples, isBoldSamples: true, padX: 2.8 },
    { label: 'Netto (Rp)', align: 'right', kind: 'currency', samples: honNettoSamples, isBoldSamples: true, padX: 2.8 },
    { label: 'Tanda Tangan', align: 'center', kind: 'compact', samples: honSigSamples, sampleFont: 'mono', padX: 2.8 },
  ]);

  const drawHeader = (headerY: number) =>
    drawDynamicTableHeader(doc, leftX, contentWidth, headerY, cols, {
      minH: 12.5,
      lineHeight: 4.4,
      fontSize: 10,
      padV: 4.2,
    });

  y = drawHeader(y);
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);

  spj.items.forEach((item, idx) => {
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    const namaLines = doc.splitTextToSize(
      item.namaBarang || spj.penerima,
      Math.max(6, cols[1].w - 2.4)
    ) as string[];
    const jabatanText = getHonJabatanText(item);
    const jabLines = doc.splitTextToSize(jabatanText, Math.max(6, cols[2].w - 2.4)) as string[];
    const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, Math.max(6, cols[3].w - 1.5)) as string[];
    const rowLines = Math.max(namaLines.length, jabLines.length, volLines.length, 1);
    const rowHeight = Math.max(12.5, rowLines * 4.8 + 4.2);

    if (y + rowHeight > maxContentBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawHeader(PDF_MARGIN_MM);
      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(10);
    }

    const rowBruto = honBrutoRowVals[idx];
    const rowPph21 = honPphRowVals[idx];
    const rowNetto = honNettoRowVals[idx];

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    doc.rect(leftX, y, contentWidth, rowHeight);
    let cx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      cx += cols[i].w;
      doc.line(cx, y, cx, y + rowHeight);
    }

    setPdfFont(doc, 'sans', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 6.2, { align: 'center' });
    doc.text(namaLines, cols[1].x + 1.2, y + 5.8);
    doc.text(jabLines, cols[2].x + 1.2, y + 5.8);
    doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.8, { align: 'center' });
    setPdfFont(doc, 'mono', 'normal');
    doc.text(formatNominalId(item.hargaSatuan), cols[4].x + cols[4].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[4].w - 2.2),
    });
    doc.text(formatNominalId(rowBruto), cols[5].x + cols[5].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[5].w - 2.2),
    });
    doc.text(formatNominalId(rowPph21), cols[6].x + cols[6].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[6].w - 2.2),
    });
    setPdfFont(doc, 'mono', 'bold');
    doc.text(formatNominalId(rowNetto), cols[7].x + cols[7].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[7].w - 2.2),
    });

    // Tanda tangan zig-zag (1. ..... kiri, 2. ..... kanan)
    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(10);
    if (idx % 2 === 0) {
      doc.text(`${idx + 1}. ...`, cols[8].x + 1.2, y + rowHeight - 2.6, {
        align: 'left',
        maxWidth: Math.max(4, cols[8].w - 2.2),
      });
    } else {
      doc.text(`${idx + 1}. ...`, cols[8].x + cols[8].w - 1.2, y + rowHeight - 2.6, {
        align: 'right',
        maxWidth: Math.max(4, cols[8].w - 2.2),
      });
    }

    y += rowHeight;
  });

  if (y + 10.5 > maxContentBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM;
  }

  doc.setFillColor(245, 245, 245);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, contentWidth, 10.5, 'FD');
  let tcx = leftX;
  for (let i = 0; i < cols.length - 1; i++) {
    tcx += cols[i].w;
    if (i >= 4) doc.line(tcx, y, tcx, y + 10.5);
  }
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('JUMLAH TOTAL', cols[4].x + cols[4].w - 1.2, y + 6.9, { align: 'right' });
  setPdfFont(doc, 'mono', 'bold');
  doc.text(formatNominalId(totalBruto), cols[5].x + cols[5].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: Math.max(4, cols[5].w - 2.2),
  });
  doc.text(formatNominalId(totalPph21), cols[6].x + cols[6].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: Math.max(4, cols[6].w - 2.2),
  });
  doc.text(formatNominalId(totalNetto), cols[7].x + cols[7].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: Math.max(4, cols[7].w - 2.2),
  });

  y += 14.5;
  setPdfFont(doc, 'sans', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const honTerbLines = doc.splitTextToSize(`Terbilang: ${terbilang(totalBruto)}`, contentWidth) as string[];
  doc.text(honTerbLines, leftX, y);
  y += honTerbLines.length * 5.0 + 1.5;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const honNetLines = doc.splitTextToSize(
    `Total Diterima Bersih (Netto): ${formatRupiah(totalNetto)} (Potongan PPh 21: ${formatRupiah(totalPph21)})`,
    contentWidth
  ) as string[];
  doc.text(honNetLines, leftX, y);

  y += honNetLines.length * 5.0 + 8;
  if (y + 40 > pageHeight - PDF_MARGIN_BOTTOM_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  drawSignatureBlock(
    doc,
    leftX,
    y,
    70,
    'Mengetahui / Setuju Bayar,\nKepala Sekolah',
    spj.sekolah.namaKepalaSekolah,
    spj.sekolah.nipKepalaSekolah
  );
  drawSignatureBlock(
    doc,
    rightX - 70,
    y,
    70,
    `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},\nBendahara BOSP`,
    spj.sekolah.namaBendahara,
    spj.sekolah.nipBendahara,
    8
  );
}

async function renderFakturSppdPage(doc: jsPDF, spj: SpjDocumentPackage) {
  let y = await drawKopSurat(doc, spj);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX; // 172.1 mm pada F4
  const titleCenterX = (leftX + rightX) / 2;
  const maxContentBottomY = pageHeight - PDF_MARGIN_BOTTOM_MM - 4;
  const nomorDoc = resolveNomorFaktur(spj);
  const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text('DAFTAR PENERIMAAN BIAYA PERJALANAN DINAS (SPPD)', titleCenterX, y, {
    align: 'center',
  });
  setPdfFont(doc, 'mono', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${nomorDoc}  |  No. Bukti BKU: ${spj.noBuktiBku}`, titleCenterX, y + 5.2, {
    align: 'center',
  });

  y += 12.0;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
  doc.text('Keperluan / Tugas', leftX, y);
  doc.text(':', leftX + 36, y);
  setPdfFont(doc, 'sans', 'bold');
  doc.text(uraianLines, leftX + 40, y);
  y += uraianLines.length * 4.9 + 1.8;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.text('Kode Keg. / Rek.', leftX, y);
  doc.text(':', leftX + 36, y);
  setPdfFont(doc, 'mono', 'normal');
  const kodeMetaLines = doc.splitTextToSize(
    `${spj.kodeKegiatan}  /  ${spj.kodeRekening}  (TA ${spj.sekolah.tahunAnggaran})`,
    contentWidth - 40
  ) as string[];
  doc.text(kodeMetaLines, leftX + 40, y);
  y += kodeMetaLines.length * 4.0 + 0.6;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.text('Tanggal Bayar', leftX, y);
  doc.text(':', leftX + 36, y);
  doc.text(formatTanggalIndonesia(tanggalDoc), leftX + 40, y);
  y += 6.5;

  const getSppdNipText = (item: SpjDocumentPackage['items'][number]) =>
    (item.nipGolongan || '').replace(/^NIP(?:\/Gol)?\s*:\s*/i, '').trim();
  const getSppdPelaksanaText = (item: SpjDocumentPackage['items'][number]) => {
    const nama = item.namaBarang || spj.penerima;
    const nip = getSppdNipText(item);
    return nip ? `${nama}\n${nip}` : nama;
  };
  const getSppdTujuanText = (item: SpjDocumentPackage['items'][number]) => {
    const tujuanParts = [
      item.tujuanTanggal?.trim() || '',
      item.spesifikasi && item.spesifikasi !== '-' ? item.spesifikasi : '',
    ].filter(Boolean);
    return tujuanParts.length > 0 ? tujuanParts.join(' — ') : spj.uraianKegiatan;
  };

  const sppdNoSamples = spj.items.map((_, idx) => String(idx + 1));
  const sppdPelaksanaSamples = spj.items.map(getSppdPelaksanaText);
  const sppdTujuanSamples = spj.items.map(getSppdTujuanText);
  const sppdVolSamples = spj.items.map((item) => `${item.volume} ${item.satuan}`);
  const sppdTarifSamples = spj.items.map((item) => formatNominalId(item.hargaSatuan));
  const sppdRowAmounts = spj.items.map((item) => Math.max(0, Math.round(item.jumlah || 0)));
  const preSumSppd = sppdRowAmounts.reduce((acc, v) => acc + v, 0);
  const totalSppd = preSumSppd > 0 ? preSumSppd : spj.jumlahBruto;
  const sppdJumlahSamples = [...sppdRowAmounts.map(formatNominalId), formatNominalId(totalSppd)];
  const sppdSigSamples =
    spj.items.length > 0 ? spj.items.map((_, idx) => `${idx + 1}. ...`) : ['1. ...'];

  const cols = computeAutoColumnWidths(doc, leftX, contentWidth, [
    { label: 'No', align: 'center', kind: 'index', samples: sppdNoSamples, padX: 2.8, minFloor: 6.5 },
    { label: 'Nama Pelaksana / NIP', align: 'left', kind: 'text', samples: sppdPelaksanaSamples, padX: 3.4, minFloor: 37 },
    { label: 'Tujuan & Rincian Biaya', align: 'left', kind: 'text', samples: sppdTujuanSamples, padX: 3.4 },
    { label: 'Lama / Vol', align: 'center', kind: 'compact', samples: sppdVolSamples, padX: 3.0 },
    { label: 'Tarif Satuan (Rp)', align: 'right', kind: 'currency', samples: sppdTarifSamples, padX: 3.2 },
    { label: 'Jumlah Diterima (Rp)', align: 'right', kind: 'currency', samples: sppdJumlahSamples, isBoldSamples: true, padX: 3.2 },
    { label: 'Tanda Tangan', align: 'center', kind: 'compact', samples: sppdSigSamples, sampleFont: 'mono', padX: 3.2 },
  ]);

  const drawHeader = (headerY: number) =>
    drawDynamicTableHeader(doc, leftX, contentWidth, headerY, cols, {
      minH: 12.5,
      lineHeight: 4.4,
      fontSize: 10,
      padV: 4.2,
    });

  y = drawHeader(y);
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);

  spj.items.forEach((item, idx) => {
    const namaText = item.namaBarang || spj.penerima;
    const nipText = getSppdNipText(item);
    const tujuanText = getSppdTujuanText(item);

    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    const namaLines = doc.splitTextToSize(namaText, Math.max(6, cols[1].w - 3)) as string[];
    doc.setFontSize(9);
    const nipLines = nipText
      ? (doc.splitTextToSize(nipText, Math.max(6, cols[1].w - 3)) as string[])
      : [];
    doc.setFontSize(10);
    const tujuanLines = doc.splitTextToSize(tujuanText, Math.max(6, cols[2].w - 3)) as string[];
    const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, Math.max(6, cols[3].w - 2)) as string[];
    const pelaksanaContentH =
      namaLines.length * 4.8 + (nipLines.length > 0 ? nipLines.length * 4.2 + 0.4 : 0);
    const otherContentH = Math.max(tujuanLines.length, volLines.length, 1) * 4.8;
    const rowHeight = Math.max(12.5, pelaksanaContentH + 4.2, otherContentH + 4.2);

    if (y + rowHeight > maxContentBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawHeader(PDF_MARGIN_MM);
      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(10);
    }

    const rowAmount = sppdRowAmounts[idx];

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    doc.rect(leftX, y, contentWidth, rowHeight);
    let cx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      cx += cols[i].w;
      doc.line(cx, y, cx, y + rowHeight);
    }

    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 6.2, { align: 'center' });
    doc.text(namaLines, cols[1].x + 1.5, y + 5.8);
    if (nipLines.length > 0) {
      doc.setFontSize(9);
      doc.text(nipLines, cols[1].x + 1.5, y + 5.8 + namaLines.length * 4.8 + 0.4);
      doc.setFontSize(10);
    }
    doc.text(tujuanLines, cols[2].x + 1.5, y + 5.8);
    doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.8, { align: 'center' });
    setPdfFont(doc, 'mono', 'normal');
    doc.text(formatNominalId(item.hargaSatuan), cols[4].x + cols[4].w - 1.5, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[4].w - 2.5),
    });
    setPdfFont(doc, 'mono', 'bold');
    doc.text(formatNominalId(rowAmount), cols[5].x + cols[5].w - 1.5, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[5].w - 2.5),
    });

    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(10);
    if (idx % 2 === 0) {
      doc.text(`${idx + 1}. ...`, cols[6].x + 1.5, y + rowHeight - 2.6, {
        align: 'left',
        maxWidth: Math.max(4, cols[6].w - 2.5),
      });
    } else {
      doc.text(`${idx + 1}. ...`, cols[6].x + cols[6].w - 1.5, y + rowHeight - 2.6, {
        align: 'right',
        maxWidth: Math.max(4, cols[6].w - 2.5),
      });
    }

    y += rowHeight;
  });

  if (y + 10.5 > maxContentBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM;
  }

  doc.setFillColor(245, 245, 245);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, contentWidth, 10.5, 'FD');
  let tcx = leftX;
  for (let i = 0; i < cols.length - 1; i++) {
    tcx += cols[i].w;
    if (i >= 4) doc.line(tcx, y, tcx, y + 10.5);
  }
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('TOTAL BIAYA PERJALANAN DINAS (SPPD)', cols[4].x + cols[4].w - 1.5, y + 6.9, {
    align: 'right',
  });
  setPdfFont(doc, 'mono', 'bold');
  doc.text(formatNominalId(totalSppd), cols[5].x + cols[5].w - 1.5, y + 6.9, {
    align: 'right',
    maxWidth: Math.max(4, cols[5].w - 2.5),
  });

  y += 14.5;
  setPdfFont(doc, 'sans', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const sppdTerbLines = doc.splitTextToSize(`Terbilang: ${terbilang(totalSppd)}`, contentWidth) as string[];
  doc.text(sppdTerbLines, leftX, y);
  y += sppdTerbLines.length * 5.0 + 1.5;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const sppdNoteLines = doc.splitTextToSize(
    'Biaya perjalanan dinas telah dibayarkan sesuai bukti pengeluaran riil / surat tugas (bebas potongan pajak).',
    contentWidth
  ) as string[];
  doc.text(sppdNoteLines, leftX, y);

  y += sppdNoteLines.length * 5.0 + 8;
  if (y + 40 > pageHeight - PDF_MARGIN_BOTTOM_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  drawSignatureBlock(
    doc,
    leftX,
    y,
    70,
    'Mengetahui / Setuju Bayar,\nKepala Sekolah',
    spj.sekolah.namaKepalaSekolah,
    spj.sekolah.nipKepalaSekolah
  );
  drawSignatureBlock(
    doc,
    rightX - 70,
    y,
    70,
    `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},\nBendahara BOSP`,
    spj.sekolah.namaBendahara,
    spj.sekolah.nipBendahara,
    8
  );
}

async function renderFakturJasaUpahPage(doc: jsPDF, spj: SpjDocumentPackage) {
  let y = await drawKopSurat(doc, spj);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX; // 172.1 mm pada F4
  const titleCenterX = (leftX + rightX) / 2;
  const maxContentBottomY = pageHeight - PDF_MARGIN_BOTTOM_MM - 4;
  const nomorDoc = resolveNomorFaktur(spj);
  const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(0, 0, 0);
  doc.text('DAFTAR PENERIMAAN JASA / UPAH', titleCenterX, y, { align: 'center' });
  setPdfFont(doc, 'mono', 'normal');
  doc.setFontSize(8);
  doc.text(`Nomor: ${nomorDoc}  |  No. Bukti BKU: ${spj.noBuktiBku}`, titleCenterX, y + 5.2, {
    align: 'center',
  });

  y += 12.0;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 44) as string[];
  doc.text('Pekerjaan / Jasa', leftX, y);
  doc.text(':', leftX + 40, y);
  setPdfFont(doc, 'sans', 'bold');
  doc.text(uraianLines, leftX + 44, y);
  y += uraianLines.length * 4.9 + 1.8;

  setPdfFont(doc, 'sans', 'normal');
  doc.text('Penerima / Koord.', leftX, y);
  doc.text(':', leftX + 40, y);
  const penerimaStr =
    spj.alamatPenerima && spj.alamatPenerima !== '-'
      ? `${spj.penerima} (${spj.alamatPenerima})`
      : spj.penerima;
  const penerimaLines = doc.splitTextToSize(penerimaStr, contentWidth - 44) as string[];
  doc.text(penerimaLines, leftX + 44, y);
  y += penerimaLines.length * 4.9 + 1.4;

  doc.setFontSize(8);
  doc.text('Kode Keg. / Rek.', leftX, y);
  doc.text(':', leftX + 40, y);
  setPdfFont(doc, 'mono', 'normal');
  const kodeMetaLines = doc.splitTextToSize(
    `${spj.kodeKegiatan}  /  ${spj.kodeRekening}  (TA ${spj.sekolah.tahunAnggaran})`,
    contentWidth - 44
  ) as string[];
  doc.text(kodeMetaLines, leftX + 44, y);
  y += kodeMetaLines.length * 4.0 + 0.6;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.text('Tanggal Bayar', leftX, y);
  doc.text(':', leftX + 40, y);
  doc.text(formatTanggalIndonesia(tanggalDoc), leftX + 44, y);
  y += 6.5;

  const getJasaDescText = (item: SpjDocumentPackage['items'][number]) =>
    item.jabatanPeran?.trim()
      ? item.spesifikasi && item.spesifikasi !== '-'
        ? `${item.jabatanPeran} (${item.spesifikasi})`
        : item.jabatanPeran
      : item.spesifikasi && item.spesifikasi !== '-'
        ? item.spesifikasi
        : spj.uraianKegiatan;

  const juNoSamples = spj.items.map((_, idx) => String(idx + 1));
  const juNamaSamples = spj.items.map((item) => item.namaBarang || spj.penerima || '-');
  const juDescSamples = spj.items.map((item) => getJasaDescText(item));
  const juVolSamples = spj.items.map((item) => `${item.volume} ${item.satuan}`);
  const juUpahSamples = spj.items.map((item) => formatNominalId(item.hargaSatuan));
  const juBrutoRowVals = spj.items.map((item) => Math.max(0, Math.round(item.jumlah || 0)));
  const juPphRowVals = spj.items.map((item) => Math.max(0, Math.round(Number(item.pajakPph21) || 0)));
  const juNettoRowVals = spj.items.map((_, i) => Math.max(0, juBrutoRowVals[i] - juPphRowVals[i]));
  const preSumBruto = juBrutoRowVals.reduce((acc, v) => acc + v, 0);
  const preSumPph = juPphRowVals.reduce((acc, v) => acc + v, 0);
  const fallbackPph = spj.pph21 + spj.pph23 + spj.pph22;
  const totalBruto = preSumBruto > 0 ? preSumBruto : spj.jumlahBruto;
  const totalPph = preSumPph > 0 ? preSumPph : fallbackPph;
  const totalNetto = Math.max(0, totalBruto - totalPph);

  const juBrutoSamples = [...juBrutoRowVals.map(formatNominalId), formatNominalId(totalBruto)];
  const juPphSamples = [...juPphRowVals.map(formatNominalId), formatNominalId(totalPph)];
  const juNettoSamples = [...juNettoRowVals.map(formatNominalId), formatNominalId(totalNetto)];
  const juSigSamples =
    spj.items.length > 0 ? spj.items.map((_, idx) => `${idx + 1}. ...`) : ['1. ...'];

  const cols = computeAutoColumnWidths(doc, leftX, contentWidth, [
    { label: 'No', align: 'center', kind: 'index', samples: juNoSamples, padX: 2.6, minFloor: 6.5 },
    { label: 'Nama Penerima', align: 'left', kind: 'text', samples: juNamaSamples, padX: 2.8 },
    { label: 'Uraian Jasa / Pekerjaan', align: 'left', kind: 'text', samples: juDescSamples, padX: 2.8 },
    { label: 'Vol', align: 'center', kind: 'compact', samples: juVolSamples, padX: 2.6 },
    { label: 'Upah / Tarif (Rp)', align: 'right', kind: 'currency', samples: juUpahSamples, padX: 2.8 },
    { label: 'Bruto (Rp)', align: 'right', kind: 'currency', samples: juBrutoSamples, isBoldSamples: true, padX: 2.8 },
    { label: 'Pot. PPh (Rp)', align: 'right', kind: 'currency', samples: juPphSamples, isBoldSamples: true, padX: 2.8 },
    { label: 'Netto (Rp)', align: 'right', kind: 'currency', samples: juNettoSamples, isBoldSamples: true, padX: 2.8 },
    { label: 'Tanda Tangan', align: 'center', kind: 'compact', samples: juSigSamples, sampleFont: 'mono', padX: 2.8 },
  ]);

  const drawHeader = (headerY: number) =>
    drawDynamicTableHeader(doc, leftX, contentWidth, headerY, cols, {
      minH: 12.5,
      lineHeight: 4.4,
      fontSize: 10,
      padV: 4.2,
    });

  y = drawHeader(y);
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);

  spj.items.forEach((item, idx) => {
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    const namaLines = doc.splitTextToSize(
      item.namaBarang || spj.penerima,
      Math.max(6, cols[1].w - 2.4)
    ) as string[];
    const descText = getJasaDescText(item);
    const descLines = doc.splitTextToSize(descText, Math.max(6, cols[2].w - 2.4)) as string[];
    const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, Math.max(6, cols[3].w - 1.5)) as string[];
    const rowLines = Math.max(namaLines.length, descLines.length, volLines.length, 1);
    const rowHeight = Math.max(12.5, rowLines * 4.8 + 4.2);

    if (y + rowHeight > maxContentBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawHeader(PDF_MARGIN_MM);
      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(10);
    }

    const rowBruto = juBrutoRowVals[idx];
    const rowPph = juPphRowVals[idx];
    const rowNetto = juNettoRowVals[idx];

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.28);
    doc.rect(leftX, y, contentWidth, rowHeight);
    let cx = leftX;
    for (let i = 0; i < cols.length - 1; i++) {
      cx += cols[i].w;
      doc.line(cx, y, cx, y + rowHeight);
    }

    setPdfFont(doc, 'sans', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 6.2, { align: 'center' });
    doc.text(namaLines, cols[1].x + 1.2, y + 5.8);
    doc.text(descLines, cols[2].x + 1.2, y + 5.8);
    doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.8, { align: 'center' });
    setPdfFont(doc, 'mono', 'normal');
    doc.text(formatNominalId(item.hargaSatuan), cols[4].x + cols[4].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[4].w - 2.2),
    });
    doc.text(formatNominalId(rowBruto), cols[5].x + cols[5].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[5].w - 2.2),
    });
    doc.text(formatNominalId(rowPph), cols[6].x + cols[6].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[6].w - 2.2),
    });
    setPdfFont(doc, 'mono', 'bold');
    doc.text(formatNominalId(rowNetto), cols[7].x + cols[7].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[7].w - 2.2),
    });

    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(10);
    if (idx % 2 === 0) {
      doc.text(`${idx + 1}. ...`, cols[8].x + 1.2, y + rowHeight - 2.6, {
        align: 'left',
        maxWidth: Math.max(4, cols[8].w - 2.2),
      });
    } else {
      doc.text(`${idx + 1}. ...`, cols[8].x + cols[8].w - 1.2, y + rowHeight - 2.6, {
        align: 'right',
        maxWidth: Math.max(4, cols[8].w - 2.2),
      });
    }

    y += rowHeight;
  });

  if (y + 10.5 > maxContentBottomY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM;
  }

  doc.setFillColor(245, 245, 245);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, contentWidth, 10.5, 'FD');
  let tcx = leftX;
  for (let i = 0; i < cols.length - 1; i++) {
    tcx += cols[i].w;
    if (i >= 4) doc.line(tcx, y, tcx, y + 10.5);
  }
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('JUMLAH TOTAL', cols[4].x + cols[4].w - 1.2, y + 6.9, { align: 'right' });
  setPdfFont(doc, 'mono', 'bold');
  doc.text(formatNominalId(totalBruto), cols[5].x + cols[5].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: Math.max(4, cols[5].w - 2.2),
  });
  doc.text(formatNominalId(totalPph), cols[6].x + cols[6].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: Math.max(4, cols[6].w - 2.2),
  });
  doc.text(formatNominalId(totalNetto), cols[7].x + cols[7].w - 1.2, y + 6.9, {
    align: 'right',
    maxWidth: Math.max(4, cols[7].w - 2.2),
  });

  y += 14.5;
  setPdfFont(doc, 'sans', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const juTerbLines = doc.splitTextToSize(`Terbilang: ${terbilang(totalBruto)}`, contentWidth) as string[];
  doc.text(juTerbLines, leftX, y);
  y += juTerbLines.length * 5.0 + 1.5;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const juNetLines = doc.splitTextToSize(
    `Total Diterima Bersih (Netto): ${formatRupiah(totalNetto)} (Potongan PPh: ${formatRupiah(totalPph)})`,
    contentWidth
  ) as string[];
  doc.text(juNetLines, leftX, y);

  y += juNetLines.length * 5.0 + 8;
  if (y + 40 > pageHeight - PDF_MARGIN_BOTTOM_MM) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
    y = PDF_MARGIN_MM + 4;
  }

  drawSignatureBlock(
    doc,
    leftX,
    y,
    70,
    'Mengetahui / Setuju Bayar,\nKepala Sekolah',
    spj.sekolah.namaKepalaSekolah,
    spj.sekolah.nipKepalaSekolah
  );
  drawSignatureBlock(
    doc,
    rightX - 70,
    y,
    70,
    `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},\nBendahara BOSP`,
    spj.sekolah.namaBendahara,
    spj.sekolah.nipBendahara,
    8
  );
}

async function drawKopSuratCompact(
  doc: jsPDF,
  spj: SpjDocumentPackage,
  topY = 18
): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const s = spj.sekolah;
  const [kopLine1, kopLine2] = splitKopDinasLines(s);

  const logoSize = 21.5;
  const maxKopTextW = rightX - leftX - logoSize * 2 - 2;
  const centerX = (leftX + rightX) / 2;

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

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10.8);
  const kop1Lines = doc.splitTextToSize(kopLine1, maxKopTextW) as string[];
  const kop2Lines = doc.splitTextToSize(kopLine2, maxKopTextW) as string[];

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(14);
  const schoolLines = doc.splitTextToSize(s.namaSekolah.toUpperCase(), maxKopTextW) as string[];

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8.8);
  const a1Lines = addrLine1
    ? (doc.splitTextToSize(`Alamat : ${addrLine1}`, maxKopTextW) as string[])
    : [];
  const a2Lines = addrLine2 ? (doc.splitTextToSize(addrLine2, maxKopTextW) as string[]) : [];

  let measureY = topY + 3.4;
  measureY += kop1Lines.length * 4.6;
  measureY += kop2Lines.length * 4.2;
  measureY += 1.4;
  measureY += Math.max(0, schoolLines.length - 1) * 5.2 + (schoolLines.length > 0 ? 4.3 : 0);
  measureY += a1Lines.length * 3.7;
  measureY += a2Lines.length * 3.7;

  const lineY = Math.max(topY + logoSize + 2.0, measureY - 1.1);
  const logoTopY = topY + Math.max(0, (lineY - 1.5 - topY - logoSize) / 2);

  if (s.logoKiri) {
    const leftImg = await dataUrlToPng(s.logoKiri, 200, 200);
    if (leftImg) {
      doc.addImage(leftImg, 'PNG', leftX, logoTopY, logoSize, logoSize);
    }
  }
  if (s.logoKanan) {
    const rightImg = await dataUrlToPng(s.logoKanan, 200, 200);
    if (rightImg) {
      doc.addImage(rightImg, 'PNG', rightX - logoSize, logoTopY, logoSize, logoSize);
    }
  }

  let cy = topY + 3.4;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10.8);
  doc.setTextColor(0, 0, 0);
  for (const line of kop1Lines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 4.6;
  }
  for (const line of kop2Lines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 4.2;
  }

  cy += 1.4;
  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(0, 0, 0);
  schoolLines.forEach((line, idx) => {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += idx < schoolLines.length - 1 ? 5.2 : 4.3;
  });

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(0, 0, 0);
  for (const line of a1Lines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 3.7;
  }
  for (const line of a2Lines) {
    doc.text(line, centerX, cy, { align: 'center' });
    cy += 3.7;
  }

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.85);
  doc.line(leftX, lineY, rightX, lineY);
  doc.setLineWidth(0.3);
  doc.line(leftX, lineY + 1.0, rightX, lineY + 1.0);

  return lineY + 5.0;
}

function drawSignatureBlockCompact(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  title: string,
  name: string,
  nip: string,
  firstLineFontSize?: number
) {
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const hasExplicitLines = title.includes('\n');
  const titleLines = hasExplicitLines
    ? title.split('\n').flatMap((part) => doc.splitTextToSize(part, width + 6) as string[])
    : (doc.splitTextToSize(title, width + 6) as string[]);
  if (hasExplicitLines) {
    const maxTitleLineW = Math.max(
      ...titleLines.map((line, idx) => {
        doc.setFontSize(idx === 0 && firstLineFontSize ? firstLineFontSize : 10);
        return doc.getTextWidth(line);
      }),
      0
    );
    const titleLeftX = Math.max(x, x + width / 2 - maxTitleLineW / 2);
    titleLines.forEach((line, idx) => {
      doc.setFontSize(idx === 0 && firstLineFontSize ? firstLineFontSize : 10);
      doc.text(line, titleLeftX, y + idx * 4.3);
    });
    doc.setFontSize(10);
  } else {
    doc.text(titleLines, x + width / 2, y, { align: 'center' });
  }
  const extraTitleH = Math.max(0, titleLines.length - 1) * 4.3;

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const nameY = y + 20.5 + extraTitleH;
  const cleanName = (name || '').trim();
  const nameLines = cleanName ? (doc.splitTextToSize(cleanName, width) as string[]) : [];
  if (nameLines.length > 0) {
    doc.text(nameLines, x + width / 2, nameY, { align: 'center' });
  }
  const extraNameH = Math.max(0, nameLines.length - 1) * 4.2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(x + 3, nameY + 1.1 + extraNameH, x + width - 3, nameY + 1.1 + extraNameH);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(
    nip && nip !== '-' ? `NIP. ${nip}` : 'Rekanan / Penyedia',
    x + width / 2,
    nameY + 5.2 + extraNameH,
    {
      align: 'center',
      maxWidth: width + 6,
    }
  );
}

async function renderKuitansiFakturSinglePage(
  doc: jsPDF,
  spj: SpjDocumentPackage,
  fmt: FakturFormat
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX; // 172.1 mm pada F4
  const titleCenterX = (leftX + rightX) / 2;
  const maxBottomY = pageHeight - PDF_MARGIN_BOTTOM_MM; // 312.5 mm pada F4 (margin bawah 1,75 cm)
  const s = spj.sekolah;

  // =========================================================
  // BAGIAN ATAS: KUITANSI (dengan Kop Surat ringkas)
  // =========================================================
  let y = await drawKopSuratCompact(doc, spj, 12);

  y += 3.8;
  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(0, 0, 0);
  doc.text('K U I T A N S I', titleCenterX, y, { align: 'center' });

  y += 6.0;
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const metaRows: Array<[string, string, boolean]> = [
    ['Nomor', extractKuitansiShortNumber(spj.nomorKuitansi, spj.noBuktiBku), true],
    ['Tahun Anggaran', s.tahunAnggaran, false],
    ['Nomor Bukti', spj.noBuktiBku, true],
    ['Kode Rekening', spj.kodeRekening, true],
  ];
  for (const [label, val, isMono] of metaRows) {
    setPdfFont(doc, 'sans', 'normal');
    doc.text(label, leftX, y);
    doc.text(':', leftX + 34, y);
    setPdfFont(doc, isMono ? 'mono' : 'sans', 'normal');
    doc.text(val, leftX + 38, y);
    y += 4.4;
  }
  drawDashedLine(doc, leftX, y - 1.0, leftX + 78);

  y += 4.5;
  setPdfFont(doc, 'sans', 'normal');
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
  setPdfFont(doc, 'sans', 'bolditalic');
  const terbilangLines = doc.splitTextToSize(spj.terbilang, valMaxW) as string[];
  doc.text(terbilangLines, valX, y);
  const terbilangEndY = y + (terbilangLines.length - 1) * 4.4 + 1.5;
  drawDashedLine(doc, valX, terbilangEndY, rightX);

  y = terbilangEndY + 4.5;
  setPdfFont(doc, 'sans', 'normal');
  doc.text('Untuk Pembayaran', leftX, y);
  doc.text(':', colonX, y);
  const uraianLines = doc.splitTextToSize(spj.uraianKegiatan, valMaxW) as string[];
  doc.text(uraianLines, valX, y);
  const uraianEndY = y + (uraianLines.length - 1) * 4.4 + 1.5;
  drawDashedLine(doc, valX, uraianEndY, rightX);

  // Kotak Terbilang Rp (diperbesar ke 14pt agar nominal lebih jelas)
  y = uraianEndY + 3.8;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.text('Terbilang', leftX, y + 6.8);
  doc.text(':', leftX + 21, y + 6.8);

  const nominalText = formatRupiahDot(spj.jumlahBruto);
  setPdfFont(doc, 'sans', 'bolditalic');
  doc.setFontSize(14);
  const boxX = leftX + 26;
  const boxW = Math.max(56, doc.getTextWidth(nominalText) + 12);
  const boxH = 10.6;
  const skew = 2.6;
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
  doc.setTextColor(0, 0, 0);
  doc.text(nominalText, boxX + boxW / 2 + skew / 2, y + 7.3, {
    align: 'center',
  });

  // Tanda tangan Kuitansi (3 kolom, ruang tanda tangan diperlebar)
  y += boxH + 4.0;
  const col1X = leftX;
  const col2X = leftX + 55;
  const col3X = leftX + 112;
  const kotaTtd = (s.kecamatan || s.kabupaten || '')
    .replace(/^(Kecamatan|Kec\.)\s+/i, '')
    .replace(/^Kab\.\s*/i, '');

  setPdfFont(doc, 'sans', 'normal');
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

  const kuitansiNameY = y + 22.0;
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  const ksLines = doc.splitTextToSize(s.namaKepalaSekolah, 52) as string[];
  const ksExtraH = Math.max(0, ksLines.length - 1) * 4.2;
  doc.text(ksLines, col1X, kuitansiNameY);
  doc.setLineWidth(0.35);
  doc.line(
    col1X,
    kuitansiNameY + 1.0 + ksExtraH,
    col1X + Math.min(52, Math.max(36, ...ksLines.map((l) => doc.getTextWidth(l)))),
    kuitansiNameY + 1.0 + ksExtraH
  );

  const benLines = doc.splitTextToSize(s.namaBendahara, 52) as string[];
  const benExtraH = Math.max(0, benLines.length - 1) * 4.2;
  doc.text(benLines, col2X, kuitansiNameY);
  doc.line(
    col2X,
    kuitansiNameY + 1.0 + benExtraH,
    col2X + Math.min(52, Math.max(36, ...benLines.map((l) => doc.getTextWidth(l)))),
    kuitansiNameY + 1.0 + benExtraH
  );

  const cleanPen = (spj.penerima || '').trim();
  const penLines = cleanPen ? (doc.splitTextToSize(cleanPen, rightX - col3X) as string[]) : [];
  const penExtraH = Math.max(0, penLines.length - 1) * 4.2;
  if (penLines.length > 0) {
    doc.text(penLines, col3X, kuitansiNameY);
  }
  drawDashedLine(doc, col3X, kuitansiNameY + 1.3 + penExtraH, rightX);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`NIP. ${s.nipKepalaSekolah}`, col1X, kuitansiNameY + 4.5 + ksExtraH, { maxWidth: 52 });
  doc.text(`NIP. ${s.nipBendahara}`, col2X, kuitansiNameY + 4.5 + benExtraH, { maxWidth: 52 });

  const maxNameExtraH = Math.max(ksExtraH, benExtraH, penExtraH);

  // =========================================================
  // GARIS PEMISAH ANTARA KUITANSI (ATAS) & FAKTUR (BAWAH)
  // Diberi jarak yang lapang agar tidak mepet
  // =========================================================
  const dividerY = kuitansiNameY + 11.0 + maxNameExtraH;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.line(leftX, dividerY, rightX, dividerY);

  y = dividerY + 7.0;

  // =========================================================
  // BAGIAN BAWAH: FAKTUR (di lembar yang sama)
  // =========================================================
  const nomorFaktur = resolveNomorFaktur(spj);

  if (fmt === 'honorarium') {
    const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;
    setPdfFont(doc, 'display', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text('DAFTAR PENERIMAAN HONORARIUM', titleCenterX, y, { align: 'center' });
    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(8);
    doc.text(`Nomor: ${nomorFaktur}  |  No. Bukti BKU: ${spj.noBuktiBku}`, titleCenterX, y + 4.5, {
      align: 'center',
    });

    y += 9.2;
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const hUraian = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
    doc.text('Kegiatan / Uraian :', leftX, y);
    setPdfFont(doc, 'sans', 'bold');
    doc.text(hUraian, leftX + 38, y);
    y += hUraian.length * 4.5 + 1.2;
    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(8);
    const hMetaLines = doc.splitTextToSize(
      `Kode: ${spj.kodeKegiatan} / ${spj.kodeRekening} (TA ${s.tahunAnggaran})   |   Tgl Bayar: ${formatTanggalIndonesia(tanggalDoc)}`,
      contentWidth
    ) as string[];
    doc.text(hMetaLines, leftX, y);
    y += hMetaLines.length * 3.8 + 1.5;

    const getHonJabText = (item: SpjDocumentPackage['items'][number]) =>
      item.jabatanPeran?.trim() || (item.spesifikasi && item.spesifikasi !== '-' ? item.spesifikasi : '-');

    const honNoSamples = spj.items.map((_, idx) => String(idx + 1));
    const honNamaSamples = spj.items.map((item) => item.namaBarang || spj.penerima || '-');
    const honJabSamples = spj.items.map((item) => getHonJabText(item));
    const honVolSamples = spj.items.map((item) => `${item.volume} ${item.satuan}`);
    const honBesaranSamples = spj.items.map((item) => formatNominalId(item.hargaSatuan));
    const honBrutoRowVals = spj.items.map((item) => Math.max(0, Math.round(item.jumlah || 0)));
    const honPphRowVals = spj.items.map((item) => Math.max(0, Math.round(Number(item.pajakPph21) || 0)));
    const honNettoRowVals = spj.items.map((_, i) => Math.max(0, honBrutoRowVals[i] - honPphRowVals[i]));
    const preSumBruto = honBrutoRowVals.reduce((acc, v) => acc + v, 0);
    const preSumPph = honPphRowVals.reduce((acc, v) => acc + v, 0);
    const totalBruto = preSumBruto > 0 ? preSumBruto : spj.jumlahBruto;
    const totalPph21 = preSumPph > 0 ? preSumPph : spj.pph21;
    const totalNetto = Math.max(0, totalBruto - totalPph21);

    const honBrutoSamples = [...honBrutoRowVals.map(formatNominalId), formatNominalId(totalBruto)];
    const honPphSamples = [...honPphRowVals.map(formatNominalId), formatNominalId(totalPph21)];
    const honNettoSamples = [...honNettoRowVals.map(formatNominalId), formatNominalId(totalNetto)];
    const honSigSamples =
      spj.items.length > 0 ? spj.items.map((_, idx) => `${idx + 1}. ...`) : ['1. ...'];

    const cols = computeAutoColumnWidths(doc, leftX, contentWidth, [
      { label: 'No', align: 'center', kind: 'index', samples: honNoSamples, padX: 2.6, minFloor: 6.5 },
      { label: 'Nama Penerima', align: 'left', kind: 'text', samples: honNamaSamples, padX: 2.8 },
      { label: 'Jabatan / Tugas', align: 'left', kind: 'text', samples: honJabSamples, padX: 2.8 },
      { label: 'Vol', align: 'center', kind: 'compact', samples: honVolSamples, padX: 2.6 },
      { label: 'Besaran (Rp)', align: 'right', kind: 'currency', samples: honBesaranSamples, padX: 2.8 },
      { label: 'Bruto (Rp)', align: 'right', kind: 'currency', samples: honBrutoSamples, isBoldSamples: true, padX: 2.8 },
      { label: 'PPh 21 (Rp)', align: 'right', kind: 'currency', samples: honPphSamples, isBoldSamples: true, padX: 2.8 },
      { label: 'Netto (Rp)', align: 'right', kind: 'currency', samples: honNettoSamples, isBoldSamples: true, padX: 2.8 },
      { label: 'Tanda Tangan', align: 'center', kind: 'compact', samples: honSigSamples, sampleFont: 'mono', padX: 2.8 },
    ]);

    const drawHonHeader = (hy: number) =>
      drawDynamicTableHeader(doc, leftX, contentWidth, hy, cols, {
        minH: 10.5,
        lineHeight: 4.1,
        fontSize: 10,
        padV: 3.8,
      });

    y = drawHonHeader(y);
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);

    spj.items.forEach((item, idx) => {
      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(10);
      const namaLines = doc.splitTextToSize(
        item.namaBarang || spj.penerima,
        Math.max(6, cols[1].w - 2.4)
      ) as string[];
      const jabText = getHonJabText(item);
      const jabLines = doc.splitTextToSize(jabText, Math.max(6, cols[2].w - 2.4)) as string[];
      const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, Math.max(6, cols[3].w - 1.5)) as string[];
      const rowLines = Math.max(namaLines.length, jabLines.length, volLines.length, 1);
      const rowH = Math.max(10.5, rowLines * 4.5 + 3.5);

      if (y + rowH > maxBottomY - 6) {
        doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
        y = drawHonHeader(PDF_MARGIN_MM);
        setPdfFont(doc, 'sans', 'normal');
        doc.setFontSize(10);
      }

      const rBruto = honBrutoRowVals[idx];
      const rPph21 = honPphRowVals[idx];
      const rNetto = honNettoRowVals[idx];

      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.28);
      doc.rect(leftX, y, contentWidth, rowH);
      let cx = leftX;
      for (let i = 0; i < cols.length - 1; i++) {
        cx += cols[i].w;
        doc.line(cx, y, cx, y + rowH);
      }

      setPdfFont(doc, 'sans', 'normal');
      doc.setTextColor(0, 0, 0);
      doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 5.8, { align: 'center' });
      doc.text(namaLines, cols[1].x + 1.2, y + 5.5);
      doc.text(jabLines, cols[2].x + 1.2, y + 5.5);
      doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.5, { align: 'center' });
      setPdfFont(doc, 'mono', 'normal');
      doc.text(formatNominalId(item.hargaSatuan), cols[4].x + cols[4].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[4].w - 2.2),
      });
      doc.text(formatNominalId(rBruto), cols[5].x + cols[5].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[5].w - 2.2),
      });
      doc.text(formatNominalId(rPph21), cols[6].x + cols[6].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[6].w - 2.2),
      });
      setPdfFont(doc, 'mono', 'bold');
      doc.text(formatNominalId(rNetto), cols[7].x + cols[7].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[7].w - 2.2),
      });

      setPdfFont(doc, 'mono', 'normal');
      doc.setFontSize(10);
      if (idx % 2 === 0) {
        doc.text(`${idx + 1}. ...`, cols[8].x + 1.2, y + rowH - 2.2, {
          align: 'left',
          maxWidth: Math.max(4, cols[8].w - 2.2),
        });
      } else {
        doc.text(`${idx + 1}. ...`, cols[8].x + cols[8].w - 1.2, y + rowH - 2.2, {
          align: 'right',
          maxWidth: Math.max(4, cols[8].w - 2.2),
        });
      }
      y += rowH;
    });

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
    setPdfFont(doc, 'sans', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text('JUMLAH TOTAL', cols[4].x + cols[4].w - 1.2, y + 6.2, { align: 'right' });
    setPdfFont(doc, 'mono', 'bold');
    doc.text(formatNominalId(totalBruto), cols[5].x + cols[5].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[5].w - 2.2),
    });
    doc.text(formatNominalId(totalPph21), cols[6].x + cols[6].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[6].w - 2.2),
    });
    doc.text(formatNominalId(totalNetto), cols[7].x + cols[7].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[7].w - 2.2),
    });

    y += 14.0;
    setPdfFont(doc, 'sans', 'bolditalic');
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
      'Mengetahui / Setuju Bayar,\nKepala Sekolah',
      s.namaKepalaSekolah,
      s.nipKepalaSekolah
    );
    drawSignatureBlockCompact(
      doc,
      rightX - 70,
      y,
      70,
      `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},\nBendahara BOSP`,
      s.namaBendahara,
      s.nipBendahara,
      8
    );
    return;
  }

  if (fmt === 'sppd') {
    const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;
    setPdfFont(doc, 'display', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text('DAFTAR PENERIMAAN BIAYA PERJALANAN DINAS (SPPD)', titleCenterX, y, {
      align: 'center',
    });
    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(8);
    doc.text(`Nomor: ${nomorFaktur}  |  No. Bukti BKU: ${spj.noBuktiBku}`, titleCenterX, y + 4.5, {
      align: 'center',
    });

    y += 9.2;
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const sUraian = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
    doc.text('Keperluan / Tugas :', leftX, y);
    setPdfFont(doc, 'sans', 'bold');
    doc.text(sUraian, leftX + 38, y);
    y += sUraian.length * 4.5 + 1.2;
    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(8);
    const sMetaLines = doc.splitTextToSize(
      `Kode: ${spj.kodeKegiatan} / ${spj.kodeRekening} (TA ${s.tahunAnggaran})   |   Tgl Bayar: ${formatTanggalIndonesia(tanggalDoc)}`,
      contentWidth
    ) as string[];
    doc.text(sMetaLines, leftX, y);
    y += sMetaLines.length * 3.8 + 1.5;

    const getSppdNipText = (item: SpjDocumentPackage['items'][number]) =>
      (item.nipGolongan || '').replace(/^NIP(?:\/Gol)?\s*:\s*/i, '').trim();
    const getSppdPelaksanaText = (item: SpjDocumentPackage['items'][number]) => {
      const nama = item.namaBarang || spj.penerima;
      const nip = getSppdNipText(item);
      return nip ? `${nama}\n${nip}` : nama;
    };
    const getSppdTujuanText = (item: SpjDocumentPackage['items'][number]) => {
      const tujuanParts = [
        item.tujuanTanggal?.trim() || '',
        item.spesifikasi && item.spesifikasi !== '-' ? item.spesifikasi : '',
      ].filter(Boolean);
      return tujuanParts.length > 0 ? tujuanParts.join(' — ') : spj.uraianKegiatan;
    };

    const sppdNoSamples = spj.items.map((_, idx) => String(idx + 1));
    const sppdPelaksanaSamples = spj.items.map(getSppdPelaksanaText);
    const sppdTujuanSamples = spj.items.map(getSppdTujuanText);
    const sppdVolSamples = spj.items.map((item) => `${item.volume} ${item.satuan}`);
    const sppdTarifSamples = spj.items.map((item) => formatNominalId(item.hargaSatuan));
    const sppdRowAmounts = spj.items.map((item) => Math.max(0, Math.round(item.jumlah || 0)));
    const preSumSppd = sppdRowAmounts.reduce((acc, v) => acc + v, 0);
    const totalSppd = preSumSppd > 0 ? preSumSppd : spj.jumlahBruto;
    const sppdJumlahSamples = [...sppdRowAmounts.map(formatNominalId), formatNominalId(totalSppd)];
    const sppdSigSamples =
      spj.items.length > 0 ? spj.items.map((_, idx) => `${idx + 1}. ...`) : ['1. ...'];

    const cols = computeAutoColumnWidths(doc, leftX, contentWidth, [
      { label: 'No', align: 'center', kind: 'index', samples: sppdNoSamples, padX: 2.8, minFloor: 6.5 },
      { label: 'Nama Pelaksana / NIP', align: 'left', kind: 'text', samples: sppdPelaksanaSamples, padX: 3.0, minFloor: 37 },
      { label: 'Tujuan & Rincian Biaya', align: 'left', kind: 'text', samples: sppdTujuanSamples, padX: 3.0 },
      { label: 'Lama / Vol', align: 'center', kind: 'compact', samples: sppdVolSamples, padX: 2.8 },
      { label: 'Tarif Satuan (Rp)', align: 'right', kind: 'currency', samples: sppdTarifSamples, padX: 3.2 },
      { label: 'Jumlah Diterima (Rp)', align: 'right', kind: 'currency', samples: sppdJumlahSamples, isBoldSamples: true, padX: 3.2 },
      { label: 'Tanda Tangan', align: 'center', kind: 'compact', samples: sppdSigSamples, sampleFont: 'mono', padX: 3.0 },
    ]);

    const drawSppdHeader = (hy: number) =>
      drawDynamicTableHeader(doc, leftX, contentWidth, hy, cols, {
        minH: 10.5,
        lineHeight: 4.1,
        fontSize: 10,
        padV: 3.8,
      });

    y = drawSppdHeader(y);
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);

    spj.items.forEach((item, idx) => {
      const namaText = item.namaBarang || spj.penerima;
      const nipText = getSppdNipText(item);
      const tujuanText = getSppdTujuanText(item);

      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(10);
      const namaLines = doc.splitTextToSize(namaText, Math.max(6, cols[1].w - 2.5)) as string[];
      doc.setFontSize(9);
      const nipLines = nipText
        ? (doc.splitTextToSize(nipText, Math.max(6, cols[1].w - 2.5)) as string[])
        : [];
      doc.setFontSize(10);
      const tujuanLines = doc.splitTextToSize(tujuanText, Math.max(6, cols[2].w - 2.5)) as string[];
      const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, Math.max(6, cols[3].w - 2)) as string[];
      const pelaksanaContentH =
        namaLines.length * 4.5 + (nipLines.length > 0 ? nipLines.length * 4.0 + 0.3 : 0);
      const otherContentH = Math.max(tujuanLines.length, volLines.length, 1) * 4.5;
      const rowH = Math.max(10.5, pelaksanaContentH + 3.5, otherContentH + 3.5);

      if (y + rowH > maxBottomY - 6) {
        doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
        y = drawSppdHeader(PDF_MARGIN_MM);
        setPdfFont(doc, 'sans', 'normal');
        doc.setFontSize(10);
      }

      const rowAmount = sppdRowAmounts[idx];

      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.28);
      doc.rect(leftX, y, contentWidth, rowH);
      let cx = leftX;
      for (let i = 0; i < cols.length - 1; i++) {
        cx += cols[i].w;
        doc.line(cx, y, cx, y + rowH);
      }

      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 5.8, { align: 'center' });
      doc.text(namaLines, cols[1].x + 1.5, y + 5.5);
      if (nipLines.length > 0) {
        doc.setFontSize(9);
        doc.text(nipLines, cols[1].x + 1.5, y + 5.5 + namaLines.length * 4.5 + 0.3);
        doc.setFontSize(10);
      }
      doc.text(tujuanLines, cols[2].x + 1.5, y + 5.5);
      doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.5, { align: 'center' });
      setPdfFont(doc, 'mono', 'normal');
      doc.text(formatNominalId(item.hargaSatuan), cols[4].x + cols[4].w - 1.5, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[4].w - 2.5),
      });
      setPdfFont(doc, 'mono', 'bold');
      doc.text(formatNominalId(rowAmount), cols[5].x + cols[5].w - 1.5, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[5].w - 2.5),
      });

      setPdfFont(doc, 'mono', 'normal');
      doc.setFontSize(10);
      if (idx % 2 === 0) {
        doc.text(`${idx + 1}. ...`, cols[6].x + 1.5, y + rowH - 2.2, {
          align: 'left',
          maxWidth: Math.max(4, cols[6].w - 2.5),
        });
      } else {
        doc.text(`${idx + 1}. ...`, cols[6].x + cols[6].w - 1.5, y + rowH - 2.2, {
          align: 'right',
          maxWidth: Math.max(4, cols[6].w - 2.5),
        });
      }
      y += rowH;
    });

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
    setPdfFont(doc, 'sans', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text('TOTAL BIAYA SPPD', cols[4].x + cols[4].w - 1.5, y + 6.2, { align: 'right' });
    setPdfFont(doc, 'mono', 'bold');
    doc.text(formatNominalId(totalSppd), cols[5].x + cols[5].w - 1.5, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[5].w - 2.5),
    });

    y += 14.0;
    setPdfFont(doc, 'sans', 'bolditalic');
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
      'Mengetahui / Setuju Bayar,\nKepala Sekolah',
      s.namaKepalaSekolah,
      s.nipKepalaSekolah
    );
    drawSignatureBlockCompact(
      doc,
      rightX - 70,
      y,
      70,
      `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},\nBendahara BOSP`,
      s.namaBendahara,
      s.nipBendahara,
      8
    );
    return;
  }

  if (fmt === 'jasa_upah') {
    const tanggalDoc = spj.tanggalLunasBayar || spj.tanggalFaktur || spj.tanggalKuitansi;
    setPdfFont(doc, 'display', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text('DAFTAR PENERIMAAN JASA / UPAH', titleCenterX, y, { align: 'center' });
    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(8);
    doc.text(`Nomor: ${nomorFaktur}  |  No. Bukti BKU: ${spj.noBuktiBku}`, titleCenterX, y + 4.5, {
      align: 'center',
    });

    y += 9.2;
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const jUraian = doc.splitTextToSize(spj.uraianKegiatan, contentWidth - 40) as string[];
    doc.text('Pekerjaan / Jasa :', leftX, y);
    setPdfFont(doc, 'sans', 'bold');
    doc.text(jUraian, leftX + 38, y);
    y += jUraian.length * 4.5 + 1.2;
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    const jKoordLines = doc.splitTextToSize(spj.penerima, contentWidth - 40) as string[];
    doc.text('Penerima / Koord. :', leftX, y);
    doc.text(jKoordLines, leftX + 38, y);
    y += jKoordLines.length * 4.5 + 1.2;
    setPdfFont(doc, 'mono', 'normal');
    doc.setFontSize(8);
    const jMetaLines = doc.splitTextToSize(
      `Kode: ${spj.kodeKegiatan} / ${spj.kodeRekening} (TA ${s.tahunAnggaran})   |   Tgl Bayar: ${formatTanggalIndonesia(tanggalDoc)}`,
      contentWidth
    ) as string[];
    doc.text(jMetaLines, leftX, y);
    y += jMetaLines.length * 3.8 + 1.5;

    const getJasaDescText = (item: SpjDocumentPackage['items'][number]) =>
      item.jabatanPeran?.trim() ||
      (item.spesifikasi && item.spesifikasi !== '-' ? item.spesifikasi : spj.uraianKegiatan);

    const juNoSamples = spj.items.map((_, idx) => String(idx + 1));
    const juNamaSamples = spj.items.map((item) => item.namaBarang || spj.penerima || '-');
    const juDescSamples = spj.items.map((item) => getJasaDescText(item));
    const juVolSamples = spj.items.map((item) => `${item.volume} ${item.satuan}`);
    const juUpahSamples = spj.items.map((item) => formatNominalId(item.hargaSatuan));
    const juBrutoRowVals = spj.items.map((item) => Math.max(0, Math.round(item.jumlah || 0)));
    const juPphRowVals = spj.items.map((item) => Math.max(0, Math.round(Number(item.pajakPph21) || 0)));
    const juNettoRowVals = spj.items.map((_, i) => Math.max(0, juBrutoRowVals[i] - juPphRowVals[i]));
    const preSumBruto = juBrutoRowVals.reduce((acc, v) => acc + v, 0);
    const preSumPph = juPphRowVals.reduce((acc, v) => acc + v, 0);
    const fallbackPph = spj.pph21 + spj.pph23 + spj.pph22;
    const totalBruto = preSumBruto > 0 ? preSumBruto : spj.jumlahBruto;
    const totalPph = preSumPph > 0 ? preSumPph : fallbackPph;
    const totalNetto = Math.max(0, totalBruto - totalPph);

    const juBrutoSamples = [...juBrutoRowVals.map(formatNominalId), formatNominalId(totalBruto)];
    const juPphSamples = [...juPphRowVals.map(formatNominalId), formatNominalId(totalPph)];
    const juNettoSamples = [...juNettoRowVals.map(formatNominalId), formatNominalId(totalNetto)];
    const juSigSamples =
      spj.items.length > 0 ? spj.items.map((_, idx) => `${idx + 1}. ...`) : ['1. ...'];

    const cols = computeAutoColumnWidths(doc, leftX, contentWidth, [
      { label: 'No', align: 'center', kind: 'index', samples: juNoSamples, padX: 2.6, minFloor: 6.5 },
      { label: 'Nama Penerima', align: 'left', kind: 'text', samples: juNamaSamples, padX: 2.8 },
      { label: 'Uraian Jasa / Pekerjaan', align: 'left', kind: 'text', samples: juDescSamples, padX: 2.8 },
      { label: 'Vol', align: 'center', kind: 'compact', samples: juVolSamples, padX: 2.6 },
      { label: 'Upah / Tarif (Rp)', align: 'right', kind: 'currency', samples: juUpahSamples, padX: 2.8 },
      { label: 'Bruto (Rp)', align: 'right', kind: 'currency', samples: juBrutoSamples, isBoldSamples: true, padX: 2.8 },
      { label: 'Pot. PPh (Rp)', align: 'right', kind: 'currency', samples: juPphSamples, isBoldSamples: true, padX: 2.8 },
      { label: 'Netto (Rp)', align: 'right', kind: 'currency', samples: juNettoSamples, isBoldSamples: true, padX: 2.8 },
      { label: 'Tanda Tangan', align: 'center', kind: 'compact', samples: juSigSamples, sampleFont: 'mono', padX: 2.8 },
    ]);

    const drawJuHeader = (hy: number) =>
      drawDynamicTableHeader(doc, leftX, contentWidth, hy, cols, {
        minH: 10.5,
        lineHeight: 4.1,
        fontSize: 10,
        padV: 3.8,
      });

    y = drawJuHeader(y);
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);

    spj.items.forEach((item, idx) => {
      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(10);
      const namaLines = doc.splitTextToSize(
        item.namaBarang || spj.penerima,
        Math.max(6, cols[1].w - 2.4)
      ) as string[];
      const descText = getJasaDescText(item);
      const descLines = doc.splitTextToSize(descText, Math.max(6, cols[2].w - 2.4)) as string[];
      const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, Math.max(6, cols[3].w - 1.5)) as string[];
      const rowLines = Math.max(namaLines.length, descLines.length, volLines.length, 1);
      const rowH = Math.max(10.5, rowLines * 4.5 + 3.5);

      if (y + rowH > maxBottomY - 6) {
        doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
        y = drawJuHeader(PDF_MARGIN_MM);
        setPdfFont(doc, 'sans', 'normal');
        doc.setFontSize(10);
      }

      const rBruto = juBrutoRowVals[idx];
      const rPph = juPphRowVals[idx];
      const rNetto = juNettoRowVals[idx];

      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.28);
      doc.rect(leftX, y, contentWidth, rowH);
      let cx = leftX;
      for (let i = 0; i < cols.length - 1; i++) {
        cx += cols[i].w;
        doc.line(cx, y, cx, y + rowH);
      }

      setPdfFont(doc, 'sans', 'normal');
      doc.setTextColor(0, 0, 0);
      doc.text(String(idx + 1), cols[0].x + cols[0].w / 2, y + 5.8, { align: 'center' });
      doc.text(namaLines, cols[1].x + 1.2, y + 5.5);
      doc.text(descLines, cols[2].x + 1.2, y + 5.5);
      doc.text(volLines, cols[3].x + cols[3].w / 2, y + 5.5, { align: 'center' });
      setPdfFont(doc, 'mono', 'normal');
      doc.text(formatNominalId(item.hargaSatuan), cols[4].x + cols[4].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[4].w - 2.2),
      });
      doc.text(formatNominalId(rBruto), cols[5].x + cols[5].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[5].w - 2.2),
      });
      doc.text(formatNominalId(rPph), cols[6].x + cols[6].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[6].w - 2.2),
      });
      setPdfFont(doc, 'mono', 'bold');
      doc.text(formatNominalId(rNetto), cols[7].x + cols[7].w - 1.2, y + 5.8, {
        align: 'right',
        maxWidth: Math.max(4, cols[7].w - 2.2),
      });

      setPdfFont(doc, 'mono', 'normal');
      doc.setFontSize(10);
      if (idx % 2 === 0) {
        doc.text(`${idx + 1}. ...`, cols[8].x + 1.2, y + rowH - 2.2, {
          align: 'left',
          maxWidth: Math.max(4, cols[8].w - 2.2),
        });
      } else {
        doc.text(`${idx + 1}. ...`, cols[8].x + cols[8].w - 1.2, y + rowH - 2.2, {
          align: 'right',
          maxWidth: Math.max(4, cols[8].w - 2.2),
        });
      }
      y += rowH;
    });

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
    setPdfFont(doc, 'sans', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    doc.text('JUMLAH TOTAL', cols[4].x + cols[4].w - 1.2, y + 6.2, { align: 'right' });
    setPdfFont(doc, 'mono', 'bold');
    doc.text(formatNominalId(totalBruto), cols[5].x + cols[5].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[5].w - 2.2),
    });
    doc.text(formatNominalId(totalPph), cols[6].x + cols[6].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[6].w - 2.2),
    });
    doc.text(formatNominalId(totalNetto), cols[7].x + cols[7].w - 1.2, y + 6.2, {
      align: 'right',
      maxWidth: Math.max(4, cols[7].w - 2.2),
    });

    y += 14.0;
    setPdfFont(doc, 'sans', 'bolditalic');
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const juTerbLines = doc.splitTextToSize(
      `Terbilang: ${terbilang(totalBruto)} | Netto: ${formatRupiah(totalNetto)} (Pot. PPh: ${formatRupiah(totalPph)})`,
      contentWidth
    ) as string[];
    doc.text(juTerbLines, leftX, y);

    y += juTerbLines.length * 4.8 + 4.5;
    if (y + 30 > maxBottomY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = PDF_MARGIN_MM + 4;
    }
    drawSignatureBlockCompact(
      doc,
      leftX,
      y,
      70,
      'Mengetahui / Setuju Bayar,\nKepala Sekolah',
      s.namaKepalaSekolah,
      s.nipKepalaSekolah
    );
    drawSignatureBlockCompact(
      doc,
      rightX - 70,
      y,
      70,
      `Lunas Bayar ${formatTanggalSlash(tanggalDoc)},\nBendahara BOSP`,
      s.namaBendahara,
      s.nipBendahara,
      8
    );
    return;
  }

  // Format standar: Faktur Belanja (di bagian bawah lembar yang sama)
  const tanggalFaktur = spj.tanggalFaktur || spj.tanggalBast;
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('PENYEDIA BARANG / JASA', leftX, y);

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const namaPenyediaFaktur = resolveNamaPenyedia(spj).toUpperCase();
  const vendorLines = namaPenyediaFaktur
    ? (doc.splitTextToSize(namaPenyediaFaktur, 76) as string[])
    : [];
  if (vendorLines.length > 0) {
    doc.text(vendorLines, leftX, y + 4.6);
  }
  const vendorEndY = y + 4.6 + Math.max(0, vendorLines.length - 1) * 4.4;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const addrLines = doc.splitTextToSize(spj.alamatPenerima || '-', 76) as string[];
  doc.text(addrLines, leftX, vendorEndY + 4.0);
  const addrEndY = vendorEndY + 4.0 + (addrLines.length - 1) * 3.8;
  setPdfFont(doc, 'mono', 'normal');
  doc.text(
    `NPWP: ${spj.npwpPenerima && spj.npwpPenerima !== '-' ? spj.npwpPenerima : 'Non-NPWP'}`,
    leftX,
    addrEndY + 3.8
  );

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(0, 0, 0);
  doc.text('FAKTUR BELANJA', rightX, y + 2.4, { align: 'right' });

  setPdfFont(doc, 'mono', 'normal');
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
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  const kepadaNameLines = doc.splitTextToSize(
    `Bendahara BOSP ${s.namaSekolah}`,
    contentWidth / 2 - 5
  ) as string[];
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  const uraianFakturLines = doc.splitTextToSize(spj.uraianKegiatan, contentWidth / 2 - 5) as string[];
  doc.setFontSize(8);
  const schoolAddr = [s.alamat, s.kabupaten].filter(Boolean).join(', ');
  const schoolAddrLines = doc.splitTextToSize(schoolAddr, contentWidth / 2 - 5) as string[];
  setPdfFont(doc, 'mono', 'normal');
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

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('KEPADA YTH.', leftX + 2.8, y + 4.6);
  doc.text('KEPERLUAN / URAIAN TRANSAKSI', leftX + contentWidth / 2 + 2, y + 4.6);

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(kepadaNameLines, leftX + 2.8, y + 8.8);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(schoolAddrLines, leftX + 2.8, y + addrStartOffset);
  setPdfFont(doc, 'mono', 'normal');
  doc.text(`NPSN: ${s.npsn}  |  TA ${s.tahunAnggaran}`, leftX + 2.8, y + infoBoxH - 2.2);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(uraianFakturLines, leftX + contentWidth / 2 + 2, y + 8.8);
  setPdfFont(doc, 'mono', 'normal');
  doc.setFontSize(8);
  doc.text(
    rightMetaFakturLines,
    leftX + contentWidth / 2 + 2,
    y + infoBoxH - 2.2 - (rightMetaFakturLines.length - 1) * 3.6
  );

  y += infoBoxH + 3.2;

  // Tabel Item Faktur + Baris TOTAL NILAI TRANSAKSI (menyesuaikan input data secara otomatis pada F4 164.2 mm)
  const fakturNoSamples = spj.items.map((_, idx) => String(idx + 1));
  const fakturNameSamples = spj.items.map((item) => item.namaBarang || '-');
  const fakturSpecSamples = spj.items.map((item) => item.spesifikasi || '-');
  const fakturVolSamples = spj.items.map((item) => `${item.volume} ${item.satuan}`);
  const fakturHargaSamples = spj.items.map((item) => formatNominalId(item.hargaSatuan));
  const fakturJumlahSamples = [
    ...spj.items.map((item) => formatNominalId(item.jumlah)),
    formatNominalId(spj.jumlahBruto),
  ];

  const fCols = computeAutoColumnWidths(doc, leftX, contentWidth, [
    { label: 'No', align: 'center', kind: 'index', samples: fakturNoSamples, padX: 3.4, minFloor: 7.5 },
    { label: 'Uraian Barang / Jasa', align: 'left', kind: 'text', samples: fakturNameSamples, padX: 3.4 },
    { label: 'Spesifikasi', align: 'left', kind: 'text', samples: fakturSpecSamples, padX: 3.4 },
    { label: 'Vol', align: 'center', kind: 'compact', samples: fakturVolSamples, padX: 3.2 },
    { label: 'Harga Satuan (Rp)', align: 'right', kind: 'currency', samples: fakturHargaSamples, padX: 3.4 },
    { label: 'Jumlah (Rp)', align: 'right', kind: 'currency', samples: fakturJumlahSamples, isBoldSamples: true, padX: 3.4 },
  ]);

  const drawFakturTableHead = (hy: number) =>
    drawDynamicTableHeader(doc, leftX, contentWidth, hy, fCols, {
      minH: 8.6,
      lineHeight: 4.0,
      fontSize: 10,
      padV: 3.4,
    });

  y = drawFakturTableHead(y);
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(10);

  spj.items.forEach((item, index) => {
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(10);
    const nameLines = doc.splitTextToSize(item.namaBarang, Math.max(6, fCols[1].w - 3)) as string[];
    const specLines = doc.splitTextToSize(item.spesifikasi || '-', Math.max(6, fCols[2].w - 3)) as string[];
    const volLines = doc.splitTextToSize(`${item.volume} ${item.satuan}`, Math.max(6, fCols[3].w - 2)) as string[];
    const rowLines = Math.max(nameLines.length, specLines.length, volLines.length, 1);
    const rowH = Math.max(8.5, rowLines * 4.2 + 2.8);

    if (y + rowH > maxBottomY - 6) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'portrait');
      y = drawFakturTableHead(PDF_MARGIN_MM);
      setPdfFont(doc, 'sans', 'normal');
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

    setPdfFont(doc, 'sans', 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(String(index + 1), fCols[0].x + fCols[0].w / 2, y + 5.4, { align: 'center' });
    doc.text(nameLines, fCols[1].x + 1.5, y + 5.1);
    doc.text(specLines, fCols[2].x + 1.5, y + 5.1);
    doc.text(volLines, fCols[3].x + fCols[3].w / 2, y + 5.1, { align: 'center' });
    setPdfFont(doc, 'mono', 'normal');
    doc.text(formatNominalId(item.hargaSatuan), fCols[4].x + fCols[4].w - 1.5, y + 5.4, {
      align: 'right',
      maxWidth: Math.max(4, fCols[4].w - 2.2),
    });
    doc.text(formatNominalId(item.jumlah), fCols[5].x + fCols[5].w - 1.5, y + 5.4, {
      align: 'right',
      maxWidth: Math.max(4, fCols[5].w - 2.2),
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
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text('TOTAL NILAI TRANSAKSI', fCols[4].x + fCols[4].w - 1.5, y + 5.8, {
    align: 'right',
  });
  setPdfFont(doc, 'mono', 'bold');
  doc.text(formatNominalId(spj.jumlahBruto), fCols[5].x + fCols[5].w - 1.5, y + 5.8, {
    align: 'right',
    maxWidth: Math.max(4, fCols[5].w - 2.2),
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
  setPdfFont(doc, 'sans', 'bolditalic');
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  const leftTerbLines = doc.splitTextToSize(`Terbilang: ${spj.terbilang}`, leftNoteMaxW) as string[];
  doc.text(leftTerbLines, leftX, y + 4.5);
  setPdfFont(doc, 'sans', 'normal');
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
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  setPdfFont(doc, 'sans', 'normal');
  doc.text('Subtotal / Bruto', summaryX + 3.0, sy);
  setPdfFont(doc, 'mono', 'normal');
  doc.text(formatRupiah(spj.jumlahBruto), rightX - 3.0, sy, { align: 'right' });

  for (const [label, val] of taxLines) {
    sy += 4.0;
    setPdfFont(doc, 'sans', 'normal');
    doc.text(label, summaryX + 3.0, sy);
    setPdfFont(doc, 'mono', 'normal');
    doc.text(formatRupiah(val), rightX - 3.0, sy, { align: 'right' });
  }

  sy += 2.2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(summaryX + 2, sy, rightX - 2, sy);
  sy += 4.0;

  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  const hasNettoDiff = spj.jumlahNetto !== spj.jumlahBruto;
  setPdfFont(doc, 'sans', 'bold');
  doc.text(hasNettoDiff ? 'Total Dibayar (Netto)' : 'Total Tagihan Faktur', summaryX + 3.0, sy);
  setPdfFont(doc, 'mono', 'bold');
  doc.text(formatRupiah(hasNettoDiff ? spj.jumlahNetto : spj.jumlahBruto), rightX - 3.0, sy, {
    align: 'right',
  });

  y += Math.max(summaryH, leftNoteTotalH, 16) + 4.0;
  if (y + 27 > maxBottomY) {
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
  if (fmt === 'jasa_upah') {
    await renderFakturJasaUpahPage(doc, spj);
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
  await ensurePdfFontsLoaded(doc);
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
        : fmt === 'jasa_upah'
          ? 'DAFTAR-JASA-UPAH'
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

export async function generateSampleBkuPdf(): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: PDF_PAGE_SIZE_F4 });
  await ensurePdfFontsLoaded(doc);
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX;

  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(12);
  doc.text('BUKU KAS UMUM (BKU) DANA BOS REGULER - TAHAP 1 2026', leftX, PDF_MARGIN_MM + 4);
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(11);
  doc.text('UPT SD NEGERI 029 BENTENNA (NPSN: 40307113) - Format ARKAS', leftX, PDF_MARGIN_MM + 10);
  doc.line(leftX, PDF_MARGIN_MM + 13, rightX, PDF_MARGIN_MM + 13);

  setPdfFont(doc, 'mono', 'normal');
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

export async function generateSampleRapbsPdf(): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: PDF_PAGE_SIZE_F4 });
  await ensurePdfFontsLoaded(doc);
  const pageWidth = doc.internal.pageSize.getWidth();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX;

  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(12);
  doc.text('RAPBS / RKAS DANA BOS REGULER TAHUN ANGGARAN 2026', leftX, PDF_MARGIN_MM + 4);
  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(11);
  doc.text('UPT SD NEGERI 029 BENTENNA (NPSN: 40307113)', leftX, PDF_MARGIN_MM + 10);
  doc.line(leftX, PDF_MARGIN_MM + 13, rightX, PDF_MARGIN_MM + 13);

  setPdfFont(doc, 'mono', 'normal');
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

export interface LandscapeReportOptions {
  scope: 'all' | 'month';
  monthKey?: MonthFilterKey;
  printedDate?: string;
}

export interface TaxRecapPdfOptions extends LandscapeReportOptions {
  onlyWithTax?: boolean;
}

function resolveReportPeriodLabel(
  scope: 'all' | 'month',
  monthKey: MonthFilterKey | undefined,
  tahunAnggaran: string
): { periodTitle: string; fileSlug: string } {
  if (scope === 'month' && monthKey && monthKey !== 'all') {
    const label = getMonthLabel(monthKey);
    return {
      periodTitle: `Bulan ${label} TA ${tahunAnggaran}`,
      fileSlug: label.toUpperCase().replace(/[^A-Z0-9]+/g, '-'),
    };
  }
  return {
    periodTitle: `Semua Transaksi TA ${tahunAnggaran}`,
    fileSlug: 'SEMUA',
  };
}

function filterAndSortReportTransactions(
  transactions: BkuTransaction[],
  scope: 'all' | 'month',
  monthKey?: MonthFilterKey
): BkuTransaction[] {
  const scoped =
    scope === 'month' && monthKey && monthKey !== 'all'
      ? filterTransactionsByMonth(transactions, monthKey)
      : transactions;
  return sortBkuTransactions(scoped);
}

function drawReportSignatures(
  doc: jsPDF,
  school: SchoolProfile,
  startY: number,
  printedDateIso: string
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const sigBlockHeight = 40;
  let y = startY + 8;

  if (y + sigBlockHeight > pageHeight - PDF_MARGIN_BOTTOM_MM - 6) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'landscape');
    y = PDF_MARGIN_MM + 4;
  }

  const place = (
    school.kecamatan ||
    school.kabupaten.replace(/^Kab\.\s*/i, '') ||
    'Setempat'
  ).replace(/^(Kecamatan|Kec\.)\s+/i, '');
  const leftCenterX = leftX + 42;
  const rightCenterX = rightX - 42;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);

  doc.text('Mengetahui,', leftCenterX, y, { align: 'center' });
  doc.text(
    /UPT/i.test(school.namaSekolah) ? 'Kepala UPT,' : 'Kepala Sekolah,',
    leftCenterX,
    y + 4.8,
    { align: 'center' }
  );
  doc.text(`${place}, ${formatTanggalIndonesia(printedDateIso)}`, rightCenterX, y, {
    align: 'center',
  });
  doc.text('Bendahara BOSP,', rightCenterX, y + 4.8, { align: 'center' });

  const nameY = y + 25;
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(9.5);
  const ksName = school.namaKepalaSekolah || '-';
  const benName = school.namaBendahara || '-';
  doc.text(ksName, leftCenterX, nameY, { align: 'center' });
  doc.text(benName, rightCenterX, nameY, { align: 'center' });

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  const ksLineHalf = Math.max(24, Math.min(36, doc.getTextWidth(ksName) / 2 + 2));
  const benLineHalf = Math.max(24, Math.min(36, doc.getTextWidth(benName) / 2 + 2));
  doc.line(leftCenterX - ksLineHalf, nameY + 1.2, leftCenterX + ksLineHalf, nameY + 1.2);
  doc.line(rightCenterX - benLineHalf, nameY + 1.2, rightCenterX + benLineHalf, nameY + 1.2);

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(9);
  doc.text(`NIP. ${school.nipKepalaSekolah || '-'}`, leftCenterX, nameY + 5.5, {
    align: 'center',
  });
  doc.text(`NIP. ${school.nipBendahara || '-'}`, rightCenterX, nameY + 5.5, {
    align: 'center',
  });
}

function drawLandscapePageFooters(doc: jsPDF, school: SchoolProfile, label: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const footerY = pageHeight - 9.5;

  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(200, 210, 224);
    doc.setLineWidth(0.25);
    doc.line(leftX, footerY - 3.5, rightX, footerY - 3.5);
    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(75, 85, 99);
    doc.text(
      `SIAP-BOSku · ${label} · ${school.namaSekolah} (NPSN: ${school.npsn})`,
      leftX,
      footerY
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, rightX, footerY, { align: 'right' });
  }
  doc.setTextColor(0, 0, 0);
}

interface LandscapeTableCol {
  header: string;
  width: number;
  align?: 'left' | 'center' | 'right';
}

function drawLandscapeTableHeader(
  doc: jsPDF,
  cols: LandscapeTableCol[],
  startX: number,
  y: number,
  headerH = 8
): number {
  let cx = startX;
  const totalW = cols.reduce((sum, c) => sum + c.width, 0);
  doc.setFillColor(12, 58, 128);
  doc.setDrawColor(12, 58, 128);
  doc.setLineWidth(0.25);
  doc.rect(startX, y, totalW, headerH, 'FD');

  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  for (const col of cols) {
    const padX = 1.6;
    const textX =
      col.align === 'right'
        ? cx + col.width - padX
        : col.align === 'center'
          ? cx + col.width / 2
          : cx + padX;
    doc.text(col.header, textX, y + headerH / 2 + 1.1, {
      align: col.align || 'left',
      maxWidth: col.width - padX * 2,
    });
    cx += col.width;
  }
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(148, 163, 184);
  return y + headerH;
}

function drawLandscapeSummaryBoxes(
  doc: jsPDF,
  startX: number,
  y: number,
  totalWidth: number,
  items: Array<{ label: string; value: string; accent?: boolean }>
): number {
  const gap = 2.6;
  const boxW = (totalWidth - gap * (items.length - 1)) / items.length;
  const boxH = 14.5;

  items.forEach((item, idx) => {
    const bx = startX + idx * (boxW + gap);
    if (item.accent) {
      doc.setFillColor(232, 243, 255);
      doc.setDrawColor(14, 116, 214);
    } else {
      doc.setFillColor(246, 249, 253);
      doc.setDrawColor(203, 213, 225);
    }
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, y, boxW, boxH, 1.5, 1.5, 'FD');

    setPdfFont(doc, 'sans', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(55, 76, 110);
    doc.text(item.label, bx + 2.5, y + 4.8, { maxWidth: boxW - 5 });

    setPdfFont(doc, 'mono', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(item.accent ? 6 : 15, item.accent ? 74 : 23, item.accent ? 179 : 42);
    doc.text(item.value, bx + 2.5, y + 11.1, { maxWidth: boxW - 5 });
  });
  doc.setTextColor(0, 0, 0);
  return y + boxH + 4.5;
}

export async function buildBkuLedgerPdf(
  transactions: BkuTransaction[],
  spjPackages: SpjDocumentPackage[],
  school: SchoolProfile,
  options: LandscapeReportOptions
): Promise<{ doc: jsPDF; base64: string; fileName: string }> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: PDF_PAGE_SIZE_F4 });
  await ensurePdfFontsLoaded(doc);

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX;
  const maxBodyY = pageHeight - PDF_MARGIN_BOTTOM_MM - 7;
  const printedDate = options.printedDate || new Date().toISOString().slice(0, 10);

  const filtered = filterAndSortReportTransactions(transactions, options.scope, options.monthKey);
  const spjByTx = new Map<string, SpjDocumentPackage>();
  for (const s of spjPackages) {
    spjByTx.set(s.transactionId, s);
  }
  const summary = computeTaxRecapSummary(filtered);
  const { periodTitle, fileSlug } = resolveReportPeriodLabel(
    options.scope,
    options.monthKey,
    school.tahunAnggaran
  );

  let y = await drawKopSurat(doc, { sekolah: school } as SpjDocumentPackage);

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(7, 38, 92);
  doc.text('BUKU KAS UMUM (BKU) & REKAPITULASI SPJ', (leftX + rightX) / 2, y, {
    align: 'center',
  });
  y += 5;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(45, 65, 95);
  doc.text(
    `Periode: ${periodTitle}  ·  NPSN: ${school.npsn}  ·  Tahap: ${school.tahapBos}`,
    (leftX + rightX) / 2,
    y,
    { align: 'center' }
  );
  y += 6;

  y = drawLandscapeSummaryBoxes(doc, leftX, y, contentWidth, [
    { label: 'Jumlah Transaksi', value: `${summary.totalTransactions} Transaksi` },
    { label: 'Total Belanja Bruto', value: formatRupiah(summary.totalBruto), accent: true },
    { label: 'Total Potongan Pajak', value: formatRupiah(summary.totalPajak) },
    { label: 'Total Netto Dibayarkan', value: formatRupiah(summary.totalNetto) },
  ]);

  const cols: LandscapeTableCol[] = [
    { header: 'No', width: 9, align: 'center' },
    { header: 'Tanggal', width: 22, align: 'center' },
    { header: 'No. Bukti', width: 20, align: 'left' },
    { header: 'Kode Rekening', width: 28, align: 'left' },
    { header: 'Uraian Transaksi', width: 66, align: 'left' },
    { header: 'Penyedia / Penerima', width: 42, align: 'left' },
    { header: 'Bruto (Rp)', width: 26, align: 'right' },
    { header: 'Pajak (Rp)', width: 24, align: 'right' },
    { header: 'Netto (Rp)', width: 26, align: 'right' },
    { header: 'Status SPJ', width: 24.1, align: 'center' },
  ];

  y = drawLandscapeTableHeader(doc, cols, leftX, y, 8.2);

  if (filtered.length === 0) {
    doc.setDrawColor(148, 163, 184);
    doc.rect(leftX, y, contentWidth, 12);
    setPdfFont(doc, 'sans', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(75, 85, 99);
    doc.text('Belum ada transaksi BKU pada periode ini.', (leftX + rightX) / 2, y + 7.2, {
      align: 'center',
    });
    y += 12;
  } else {
    filtered.forEach((tx, idx) => {
      const spj = spjByTx.get(tx.id);
      const statusText = !spj ? 'Belum SPJ' : spj.pdfSavedAt ? 'Arsip PDF' : 'Siap Cetak';
      const party = (resolveNamaPenyedia(tx) || tx.penerima || '-').trim();
      const totalTax = sumTransactionTaxes(tx);

      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(7.4);
      const uraianLines = doc.splitTextToSize(tx.uraian || '-', cols[4].width - 3.2) as string[];
      const partyLines = doc.splitTextToSize(party, cols[5].width - 3.2) as string[];
      const lineCount = Math.max(1, uraianLines.length, partyLines.length);
      const rowH = Math.max(6.8, lineCount * 3.6 + 2.8);

      if (y + rowH > maxBodyY) {
        doc.addPage(PDF_PAGE_SIZE_F4, 'landscape');
        y = PDF_MARGIN_MM;
        y = drawLandscapeTableHeader(doc, cols, leftX, y, 8.2);
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 251, 255);
        doc.rect(leftX, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.2);

      let cx = leftX;
      const cellTexts: Array<{ lines: string[]; mono?: boolean }> = [
        { lines: [String(idx + 1)] },
        { lines: [formatTanggalSlash(tx.tanggal)] },
        { lines: [tx.noBukti || '-'], mono: true },
        { lines: [tx.kodeRekening || '-'], mono: true },
        { lines: uraianLines },
        { lines: partyLines },
        { lines: [formatNominalId(tx.jumlahBruto)], mono: true },
        { lines: [formatNominalId(totalTax)], mono: true },
        { lines: [formatNominalId(tx.jumlahNetto)], mono: true },
        { lines: [statusText] },
      ];

      doc.setTextColor(0, 0, 0);
      cols.forEach((col, cIdx) => {
        doc.rect(cx, y, col.width, rowH);
        const info = cellTexts[cIdx];
        setPdfFont(doc, info.mono ? 'mono' : 'sans', 'normal');
        doc.setFontSize(info.mono ? 7 : 7.3);
        const padX = 1.6;
        const textX =
          col.align === 'right'
            ? cx + col.width - padX
            : col.align === 'center'
              ? cx + col.width / 2
              : cx + padX;
        doc.text(info.lines, textX, y + 4.4, {
          align: col.align || 'left',
          lineHeightFactor: 1.22,
        });
        cx += col.width;
      });

      y += rowH;
    });

    // Total Row
    const totalRowH = 8.0;
    if (y + totalRowH > maxBodyY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'landscape');
      y = PDF_MARGIN_MM;
    }
    doc.setFillColor(229, 239, 252);
    doc.setDrawColor(120, 150, 190);
    doc.setLineWidth(0.3);
    doc.rect(leftX, y, contentWidth, totalRowH, 'FD');

    const labelSpanW =
      cols[0].width + cols[1].width + cols[2].width + cols[3].width + cols[4].width + cols[5].width;
    const brutoX = leftX + labelSpanW;
    const pajakX = brutoX + cols[6].width;
    const nettoX = pajakX + cols[7].width;
    const statusX = nettoX + cols[8].width;

    doc.line(brutoX, y, brutoX, y + totalRowH);
    doc.line(pajakX, y, pajakX, y + totalRowH);
    doc.line(nettoX, y, nettoX, y + totalRowH);
    doc.line(statusX, y, statusX, y + totalRowH);

    setPdfFont(doc, 'sans', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(7, 38, 92);
    doc.text('JUMLAH TOTAL', brutoX - 2.2, y + 5.2, { align: 'right' });

    setPdfFont(doc, 'mono', 'bold');
    doc.setFontSize(7.6);
    doc.text(formatNominalId(summary.totalBruto), pajakX - 1.6, y + 5.2, { align: 'right' });
    doc.text(formatNominalId(summary.totalPajak), nettoX - 1.6, y + 5.2, { align: 'right' });
    doc.text(formatNominalId(summary.totalNetto), statusX - 1.6, y + 5.2, { align: 'right' });
    setPdfFont(doc, 'sans', 'bold');
    doc.text(`${summary.totalTransactions} Trx`, statusX + cols[9].width / 2, y + 5.2, {
      align: 'center',
    });
    y += totalRowH;
  }

  drawReportSignatures(doc, school, y, printedDate);
  drawLandscapePageFooters(doc, school, `Buku Kas Umum (${periodTitle})`);

  const fileName = `BUKU-KAS-UMUM-${fileSlug}-${school.tahunAnggaran}.pdf`;
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';

  return { doc, base64, fileName };
}

export async function buildTaxRecapPdf(
  transactions: BkuTransaction[],
  school: SchoolProfile,
  options: TaxRecapPdfOptions
): Promise<{ doc: jsPDF; base64: string; fileName: string }> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: PDF_PAGE_SIZE_F4 });
  await ensurePdfFontsLoaded(doc);

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const leftX = PDF_MARGIN_MM;
  const rightX = pageWidth - PDF_MARGIN_RIGHT_MM;
  const contentWidth = rightX - leftX;
  const maxBodyY = pageHeight - PDF_MARGIN_BOTTOM_MM - 7;
  const printedDate = options.printedDate || new Date().toISOString().slice(0, 10);
  const onlyWithTax = Boolean(options.onlyWithTax);

  const scopedTransactions = filterAndSortReportTransactions(
    transactions,
    options.scope,
    options.monthKey
  );
  const detailRows = onlyWithTax
    ? scopedTransactions.filter((tx) => sumTransactionTaxes(tx) > 0)
    : scopedTransactions;
  const summary = computeTaxRecapSummary(scopedTransactions);
  const { periodTitle, fileSlug } = resolveReportPeriodLabel(
    options.scope,
    options.monthKey,
    school.tahunAnggaran
  );

  let y = await drawKopSurat(doc, { sekolah: school } as SpjDocumentPackage);

  setPdfFont(doc, 'display', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(7, 38, 92);
  doc.text('REKAPITULASI & RANGKUMAN PAJAK DANA BOS', (leftX + rightX) / 2, y, {
    align: 'center',
  });
  y += 5;

  setPdfFont(doc, 'sans', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(45, 65, 95);
  doc.text(
    `Periode: ${periodTitle}  ·  NPSN: ${school.npsn}  ·  Tahap: ${school.tahapBos}`,
    (leftX + rightX) / 2,
    y,
    { align: 'center' }
  );
  y += 6;

  // Rangkuman kartu pajak per jenis
  y = drawLandscapeSummaryBoxes(doc, leftX, y, contentWidth, [
    { label: 'Total PPN', value: formatRupiah(summary.totalPpn) },
    { label: 'Total PPh 21', value: formatRupiah(summary.totalPph21) },
    { label: 'Total PPh 22', value: formatRupiah(summary.totalPph22) },
    { label: 'Total PPh 23', value: formatRupiah(summary.totalPph23) },
    { label: 'Total PPD', value: formatRupiah(summary.totalPpd) },
    { label: 'Total Semua Pajak', value: formatRupiah(summary.totalPajak), accent: true },
  ]);

  // Ringkasan per bulan (untuk cakupan semua transaksi)
  if (options.scope === 'all' && summary.byMonth.length > 0) {
    setPdfFont(doc, 'sans', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(7, 38, 92);
    doc.text('A. Ringkasan Potongan Pajak Per Bulan', leftX, y + 1.5);
    y += 4;

    const monthCols: LandscapeTableCol[] = [
      { header: 'No', width: 10, align: 'center' },
      { header: 'Bulan', width: 34, align: 'left' },
      { header: 'Trx', width: 14, align: 'center' },
      { header: 'Bruto (Rp)', width: 34, align: 'right' },
      { header: 'PPN (Rp)', width: 27, align: 'right' },
      { header: 'PPh 21 (Rp)', width: 27, align: 'right' },
      { header: 'PPh 22 (Rp)', width: 27, align: 'right' },
      { header: 'PPh 23 (Rp)', width: 27, align: 'right' },
      { header: 'PPD (Rp)', width: 27, align: 'right' },
      { header: 'Total Pajak', width: 30, align: 'right' },
      { header: 'Netto (Rp)', width: 30.1, align: 'right' },
    ];

    y = drawLandscapeTableHeader(doc, monthCols, leftX, y, 7.6);
    summary.byMonth.forEach((m, idx) => {
      const rowH = 6.4;
      if (y + rowH > maxBodyY) {
        doc.addPage(PDF_PAGE_SIZE_F4, 'landscape');
        y = PDF_MARGIN_MM;
        y = drawLandscapeTableHeader(doc, monthCols, leftX, y, 7.6);
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 251, 255);
        doc.rect(leftX, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.2);

      const vals = [
        { text: String(idx + 1), mono: false },
        { text: m.label, mono: false },
        { text: String(m.transactionCount), mono: true },
        { text: formatNominalId(m.bruto), mono: true },
        { text: formatNominalId(m.ppn), mono: true },
        { text: formatNominalId(m.pph21), mono: true },
        { text: formatNominalId(m.pph22), mono: true },
        { text: formatNominalId(m.pph23), mono: true },
        { text: formatNominalId(m.ppd), mono: true },
        { text: formatNominalId(m.totalPajak), mono: true },
        { text: formatNominalId(m.netto), mono: true },
      ];
      let cx = leftX;
      doc.setTextColor(0, 0, 0);
      monthCols.forEach((col, cIdx) => {
        doc.rect(cx, y, col.width, rowH);
        const v = vals[cIdx];
        setPdfFont(doc, v.mono ? 'mono' : 'sans', cIdx === 9 ? 'bold' : 'normal');
        doc.setFontSize(v.mono ? 7.1 : 7.4);
        const padX = 1.6;
        const textX =
          col.align === 'right'
            ? cx + col.width - padX
            : col.align === 'center'
              ? cx + col.width / 2
              : cx + padX;
        doc.text(v.text, textX, y + 4.3, { align: col.align || 'left' });
        cx += col.width;
      });
      y += rowH;
    });

    // Total monthly row
    const mTotalH = 7.2;
    if (y + mTotalH > maxBodyY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'landscape');
      y = PDF_MARGIN_MM;
    }
    doc.setFillColor(229, 239, 252);
    doc.setDrawColor(120, 150, 190);
    doc.rect(leftX, y, contentWidth, mTotalH, 'FD');

    const tVals = [
      '',
      'JUMLAH TOTAL',
      String(summary.totalTransactions),
      formatNominalId(summary.totalBruto),
      formatNominalId(summary.totalPpn),
      formatNominalId(summary.totalPph21),
      formatNominalId(summary.totalPph22),
      formatNominalId(summary.totalPph23),
      formatNominalId(summary.totalPpd),
      formatNominalId(summary.totalPajak),
      formatNominalId(summary.totalNetto),
    ];
    let txCursor = leftX;
    doc.setTextColor(7, 38, 92);
    monthCols.forEach((col, cIdx) => {
      doc.rect(txCursor, y, col.width, mTotalH);
      setPdfFont(doc, cIdx >= 2 ? 'mono' : 'sans', 'bold');
      doc.setFontSize(7.2);
      const padX = 1.6;
      const textX =
        col.align === 'right'
          ? txCursor + col.width - padX
          : col.align === 'center'
            ? txCursor + col.width / 2
            : txCursor + padX;
      if (tVals[cIdx]) {
        doc.text(tVals[cIdx], textX, y + 4.8, { align: col.align || 'left' });
      }
      txCursor += col.width;
    });
    y += mTotalH + 6;
  }

  // Rincian transaksi pajak
  if (y + 20 > maxBodyY) {
    doc.addPage(PDF_PAGE_SIZE_F4, 'landscape');
    y = PDF_MARGIN_MM;
  }
  setPdfFont(doc, 'sans', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(7, 38, 92);
  const sectionTitle =
    options.scope === 'all'
      ? `B. Rincian Potongan Pajak per Transaksi (${onlyWithTax ? 'Hanya Transaksi Berpajak' : 'Semua Transaksi'})`
      : `Rincian Potongan Pajak per Transaksi (${onlyWithTax ? 'Hanya Transaksi Berpajak' : 'Semua Transaksi'})`;
  doc.text(sectionTitle, leftX, y + 1.5);
  y += 4;

  const detailCols: LandscapeTableCol[] = [
    { header: 'No', width: 9, align: 'center' },
    { header: 'Tanggal', width: 21, align: 'center' },
    { header: 'No. Bukti', width: 19, align: 'left' },
    { header: 'Uraian Transaksi', width: 56, align: 'left' },
    { header: 'Penyedia / NPWP', width: 38, align: 'left' },
    { header: 'Bruto (Rp)', width: 23, align: 'right' },
    { header: 'PPN', width: 20, align: 'right' },
    { header: 'PPh 21', width: 20, align: 'right' },
    { header: 'PPh 22', width: 20, align: 'right' },
    { header: 'PPh 23', width: 20, align: 'right' },
    { header: 'PPD', width: 19, align: 'right' },
    { header: 'Total Pajak', width: 22.1, align: 'right' },
  ];

  y = drawLandscapeTableHeader(doc, detailCols, leftX, y, 7.8);

  if (detailRows.length === 0) {
    doc.setDrawColor(148, 163, 184);
    doc.rect(leftX, y, contentWidth, 12);
    setPdfFont(doc, 'sans', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(75, 85, 99);
    doc.text(
      onlyWithTax
        ? 'Tidak ada potongan pajak pada periode ini.'
        : 'Belum ada transaksi BKU pada periode ini.',
      (leftX + rightX) / 2,
      y + 7.2,
      { align: 'center' }
    );
    y += 12;
  } else {
    detailRows.forEach((tx, idx) => {
      const taxSum = sumTransactionTaxes(tx);
      const partyName = (resolveNamaPenyedia(tx) || tx.penerima || '-').trim();
      const npwpText =
        tx.npwpPenerima && tx.npwpPenerima !== '-' ? `NPWP: ${tx.npwpPenerima}` : '';
      const partyCombined = npwpText ? `${partyName}\n${npwpText}` : partyName;

      setPdfFont(doc, 'sans', 'normal');
      doc.setFontSize(7.2);
      const uraianLines = doc.splitTextToSize(
        tx.uraian || '-',
        detailCols[3].width - 3.2
      ) as string[];
      const partyLines = partyCombined
        .split('\n')
        .flatMap((line) => doc.splitTextToSize(line, detailCols[4].width - 3.2) as string[]);
      const lineCount = Math.max(1, uraianLines.length, partyLines.length);
      const rowH = Math.max(6.6, lineCount * 3.5 + 2.7);

      if (y + rowH > maxBodyY) {
        doc.addPage(PDF_PAGE_SIZE_F4, 'landscape');
        y = PDF_MARGIN_MM;
        y = drawLandscapeTableHeader(doc, detailCols, leftX, y, 7.8);
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 251, 255);
        doc.rect(leftX, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.2);

      const cellData: Array<{ lines: string[]; mono?: boolean; bold?: boolean }> = [
        { lines: [String(idx + 1)] },
        { lines: [formatTanggalSlash(tx.tanggal)] },
        { lines: [tx.noBukti || '-'], mono: true },
        { lines: uraianLines },
        { lines: partyLines },
        { lines: [formatNominalId(tx.jumlahBruto)], mono: true },
        { lines: [formatNominalId(tx.ppn || 0)], mono: true },
        { lines: [formatNominalId(tx.pph21 || 0)], mono: true },
        { lines: [formatNominalId(tx.pph22 || 0)], mono: true },
        { lines: [formatNominalId(tx.pph23 || 0)], mono: true },
        { lines: [formatNominalId(tx.ppd || 0)], mono: true },
        { lines: [formatNominalId(taxSum)], mono: true, bold: taxSum > 0 },
      ];

      let cx = leftX;
      doc.setTextColor(0, 0, 0);
      detailCols.forEach((col, cIdx) => {
        doc.rect(cx, y, col.width, rowH);
        const info = cellData[cIdx];
        setPdfFont(doc, info.mono ? 'mono' : 'sans', info.bold ? 'bold' : 'normal');
        doc.setFontSize(info.mono ? 6.9 : 7.2);
        const padX = 1.5;
        const textX =
          col.align === 'right'
            ? cx + col.width - padX
            : col.align === 'center'
              ? cx + col.width / 2
              : cx + padX;
        doc.text(info.lines, textX, y + 4.3, {
          align: col.align || 'left',
          lineHeightFactor: 1.22,
        });
        cx += col.width;
      });
      y += rowH;
    });

    // Total Row
    const detailSummary = computeTaxRecapSummary(detailRows);
    const totalRowH = 7.6;
    if (y + totalRowH > maxBodyY) {
      doc.addPage(PDF_PAGE_SIZE_F4, 'landscape');
      y = PDF_MARGIN_MM;
    }
    doc.setFillColor(229, 239, 252);
    doc.setDrawColor(120, 150, 190);
    doc.rect(leftX, y, contentWidth, totalRowH, 'FD');

    const labelSpanW = detailCols.slice(0, 5).reduce((sum, c) => sum + c.width, 0);
    let txCursor = leftX + labelSpanW;
    doc.setTextColor(7, 38, 92);
    setPdfFont(doc, 'sans', 'bold');
    doc.setFontSize(7.6);
    doc.text('JUMLAH TOTAL', txCursor - 2.0, y + 5.0, { align: 'right' });

    const totalNums = [
      detailSummary.totalBruto,
      detailSummary.totalPpn,
      detailSummary.totalPph21,
      detailSummary.totalPph22,
      detailSummary.totalPph23,
      detailSummary.totalPpd,
      detailSummary.totalPajak,
    ];
    totalNums.forEach((num, idx) => {
      const col = detailCols[5 + idx];
      doc.rect(txCursor, y, col.width, totalRowH);
      setPdfFont(doc, 'mono', 'bold');
      doc.setFontSize(7);
      doc.text(formatNominalId(num), txCursor + col.width - 1.5, y + 5.0, { align: 'right' });
      txCursor += col.width;
    });
    y += totalRowH;
  }

  drawReportSignatures(doc, school, y, printedDate);
  drawLandscapePageFooters(doc, school, `Rekapitulasi Pajak (${periodTitle})`);

  const fileName = `REKAPITULASI-PAJAK-${fileSlug}-${school.tahunAnggaran}.pdf`;
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';

  return { doc, base64, fileName };
}

