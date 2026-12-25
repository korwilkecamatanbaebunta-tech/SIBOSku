import React, { useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderUp,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ArkasExtractResult,
  BkuCashSummary,
  BkuTransaction,
  PdfFileExtractionReport,
  RapbsItem,
  SchoolProfile,
} from '../types/bos';
import {
  enrichBkuTransactionsWithRapbs,
  formatRupiah,
  parseBkuAndRapbsText,
  sortBkuTransactions,
} from '../utils/bosLogic';
import {
  extractMultiplePdfsInBrowser,
  mergeArkasExtractResults,
} from '../utils/clientPdfExtractor';
import { safeParseJsonResponse } from '../utils/httpUtils';
import { normalizeNpsn } from '../utils/offlineLicense';
import { generateSampleBkuPdf, generateSampleRapbsPdf } from '../utils/pdfGenerator';

interface BkuRapbsImporterProps {
  lockedNpsn?: string;
  existingRapbs?: RapbsItem[];
  authToken?: string | null;
  onCommitImport: (payload: {
    transactions: BkuTransaction[];
    rapbsItems: RapbsItem[];
    schoolPatch?: Partial<SchoolProfile>;
    autoGenerateSpj: boolean;
    replaceExisting?: boolean;
  }) => Promise<void>;
  onNavigateSpj: () => void;
}

type FileHint = 'auto' | 'rapbs' | 'bku';

