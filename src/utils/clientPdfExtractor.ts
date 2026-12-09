import { extractText, getDocumentProxy } from 'unpdf';
import type {
  ArkasExtractResult,
  BkuCashSummary,
  BkuTransaction,
  PdfFileExtractionReport,
  RapbsItem,
  SchoolProfile,
} from '../types/bos';
import {
  extractMultipleArkasPdfs,
  type MultiPdfInputEntry,
  type PdfTextToken,
} from './arkasPdfExtractor';
import { enrichBkuTransactionsWithRapbs, sortBkuTransactions } from './bosLogic';

export interface ClientPdfSource {
  name: string;
  file?: File;
  base64?: string;
  hint?: 'auto' | 'rapbs' | 'bku';
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:application\/pdf;base64,/, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function extractPdfTokensInBrowser(
  source: ClientPdfSource
): Promise<MultiPdfInputEntry> {
  const bytes = source.file
    ? new Uint8Array(await source.file.arrayBuffer())
    : base64ToUint8Array(source.base64 || '');

  const pdf = await getDocumentProxy(bytes);
  try {
    const { text } = await extractText(pdf, { mergePages: true });
    const pagesTokens: PdfTextToken[][] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const tokens: PdfTextToken[] = [];
      for (const item of content.items as Array<{ str?: string; transform: number[] }>) {
        const str = (item.str || '').trim();
        if (!str) continue;
        tokens.push({
          x: Math.round(item.transform[4]),
          y: Math.round(item.transform[5]),
          str,
        });
      }
      pagesTokens.push(tokens);
    }
    return {
      name: source.name,
      pagesTokens,
      flatText: text || '',
      hint: source.hint || 'auto',
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export async function extractMultiplePdfsInBrowser(
  sources: ClientPdfSource[],
  options?: {
    groupByNoBukti?: boolean;
    onProgress?: (done: number, total: number, fileName: string) => void;
  }
): Promise<ArkasExtractResult> {
  const entries: MultiPdfInputEntry[] = [];
  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    options?.onProgress?.(i, sources.length, src.name);
    const entry = await extractPdfTokensInBrowser(src);
    entries.push(entry);
    options?.onProgress?.(i + 1, sources.length, src.name);
  }
  return extractMultipleArkasPdfs(entries, {
    groupByNoBukti: options?.groupByNoBukti !== false,
  });
}

export function mergeArkasExtractResults(
  results: ArkasExtractResult[]
): ArkasExtractResult {
  const schoolPatch: Partial<SchoolProfile> = {};
  const rapbsItems: RapbsItem[] = [];
  const transactions: BkuTransaction[] = [];
  const bkuSummaries: BkuCashSummary[] = [];
  const fileReports: PdfFileExtractionReport[] = [];
  const warningsSet = new Set<string>();

  let hasRapbs = false;
  let hasBku = false;

  for (const res of results) {
    if (res.schoolPatch) {
      for (const [k, v] of Object.entries(res.schoolPatch)) {
        if (v === undefined || v === null || String(v).trim() === '') continue;
        if (k === 'paguTotalBos') {
          const cur = Number(schoolPatch.paguTotalBos || 0);
          const inc = Number(v || 0);
          if (inc > cur) schoolPatch.paguTotalBos = inc;
        } else if (!(schoolPatch as Record<string, unknown>)[k]) {
          (schoolPatch as Record<string, unknown>)[k] = v;
        }
      }
    }
    if (res.rapbsItems?.length) {
      hasRapbs = true;
      rapbsItems.push(...res.rapbsItems);
    }
    if (res.transactions?.length) {
      hasBku = true;
      transactions.push(...res.transactions);
    }
    if (Array.isArray(res.bkuSummaries)) {
      bkuSummaries.push(...res.bkuSummaries);
    } else if (res.bkuSummary) {
      bkuSummaries.push(res.bkuSummary);
    }
    if (Array.isArray(res.fileReports)) {
      fileReports.push(...res.fileReports);
    }
    for (const w of res.warnings || []) {
      warningsSet.add(w);
    }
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
