import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import { extractText, getDocumentProxy } from 'unpdf';

import { createInitialAppState } from './src/data/seedData';
import type {
  BkuTransaction,
  BosAppState,
  DigitalSignature,
  RapbsItem,
  SchoolProfile,
  SpjDocumentPackage,
  SpjStatus,
  UserRole,
  VendorPartner,
  VerificationNotification,
} from './src/types/bos';
import {
  applyTransactionUpdate,
  computeTransactionTaxes,
  createSpjPackageFromTransaction,
  enrichBkuTransactionsWithRapbs,
  normalizeSpjLineItems,
  resolveFakturFormat,
  sortBkuTransactions,
  sortSpjPackagesByBku,
  syncSpjPackagesWithEnrichedTransactions,
  type TransactionUpdateInput,
} from './src/utils/bosLogic';
import {
  extractArkasOrFallback,
  extractMultipleArkasPdfs,
  type MultiPdfInputEntry,
  type PdfTextToken,
} from './src/utils/arkasPdfExtractor';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const PDF_DIR = path.join(DATA_DIR, 'pdfs');
const DB_FILE = path.join(DATA_DIR, 'bos-state.json');

function ensureStorageDirs() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(PDF_DIR)) {
    fs.mkdirSync(PDF_DIR, { recursive: true });
  }
}

function loadState(): BosAppState {
  ensureStorageDirs();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as BosAppState;
      if (parsed && parsed.school && Array.isArray(parsed.transactions)) {
        const rapbsList = Array.isArray(parsed.rapbs) ? parsed.rapbs : [];
        const sortedTransactions = enrichBkuTransactionsWithRapbs(
          sortBkuTransactions(parsed.transactions),
          rapbsList
        );
        const sortedSpjs = Array.isArray(parsed.spjPackages)
          ? syncSpjPackagesWithEnrichedTransactions(
              sortSpjPackagesByBku(parsed.spjPackages, sortedTransactions),
              sortedTransactions
            )
          : [];
        return {
          ...parsed,
          rapbs: rapbsList,
          transactions: sortedTransactions,
          spjPackages: sortedSpjs,
          vendors: Array.isArray(parsed.vendors) ? parsed.vendors : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        };
      }
    } catch {
      // Fall back to clean seed state if file is corrupted
    }
  }
  const initial = createInitialAppState();
  fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
  return initial;
}