interface QueuedPdfFile {
  id: string;
  name: string;
  size: number;
  file: File;
  hint: FileHint;
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export const BkuRapbsImporter: React.FC<BkuRapbsImporterProps> = ({
  lockedNpsn,
  existingRapbs = [],
  authToken = null,
  onCommitImport,
  onNavigateSpj,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<QueuedPdfFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [groupByNoBukti, setGroupByNoBukti] = useState(true);

  const [pasteDocType, setPasteDocType] = useState<'bku' | 'rapbs'>('bku');
  const [rawPaste, setRawPaste] = useState<string>('');

  const [loadingMode, setLoadingMode] = useState<'bundle' | 'ai' | null>(null);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [schoolPatch, setSchoolPatch] = useState<Partial<SchoolProfile>>({});
  const [applySchoolPatch, setApplySchoolPatch] = useState(true);
  const [bkuSummaries, setBkuSummaries] = useState<BkuCashSummary[]>([]);
  const [fileReports, setFileReports] = useState<PdfFileExtractionReport[]>([]);

  const [parsedTxs, setParsedTxs] = useState<BkuTransaction[]>([]);
  const [parsedRapbs, setParsedRapbs] = useState<RapbsItem[]>([]);
  const [autoGenerateSpj, setAutoGenerateSpj] = useState(true);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [committing, setCommitting] = useState(false);
  const [commitMessage, setCommitMessage] = useState<string | null>(null);

  const appendPdfFiles = (fileList: FileList | File[]) => {
    const pdfs = Array.from(fileList).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (pdfs.length === 0) {
      setError('Hanya file berformat PDF (.pdf) yang didukung.');
      return;
    }

    setError(null);
    setCommitMessage(null);
    setFileReports([]);

    const loaded: QueuedPdfFile[] = pdfs.map((file, idx) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${idx}`,
      name: file.name,
      size: file.size,
      file,
      hint: 'auto',
    }));

    setSelectedFiles((prev) => {
      const existingKeys = new Set(prev.map((p) => `${p.name}:${p.size}`));
      const uniqueNew = loaded.filter((item) => !existingKeys.has(`${item.name}:${item.size}`));
      return [...prev, ...uniqueNew];
    });
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      appendPdfFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      appendPdfFiles(e.dataTransfer.files);
    }
  };

  const updateFileHint = (id: string, hint: FileHint) => {
    setSelectedFiles((prev) => prev.map((f) => (f.id === id ? { ...f, hint } : f)));
  };

  const removeFile = (id: string) => {
    setSelectedFiles((prev) => prev.filter((f) => f.id !== id));
    setFileReports([]);
  };

  const clearAllFiles = () => {
    setSelectedFiles([]);
    setFileReports([]);
    setWarnings([]);
    setError(null);
  };

  const applyExtractResult = (data: ArkasExtractResult) => {
    const nextPatch = (data.schoolPatch || {}) as Partial<SchoolProfile>;
    setSchoolPatch(nextPatch);
    setApplySchoolPatch(Object.keys(nextPatch).length > 0);
    const summaries: BkuCashSummary[] = Array.isArray(data.bkuSummaries)
      ? data.bkuSummaries
      : data.bkuSummary
        ? [data.bkuSummary]
        : [];
    setBkuSummaries(summaries);
    setFileReports(Array.isArray(data.fileReports) ? data.fileReports : []);
    const incomingRapbs = data.rapbsItems || [];
    const combinedRapbs = [...incomingRapbs, ...existingRapbs];
    setParsedTxs(
      enrichBkuTransactionsWithRapbs(sortBkuTransactions(data.transactions || []), combinedRapbs)
    );
    setParsedRapbs(incomingRapbs);
    setWarnings(data.warnings || []);
    setReplaceExisting(selectedFiles.length > 1 || Object.keys(nextPatch).length > 0);
  };

  const extractViaServerPerFile = async (mode: 'bundle' | 'ai'): Promise<ArkasExtractResult> => {
    const perFileResults: ArkasExtractResult[] = [];
    const endpoint = mode === 'ai' ? '/api/pdf/extract-ai' : '/api/pdf/extract-bundle';

    for (let i = 0; i < selectedFiles.length; i++) {
      const f = selectedFiles[i];
      setProgressLabel(`Mengunggah & mengekstrak ${i + 1}/${selectedFiles.length}: ${f.name}`);
      const base64 = await readFileBase64(f.file);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(
          mode === 'ai'
            ? {
                fileName: f.name,
                fileBase64: base64,
                docType: f.hint === 'rapbs' ? 'rapbs' : 'bku',
              }
            : {
                files: [{ name: f.name, base64, hint: f.hint }],
                groupByNoBukti,
              }
        ),
      });
      const data = await safeParseJsonResponse<ArkasExtractResult>(resp);
      perFileResults.push(data);
    }

    return mergeArkasExtractResults(perFileResults);
  };

  const runExtraction = async (mode: 'bundle' | 'ai') => {
    setError(null);
    setWarnings([]);
    setCommitMessage(null);

    if (selectedFiles.length === 0) {
      setError('Pilih minimal satu file PDF RAPBS atau BKU terlebih dahulu.');
      return;
    }

    setLoadingMode(mode);
    setProgressLabel(null);
    try {
      if (mode === 'bundle') {
        try {
          // Extract directly in browser first — avoids network/proxy payload limits when many PDFs are uploaded
          const localResult = await extractMultiplePdfsInBrowser(
            selectedFiles.map((f) => ({
              name: f.name,
              file: f.file,
              hint: f.hint,
            })),
            {
              groupByNoBukti,
              onProgress: (done, total, fileName) => {
                setProgressLabel(`Mengekstrak ${Math.min(done + 1, total)}/${total}: ${fileName}`);
              },
            }
          );
          applyExtractResult(localResult);
          return;
        } catch {
          // Fallback cleanly to per-file server extraction
          const serverResult = await extractViaServerPerFile('bundle');
          applyExtractResult(serverResult);
          return;
        }
      }

      const aiResult = await extractViaServerPerFile('ai');
      applyExtractResult(aiResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat membaca PDF.');
    } finally {
      setLoadingMode(null);
      setProgressLabel(null);
    }
  };

  const handleParseText = () => {
    setError(null);
    setCommitMessage(null);
    setSchoolPatch({});
    setBkuSummaries([]);
    setFileReports([]);
    if (!rawPaste.trim()) {
      setError('Tempel baris data BKU atau RAPBS terlebih dahulu.');
      return;
    }
    const res = parseBkuAndRapbsText(rawPaste, pasteDocType);
    const combinedRapbs = [...res.rapbsItems, ...existingRapbs];
    setParsedTxs(enrichBkuTransactionsWithRapbs(res.transactions, combinedRapbs));
    setParsedRapbs(res.rapbsItems);
    setWarnings(res.warnings);
    setReplaceExisting(false);
  };

  const handlePenerimaChange = (txId: string, value: string) => {
    setParsedTxs((prev) =>
      prev.map((tx) => (tx.id === txId ? { ...tx, penerima: value } : tx))
    );
  };

  const handleCommit = async () => {
    if (parsedTxs.length === 0 && parsedRapbs.length === 0) return;
    if (lockedNpsn && schoolPatch.npsn) {
      const importedNpsn = normalizeNpsn(schoolPatch.npsn);
      const targetNpsn = normalizeNpsn(lockedNpsn);
      if (importedNpsn && importedNpsn !== targetNpsn) {
        setError(
          `Impor diblokir: dokumen PDF terdeteksi untuk NPSN ${importedNpsn}, sedangkan lisensi aplikasi terkunci pada NPSN ${targetNpsn}.`
        );
        return;
      }
    }
    setCommitting(true);
    setError(null);
    try {
      const hasPatch = applySchoolPatch && Object.keys(schoolPatch).length > 0;
      await onCommitImport({
        transactions: parsedTxs,
        rapbsItems: parsedRapbs,
        schoolPatch: hasPatch ? schoolPatch : undefined,
        autoGenerateSpj,
        replaceExisting,
      });
      setCommitMessage(
        `Berhasil menyimpan ${parsedTxs.length} transaksi BKU dan ${parsedRapbs.length} pos RAPBS${
          hasPatch ? ' serta memperbarui profil sekolah' : ''
        }${
          autoGenerateSpj && parsedTxs.length > 0
            ? ' beserta Paket SPJ (Kuitansi, BAST, Nota Pesanan) otomatis.'
            : '.'
        }`
      );
      setParsedTxs([]);
      setParsedRapbs([]);
      setSchoolPatch({});
      setBkuSummaries([]);
      setFileReports([]);
      setRawPaste('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan hasil impor.');
    } finally {
      setCommitting(false);
    }
  };

  const hasSchoolPatch = Object.keys(schoolPatch).length > 0;
  const totalRapbsPagu = parsedRapbs.reduce((sum, r) => sum + r.jumlahPagu, 0);
  const totalBkuBruto = parsedTxs.reduce((sum, t) => sum + t.jumlahBruto, 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Multi-File Simultaneous PDF Upload Panel */}
        <section className="rounded-2xl border border-blue-100 bg-white/95 p-6 shadow-[0_6px_22px_rgba(12,42,92,0.05)] lg:col-span-8">
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100/80 text-[#0284e8]">
              <FolderUp className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-base font-bold text-[#07265c] sm:text-lg">
                Unggah Semua File PDF Sekaligus (RAPBS &amp; BKU Bulanan)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#4a628a]">
                Pilih atau seret seluruh file PDF Rincian Kertas Kerja (RAPBS) dan Buku Kas Umum (BKU) Bulanan sekaligus. Jenis dokumen dideteksi otomatis dari isi PDF.
              </p>
            </div>
          </div>

          {/* Unified Multi-File Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`mt-5 rounded-2xl border-2 border-dashed p-7 text-center transition-colors ${
              isDragging
                ? 'border-[#0284e8] bg-sky-50/80'
                : 'border-sky-300 bg-[#f4f9ff] hover:border-[#0284e8] hover:bg-sky-50/70'
            }`}
          >
            <label
              htmlFor="all-pdfs-input"
              className="flex cursor-pointer flex-col items-center justify-center"
            >
              <Upload className="h-9 w-9 text-[#0f8f79]" />
              <span className="mt-3 text-sm font-bold text-[#07265c]">
                Pilih Semua File PDF (Dapat Memilih Banyak File Sekaligus)
              </span>
              <span className="mt-1 text-xs text-[#4a628a]">
                Klik di sini atau seret beberapa file PDF RAPBS &amp; BKU Bulanan ke area ini (mendukung Ctrl/Shift untuk pilih banyak file)
              </span>
              <input
                ref={fileInputRef}
                id="all-pdfs-input"
                type="file"
                accept="application/pdf,.pdf"
                multiple
                onChange={handleFileInputChange}
                className="sr-only"
              />
            </label>
          </div>

          {/* Queued PDF Files List */}
          {selectedFiles.length > 0 && (
            <div className="mt-4 overflow-hidden rounded-2xl border border-blue-100 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 bg-[#f4f8fd] px-4 py-2.5">
                <span className="text-xs font-bold text-[#07265c]">
                  File PDF Terpilih ({selectedFiles.length} file)
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284e8] hover:text-[#064ab3] whitespace-nowrap"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Tambah File PDF
                  </button>
                  <span className="text-blue-200">·</span>
                  <button
                    type="button"
                    onClick={clearAllFiles}
                    className="text-xs font-medium text-[#4a628a] hover:text-red-600 whitespace-nowrap"
                  >
                    Kosongkan Daftar
                  </button>
                </div>
              </div>

              <ul className="divide-y divide-blue-50 max-h-60 overflow-y-auto">
                {selectedFiles.map((file) => {
                  const report = fileReports.find((r) => r.fileName === file.name);
                  return (
                    <li
                      key={file.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <FileText className="h-4 w-4 shrink-0 text-[#0284e8]" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#07265c]">{file.name}</p>
                          <p className="font-mono text-[11px] text-[#4a628a]">
                            {formatFileSize(file.size)}
                            {report && (
                              <>
                                {' · '}
                                <span className="font-sans font-semibold text-[#055ac8]">
                                  {report.detectedType === 'rapbs'
                                    ? `RAPBS · ${report.rapbsCount} pos${report.periode ? ` · ${report.periode}` : ''}`
                                    : `BKU · ${report.transactionCount} transaksi${report.periode ? ` · ${report.periode}` : ''}`}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={file.hint}
                          onChange={(e) => updateFileHint(file.id, e.target.value as FileHint)}
                          aria-label={`Tipe dokumen untuk ${file.name}`}
                          className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                        >
                          <option value="auto">Auto-Deteksi</option>
                          <option value="rapbs">RAPBS Bulanan</option>
                          <option value="bku">BKU Bulanan</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => removeFile(file.id)}
                          aria-label={`Hapus ${file.name}`}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-blue-50 pt-4">
            <label className="flex items-center gap-2 text-xs font-medium text-[#0b2a5b]">
              <input
                type="checkbox"
                checked={groupByNoBukti}
                onChange={(e) => setGroupByNoBukti(e.target.checked)}
                className="h-4 w-4 rounded border-blue-300 text-[#0284e8] focus:ring-[#0284e8]"
              />
              Gabungkan item dengan No. Bukti (BPU) sama menjadi 1 paket SPJ
            </label>

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={generateSampleRapbsPdf}
                className="inline-flex items-center gap-1 text-[#4a628a] underline decoration-blue-200 underline-offset-4 hover:text-[#07265c] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Contoh PDF RAPBS
              </button>
              <span className="text-blue-200">·</span>
              <button
                type="button"
                onClick={generateSampleBkuPdf}
                className="inline-flex items-center gap-1 text-[#4a628a] underline decoration-blue-200 underline-offset-4 hover:text-[#07265c] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Contoh PDF BKU
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => runExtraction('bundle')}
              disabled={loadingMode !== null}
              className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0552b5] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(2,132,232,0.3)] hover:brightness-105 disabled:opacity-60 whitespace-nowrap transition-all"
            >
              <FileUp className="h-4 w-4" />
              {loadingMode === 'bundle'
                ? `Mengekstrak ${selectedFiles.length} PDF...`
                : selectedFiles.length > 0
                  ? `Ekstrak Semua PDF (${selectedFiles.length} File)`
                  : 'Ekstrak Semua PDF'}
            </button>
            <button
              type="button"
              onClick={() => runExtraction('ai')}
              disabled={loadingMode !== null}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-white px-4 py-2.5 text-xs font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-50 disabled:opacity-60 whitespace-nowrap transition-colors"
            >
              <Sparkles className="h-4 w-4 text-[#0284e8]" />
              {loadingMode === 'ai' ? 'Memproses via Gemini...' : 'Ekstrak Cerdas AI (PDF Scan)'}
            </button>
            {progressLabel && (
              <span className="text-xs font-semibold text-[#055ac8]">{progressLabel}</span>
            )}
          </div>
        </section>

        {/* Quick Text / ARKAS Copy-Paste Fallback */}
        <section className="rounded-2xl border border-blue-100 bg-white/95 p-6 shadow-[0_6px_22px_rgba(12,42,92,0.05)] lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#0f8f79]" />
              <h2 className="font-display text-sm font-bold text-[#07265c]">
                Impor Cepat Teks ARKAS
              </h2>
            </div>

            <div className="flex items-center gap-1 rounded-full border border-blue-100 bg-[#eef4fc] p-0.5">
              <button
                type="button"
                onClick={() => setPasteDocType('bku')}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold whitespace-nowrap transition-all ${
                  pasteDocType === 'bku'
                    ? 'bg-gradient-to-r from-[#0284e8] to-[#064ab3] text-white shadow-sm'
                    : 'text-[#4a628a] hover:text-[#07265c]'
                }`}
              >
                BKU
              </button>
              <button
                type="button"
                onClick={() => setPasteDocType('rapbs')}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold whitespace-nowrap transition-all ${
                  pasteDocType === 'rapbs'
                    ? 'bg-gradient-to-r from-[#0284e8] to-[#064ab3] text-white shadow-sm'
                    : 'text-[#4a628a] hover:text-[#07265c]'
                }`}
              >
                RAPBS
              </button>
            </div>
          </div>

          <p className="mt-1.5 text-xs text-[#4a628a]">
            Salin baris tabel dengan pemisah tanda <code className="font-mono">|</code> atau spasi.
          </p>

          <textarea
            rows={8}
            value={rawPaste}
            onChange={(e) => setRawPaste(e.target.value)}
            placeholder={
              pasteDocType === 'bku'
                ? '16-03-2026 | BKU-008 | 03.03.01 | 5.1.02.01.0001 | Pengadaan Modul Belajar | CV Media Edukasi | Rp 3.250.000'
                : '05.08.02 | 5.1.02.03.0002 | Pengecatan Ruang Kelas | Belanja Cat & Kuas | Rp 5.400.000'
            }
            className="mt-3 w-full rounded-2xl border border-blue-200 bg-white p-3.5 font-mono text-xs text-[#07265c] shadow-inner focus:border-[#0284e8] focus:outline-none"
          />

          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setRawPaste(
                  pasteDocType === 'bku'
                    ? '16-03-2026 | BKU-008 | 03.03.01 | 5.1.02.01.0001 | Pengadaan Modul Belajar & LKS Semester Genap | CV Media Edukasi | Rp 3.330.000\n19-03-2026 | BKU-009 | 06.07.01 | 5.1.02.02.0005 | Pembayaran Jasa Internet Sekolah Bulan Maret | PT Telkom Indonesia | Rp 1.250.000'
                    : '07.12.01 | 5.1.02.04.0001 | Lomba Kompetensi Siswa | Pengadaan Perlengkapan Lomba | Rp 6.500.000'
                )
              }
              className="text-xs font-semibold text-[#0f8f79] underline decoration-emerald-200 underline-offset-4 hover:text-[#0a6d5c] whitespace-nowrap"
            >
              Isi Contoh Baris
            </button>
            <button
              type="button"
              onClick={handleParseText}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-4 py-2 text-xs font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-50 whitespace-nowrap transition-colors"
            >
              <Search className="h-3.5 w-3.5 text-[#0284e8]" />
              Analisis Teks
            </button>
          </div>
        </section>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      {warnings.map((w, i) => (
        <div
          key={i}
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          {w}
        </div>
      ))}

      {commitMessage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
            <CheckCircle2 className="h-5 w-5 text-[#0f8f79]" />
            <span>{commitMessage}</span>
          </div>
          <button
            type="button"
            onClick={onNavigateSpj}
            className="rounded-full bg-[#0f8f79] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0a6d5c] whitespace-nowrap transition-colors"
          >
            Buka Dokumen SPJ
          </button>
        </div>
      )}

      {/* Preview Extracted Results */}
      {(parsedTxs.length > 0 || parsedRapbs.length > 0 || hasSchoolPatch) && (
        <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_4px_20px_rgba(12,42,92,0.04)]">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-blue-100 px-6 py-4">
            <div>
              <h3 className="text-base font-bold text-[#07265c]">
                Pratinjau Hasil Ekstraksi ({parsedTxs.length} Transaksi BKU · {parsedRapbs.length} Pos RAPBS)
              </h3>
              <p className="mt-0.5 text-xs text-[#4a628a]">
                Total Belanja BKU: <span className="font-mono font-semibold text-[#07265c] tabular-nums">{formatRupiah(totalBkuBruto)}</span> · Total Pagu RAPBS: <span className="font-mono font-semibold text-[#07265c] tabular-nums">{formatRupiah(totalRapbsPagu)}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
                {parsedTxs.length > 0 && (
                  <label className="flex items-center gap-2 text-xs font-medium text-[#0b2a5b]">
                    <input
                      type="checkbox"
                      checked={autoGenerateSpj}
                      onChange={(e) => setAutoGenerateSpj(e.target.checked)}
                      className="h-4 w-4 rounded border-blue-300 text-[#0284e8] focus:ring-[#0284e8]"
                    />
                    Otomatis buat Kuitansi, BAST &amp; Nota Pesanan
                  </label>
                )}
                <label className="flex items-center gap-2 text-xs font-medium text-[#0b2a5b]">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(e) => setReplaceExisting(e.target.checked)}
                    className="h-4 w-4 rounded border-blue-300 text-[#0284e8] focus:ring-[#0284e8]"
                  />
                  Gantikan data sebelumnya dengan unggahan ini
                </label>
              </div>
              <button
                type="button"
                onClick={handleCommit}
                disabled={committing || (parsedTxs.length === 0 && parsedRapbs.length === 0)}
                className="rounded-full bg-[#0f8f79] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0a6d5c] disabled:opacity-60 whitespace-nowrap transition-colors"
              >
                {committing ? 'Menyimpan...' : 'Simpan & Terapkan ke Aplikasi'}
              </button>
            </div>
          </div>

          {/* Detected School Metadata Card */}
          {hasSchoolPatch && (
            <div className="border-b border-blue-100 bg-[#f4f8fd] px-6 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#0284e8]" />
                  <h4 className="text-xs font-bold text-[#07265c]">
                    Identitas Sekolah &amp; Penandatangan Terdeteksi dari PDF
                  </h4>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-[#0b2a5b]">
                  <input
                    type="checkbox"
                    checked={applySchoolPatch}
                    onChange={(e) => setApplySchoolPatch(e.target.checked)}
                    className="h-4 w-4 rounded border-blue-300 text-[#0284e8] focus:ring-[#0284e8]"
                  />
                  Perbarui identitas sekolah &amp; penandatangan dari PDF
                </label>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Nama Sekolah</span>
                  <span className="font-semibold text-[#07265c]">
                    {schoolPatch.namaSekolah || '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#4a628a]">NPSN</span>
                  <span className="font-mono font-semibold text-[#07265c] tabular-nums">
                    {schoolPatch.npsn || '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Kepala Sekolah</span>
                  <span className="font-semibold text-[#07265c]">
                    {schoolPatch.namaKepalaSekolah || '-'}
                  </span>
                  {schoolPatch.nipKepalaSekolah && (
                    <span className="block font-mono text-[11px] text-[#4a628a]">
                      NIP {schoolPatch.nipKepalaSekolah}
                    </span>
                  )}
                </div>
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Bendahara BOS</span>
                  <span className="font-semibold text-[#07265c]">
                    {schoolPatch.namaBendahara || '-'}
                  </span>
                  {schoolPatch.nipBendahara && (
                    <span className="block font-mono text-[11px] text-[#4a628a]">
                      NIP {schoolPatch.nipBendahara}
                    </span>
                  )}
                </div>
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Pagu Penerimaan BOSP</span>
                  <span className="font-mono font-bold text-[#055ac8] tabular-nums">
                    {schoolPatch.paguTotalBos ? formatRupiah(schoolPatch.paguTotalBos) : '-'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* BKU Cash Summary Strip (supports 1 or multiple BKU months) */}
          {bkuSummaries.length === 1 && (
            <div className="border-b border-blue-100 bg-white px-6 py-3">
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Periode BKU</span>
                  <span className="font-semibold text-[#07265c]">
                    {[bkuSummaries[0].bulan, bkuSummaries[0].tahun].filter(Boolean).join(' ') || 'Bulanan'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Saldo Awal</span>
                  <span className="font-mono font-semibold text-[#07265c] tabular-nums">
                    {bkuSummaries[0].saldoAwal !== undefined
                      ? formatRupiah(bkuSummaries[0].saldoAwal)
                      : '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Total Penerimaan</span>
                  <span className="font-mono font-semibold text-[#07265c] tabular-nums">
                    {bkuSummaries[0].totalPenerimaan !== undefined
                      ? formatRupiah(bkuSummaries[0].totalPenerimaan)
                      : '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Total Pengeluaran BKU</span>
                  <span className="font-mono font-semibold text-[#07265c] tabular-nums">
                    {bkuSummaries[0].totalPengeluaran !== undefined
                      ? formatRupiah(bkuSummaries[0].totalPengeluaran)
                      : '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#4a628a]">Saldo Akhir</span>
                  <span className="font-mono font-bold text-[#0f8f79] tabular-nums">
                    {bkuSummaries[0].saldoAkhir !== undefined
                      ? formatRupiah(bkuSummaries[0].saldoAkhir)
                      : '-'}
                  </span>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-[#4a628a]">
                Baris pergeseran kas/tarik tunai bank serta {bkuSummaries[0].taxEntriesCount} catatan pajak otomatis difilter dari daftar SPJ belanja.
              </p>
            </div>
          )}

          {bkuSummaries.length > 1 && (
            <div className="overflow-x-auto border-b border-blue-100 bg-white">
              <div className="bg-[#f4f8fd] px-6 py-2 text-xs font-bold text-[#0b2a5b]">
                Ringkasan Kas Umum ({bkuSummaries.length} Bulan BKU)
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-blue-100 bg-[#f8fbff] text-[#4a628a]">
                  <tr>
                    <th className="px-4 py-2 font-bold">Periode BKU</th>
                    <th className="px-4 py-2 text-right font-bold">Saldo Awal</th>
                    <th className="px-4 py-2 text-right font-bold">Total Penerimaan</th>
                    <th className="px-4 py-2 text-right font-bold">Total Pengeluaran</th>
                    <th className="px-4 py-2 text-right font-bold">Saldo Akhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50">
                  {bkuSummaries.map((sum, idx) => (
                    <tr key={`${sum.bulan || 'bku'}-${idx}`}>
                      <td className="px-4 py-2 font-semibold text-[#07265c]">
                        {[sum.bulan, sum.tahun].filter(Boolean).join(' ') || `Bulan ${idx + 1}`}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-[#0b2a5b]">
                        {sum.saldoAwal !== undefined ? formatRupiah(sum.saldoAwal) : '-'}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-[#0b2a5b]">
                        {sum.totalPenerimaan !== undefined ? formatRupiah(sum.totalPenerimaan) : '-'}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-[#0b2a5b]">
                        {sum.totalPengeluaran !== undefined ? formatRupiah(sum.totalPengeluaran) : '-'}
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-bold tabular-nums text-[#0f8f79]">
                        {sum.saldoAkhir !== undefined ? formatRupiah(sum.saldoAkhir) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* BKU Transactions Preview Table */}
          {parsedTxs.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gradient-to-r from-[#0284e8] via-[#0566cc] to-[#044fa8] text-white">
                  <tr>
                    <th className="px-4 py-3 font-bold">Tanggal</th>
                    <th className="px-4 py-3 font-bold">No. Bukti</th>
                    <th className="px-4 py-3 font-bold">Kode Rekening</th>
                    <th className="px-4 py-3 font-bold">Uraian Belanja</th>
                    <th className="px-4 py-3 font-bold">Penerima / Rekanan (Dapat Diubah)</th>
                    <th className="px-4 py-3 text-right font-bold">Bruto</th>
                    <th className="px-4 py-3 text-right font-bold">Netto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50">
                  {parsedTxs.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#f8fbff]">
                      <td className="px-4 py-3 font-mono tabular-nums text-[#4a628a] whitespace-nowrap">
                        {tx.tanggal}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#07265c] whitespace-nowrap">
                        <span>{tx.noBukti}</span>
                        {tx.items.length > 1 && (
                          <span className="block font-sans text-[11px] font-normal text-[#4a628a]">
                            {tx.items.length} item
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#4a628a] whitespace-nowrap">
                        {tx.kodeRekening}
                      </td>
                      <td className="px-4 py-3 text-[#07265c]">{tx.uraian}</td>
                      <td className="px-4 py-2">
                        <input
                          type="text"
                          value={tx.penerima}
                          onChange={(e) => handlePenerimaChange(tx.id, e.target.value)}
                          aria-label={`Penerima untuk ${tx.noBukti}`}
                          className="w-44 rounded-lg border border-blue-200 bg-[#f8fbff] px-2.5 py-1.5 text-xs text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#07265c] whitespace-nowrap">
                        {formatRupiah(tx.jumlahBruto)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0f8f79] whitespace-nowrap">
                        {formatRupiah(tx.jumlahNetto)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* RAPBS Items Preview Table */}
          {parsedRapbs.length > 0 && (
            <div className="overflow-x-auto border-t border-blue-100">
              <div className="bg-[#f4f8fd] px-4 py-2.5 text-xs font-bold text-[#0b2a5b]">
                Daftar Pos Rencana Anggaran Bulanan (RAPBS · {parsedRapbs.length} item)
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-gradient-to-r from-[#0284e8] via-[#0566cc] to-[#044fa8] text-white">
                  <tr>
                    <th className="px-4 py-3 font-bold">Bulan / Tahap</th>
                    <th className="px-4 py-3 font-bold">Kode Kegiatan</th>
                    <th className="px-4 py-3 font-bold">Kode Rekening</th>
                    <th className="px-4 py-3 font-bold">Nama Kegiatan &amp; Uraian</th>
                    <th className="px-4 py-3 text-right font-bold">Volume</th>
                    <th className="px-4 py-3 text-right font-bold">Pagu Anggaran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50">
                  {parsedRapbs.map((r) => (
                    <tr key={r.id} className="hover:bg-[#f8fbff]">
                      <td className="px-4 py-3 text-[#4a628a] whitespace-nowrap">{r.tahap}</td>
                      <td className="px-4 py-3 font-mono text-[#0b2a5b] whitespace-nowrap">
                        {r.kodeKegiatan}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#4a628a] whitespace-nowrap">
                        {r.kodeRekening}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#07265c]">
                        {r.namaKegiatan} · <span className="font-normal text-[#4a628a]">{r.uraian}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#4a628a] tabular-nums whitespace-nowrap">
                        {r.volume} {r.satuan}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#07265c] whitespace-nowrap">
                        {formatRupiah(r.jumlahPagu)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-blue-100 bg-[#f4f8fd]">
                  <tr>
                    <td colSpan={5} className="px-4 py-2.5 text-right text-xs font-bold text-[#0b2a5b]">
                      Total Belanja RAPBS
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs font-bold text-[#07265c] tabular-nums">
                      {formatRupiah(totalRapbsPagu)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