function saveState(state: BosAppState) {
  ensureStorageDirs();
  fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 16).toUpperCase();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  let state = loadState();

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  const clientRoles = new Map<WebSocket, { role: UserRole; clientId: string }>();

  function broadcastEvent(event: string, payload: unknown) {
    const message = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  function broadcastPresence() {
    const active = Array.from(clientRoles.values());
    broadcastEvent('presence:update', {
      connectedClients: active.length,
      roles: active.map((c) => c.role),
    });
  }

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID().slice(0, 8);
    clientRoles.set(ws, { role: 'bendahara', clientId });

    ws.send(
      JSON.stringify({
        event: 'state:init',
        payload: {
          school: state.school,
          rapbs: state.rapbs,
          transactions: state.transactions,
          spjPackages: state.spjPackages,
          vendors: state.vendors || [],
          notifications: state.notifications,
        },
        timestamp: new Date().toISOString(),
      })
    );
    broadcastPresence();

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { event?: string; role?: UserRole };
        if (msg.event === 'client:role' && msg.role) {
          clientRoles.set(ws, { role: msg.role, clientId });
          broadcastPresence();
        }
      } catch {
        // Ignore malformed client messages
      }
    });

    ws.on('close', () => {
      clientRoles.delete(ws);
      broadcastPresence();
    });
  });

  function pushNotification(input: Omit<VerificationNotification, 'id' | 'createdAt' | 'read'>) {
    const notif: VerificationNotification = {
      ...input,
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      read: false,
    };
    state.notifications = [notif, ...state.notifications].slice(0, 50);
    saveState(state);
    broadcastEvent('notification:new', notif);
    return notif;
  }

  // --- REST API ---

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, connectedClients: wss.clients.size });
  });

  app.get('/api/state', (_req, res) => {
    res.json({
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
      vendors: state.vendors || [],
      notifications: state.notifications,
    });
  });

  app.put('/api/school', (req, res) => {
    const body = req.body as Partial<SchoolProfile>;
    if (!body || !body.namaSekolah) {
      res.status(400).json({ error: 'Nama sekolah wajib diisi.' });
      return;
    }
    state.school = { ...state.school, ...body };
    // Sync school header info to draft/revisi SPJ packages, and always sync Kop Surat logos across all packages
    state.spjPackages = state.spjPackages.map((spj) =>
      spj.status === 'draft' || spj.status === 'perlu_revisi'
        ? { ...spj, sekolah: { ...state.school }, updatedAt: new Date().toISOString() }
        : {
            ...spj,
            sekolah: {
              ...spj.sekolah,
              logoKiri: state.school.logoKiri,
              logoKanan: state.school.logoKanan,
            },
          }
    );
    saveState(state);
    broadcastEvent('school:updated', state.school);
    broadcastEvent('spj:list', state.spjPackages);
    res.json({ school: state.school });
  });

  app.post('/api/transactions', (req, res) => {
    const body = req.body as Partial<BkuTransaction> & { autoCreateSpj?: boolean };
    if (!body.uraian || !body.jumlahBruto || Number(body.jumlahBruto) <= 0) {
      res.status(400).json({ error: 'Uraian dan nominal bruto wajib diisi.' });
      return;
    }

    const bruto = Math.round(Number(body.jumlahBruto));
    const jenisBelanja = body.jenisBelanja || 'barang';
    const normalizedItems =
      body.items && body.items.length > 0
        ? normalizeSpjLineItems(body.items, body.uraian)
        : [
            {
              namaBarang: body.uraian,
              spesifikasi: 'Sesuai nota transaksi BKU',
              volume: 1,
              satuan: 'Paket',
              hargaSatuan: bruto,
              jumlah: bruto,
            },
          ];
    const fakturFormat =
      body.fakturFormat ||
      resolveFakturFormat({ fakturFormat: undefined, uraian: body.uraian });
    const hasExplicitManual =
      Boolean(body.pajakManual) ||
      body.ppn !== undefined ||
      body.pph21 !== undefined ||
      body.pph22 !== undefined ||
      body.pph23 !== undefined ||
      body.ppd !== undefined;
    const useManualTax =
      body.pajakManual !== undefined ? Boolean(body.pajakManual) : hasExplicitManual;

    const tax = computeTransactionTaxes(
      bruto,
      jenisBelanja,
      Boolean(body.npwpPenerima && body.npwpPenerima !== '-'),
      fakturFormat,
      normalizedItems,
      useManualTax
        ? {
            pajakManual: true,
            ppn: body.ppn,
            pph21: body.pph21,
            pph22: body.pph22,
            pph23: body.pph23,
            ppd: body.ppd,
          }
        : undefined
    );

    const id = `tx-${Date.now()}`;
    const seq = state.transactions.length + 1;
    const tx: BkuTransaction = {
      id,
      tanggal: body.tanggal || new Date().toISOString().slice(0, 10),
      noBukti: body.noBukti || `BKU-${String(seq).padStart(3, '0')}`,
      kodeKegiatan: body.kodeKegiatan || '03.03.01',
      kodeRekening: body.kodeRekening || '5.1.02.01.0001',
      uraian: body.uraian,
      penerima: (body.penerima ?? '').trim(),
      ...(body.namaPenyedia !== undefined ? { namaPenyedia: body.namaPenyedia.trim() } : {}),
      ...(body.vendorId !== undefined ? { vendorId: body.vendorId.trim() } : {}),
      alamatPenerima: body.alamatPenerima || 'Alamat Rekanan Terdaftar',
      npwpPenerima: body.npwpPenerima || '-',
      jumlahBruto: bruto,
      ppn: tax.ppn,
      pph21: tax.pph21,
      pph22: tax.pph22,
      pph23: tax.pph23,
      ppd: tax.ppd,
      pajakManual: useManualTax,
      jumlahNetto: useManualTax ? tax.netto : (body.jumlahNetto ?? tax.netto),
      jenisBelanja,
      fakturFormat,
      items: normalizedItems,
      source: body.source || 'manual',
      nomorNotaPesanan: body.nomorNotaPesanan?.trim() || undefined,
      tanggalNotaPesanan: body.tanggalNotaPesanan?.trim() || undefined,
      nomorFaktur: body.nomorFaktur?.trim() || undefined,
      tanggalFaktur: body.tanggalFaktur?.trim() || undefined,
      nomorBast: body.nomorBast?.trim() || undefined,
      tanggalBast: body.tanggalBast?.trim() || undefined,
      tanggalLunasBayar: body.tanggalLunasBayar?.trim() || undefined,
    };

    let createdSpj: SpjDocumentPackage | undefined;
    if (body.autoCreateSpj !== false) {
      createdSpj = createSpjPackageFromTransaction(tx, state.school, state.spjPackages.length + 1);
      tx.spjId = createdSpj.id;
      state.spjPackages = [createdSpj, ...state.spjPackages];
    }

    state.transactions = sortBkuTransactions([tx, ...state.transactions]);
    state.spjPackages = sortSpjPackagesByBku(state.spjPackages, state.transactions);
    saveState(state);
    broadcastEvent('state:sync', {
      transactions: state.transactions,
      spjPackages: state.spjPackages,
    });

    if (createdSpj) {
      pushNotification({
        spjId: createdSpj.id,
        nomorKuitansi: createdSpj.nomorKuitansi,
        judul: 'Paket SPJ Baru Dibuat',
        pesan: `Kuitansi, BAST, dan Nota Pesanan untuk ${tx.noBukti} (${tx.penerima}) siap ditandatangani.`,
        status: 'draft',
        actorName: state.school.namaBendahara,
        actorRole: 'bendahara',
      });
    }

    res.status(201).json({ transaction: tx, spjPackage: createdSpj });
  });

  app.put('/api/transactions/:id', (req, res) => {
    const { id } = req.params;
    const txIdx = state.transactions.findIndex((t) => t.id === id);
    if (txIdx === -1) {
      res.status(404).json({ error: 'Transaksi BKU tidak ditemukan.' });
      return;
    }

    const body = req.body as TransactionUpdateInput;
    if (
      (body.uraian !== undefined && !body.uraian.trim()) ||
      (body.jumlahBruto !== undefined && Number(body.jumlahBruto) <= 0)
    ) {
      res.status(400).json({ error: 'Uraian dan nominal bruto wajib diisi.' });
      return;
    }

    const existingTx = state.transactions[txIdx];
    const spjIdx = state.spjPackages.findIndex((s) => s.transactionId === id);
    const existingSpj = spjIdx !== -1 ? state.spjPackages[spjIdx] : undefined;

    const { updatedTx, updatedSpj } = applyTransactionUpdate(existingTx, existingSpj, body);
    state.transactions = sortBkuTransactions(
      state.transactions.map((t, idx) => (idx === txIdx ? updatedTx : t))
    );
    state.spjPackages = sortSpjPackagesByBku(
      updatedSpj && spjIdx !== -1
        ? state.spjPackages.map((s, idx) => (idx === spjIdx ? updatedSpj : s))
        : state.spjPackages,
      state.transactions
    );

    saveState(state);
    broadcastEvent('state:sync', {
      transactions: state.transactions,
      spjPackages: state.spjPackages,
    });

    res.json({ transaction: updatedTx, spjPackage: updatedSpj });
  });

  app.delete('/api/transactions/:id', (req, res) => {
    const { id } = req.params;
    const txIdx = state.transactions.findIndex((t) => t.id === id);
    if (txIdx === -1) {
      res.status(404).json({ error: 'Transaksi BKU tidak ditemukan.' });
      return;
    }

    const removed = state.transactions[txIdx];
    state.transactions = state.transactions.filter((t) => t.id !== id);
    state.spjPackages = state.spjPackages.filter(
      (s) => s.transactionId !== id && s.id !== removed.spjId
    );

    saveState(state);
    broadcastEvent('state:sync', {
      transactions: state.transactions,
      spjPackages: state.spjPackages,
    });

    res.json({ deletedId: id });
  });

  app.delete('/api/transactions', (req, res) => {
    const includeRapbs =
      req.query.includeRapbs === '1' || req.query.includeRapbs === 'true';

    state.transactions = [];
    state.spjPackages = [];
    if (includeRapbs) {
      state.rapbs = [];
    }

    saveState(state);
    broadcastEvent('state:sync', {
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
    });

    pushNotification({
      spjId: 'spj-cleared',
      nomorKuitansi: 'Data BKU',
      judul: includeRapbs ? 'Seluruh Data BKU, SPJ & RAPBS Dihapus' : 'Seluruh Data BKU & SPJ Dihapus',
      pesan: includeRapbs
        ? 'Seluruh transaksi BKU, paket SPJ, dan pos RAPBS telah dikosongkan.'
        : 'Seluruh transaksi BKU dan paket SPJ telah dikosongkan.',
      status: 'draft',
      actorName: state.school.namaBendahara || 'Bendahara BOS',
      actorRole: 'bendahara',
    });

    res.json({ cleared: true, includeRapbs });
  });

  app.post('/api/spj/generate', (req, res) => {
    const { transactionId } = req.body as { transactionId?: string };
    const tx = state.transactions.find((t) => t.id === transactionId);
    if (!tx) {
      res.status(404).json({ error: 'Transaksi BKU tidak ditemukan.' });
      return;
    }

    const existing = state.spjPackages.find((s) => s.transactionId === tx.id);
    if (existing) {
      res.json({ spjPackage: existing });
      return;
    }

    const spj = createSpjPackageFromTransaction(tx, state.school, state.spjPackages.length + 1);
    tx.spjId = spj.id;
    state.spjPackages = sortSpjPackagesByBku([spj, ...state.spjPackages], state.transactions);
    saveState(state);

    broadcastEvent('state:sync', {
      transactions: state.transactions,
      spjPackages: state.spjPackages,
    });

    pushNotification({
      spjId: spj.id,
      nomorKuitansi: spj.nomorKuitansi,
      judul: 'SPJ Otomatis Terbentuk',
      pesan: `Dokumen Nota Pesanan, BAST, dan Kuitansi untuk ${tx.noBukti} otomatis dibuat dari BKU.`,
      status: 'draft',
      actorName: state.school.namaBendahara,
      actorRole: 'bendahara',
    });

    res.status(201).json({ spjPackage: spj });
  });

  app.post('/api/spj/generate-all', (_req, res) => {
    const pendingTxs = state.transactions.filter(
      (tx) => !state.spjPackages.some((spj) => spj.transactionId === tx.id)
    );
    const created: SpjDocumentPackage[] = [];
    for (const tx of pendingTxs) {
      const spj = createSpjPackageFromTransaction(
        tx,
        state.school,
        state.spjPackages.length + created.length + 1
      );
      tx.spjId = spj.id;
      created.push(spj);
    }

    if (created.length > 0) {
      state.spjPackages = sortSpjPackagesByBku(
        [...created, ...state.spjPackages],
        state.transactions
      );
      saveState(state);
      broadcastEvent('state:sync', {
        transactions: state.transactions,
        spjPackages: state.spjPackages,
      });
      pushNotification({
        spjId: created[0].id,
        nomorKuitansi: `${created.length} Paket SPJ`,
        judul: `${created.length} Paket SPJ Otomatis Dibuat`,
        pesan: `Seluruh transaksi BKU yang belum memiliki SPJ kini telah dibuatkan Kuitansi, BAST, dan Nota Pesanan.`,
        status: 'draft',
        actorName: state.school.namaBendahara,
        actorRole: 'bendahara',
      });
    }

    res.json({ createdCount: created.length, spjPackages: state.spjPackages });
  });

  app.post('/api/spj/:id/sign', (req, res) => {
    const { id } = req.params;
    const body = req.body as {
      role: UserRole | 'penyedia';
      namaPenandatangan: string;
      nip: string;
      jabatan: string;
      signatureDataUrl: string;
      action?: 'sign_only' | 'submit' | 'approve' | 'reject';
      catatanRevisi?: string;
    };

    const idx = state.spjPackages.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Paket SPJ tidak ditemukan.' });
      return;
    }

    const spj = state.spjPackages[idx];
    const nowIso = new Date().toISOString();

    if (body.action !== 'reject') {
      if (!body.signatureDataUrl || !body.namaPenandatangan) {
        res.status(400).json({ error: 'Tanda tangan digital dan nama penandatangan wajib diisi.' });
        return;
      }

      const certHash = `SHA256-${sha256Hex(`${spj.id}|${body.role}|${body.namaPenandatangan}|${nowIso}`)}`;
      const verificationCode = `TTE-${sha256Hex(`${spj.documentHash}|${body.role}`).slice(0, 8)}`;

      const signature: DigitalSignature = {
        role: body.role,
        namaPenandatangan: body.namaPenandatangan,
        nip: body.nip || '-',
        jabatan: body.jabatan,
        signatureDataUrl: body.signatureDataUrl,
        signedAt: nowIso,
        certificateHash: certHash,
        verificationCode,
      };

      if (body.role === 'bendahara') spj.signatures.bendahara = signature;
      else if (body.role === 'kepala_sekolah') spj.signatures.kepalaSekolah = signature;
      else if (body.role === 'verifikator') spj.signatures.verifikator = signature;
      else if (body.role === 'penyedia') spj.signatures.penyedia = signature;
    }

    let nextStatus: SpjStatus = spj.status;
    let notifTitle = 'Dokumen Ditandatangani Secara Digital';
    let notifMsg = `${body.namaPenandatangan} (${body.jabatan}) membubuhkan tanda tangan digital pada ${spj.nomorKuitansi}.`;

    if (body.action === 'submit') {
      nextStatus = 'menunggu_verifikasi';
      spj.catatanRevisi = undefined;
      notifTitle = 'Pengajuan Verifikasi SPJ Masuk';
      notifMsg = `Bendahara mengajukan ${spj.nomorKuitansi} (${spj.penerima}) untuk verifikasi & TTE Kepala Sekolah.`;
    } else if (body.action === 'approve') {
      nextStatus = 'terverifikasi';
      spj.catatanRevisi = undefined;
      notifTitle = 'SPJ Disetujui & Terverifikasi TTE';
      notifMsg = `${spj.nomorKuitansi} telah disetujui dan ditandatangani digital oleh ${body.namaPenandatangan}. PDF siap cetak tersedia.`;
    } else if (body.action === 'reject') {
      nextStatus = 'perlu_revisi';
      spj.catatanRevisi = body.catatanRevisi || 'Mohon periksa kembali kelengkapan rincian belanja dan pajak.';
      notifTitle = 'SPJ Dikembalikan — Perlu Revisi';
      notifMsg = `${body.namaPenandatangan} meminta revisi pada ${spj.nomorKuitansi}: "${spj.catatanRevisi}"`;
    }

    spj.status = nextStatus;
    spj.updatedAt = nowIso;
    state.spjPackages[idx] = spj;
    saveState(state);

    broadcastEvent('spj:updated', spj);
    const notification = pushNotification({
      spjId: spj.id,
      nomorKuitansi: spj.nomorKuitansi,
      judul: notifTitle,
      pesan: notifMsg,
      status: nextStatus,
      actorName: body.namaPenandatangan || 'Verifikator',
      actorRole: body.role === 'penyedia' ? 'bendahara' : body.role,
    });

    res.json({ spjPackage: spj, notification });
  });

  app.post('/api/spj/:id/save-pdf', (req, res) => {
    const { id } = req.params;
    const { pdfBase64, fileName } = req.body as { pdfBase64?: string; fileName?: string };
    const idx = state.spjPackages.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Paket SPJ tidak ditemukan.' });
      return;
    }
    if (!pdfBase64) {
      res.status(400).json({ error: 'Data PDF tidak ditemukan.' });
      return;
    }

    ensureStorageDirs();
    const safeId = path.basename(id);
    if (safeId !== id || !/^[a-zA-Z0-9._-]+$/.test(safeId)) {
      res.status(400).json({ error: 'ID arsip PDF tidak valid.' });
      return;
    }
    const cleanBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    const safeFile = `${safeId}.pdf`;
    fs.writeFileSync(path.join(PDF_DIR, safeFile), buffer);

    const nowIso = new Date().toISOString();
    state.spjPackages[idx].pdfSavedAt = nowIso;
    state.spjPackages[idx].updatedAt = nowIso;
    saveState(state);

    broadcastEvent('spj:updated', state.spjPackages[idx]);
    res.json({
      saved: true,
      fileName: fileName || `${state.spjPackages[idx].nomorKuitansi.replace(/[/\\]/g, '-')}.pdf`,
      pdfSavedAt: nowIso,
      downloadUrl: `/api/spj/${safeId}/pdf`,
    });
  });

  app.get('/api/spj/:id/pdf', (req, res) => {
    const { id } = req.params;
    const safeId = path.basename(id);
    if (safeId !== id || !/^[a-zA-Z0-9._-]+$/.test(safeId)) {
      res.status(400).json({ error: 'ID arsip PDF tidak valid.' });
      return;
    }
    const pdfPath = path.join(PDF_DIR, `${safeId}.pdf`);
    if (!fs.existsSync(pdfPath)) {
      res.status(404).json({ error: 'Arsip PDF belum tersimpan di server.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="SPJ-${safeId}.pdf"`);
    fs.createReadStream(pdfPath).pipe(res);
  });

  app.post('/api/import/commit', (req, res) => {
    const {
      transactions = [],
      rapbsItems = [],
      schoolPatch,
      autoGenerateSpj = true,
      replaceExisting = false,
    } = req.body as {
      transactions?: BkuTransaction[];
      rapbsItems?: RapbsItem[];
      schoolPatch?: Partial<SchoolProfile>;
      autoGenerateSpj?: boolean;
      replaceExisting?: boolean;
    };

    if (schoolPatch && Object.keys(schoolPatch).length > 0) {
      const switchingSchool =
        Boolean(schoolPatch.npsn) && schoolPatch.npsn !== state.school.npsn;
      state.school = {
        ...state.school,
        ...(switchingSchool
          ? {
              kodePos: '',
              telepon: '',
              email: '',
              namaPengurusBarang:
                schoolPatch.namaBendahara || 'Pengurus Barang Sekolah',
              nipPengurusBarang: schoolPatch.nipBendahara || '-',
            }
          : {}),
        ...schoolPatch,
      };
    }

    if (replaceExisting) {
      if (transactions.length > 0) {
        state.transactions = [];
        state.spjPackages = [];
      }
      if (rapbsItems.length > 0) {
        state.rapbs = [];
      }
    }

    const addedRapbs: RapbsItem[] = rapbsItems.map((r, i) => ({
      ...r,
      id: r.id || `rapbs-imp-${Date.now()}-${i}`,
    }));
    const combinedRapbs = [...addedRapbs, ...state.rapbs];

    const existingNoBukti = new Set(state.transactions.map((t) => t.noBukti));
    const rawAddedTxs: BkuTransaction[] = [];

    for (const rawTx of transactions) {
      let noBukti = rawTx.noBukti;
      if (existingNoBukti.has(noBukti)) {
        const monthPart = rawTx.tanggal?.slice(5, 7);
        const withMonth = monthPart ? `${rawTx.noBukti}-B${monthPart}` : `${rawTx.noBukti}-2`;
        if (!existingNoBukti.has(withMonth)) {
          noBukti = withMonth;
        } else {
          let seq = 2;
          while (existingNoBukti.has(`${rawTx.noBukti}-${seq}`)) seq++;
          noBukti = `${rawTx.noBukti}-${seq}`;
        }
      }
      existingNoBukti.add(noBukti);

      rawAddedTxs.push({
        ...rawTx,
        id: rawTx.id || `tx-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        noBukti,
      });
    }

    const enrichedAddedTxs = enrichBkuTransactionsWithRapbs(rawAddedTxs, combinedRapbs);
    const enrichedExistingTxs = enrichBkuTransactionsWithRapbs(state.transactions, combinedRapbs);
    const addedTxs: BkuTransaction[] = [];
    const addedSpjs: SpjDocumentPackage[] = [];

    for (const tx of enrichedAddedTxs) {
      const nextTx = { ...tx };
      if (autoGenerateSpj) {
        const spj = createSpjPackageFromTransaction(
          nextTx,
          state.school,
          state.spjPackages.length + addedSpjs.length + 1
        );
        nextTx.spjId = spj.id;
        addedSpjs.push(spj);
      }
      addedTxs.push(nextTx);
    }

    state.transactions = sortBkuTransactions([...addedTxs, ...enrichedExistingTxs]);
    state.rapbs = combinedRapbs;
    state.spjPackages = syncSpjPackagesWithEnrichedTransactions(
      sortSpjPackagesByBku([...addedSpjs, ...state.spjPackages], state.transactions),
      state.transactions
    );
    saveState(state);

    broadcastEvent('state:sync', {
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
    });
    if (schoolPatch && Object.keys(schoolPatch).length > 0) {
      broadcastEvent('school:updated', state.school);
    }

    pushNotification({
      spjId: addedSpjs[0]?.id || state.spjPackages[0]?.id || 'spj-001',
      nomorKuitansi: addedTxs.length > 0 ? `${addedTxs.length} Transaksi BKU` : `${addedRapbs.length} Pos RAPBS`,
      judul: 'Impor RAPBS & BKU Berhasil',
      pesan: `Berhasil mengimpor ${addedTxs.length} transaksi BKU, ${addedRapbs.length} item RAPBS, dan membuat ${addedSpjs.length} paket SPJ otomatis.`,
      status: 'draft',
      actorName: state.school.namaBendahara,
      actorRole: 'bendahara',
    });

    res.status(201).json({
      addedTransactions: addedTxs.length,
      addedRapbs: addedRapbs.length,
      addedSpj: addedSpjs.length,
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
    });
  });

  app.post('/api/notifications/read-all', (_req, res) => {
    state.notifications = state.notifications.map((n) => ({ ...n, read: true }));
    saveState(state);
    broadcastEvent('notifications:sync', state.notifications);
    res.json({ notifications: state.notifications });
  });

  app.post('/api/notifications/:id/read', (req, res) => {
    const { id } = req.params;
    state.notifications = state.notifications.map((n) =>
      n.id === id ? { ...n, read: true } : n
    );
    saveState(state);
    broadcastEvent('notifications:sync', state.notifications);
    res.json({ notifications: state.notifications });
  });

  app.post('/api/vendors', (req, res) => {
    const body = req.body as Partial<VendorPartner>;
    if (!body?.namaUsaha?.trim() && !body?.namaPenerima?.trim()) {
      res.status(400).json({ error: 'Nama PT/CV/Toko atau Nama Penerima wajib diisi.' });
      return;
    }
    const vendor: VendorPartner = {
      id: `vendor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      namaUsaha: (body.namaUsaha || body.namaPenerima || '').trim(),
      namaPenerima: (body.namaPenerima || body.namaUsaha || '').trim(),
      alamat: (body.alamat || '').trim(),
      npwp: (body.npwp || '').trim() || '-',
    };
    state.vendors = [...(state.vendors || []), vendor];
    saveState(state);
    broadcastEvent('vendors:sync', state.vendors);
    res.status(201).json({ vendor, vendors: state.vendors });
  });

  app.put('/api/vendors/:id', (req, res) => {
    const { id } = req.params;
    const current = state.vendors || [];
    const idx = current.findIndex((v) => v.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Data penyedia/rekanan tidak ditemukan.' });
      return;
    }
    const body = req.body as Partial<VendorPartner>;
    const existing = current[idx];
    const updated: VendorPartner = {
      ...existing,
      namaUsaha: body.namaUsaha !== undefined ? body.namaUsaha.trim() : existing.namaUsaha,
      namaPenerima:
        body.namaPenerima !== undefined ? body.namaPenerima.trim() : existing.namaPenerima,
      alamat: body.alamat !== undefined ? body.alamat.trim() : existing.alamat,
      npwp: body.npwp !== undefined ? body.npwp.trim() || '-' : existing.npwp,
    };
    state.vendors = current.map((v, i) => (i === idx ? updated : v));
    saveState(state);
    broadcastEvent('vendors:sync', state.vendors);
    res.json({ vendor: updated, vendors: state.vendors });
  });

  app.delete('/api/vendors/:id', (req, res) => {
    const { id } = req.params;
    const current = state.vendors || [];
    if (!current.some((v) => v.id === id)) {
      res.status(404).json({ error: 'Data penyedia/rekanan tidak ditemukan.' });
      return;
    }
    state.vendors = current.filter((v) => v.id !== id);
    saveState(state);
    broadcastEvent('vendors:sync', state.vendors);
    res.json({ deletedId: id, vendors: state.vendors });
  });

  app.post('/api/vendors/sync-from-bku', (_req, res) => {
    const current = state.vendors || [];
    const existingNames = new Set(
      current
        .flatMap((v) => [
          v.namaUsaha.trim().toLowerCase(),
          v.namaPenerima.trim().toLowerCase(),
        ])
        .filter(Boolean)
    );
    const added: VendorPartner[] = [];
    for (const tx of state.transactions) {
      const nama = (tx.penerima || '').trim();
      if (!nama) continue;
      const key = nama.toLowerCase();
      if (existingNames.has(key)) continue;
      existingNames.add(key);
      added.push({
        id: `vendor-bku-${Date.now()}-${added.length + 1}`,
        namaUsaha: nama,
        namaPenerima: nama,
        alamat: (tx.alamatPenerima || '').trim() || '-',
        npwp: (tx.npwpPenerima || '').trim() || '-',
      });
    }
    state.vendors = [...current, ...added];
    saveState(state);
    broadcastEvent('vendors:sync', state.vendors);
    res.json({ addedCount: added.length, vendors: state.vendors });
  });

  app.post('/api/reset-demo', (_req, res) => {
    state = createInitialAppState();
    saveState(state);
    broadcastEvent('state:init', {
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
      vendors: state.vendors || [],
      notifications: state.notifications,
    });
    res.json({ ok: true });
  });

  app.post('/api/state/restore', (req, res) => {
    const incoming = req.body as Partial<BosAppState>;
    if (
      !incoming ||
      !incoming.school ||
      !Array.isArray(incoming.transactions) ||
      !Array.isArray(incoming.rapbs) ||
      !Array.isArray(incoming.spjPackages)
    ) {
      res.status(400).json({ error: 'Format cadangan database tidak valid.' });
      return;
    }

    const restoredTxs = enrichBkuTransactionsWithRapbs(
      sortBkuTransactions(incoming.transactions),
      incoming.rapbs
    );
    const restoredSpjs = syncSpjPackagesWithEnrichedTransactions(
      sortSpjPackagesByBku(incoming.spjPackages, restoredTxs),
      restoredTxs
    );

    state = {
      school: incoming.school,
      rapbs: incoming.rapbs,
      transactions: restoredTxs,
      spjPackages: restoredSpjs,
      vendors: Array.isArray(incoming.vendors) ? incoming.vendors : [],
      notifications: Array.isArray(incoming.notifications) ? incoming.notifications : [],
      activeRole: incoming.activeRole || 'bendahara',
    };
    saveState(state);
    broadcastEvent('state:init', {
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
      vendors: state.vendors || [],
      notifications: state.notifications,
    });
    res.json({ ok: true });
  });

  // --- PDF EXTRACTION ENDPOINTS ---

  async function readPdfTokensAndText(fileBase64: string) {
    const cleanBase64 = fileBase64.replace(/^data:application\/pdf;base64,/, '');
    const bytes = new Uint8Array(Buffer.from(cleanBase64, 'base64'));
    const pdf = await getDocumentProxy(bytes);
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
    return { pagesTokens, flatText: text || '' };
  }

  app.post('/api/pdf/extract-local', async (req, res) => {
    try {
      const { fileBase64, docType, groupByNoBukti } = req.body as {
        fileName?: string;
        fileBase64?: string;
        docType?: 'bku' | 'rapbs';
        groupByNoBukti?: boolean;
      };
      if (!fileBase64) {
        res.status(400).json({ error: 'File PDF tidak valid atau kosong.' });
        return;
      }

      const { pagesTokens, flatText } = await readPdfTokensAndText(fileBase64);
      const parsed = extractArkasOrFallback(pagesTokens, flatText, docType, {
        groupByNoBukti: groupByNoBukti !== false,
      });

      res.json({
        method: 'local_parser',
        rawTextPreview: flatText.slice(0, 1200),
        ...parsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membaca file PDF.';
      res.status(500).json({ error: `Gagal mengekstrak teks PDF: ${message}` });
    }
  });

  app.post('/api/pdf/extract-bundle', async (req, res) => {
    try {
      const { files, rapbsFileBase64, bkuFileBase64, groupByNoBukti } = req.body as {
        files?: Array<{ name?: string; base64?: string; hint?: 'rapbs' | 'bku' | 'auto' }>;
        rapbsFileBase64?: string;
        bkuFileBase64?: string;
        groupByNoBukti?: boolean;
      };

      const queuedInputs: Array<{ name: string; base64: string; hint?: 'rapbs' | 'bku' | 'auto' }> = [];
      if (Array.isArray(files)) {
        files.forEach((f, idx) => {
          if (f?.base64) {
            queuedInputs.push({
              name: f.name || `Dokumen-${idx + 1}.pdf`,
              base64: f.base64,
              hint: f.hint || 'auto',
            });
          }
        });
      }
      if (queuedInputs.length === 0) {
        if (rapbsFileBase64) {
          queuedInputs.push({ name: 'RAPBS.pdf', base64: rapbsFileBase64, hint: 'rapbs' });
        }
        if (bkuFileBase64) {
          queuedInputs.push({ name: 'BKU.pdf', base64: bkuFileBase64, hint: 'bku' });
        }
      }

      if (queuedInputs.length === 0) {
        res.status(400).json({ error: 'Unggah minimal satu file PDF (RAPBS dan/atau BKU Bulanan).' });
        return;
      }

      const entries: MultiPdfInputEntry[] = [];
      for (const item of queuedInputs) {
        const pdfData = await readPdfTokensAndText(item.base64);
        entries.push({
          name: item.name,
          pagesTokens: pdfData.pagesTokens,
          flatText: pdfData.flatText,
          hint: item.hint,
        });
      }

      const result = extractMultipleArkasPdfs(entries, {
        groupByNoBukti: groupByNoBukti !== false,
      });

      res.json({
        method: 'local_arkas_bundle',
        ...result,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membaca bundle PDF.';
      res.status(500).json({ error: `Gagal mengekstrak PDF RAPBS & BKU: ${message}` });
    }
  });

  app.post('/api/pdf/extract-ai', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'GEMINI_API_KEY belum dikonfigurasi pada Settings > Secrets. Gunakan Ekstrak PDF Lokal untuk PDF teks/ARKAS standar atau tambahkan kunci Gemini API untuk PDF hasil scan.',
      });
      return;
    }

    try {
      const { files, fileBase64, rapbsFileBase64, bkuFileBase64, docType } = req.body as {
        files?: Array<{ name?: string; base64?: string; hint?: string }>;
        fileName?: string;
        fileBase64?: string;
        rapbsFileBase64?: string;
        bkuFileBase64?: string;
        docType?: 'bku' | 'rapbs';
      };

      const pdfParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
      const rawInputs: string[] = [];
      if (Array.isArray(files)) {
        for (const f of files) {
          if (f?.base64) rawInputs.push(f.base64);
        }
      }
      if (rawInputs.length === 0) {
        for (const raw of [fileBase64, rapbsFileBase64, bkuFileBase64]) {
          if (raw) rawInputs.push(raw);
        }
      }

      for (const raw of rawInputs) {
        pdfParts.push({
          inlineData: {
            mimeType: 'application/pdf',
            data: raw.replace(/^data:application\/pdf;base64,/, ''),
          },
        });
      }

      if (pdfParts.length === 0) {
        res.status(400).json({ error: 'File PDF wajib diunggah.' });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = `Anda adalah auditor keuangan sekolah Indonesia ahli ARKAS/BOS.
Ekstrak seluruh data pengeluaran dari ${pdfParts.length > 1 ? `${pdfParts.length} dokumen PDF (RAPBS Bulanan dan/atau Buku Kas Umum Bulanan)` : docType === 'rapbs' ? 'dokumen PDF RAPBS/RKAS' : 'dokumen PDF Buku Kas Umum (BKU) atau RAPBS'} ini.
Kembalikan JSON terstruktur:
- documentType: "bundle" jika mencakup RAPBS dan BKU, "bku" jika hanya transaksi BKU, atau "rapbs" jika hanya pagu RAPBS.
- schoolPatch: identitas sekolah & penandatangan jika terlihat di dokumen (namaSekolah, npsn, alamat, kabupaten, provinsi, namaKepalaSekolah, nipKepalaSekolah, namaBendahara, nipBendahara, paguTotalBos).
- transactions: daftar transaksi pengeluaran riil dari BKU (abaikan Tarik Tunai, Setor Pajak, Pergeseran Uang, dan Saldo; gabungkan item dengan No. Bukti sama seperti BPU01 bila relevan). Sertakan tanggal format YYYY-MM-DD, noBukti, kodeKegiatan, kodeRekening, uraian, penerima/toko, jumlahBruto angka integer Rupiah, jenisBelanja: "barang" | "jasa" | "modal".
- rapbsItems: daftar pos anggaran belanja RAPBS (kodeKegiatan, namaKegiatan, kodeRekening, uraian, volume, satuan, hargaSatuan, jumlahPagu, sumberDana, tahap).
Pastikan semua nominal angka bersih tanpa titik/Rp.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [...pdfParts, { text: prompt }],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              documentType: { type: Type.STRING },
              schoolPatch: {
                type: Type.OBJECT,
                properties: {
                  namaSekolah: { type: Type.STRING },
                  npsn: { type: Type.STRING },
                  alamat: { type: Type.STRING },
                  kabupaten: { type: Type.STRING },
                  provinsi: { type: Type.STRING },
                  namaKepalaSekolah: { type: Type.STRING },
                  nipKepalaSekolah: { type: Type.STRING },
                  namaBendahara: { type: Type.STRING },
                  nipBendahara: { type: Type.STRING },
                  paguTotalBos: { type: Type.NUMBER },
                },
              },
              transactions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tanggal: { type: Type.STRING },
                    noBukti: { type: Type.STRING },
                    kodeKegiatan: { type: Type.STRING },
                    kodeRekening: { type: Type.STRING },
                    uraian: { type: Type.STRING },
                    penerima: { type: Type.STRING },
                    jumlahBruto: { type: Type.NUMBER },
                    jenisBelanja: { type: Type.STRING },
                  },
                },
              },
              rapbsItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    kodeKegiatan: { type: Type.STRING },
                    namaKegiatan: { type: Type.STRING },
                    kodeRekening: { type: Type.STRING },
                    uraian: { type: Type.STRING },
                    volume: { type: Type.NUMBER },
                    satuan: { type: Type.STRING },
                    hargaSatuan: { type: Type.NUMBER },
                    jumlahPagu: { type: Type.NUMBER },
                    sumberDana: { type: Type.STRING },
                    tahap: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsedJson = JSON.parse((response.text ?? '{}').trim()) as {
        documentType?: 'bku' | 'rapbs' | 'bundle';
        schoolPatch?: Partial<SchoolProfile>;
        transactions?: Array<{
          tanggal?: string;
          noBukti?: string;
          kodeKegiatan?: string;
          kodeRekening?: string;
          uraian?: string;
          penerima?: string;
          jumlahBruto?: number;
          jenisBelanja?: 'barang' | 'jasa' | 'modal';
        }>;
        rapbsItems?: Array<Partial<RapbsItem>>;
      };

      const transactions: BkuTransaction[] = (parsedJson.transactions || [])
        .filter((t) => t.uraian && Number(t.jumlahBruto) > 0)
        .map((t, idx) => {
          const bruto = Math.round(Number(t.jumlahBruto || 0));
          const jenis =
            t.jenisBelanja === 'jasa' || t.jenisBelanja === 'modal' ? t.jenisBelanja : 'barang';
          const uraianText = t.uraian || 'Belanja Operasional BOS';
          const fakturFormat = resolveFakturFormat({
            fakturFormat: undefined,
            uraian: uraianText,
          });
          const items = [
            {
              namaBarang: uraianText,
              spesifikasi: 'Diekstrak otomatis dari PDF melalui Gemini AI',
              volume: 1,
              satuan: 'Paket',
              hargaSatuan: bruto,
              jumlah: bruto,
            },
          ];
          const tax = computeTransactionTaxes(bruto, jenis, true, fakturFormat, items);
          return {
            id: `ai-bku-${Date.now()}-${idx + 1}`,
            tanggal: t.tanggal || new Date().toISOString().slice(0, 10),
            noBukti: t.noBukti || `BKU-AI-${String(idx + 1).padStart(3, '0')}`,
            kodeKegiatan: t.kodeKegiatan || '03.03.01',
            kodeRekening: t.kodeRekening || '5.1.02.01.0001',
            uraian: uraianText,
            penerima: t.penerima || 'Mitra Penyedia Sekolah',
            alamatPenerima: 'Alamat Mitra Terdaftar',
            npwpPenerima: '-',
            jumlahBruto: bruto,
            ppn: tax.ppn,
            pph21: tax.pph21,
            pph22: tax.pph22,
            pph23: tax.pph23,
            ppd: tax.ppd,
            jumlahNetto: tax.netto,
            jenisBelanja: jenis,
            fakturFormat,
            items,
            source: 'bku_pdf',
          };
        });

      const rapbsItems: RapbsItem[] = (parsedJson.rapbsItems || [])
        .filter((r) => r.uraian && Number(r.jumlahPagu) > 0)
        .map((r, idx) => ({
          id: `ai-rapbs-${Date.now()}-${idx + 1}`,
          kodeKegiatan: r.kodeKegiatan || '03.03.01',
          namaKegiatan: r.namaKegiatan || r.uraian || 'Kegiatan Operasional Sekolah',
          kodeRekening: r.kodeRekening || '5.1.02.01.0001',
          uraian: r.uraian || 'Belanja Operasional',
          volume: Number(r.volume || 1),
          satuan: r.satuan || 'Paket',
          hargaSatuan: Math.round(Number(r.hargaSatuan || r.jumlahPagu || 0)),
          jumlahPagu: Math.round(Number(r.jumlahPagu || 0)),
          sumberDana: r.sumberDana || 'BOS Reguler',
          tahap: r.tahap || 'Tahap 1',
        }));

      const cleanSchoolPatch: Partial<SchoolProfile> = {};
      if (parsedJson.schoolPatch) {
        for (const [k, v] of Object.entries(parsedJson.schoolPatch)) {
          if (v !== undefined && v !== null && String(v).trim() !== '') {
            (cleanSchoolPatch as Record<string, unknown>)[k] = v;
          }
        }
      }

      res.json({
        method: 'gemini_ai',
        documentType: parsedJson.documentType || (rapbsFileBase64 && bkuFileBase64 ? 'bundle' : docType || 'bku'),
        schoolPatch: cleanSchoolPatch,
        transactions: enrichBkuTransactionsWithRapbs(
          sortBkuTransactions(transactions),
          rapbsItems
        ),
        rapbsItems,
        warnings: [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memproses PDF dengan AI.';
      res.status(502).json({ error: `Gagal mengekstrak PDF via Gemini AI: ${message}` });
    }
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use(
    (
      err: Error & { status?: number; type?: string },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api/')) {
        if (err.type === 'entity.too.large') {
          res.status(413).json({
            error: 'Ukuran permintaan terlalu besar. Kurangi jumlah file per unggahan.',
          });
          return;
        }
        res.status(err.status || 500).json({
          error: err.message || 'Terjadi kesalahan internal pada server API.',
        });
        return;
      }
      next(err);
    }
  );

  // --- VITE / STATIC SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SI-BOS server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SI-BOS server:', err);
  process.exit(1);
});
