// server.ts
import "dotenv/config";
import crypto2 from "node:crypto";
import fs2 from "node:fs";
import http from "node:http";
import os from "node:os";
import path2 from "node:path";
import express from "express";
import { WebSocket, WebSocketServer } from "ws";
import { GoogleGenAI, Type } from "@google/genai";
import { extractText, getDocumentProxy } from "unpdf";

// server/authService.ts
import crypto from "node:crypto";
import { promisify } from "node:util";
var scryptAsync = promisify(crypto.scrypt);
async function hashServerPassword(password) {
  const salt = crypto.randomBytes(16).toString("base64url");
  const derived = await scryptAsync(password, salt, 32);
  return {
    salt,
    hash: derived.toString("base64url"),
    algo: "scrypt-v1"
  };
}
async function verifyServerPassword(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = await scryptAsync(password, salt, 32);
    const expected = Buffer.from(expectedHash, "base64url");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}
function generateSessionToken() {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, tokenHash: hashSessionToken(token) };
}
function extractBearerToken(headerValue) {
  if (typeof headerValue !== "string") return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(headerValue.trim());
  return match ? match[1] : null;
}

// server/sqliteStore.ts
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, backup } from "node:sqlite";

// src/utils/bosLogic.ts
var SATUAN_WORDS = [
  "",
  "Satu",
  "Dua",
  "Tiga",
  "Empat",
  "Lima",
  "Enam",
  "Tujuh",
  "Delapan",
  "Sembilan",
  "Sepuluh",
  "Sebelas"
];
function terbilangRaw(n) {
  const num = Math.floor(Math.abs(n));
  if (num === 0) return "";
  if (num < 12) return SATUAN_WORDS[num];
  if (num < 20) return `${terbilangRaw(num - 10)} Belas`;
  if (num < 100) {
    const puluh = Math.floor(num / 10);
    const sisa2 = num % 10;
    return `${terbilangRaw(puluh)} Puluh${sisa2 ? " " + terbilangRaw(sisa2) : ""}`;
  }
  if (num < 200) {
    const sisa2 = num - 100;
    return `Seratus${sisa2 ? " " + terbilangRaw(sisa2) : ""}`;
  }
  if (num < 1e3) {
    const ratus = Math.floor(num / 100);
    const sisa2 = num % 100;
    return `${terbilangRaw(ratus)} Ratus${sisa2 ? " " + terbilangRaw(sisa2) : ""}`;
  }
  if (num < 2e3) {
    const sisa2 = num - 1e3;
    return `Seribu${sisa2 ? " " + terbilangRaw(sisa2) : ""}`;
  }
  if (num < 1e6) {
    const ribu = Math.floor(num / 1e3);
    const sisa2 = num % 1e3;
    return `${terbilangRaw(ribu)} Ribu${sisa2 ? " " + terbilangRaw(sisa2) : ""}`;
  }
  if (num < 1e9) {
    const juta = Math.floor(num / 1e6);
    const sisa2 = num % 1e6;
    return `${terbilangRaw(juta)} Juta${sisa2 ? " " + terbilangRaw(sisa2) : ""}`;
  }
  if (num < 1e12) {
    const milyar = Math.floor(num / 1e9);
    const sisa2 = num % 1e9;
    return `${terbilangRaw(milyar)} Miliar${sisa2 ? " " + terbilangRaw(sisa2) : ""}`;
  }
  const triliun = Math.floor(num / 1e12);
  const sisa = num % 1e12;
  return `${terbilangRaw(triliun)} Triliun${sisa ? " " + terbilangRaw(sisa) : ""}`;
}
function terbilang(angka) {
  const rounded = Math.round(angka);
  if (!Number.isFinite(rounded) || rounded === 0) {
    return "Nol Rupiah";
  }
  const prefix = rounded < 0 ? "Minus " : "";
  return `${prefix}${terbilangRaw(rounded).trim()} Rupiah`;
}
var ROMAN_MONTHS = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII"
];
function parseIsoDateParts(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) {
    const now = /* @__PURE__ */ new Date();
    return {
      year: now.getUTCFullYear(),
      month: now.getUTCMonth() + 1,
      day: now.getUTCDate()
    };
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3])
  };
}
function shiftIsoDate(isoDate, deltaDays) {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function calculateBosTaxes(bruto, jenisBelanja, hasNpwp, isPkp = true) {
  const safeBruto = Math.max(0, Math.round(bruto));
  let ppn = 0;
  let pph21 = 0;
  let pph22 = 0;
  let pph23 = 0;
  if (jenisBelanja === "barang" || jenisBelanja === "modal") {
    if (safeBruto > 2e6 && isPkp) {
      const dpp = Math.round(safeBruto * 100 / 111);
      ppn = Math.round(dpp * 0.11);
      pph22 = Math.round(dpp * (hasNpwp ? 0.015 : 0.03));
    }
  } else if (jenisBelanja === "jasa") {
    pph23 = Math.round(safeBruto * (hasNpwp ? 0.02 : 0.04));
  }
  const netto = Math.max(0, safeBruto - ppn - pph21 - pph22 - pph23);
  return { ppn, pph21, pph22, pph23, netto };
}
function generateDocumentNumbers(noBukti, tanggal, seq) {
  const { year, month } = parseIsoDateParts(tanggal);
  const roman = ROMAN_MONTHS[Math.max(0, Math.min(11, month - 1))];
  const paddedSeq = String(Math.max(1, seq)).padStart(3, "0");
  const cleanBukti = noBukti.trim();
  return {
    nomorNotaPesanan: `NP/${paddedSeq}/BOS/${roman}/${year}`,
    nomorFaktur: `FKT/${paddedSeq}/BOS/${roman}/${year}`,
    nomorBast: `BAST/${paddedSeq}/BOS/${roman}/${year}`,
    nomorKuitansi: cleanBukti ? `${cleanBukti}/BOS/${roman}/${year}` : `KWT/${paddedSeq}/BOS/${roman}/${year}`
  };
}
function resolveFakturFormat(record) {
  if (record.fakturFormat === "honorarium" || record.fakturFormat === "sppd" || record.fakturFormat === "jasa_upah" || record.fakturFormat === "faktur_belanja") {
    return record.fakturFormat;
  }
  const text = "uraianKegiatan" in record ? record.uraianKegiatan : record.uraian;
  if (/\b(sppd|perjalanan\s+dinas|uang\s+saku|transport\s+lokal)\b/i.test(text || "")) {
    return "sppd";
  }
  if (/\b(honorarium|honor|insentif|narasumber|upah\s+mengajar)\b/i.test(text || "")) {
    return "honorarium";
  }
  if (/\b(upah\s+(kerja|tukang|pekerja|harian|buruh|tenaga|pengecatan|perbaikan|kebersihan)|daftar\s+(penerimaan\s+)?(jasa|upah)|tenaga\s+harian|tukang|borongan|ongkos\s+(kerja|tukang)|jasa\s+(perbaikan|servis|service|kebersihan|pemeliharaan|pengecatan|tukang|listrik|air|bangunan|rehab|angkut))\b/i.test(
    text || ""
  )) {
    return "jasa_upah";
  }
  return "faktur_belanja";
}
function computeTransactionTaxes(bruto, jenisBelanja, hasNpwp, fakturFormat, items, manualTaxes) {
  const safeBruto = Math.max(0, Math.round(bruto));
  if (manualTaxes?.pajakManual) {
    const ppn = Math.max(0, Math.round(Number(manualTaxes.ppn) || 0));
    const pph21 = Math.max(0, Math.round(Number(manualTaxes.pph21) || 0));
    const pph22 = Math.max(0, Math.round(Number(manualTaxes.pph22) || 0));
    const pph23 = Math.max(0, Math.round(Number(manualTaxes.pph23) || 0));
    const ppd = Math.max(0, Math.round(Number(manualTaxes.ppd) || 0));
    const totalPajak2 = ppn + pph21 + pph22 + pph23 + ppd;
    return {
      ppn,
      pph21,
      pph22,
      pph23,
      ppd,
      totalPajak: totalPajak2,
      netto: Math.max(0, safeBruto - totalPajak2)
    };
  }
  if (fakturFormat === "sppd") {
    return { ppn: 0, pph21: 0, pph22: 0, pph23: 0, ppd: 0, totalPajak: 0, netto: safeBruto };
  }
  if (fakturFormat === "honorarium" || fakturFormat === "jasa_upah") {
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
      netto: Math.max(0, safeBruto - pph21)
    };
  }
  const auto = calculateBosTaxes(safeBruto, jenisBelanja, hasNpwp, true);
  const totalPajak = auto.ppn + auto.pph21 + auto.pph22 + auto.pph23;
  return {
    ...auto,
    ppd: 0,
    totalPajak
  };
}
function computeDocumentFingerprint(input) {
  const serialized = [
    input.id,
    input.nomorNotaPesanan,
    input.nomorBast,
    input.nomorKuitansi,
    String(input.jumlahBruto),
    input.penerima,
    input.tanggalKuitansi
  ].join("|");
  let h1 = 2166136261;
  let h2 = 3735928559;
  for (let i = 0; i < serialized.length; i++) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 = Math.imul(h2 ^ ch, 2246822507);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0").toUpperCase();
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0").toUpperCase();
  return `TTE-${part1}-${part2}`;
}
function createSpjPackageFromTransaction(tx, school, seq) {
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
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const id = tx.spjId || `spj-${tx.id}`;
  const items = tx.items && tx.items.length > 0 ? tx.items : [
    {
      namaBarang: tx.uraian,
      spesifikasi: "Sesuai standar kebutuhan operasional sekolah",
      volume: 1,
      satuan: "Paket",
      hargaSatuan: tx.jumlahBruto,
      jumlah: tx.jumlahBruto
    }
  ];
  const documentHash = computeDocumentFingerprint({
    id,
    nomorNotaPesanan,
    nomorBast,
    nomorKuitansi,
    jumlahBruto: tx.jumlahBruto,
    penerima: tx.penerima,
    tanggalKuitansi: tx.tanggal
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
    ...tx.namaPenyedia !== void 0 ? { namaPenyedia: tx.namaPenyedia } : {},
    ...tx.vendorId !== void 0 ? { vendorId: tx.vendorId } : {},
    alamatPenerima: tx.alamatPenerima || "Jl. Raya Pendidikan No. 10",
    npwpPenerima: tx.npwpPenerima || "-",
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
    ...tx.pajakManual ? { pajakManual: true } : {},
    jumlahNetto: tx.jumlahNetto,
    terbilang: terbilang(tx.jumlahBruto),
    status: "draft",
    signatures: {},
    createdAt: nowIso,
    updatedAt: nowIso,
    documentHash
  };
}
function normalizeSpjLineItems(rawItems, fallbackUraian) {
  return rawItems.filter(Boolean).map((it) => {
    const volume = Number.isFinite(Number(it.volume)) && Number(it.volume) > 0 ? Number(it.volume) : 1;
    const hargaSatuan = Math.max(0, Math.round(Number(it.hargaSatuan) || 0));
    const jumlah = Math.round(volume * hargaSatuan);
    const pajakPph21 = it.pajakPph21 !== void 0 && Number.isFinite(Number(it.pajakPph21)) ? Math.max(0, Math.round(Number(it.pajakPph21))) : void 0;
    return {
      namaBarang: it.namaBarang?.trim() || fallbackUraian,
      spesifikasi: it.spesifikasi?.trim() || "-",
      volume,
      satuan: it.satuan?.trim() || "Paket",
      hargaSatuan,
      jumlah,
      ...it.jabatanPeran?.trim() ? { jabatanPeran: it.jabatanPeran.trim() } : {},
      ...it.nipGolongan?.trim() ? { nipGolongan: it.nipGolongan.trim() } : {},
      ...it.tujuanTanggal?.trim() ? { tujuanTanggal: it.tujuanTanggal.trim() } : {},
      ...pajakPph21 !== void 0 ? { pajakPph21 } : {}
    };
  });
}
function applyTransactionUpdate(existingTx, existingSpj, patch) {
  const tanggal = patch.tanggal?.trim() || existingTx.tanggal;
  const noBukti = patch.noBukti?.trim() || existingTx.noBukti;
  const kodeKegiatan = patch.kodeKegiatan?.trim() || existingTx.kodeKegiatan;
  const kodeRekening = patch.kodeRekening?.trim() || existingTx.kodeRekening;
  const uraian = patch.uraian?.trim() || existingTx.uraian;
  const penerima = patch.penerima !== void 0 ? patch.penerima.trim() : existingTx.penerima;
  const namaPenyedia = patch.namaPenyedia !== void 0 ? patch.namaPenyedia.trim() : existingTx.namaPenyedia;
  const vendorId = patch.vendorId !== void 0 ? patch.vendorId.trim() : existingTx.vendorId;
  const alamatPenerima = patch.alamatPenerima?.trim() || existingTx.alamatPenerima;
  const npwpPenerima = patch.npwpPenerima?.trim() || existingTx.npwpPenerima || "-";
  const jenisBelanja = patch.jenisBelanja || existingTx.jenisBelanja;
  const fakturFormat = patch.fakturFormat || existingTx.fakturFormat || existingSpj?.fakturFormat || resolveFakturFormat({ fakturFormat: void 0, uraian });
  const hasPatchedItems = Array.isArray(patch.items) && patch.items.length > 0;
  const normalizedPatchedItems = hasPatchedItems ? normalizeSpjLineItems(patch.items, uraian) : null;
  const patchedItemsSum = normalizedPatchedItems ? normalizedPatchedItems.reduce((sum, it) => sum + it.jumlah, 0) : 0;
  const bruto = patch.jumlahBruto !== void 0 && Number.isFinite(Number(patch.jumlahBruto)) ? Math.max(0, Math.round(Number(patch.jumlahBruto))) : normalizedPatchedItems && patchedItemsSum > 0 ? patchedItemsSum : existingTx.jumlahBruto;
  let items;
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
          satuan: first.satuan || "Paket",
          hargaSatuan: bruto,
          jumlah: bruto
        }
      ];
    }
  } else {
    items = [
      {
        namaBarang: uraian,
        spesifikasi: "Sesuai transaksi BKU terbarui",
        volume: 1,
        satuan: "Paket",
        hargaSatuan: bruto,
        jumlah: bruto
      }
    ];
  }
  const hasNpwp = Boolean(npwpPenerima && npwpPenerima !== "-");
  const hasExplicitTaxPatch = patch.ppn !== void 0 || patch.pph21 !== void 0 || patch.pph22 !== void 0 || patch.pph23 !== void 0 || patch.ppd !== void 0;
  const useManualTax = patch.pajakManual !== void 0 ? patch.pajakManual : hasExplicitTaxPatch ? true : Boolean(existingTx.pajakManual);
  const tax = computeTransactionTaxes(
    bruto,
    jenisBelanja,
    hasNpwp,
    fakturFormat,
    items,
    useManualTax ? {
      pajakManual: true,
      ppn: patch.ppn ?? existingTx.ppn,
      pph21: patch.pph21 ?? existingTx.pph21,
      pph22: patch.pph22 ?? existingTx.pph22,
      pph23: patch.pph23 ?? existingTx.pph23,
      ppd: patch.ppd ?? existingTx.ppd ?? 0
    } : void 0
  );
  const seqMatch = existingSpj ? /\/(\d+)\//.exec(existingSpj.nomorNotaPesanan) : null;
  const seq = seqMatch ? Number(seqMatch[1]) : 1;
  const nums = generateDocumentNumbers(noBukti, tanggal, seq);
  const nomorNotaPesanan = patch.nomorNotaPesanan?.trim() || existingSpj?.nomorNotaPesanan || existingTx.nomorNotaPesanan || nums.nomorNotaPesanan;
  const tanggalNotaPesanan = patch.tanggalNotaPesanan?.trim() || existingSpj?.tanggalNotaPesanan || existingTx.tanggalNotaPesanan || shiftIsoDate(tanggal, -3);
  const nomorBast = patch.nomorBast?.trim() || existingSpj?.nomorBast || existingTx.nomorBast || nums.nomorBast;
  const tanggalBast = patch.tanggalBast?.trim() || existingSpj?.tanggalBast || existingTx.tanggalBast || shiftIsoDate(tanggal, -1);
  const nomorFaktur = patch.nomorFaktur?.trim() || existingSpj?.nomorFaktur || existingTx.nomorFaktur || nums.nomorFaktur;
  const tanggalFaktur = patch.tanggalFaktur?.trim() || existingSpj?.tanggalFaktur || existingTx.tanggalFaktur || tanggalBast;
  const tanggalLunasBayar = patch.tanggalLunasBayar?.trim() || existingSpj?.tanggalLunasBayar || existingTx.tanggalLunasBayar || tanggal;
  const updatedTx = {
    ...existingTx,
    tanggal,
    noBukti,
    kodeKegiatan,
    kodeRekening,
    uraian,
    penerima,
    ...namaPenyedia !== void 0 ? { namaPenyedia } : {},
    ...vendorId !== void 0 ? { vendorId } : {},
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
    tanggalLunasBayar
  };
  if (!existingSpj) {
    return { updatedTx };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const documentHash = computeDocumentFingerprint({
    id: existingSpj.id,
    nomorNotaPesanan,
    nomorBast,
    nomorKuitansi: nums.nomorKuitansi,
    jumlahBruto: bruto,
    penerima,
    tanggalKuitansi: tanggal
  });
  const updatedSpj = {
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
    ...namaPenyedia !== void 0 ? { namaPenyedia } : {},
    ...vendorId !== void 0 ? { vendorId } : {},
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
    documentHash
  };
  return { updatedTx, updatedSpj };
}
function parseIndonesianCurrency(raw) {
  const cleaned = raw.replace(/Rp\.?/gi, "").replace(/\s+/g, "").replace(/,-$/, "");
  const withoutDecimals = cleaned.replace(/,\d{1,2}$/, "");
  const digitsOnly = withoutDecimals.replace(/\./g, "").replace(/[^\d]/g, "");
  const val = Number(digitsOnly);
  return Number.isFinite(val) ? val : 0;
}
function normalizeDateToken(token) {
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
function parseBkuAndRapbsText(rawText, docTypeHint) {
  const rawLines = rawText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  const lines = [];
  for (const rawLine of rawLines) {
    const startsNewRecord = /^(\d{2}[-/]\d{2}[-/]\d{4}|\d{4}[-/]\d{2}[-/]\d{2}|\d{2}\.\d{2}\.\d{2}|5\.\d\.\d{2})/.test(
      rawLine
    );
    const prev = lines[lines.length - 1];
    const prevLacksAmount = prev && !/(?:Rp\.?\s*)?\d{1,3}(?:\.\d{3})+(?:,\d{2})?$/.test(prev);
    const isHeader = /^(NO|TANGGAL|KODE|URAIAN|BUKU KAS|RAPBS|RKAS|SDN|SMP|SMA)/i.test(rawLine);
    if (!startsNewRecord && !isHeader && prev && prevLacksAmount) {
      lines[lines.length - 1] = `${prev} ${rawLine}`.replace(/\s+/g, " ");
    } else {
      lines.push(rawLine);
    }
  }
  const upperText = rawText.toUpperCase();
  const inferredType = docTypeHint || (upperText.includes("RAPBS") || upperText.includes("RKAS") || upperText.includes("PAGU") ? "rapbs" : "bku");
  const transactions = [];
  const rapbsItems = [];
  const warnings = [];
  let bkuSeq = 1;
  let rapbsSeq = 1;
  for (const line of lines) {
    if (/^(NO|TANGGAL|KODE|URAIAN|BUKU KAS|RAPBS|RKAS|JUMLAH|TOTAL|SALDO)/i.test(line) && !/\d{2}[-/]\d{2}[-/]\d{4}/.test(line) && !/5\.\d\.\d{2}/.test(line)) {
      continue;
    }
    const hasDelimiter = line.includes("|") || line.includes(";") || line.includes("	");
    if (hasDelimiter) {
      const cols = line.split(/[|;\t]/).map((c) => c.trim());
      if (inferredType === "bku" && cols.length >= 5) {
        const maybeDate = normalizeDateToken(cols[0]) || normalizeDateToken(cols[1]);
        const kodeRek = cols.find((c) => /^5\.\d/.test(c)) || "5.1.02.01.0001";
        const kodeKeg = cols.find((c) => /^\d{2}\.\d{2}\.\d{2}/.test(c)) || "03.03.01";
        const isCurrencyCol = (c) => c !== kodeRek && c !== kodeKeg && !/^\d{2}\.\d{2}\.\d{2}/.test(c) && !/^5\.\d\./.test(c) && /^(Rp\.?\s*)?\d{1,3}(\.\d{3})*(,\d{2})?$/i.test(c);
        const amounts = cols.map((c) => isCurrencyCol(c) ? parseIndonesianCurrency(c) : 0).filter((n) => n >= 1e3);
        const amount = amounts[amounts.length - 1] || 0;
        if (maybeDate && amount > 0) {
          const noBukti = cols.find((c) => /(BKU|KWT|BP|BNU|SP|00\d)/i.test(c) && c !== maybeDate) || `BKU-${String(bkuSeq).padStart(3, "0")}`;
          const textCols = cols.filter(
            (c) => c !== maybeDate && !normalizeDateToken(c) && c !== noBukti && c !== kodeRek && c !== kodeKeg && !isCurrencyCol(c) && c.length > 2
          );
          const uraian = textCols[0] || "Belanja Operasional Sekolah";
          const penerima = textCols[1] || "CV Mitra Pendidikan Nusantara";
          const jenisBelanja = /jasa|servis|honor|langganan/i.test(uraian) ? "jasa" : kodeRek.startsWith("5.2") ? "modal" : "barang";
          const tax = calculateBosTaxes(amount, jenisBelanja, true, true);
          transactions.push({
            id: `imp-bku-${Date.now()}-${bkuSeq}`,
            tanggal: maybeDate,
            noBukti,
            kodeKegiatan: kodeKeg,
            kodeRekening: kodeRek,
            uraian,
            penerima,
            alamatPenerima: "Alamat Mitra Terdaftar",
            npwpPenerima: "01.234.567.8-001.000",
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
                spesifikasi: "Sesuai bukti transaksi BKU",
                volume: 1,
                satuan: "Paket",
                hargaSatuan: amount,
                jumlah: amount
              }
            ],
            source: "bku_pdf"
          });
          bkuSeq++;
          continue;
        }
      }
      if (inferredType === "rapbs" && cols.length >= 4) {
        const kodeRek = cols.find((c) => /^5\.\d/.test(c)) || "5.1.02.01.0001";
        const kodeKeg = cols.find((c) => /^\d{2}\.\d{2}/.test(c)) || "03.03.01";
        const isCurrencyCol = (c) => c !== kodeRek && c !== kodeKeg && !/^\d{2}\.\d{2}\.\d{2}/.test(c) && !/^5\.\d\./.test(c) && /^(Rp\.?\s*)?\d{1,3}(\.\d{3})*(,\d{2})?$/i.test(c);
        const amounts = cols.map((c) => isCurrencyCol(c) ? parseIndonesianCurrency(c) : 0).filter((n) => n >= 1e3);
        const pagu = amounts[amounts.length - 1] || 0;
        const textCols = cols.filter(
          (c) => c !== kodeRek && c !== kodeKeg && !isCurrencyCol(c) && c.length > 2
        );
        if (pagu > 0 && textCols.length > 0) {
          rapbsItems.push({
            id: `imp-rapbs-${Date.now()}-${rapbsSeq}`,
            kodeKegiatan: kodeKeg,
            namaKegiatan: textCols[0],
            kodeRekening: kodeRek,
            uraian: textCols[1] || textCols[0],
            volume: 1,
            satuan: "Paket",
            hargaSatuan: pagu,
            jumlahPagu: pagu,
            sumberDana: "BOS Reguler",
            tahap: "Tahap 1"
          });
          rapbsSeq++;
          continue;
        }
      }
    }
    const dateMatch = /(\d{2}[-/]\d{2}[-/]\d{4}|\d{4}[-/]\d{2}[-/]\d{2})/.exec(line);
    const rekMatch = /(5\.\d\.\d{2}\.\d{2}\.\d{4}|5\.\d\.\d{2}\.\d{2})/.exec(line);
    const kegMatch = /(\d{2}\.\d{2}\.\d{2})/.exec(line);
    const sanitizedForMoney = line.replace(/(5\.\d\.\d{2}\.\d{2}\.\d{4}|5\.\d\.\d{2}\.\d{2})/g, " ").replace(/\b\d{2}\.\d{2}\.\d{2}\b/g, " ");
    const moneyMatches = [
      ...sanitizedForMoney.matchAll(/(?:^|\s)(?:Rp\.?\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{2})?)(?=\s|$|\|)/gi)
    ];
    if (inferredType === "bku" && dateMatch && moneyMatches.length > 0) {
      const tanggal = normalizeDateToken(dateMatch[1]) || "2026-03-01";
      const lastMoney = moneyMatches[moneyMatches.length - 1][1];
      const amount = parseIndonesianCurrency(lastMoney);
      if (amount >= 1e3) {
        const buktiMatch = /\b([A-Z]{2,5}[-/]\d{2,4})\b/.exec(line);
        const noBukti = buktiMatch ? buktiMatch[1] : `BKU-${String(bkuSeq).padStart(3, "0")}`;
        const kodeRekening = rekMatch ? rekMatch[1] : "5.1.02.01.0001";
        const kodeKegiatan = kegMatch ? kegMatch[1] : "03.03.01";
        let middle = line.replace(dateMatch[0], "").replace(noBukti, "").replace(kodeRekening, "").replace(kodeKegiatan, "").replace(moneyMatches[moneyMatches.length - 1][0], "").replace(/\|/g, " ").replace(/\s+/g, " ").trim();
        const parts = middle.split(/\s{2,}|\s-\s/);
        const uraian = parts[0] || middle || "Belanja Operasional BOS";
        const penerima = parts[1] || "Penyedia Barang/Jasa Sekolah";
        const jenisBelanja = /jasa|servis|honor|langganan/i.test(uraian) ? "jasa" : kodeRekening.startsWith("5.2") ? "modal" : "barang";
        const tax = calculateBosTaxes(amount, jenisBelanja, true, true);
        transactions.push({
          id: `imp-bku-${Date.now()}-${bkuSeq}`,
          tanggal,
          noBukti,
          kodeKegiatan,
          kodeRekening,
          uraian,
          penerima,
          alamatPenerima: "Alamat Mitra Terdaftar",
          npwpPenerima: "01.234.567.8-001.000",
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
              spesifikasi: "Hasil ekstraksi BKU PDF",
              volume: 1,
              satuan: "Paket",
              hargaSatuan: amount,
              jumlah: amount
            }
          ],
          source: "bku_pdf"
        });
        bkuSeq++;
      }
    } else if (inferredType === "rapbs" && rekMatch && moneyMatches.length > 0) {
      const lastMoney = moneyMatches[moneyMatches.length - 1][1];
      const pagu = parseIndonesianCurrency(lastMoney);
      if (pagu >= 1e3) {
        const kodeRekening = rekMatch[1];
        const kodeKegiatan = kegMatch ? kegMatch[1] : "03.03.01";
        const uraian = line.replace(kodeRekening, "").replace(kodeKegiatan, "").replace(moneyMatches[moneyMatches.length - 1][0], "").replace(/\|/g, " ").replace(/\s+/g, " ").trim();
        rapbsItems.push({
          id: `imp-rapbs-${Date.now()}-${rapbsSeq}`,
          kodeKegiatan,
          namaKegiatan: uraian || "Kegiatan Operasional Sekolah",
          kodeRekening,
          uraian: uraian || "Belanja Operasional BOS",
          volume: 1,
          satuan: "Paket",
          hargaSatuan: pagu,
          jumlahPagu: pagu,
          sumberDana: "BOS Reguler",
          tahap: "Tahap 1"
        });
        rapbsSeq++;
      }
    }
  }
  if (inferredType === "bku" && transactions.length === 0) {
    warnings.push(
      "Tidak ditemukan baris transaksi BKU standar pada teks PDF. Gunakan Ekstrak Cerdas AI untuk PDF hasil scan atau format tabel kompleks."
    );
  }
  if (inferredType === "rapbs" && rapbsItems.length === 0) {
    warnings.push(
      "Tidak ditemukan baris anggaran RAPBS standar pada teks PDF. Gunakan Ekstrak Cerdas AI untuk PDF hasil scan atau format tabel kompleks."
    );
  }
  return {
    documentType: inferredType,
    transactions,
    rapbsItems,
    warnings
  };
}
function tokenizeAlphaNum(value) {
  const matches = value.trim().match(/[a-zA-Z]+|\d+/g);
  if (!matches) return [];
  return matches.map((part) => /^\d+$/.test(part) ? Number(part) : part.toLowerCase());
}
function compareNoBuktiNatural(a, b) {
  const tokensA = tokenizeAlphaNum(a || "");
  const tokensB = tokenizeAlphaNum(b || "");
  const len = Math.min(tokensA.length, tokensB.length);
  for (let i = 0; i < len; i++) {
    const ta = tokensA[i];
    const tb = tokensB[i];
    if (ta === tb) continue;
    if (typeof ta === "number" && typeof tb === "number") {
      if (ta !== tb) return ta - tb;
    } else if (typeof ta === "string" && typeof tb === "string") {
      const cmp = ta.localeCompare(tb, "id-ID");
      if (cmp !== 0) return cmp;
    } else {
      return typeof ta === "number" ? -1 : 1;
    }
  }
  if (tokensA.length !== tokensB.length) {
    return tokensA.length - tokensB.length;
  }
  return (a || "").localeCompare(b || "", "id-ID");
}
function compareBkuTransactions(a, b) {
  const dateA = (a.tanggal || "").trim();
  const dateB = (b.tanggal || "").trim();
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
function sortBkuTransactions(transactions) {
  return [...transactions].sort(compareBkuTransactions);
}
function sortSpjPackagesByBku(spjPackages, transactions = []) {
  const txById = /* @__PURE__ */ new Map();
  for (const tx of transactions) {
    txById.set(tx.id, tx);
  }
  return [...spjPackages].sort((a, b) => {
    const txA = txById.get(a.transactionId);
    const txB = txById.get(b.transactionId);
    return compareBkuTransactions(
      {
        tanggal: txA?.tanggal || a.tanggalKuitansi,
        noBukti: txA?.noBukti || a.noBuktiBku
      },
      {
        tanggal: txB?.tanggal || b.tanggalKuitansi,
        noBukti: txB?.noBukti || b.noBuktiBku
      }
    );
  });
}
function isDefaultPaketPlaceholder(item) {
  const satuan = (item.satuan || "").trim().toLowerCase();
  return Number(item.volume) === 1 && satuan === "paket" && Math.round(Number(item.hargaSatuan) || 0) === Math.round(Number(item.jumlah) || 0);
}
function normalizeUraianForMatch(raw) {
  return (raw || "").toLowerCase().replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s*-\s*/g, "-").replace(/[^\p{L}\p{N}\-/.]+/gu, " ").replace(/\s+/g, " ").trim();
}
function getUraianCoreSuffix(normalized) {
  const idx = normalized.indexOf("-");
  if (idx !== -1 && idx < normalized.length - 2) {
    return normalized.slice(idx + 1).trim();
  }
  return normalized;
}
function extractItemCodes(spesifikasi, fallbackKeg, fallbackRek) {
  const spec = (spesifikasi || "").trim();
  const match = /Kode\s+([\d.]+)\s*[·|]\s*([\d.]+)/i.exec(spec);
  if (match) {
    return { kodeKegiatan: match[1].trim(), kodeRekening: match[2].trim() };
  }
  const kegOnly = /\b(\d{2}\.\d{2}\.\d{2})\b/.exec(spec);
  const rekOnly = /\b(5\.\d+(?:\.\d+)+)\b/.exec(spec);
  return {
    kodeKegiatan: kegOnly ? kegOnly[1] : (fallbackKeg || "").trim(),
    kodeRekening: rekOnly ? rekOnly[1] : (fallbackRek || "").trim()
  };
}
function computeUraianSimilarityScore(itemNorm, itemSuffix, rapbsNorm, rapbsSuffix) {
  if (!itemNorm || !rapbsNorm) return 0;
  if (itemNorm === rapbsNorm) return 1e3;
  if (itemSuffix.length >= 4 && (itemSuffix === rapbsSuffix || itemSuffix === rapbsNorm || rapbsSuffix === itemNorm)) {
    return 700;
  }
  if (itemNorm.length >= 5 && rapbsNorm.includes(itemNorm) || rapbsNorm.length >= 5 && itemNorm.includes(rapbsNorm)) {
    return 450;
  }
  const tokenize = (s) => s.split(/[\s\-/.]+/).map((t) => t.trim()).filter((t) => t.length >= 3);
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
function resolveVolumeAndUnitFromRapbs(item, matched) {
  const satuan = (matched.satuan || "").trim() || "Paket";
  const jumlah = Math.round(Number(item.jumlah) || 0);
  const rapbsVol = Number(matched.volume) || 1;
  const rapbsHarga = Math.round(Number(matched.hargaSatuan) || 0);
  const rapbsPagu = Math.round(Number(matched.jumlahPagu) || 0);
  if (jumlah <= 0) {
    return { volume: rapbsVol > 0 ? rapbsVol : 1, satuan, hargaSatuan: rapbsHarga };
  }
  if (rapbsPagu > 0 && jumlah === rapbsPagu && rapbsVol > 0) {
    const resolvedHarga = rapbsHarga > 0 && Math.round(rapbsVol * rapbsHarga) === jumlah ? rapbsHarga : jumlah % rapbsVol === 0 ? Math.round(jumlah / rapbsVol) : rapbsHarga || Math.round(jumlah / rapbsVol);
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
      hargaSatuan: Math.round(jumlah / rapbsVol)
    };
  }
  return { volume: 1, satuan, hargaSatuan: jumlah };
}
function enrichBkuTransactionsWithRapbs(transactions, rapbsItems) {
  if (!Array.isArray(transactions) || transactions.length === 0) return transactions;
  if (!Array.isArray(rapbsItems) || rapbsItems.length === 0) return transactions;
  const validRapbs = rapbsItems.filter((r) => (r.satuan || "").trim().length > 0 && Number(r.volume) > 0).map((r) => {
    const uraianNorm = normalizeUraianForMatch(r.uraian);
    return {
      item: r,
      uraianNorm,
      uraianSuffix: getUraianCoreSuffix(uraianNorm),
      kodeKegiatan: (r.kodeKegiatan || "").trim(),
      kodeRekening: (r.kodeRekening || "").trim()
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
      let bestMatch = null;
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
        if (!sameKeg && !sameRek && uraianScore < 1e3) continue;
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
      const sameAsBefore = resolved.volume === item.volume && resolved.satuan === item.satuan && Math.round(resolved.hargaSatuan) === Math.round(item.hargaSatuan);
      if (sameAsBefore) return item;
      txChanged = true;
      return {
        ...item,
        volume: resolved.volume,
        satuan: resolved.satuan,
        hargaSatuan: resolved.hargaSatuan
      };
    });
    return txChanged ? { ...tx, items: enrichedItems } : tx;
  });
}
function syncSpjPackagesWithEnrichedTransactions(spjPackages, transactions) {
  if (!Array.isArray(spjPackages) || spjPackages.length === 0) return spjPackages;
  if (!Array.isArray(transactions) || transactions.length === 0) return spjPackages;
  const txById = /* @__PURE__ */ new Map();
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
        hargaSatuan: txItem.hargaSatuan
      };
    });
    return spjChanged ? { ...spj, items: syncedItems } : spj;
  });
}

// src/data/seedData.ts
var defaultSchoolProfile = {
  namaSekolah: "UPT SD NEGERI 029 BENTENNA",
  npsn: "40307113",
  jenjang: "SD",
  statusSekolah: "Negeri",
  alamat: "JL. Trans Sulawesi Km. 444, Dusun Baebunta",
  kecamatan: "Baebunta",
  kabupaten: "Luwu Utara",
  provinsi: "Sulawesi Selatan",
  kodePos: "92965",
  telepon: "085138383029",
  email: "uptsdnegeribentenna@gmail.com",
  kopDinas: "PEMERINTAH KABUPATEN LUWU UTARA \xB7 DINAS PENDIDIKAN DAN KEBUDAYAAN",
  tahunAnggaran: "2026",
  tahapBos: "Tahap 1 (Jan\u2013Jun)",
  paguTotalBos: 185e6,
  namaKepalaSekolah: "Yanto Priyatmo, S.Pd.",
  nipKepalaSekolah: "198008302005021004",
  namaBendahara: "Silviah, SE.",
  nipBendahara: "198508202025212035",
  namaPengurusBarang: "Silviah, SE.",
  nipPengurusBarang: "198508202025212035"
};
var seedRapbs = [
  {
    id: "rapbs-1",
    kodeKegiatan: "03.03.01",
    namaKegiatan: "Pelaksanaan Pembelajaran & Penilaian",
    kodeRekening: "5.1.02.01.0001",
    uraian: "Belanja Alat Tulis Kantor & Bahan Cetak Ujian",
    volume: 1,
    satuan: "Paket",
    hargaSatuan: 145e5,
    jumlahPagu: 145e5,
    sumberDana: "BOS Reguler",
    tahap: "Tahap 1"
  },
  {
    id: "rapbs-2",
    kodeKegiatan: "05.05.01",
    namaKegiatan: "Pengembangan Perpustakaan Sekolah",
    kodeRekening: "5.2.05.01.0001",
    uraian: "Pengadaan Buku Teks & Referensi Kurikulum Merdeka",
    volume: 250,
    satuan: "Eks",
    hargaSatuan: 75e3,
    jumlahPagu: 1875e4,
    sumberDana: "BOS Reguler",
    tahap: "Tahap 1"
  },
  {
    id: "rapbs-3",
    kodeKegiatan: "05.08.02",
    namaKegiatan: "Pemeliharaan Sarana dan Prasarana",
    kodeRekening: "5.1.02.03.0002",
    uraian: "Jasa Servis Berkala AC & Perbaikan Meubelair Kelas",
    volume: 12,
    satuan: "Unit",
    hargaSatuan: 75e4,
    jumlahPagu: 9e6,
    sumberDana: "BOS Reguler",
    tahap: "Tahap 1"
  },
  {
    id: "rapbs-4",
    kodeKegiatan: "06.07.01",
    namaKegiatan: "Langganan Daya dan Jasa",
    kodeRekening: "5.1.02.02.0005",
    uraian: "Layanan Internet Sekolah & Pemeliharaan Jaringan",
    volume: 6,
    satuan: "Bulan",
    hargaSatuan: 125e4,
    jumlahPagu: 75e5,
    sumberDana: "BOS Reguler",
    tahap: "Tahap 1"
  },
  {
    id: "rapbs-5",
    kodeKegiatan: "05.02.03",
    namaKegiatan: "Pengadaan Perangkat TIK Pembelajaran",
    kodeRekening: "5.2.02.10.0001",
    uraian: "Pengadaan Proyektor LCD Ruang Kelas",
    volume: 2,
    satuan: "Unit",
    hargaSatuan: 666e4,
    jumlahPagu: 1332e4,
    sumberDana: "BOS Reguler",
    tahap: "Tahap 1"
  }
];
var seedTransactions = [
  {
    id: "tx-001",
    tanggal: "2026-02-12",
    noBukti: "BKU-001",
    kodeKegiatan: "03.03.01",
    kodeRekening: "5.1.02.01.0001",
    uraian: "Pengadaan Kertas HVS A4, Tinta Printer, dan Alat Tulis Ujian Tengah Semester",
    penerima: "Toko Lestari",
    alamatPenerima: "Jl. Trans Sulawesi Kel. Salassa Kec. Baebunta",
    npwpPenerima: "01.482.910.4-015.000",
    jumlahBruto: 444e4,
    ppn: 44e4,
    pph21: 0,
    pph22: 6e4,
    pph23: 0,
    jumlahNetto: 394e4,
    jenisBelanja: "barang",
    items: [
      {
        namaBarang: "Kertas HVS A4 80gr Sinar Dunia",
        spesifikasi: "1 Dus isi 5 Rim",
        volume: 12,
        satuan: "Dus",
        hargaSatuan: 265e3,
        jumlah: 318e4
      },
      {
        namaBarang: "Tinta Epson 003 Original CMYK",
        spesifikasi: "Botol 65ml warna lengkap",
        volume: 12,
        satuan: "Botol",
        hargaSatuan: 105e3,
        jumlah: 126e4
      }
    ],
    source: "seed",
    spjId: "spj-001",
    rapbsMatchId: "rapbs-1"
  },
  {
    id: "tx-002",
    tanggal: "2026-02-24",
    noBukti: "BKU-002",
    kodeKegiatan: "05.05.01",
    kodeRekening: "5.2.05.01.0001",
    uraian: "Pembelian Buku Pendamping & Referensi Literasi Kurikulum Merdeka",
    penerima: "PT Penerbit Pelita Ilmu",
    alamatPenerima: "Jl. Lamaranginang Kec. Masamba",
    npwpPenerima: "02.771.409.2-017.000",
    jumlahBruto: 888e4,
    ppn: 88e4,
    pph21: 0,
    pph22: 12e4,
    pph23: 0,
    jumlahNetto: 788e4,
    jenisBelanja: "modal",
    items: [
      {
        namaBarang: "Buku Panduan Sains & Matematika SD",
        spesifikasi: "Hardcover, 180 halaman, Cetakan 2026",
        volume: 80,
        satuan: "Eks",
        hargaSatuan: 68e3,
        jumlah: 544e4
      },
      {
        namaBarang: "Buku Pengayaan Literasi Nusantara",
        spesifikasi: "Softcover Full Color",
        volume: 80,
        satuan: "Eks",
        hargaSatuan: 43e3,
        jumlah: 344e4
      }
    ],
    source: "seed",
    spjId: "spj-002",
    rapbsMatchId: "rapbs-2"
  },
  {
    id: "tx-003",
    tanggal: "2026-03-04",
    noBukti: "BKU-003",
    kodeKegiatan: "05.08.02",
    kodeRekening: "5.1.02.03.0002",
    uraian: "Jasa Servis Berkala & Pembersihan 10 Unit AC Ruang Kelas",
    penerima: "Basmadia Teknik",
    alamatPenerima: "Jl. Trans Sulawesi Desa Baebunta",
    npwpPenerima: "03.112.884.1-012.000",
    jumlahBruto: 185e4,
    ppn: 0,
    pph21: 0,
    pph22: 0,
    pph23: 37e3,
    jumlahNetto: 1813e3,
    jenisBelanja: "jasa",
    items: [
      {
        namaBarang: "Jasa Cuci & Tune-up AC Split 1 PK",
        spesifikasi: "Termasuk pengecekan freon R32",
        volume: 10,
        satuan: "Unit",
        hargaSatuan: 125e3,
        jumlah: 125e4
      },
      {
        namaBarang: "Penggantian Kapasitor & Isi Ulang Freon",
        spesifikasi: "Unit kelas 4A dan Ruang Guru",
        volume: 2,
        satuan: "Unit",
        hargaSatuan: 3e5,
        jumlah: 6e5
      }
    ],
    source: "seed",
    spjId: "spj-003",
    rapbsMatchId: "rapbs-3"
  },
  {
    id: "tx-004",
    tanggal: "2026-03-11",
    noBukti: "BKU-004",
    kodeKegiatan: "05.02.03",
    kodeRekening: "5.2.02.10.0001",
    uraian: "Pengadaan 1 Unit Proyektor LCD Epson EB-X500 Ruang Kelas 6",
    penerima: "Rinjani Komputer",
    alamatPenerima: "Jl. Moh. Hatta, Masamba",
    npwpPenerima: "01.908.342.7-014.000",
    jumlahBruto: 666e4,
    ppn: 66e4,
    pph21: 0,
    pph22: 9e4,
    pph23: 0,
    jumlahNetto: 591e4,
    jenisBelanja: "modal",
    items: [
      {
        namaBarang: "Proyektor LCD 3600 Lumens XGA",
        spesifikasi: "Garansi resmi 2 tahun + kabel HDMI 10m",
        volume: 1,
        satuan: "Unit",
        hargaSatuan: 666e4,
        jumlah: 666e4
      }
    ],
    source: "seed",
    rapbsMatchId: "rapbs-5"
  }
];
function buildSeedSpj(tx, id, seq, status) {
  const nums = {
    nomorNotaPesanan: `NP/${String(seq).padStart(3, "0")}/BOS/II/2026`,
    nomorBast: `BAST/${String(seq).padStart(3, "0")}/BOS/II/2026`,
    nomorKuitansi: `${tx.noBukti}/BOS/II/2026`
  };
  const hash = computeDocumentFingerprint({
    id,
    ...nums,
    jumlahBruto: tx.jumlahBruto,
    penerima: tx.penerima,
    tanggalKuitansi: tx.tanggal
  });
  return {
    id,
    transactionId: tx.id,
    noBuktiBku: tx.noBukti,
    ...nums,
    tanggalNotaPesanan: "2026-02-09",
    tanggalBast: "2026-02-11",
    tanggalKuitansi: tx.tanggal,
    batasPengiriman: "2026-02-11",
    sekolah: defaultSchoolProfile,
    penerima: tx.penerima,
    alamatPenerima: tx.alamatPenerima,
    npwpPenerima: tx.npwpPenerima,
    kodeKegiatan: tx.kodeKegiatan,
    kodeRekening: tx.kodeRekening,
    uraianKegiatan: tx.uraian,
    jenisBelanja: tx.jenisBelanja,
    items: tx.items,
    jumlahBruto: tx.jumlahBruto,
    ppn: tx.ppn,
    pph21: tx.pph21,
    pph22: tx.pph22,
    pph23: tx.pph23,
    jumlahNetto: tx.jumlahNetto,
    terbilang: terbilang(tx.jumlahBruto),
    status,
    signatures: {},
    createdAt: "2026-02-12T09:00:00.000Z",
    updatedAt: "2026-02-12T11:30:00.000Z",
    pdfSavedAt: status === "terverifikasi" ? "2026-02-12T11:31:00.000Z" : void 0,
    documentHash: hash
  };
}
var seedSpjPackages = [
  buildSeedSpj(seedTransactions[0], "spj-001", 1, "terverifikasi"),
  buildSeedSpj(seedTransactions[1], "spj-002", 2, "draft"),
  buildSeedSpj(seedTransactions[2], "spj-003", 3, "draft")
];
var seedNotifications = [
  {
    id: "notif-1",
    spjId: "spj-001",
    nomorKuitansi: "BKU-001/BOS/II/2026",
    judul: "Paket SPJ Siap Cetak PDF",
    pesan: "Paket SPJ Kuitansi, BAST, Nota Pesanan, dan Faktur Belanja BKU-001 telah tersusun dan siap dicetak.",
    status: "terverifikasi",
    actorName: defaultSchoolProfile.namaBendahara,
    actorRole: "bendahara",
    createdAt: "2026-02-12T11:30:00.000Z",
    read: false
  },
  {
    id: "notif-2",
    spjId: "spj-002",
    nomorKuitansi: "BKU-002/BOS/II/2026",
    judul: "Paket SPJ Baru Dibuat",
    pesan: "Paket SPJ BKU-002 (Pengadaan Buku Kurikulum Merdeka) telah dibuat otomatis dan siap dicetak.",
    status: "draft",
    actorName: defaultSchoolProfile.namaBendahara,
    actorRole: "bendahara",
    createdAt: "2026-02-24T10:05:00.000Z",
    read: false
  }
];
var seedVendors = [
  {
    id: "vendor-1",
    namaUsaha: "Toko Lestari",
    namaPenerima: "Lestari Putri",
    alamat: "Jl. Trans Sulawesi Kel. Salassa Kec. Baebunta",
    npwp: "01.482.910.4-015.000"
  },
  {
    id: "vendor-2",
    namaUsaha: "PT Penerbit Pelita Ilmu",
    namaPenerima: "Hendra Wijaya",
    alamat: "Jl. Lamaranginang Kec. Masamba",
    npwp: "02.771.409.2-017.000"
  },
  {
    id: "vendor-3",
    namaUsaha: "Basmadia Teknik",
    namaPenerima: "Basmadia",
    alamat: "Jl. Trans Sulawesi Desa Baebunta",
    npwp: "03.112.884.1-012.000"
  },
  {
    id: "vendor-4",
    namaUsaha: "Rinjani Komputer",
    namaPenerima: "Arif Rahman",
    alamat: "Jl. Moh. Hatta, Masamba",
    npwp: "01.908.342.7-014.000"
  }
];
function createInitialAppState() {
  return {
    school: defaultSchoolProfile,
    rapbs: seedRapbs,
    transactions: seedTransactions,
    spjPackages: seedSpjPackages,
    vendors: seedVendors,
    notifications: seedNotifications,
    activeRole: "bendahara"
  };
}
function createEmptySchoolState(npsn, namaSekolah) {
  const cleanNpsn = String(npsn || "").replace(/\D+/g, "") || String(npsn || "").trim();
  const cleanName = String(namaSekolah || "").trim() || `Sekolah ${cleanNpsn}`;
  const currentYear = String((/* @__PURE__ */ new Date()).getFullYear());
  return {
    school: {
      namaSekolah: cleanName,
      npsn: cleanNpsn,
      jenjang: "SD",
      statusSekolah: "Negeri",
      alamat: "-",
      kecamatan: "-",
      kabupaten: "-",
      provinsi: "-",
      kodePos: "",
      telepon: "",
      email: "",
      kopDinas: "DINAS PENDIDIKAN DAN KEBUDAYAAN",
      tahunAnggaran: currentYear,
      tahapBos: "Tahap 1 (Jan\u2013Jun)",
      paguTotalBos: 0,
      namaKepalaSekolah: "-",
      nipKepalaSekolah: "-",
      namaBendahara: "-",
      nipBendahara: "-",
      namaPengurusBarang: "-",
      nipPengurusBarang: "-"
    },
    rapbs: [],
    transactions: [],
    spjPackages: [],
    vendors: [],
    notifications: [],
    activeRole: "bendahara"
  };
}

// src/utils/offlineLicense.ts
var LICENSE_PUBLIC_JWK = {
  key_ops: ["verify"],
  ext: true,
  kty: "EC",
  x: "ygRZI8vJ9b47w84vOwETEFNyu1HsXDt7MAnomTiPh-E",
  y: "PeaXts8_IKttO1O_YsK9GlE9Oth2q8le3mefijt5m0g",
  crv: "P-256"
};
function getSubtleCrypto() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto API tidak tersedia di lingkungan ini.");
  }
  return subtle;
}
function base64UrlToBytes(b64u) {
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
function toArrayBuffer(bytes) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
function normalizeNpsn(input) {
  const cleaned = String(input || "").trim();
  const digits = cleaned.replace(/\D+/g, "");
  return digits || cleaned.toUpperCase();
}
function isValidNpsnFormat(npsn) {
  return /^\d{8}$/.test(normalizeNpsn(npsn));
}
function getTodayIsoDate() {
  const now = /* @__PURE__ */ new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
function parseActivationCode(rawCode) {
  const compact = String(rawCode || "").replace(/\s+/g, "");
  const match = /^sibos-([a-zA-Z0-9]+)-(perm|\d{8})-([A-Za-z0-9_-]+)$/i.exec(compact);
  if (!match) return null;
  const npsn = normalizeNpsn(match[1]);
  const rawExp = match[2].toUpperCase();
  const sigStr = match[3];
  let expiresAt = null;
  if (rawExp !== "PERM") {
    const yyyy = rawExp.slice(0, 4);
    const mm = rawExp.slice(4, 6);
    const dd = rawExp.slice(6, 8);
    const mNum = Number(mm);
    const dNum = Number(dd);
    if (mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) return null;
    expiresAt = `${yyyy}-${mm}-${dd}`;
  }
  let signatureBytes;
  try {
    signatureBytes = base64UrlToBytes(sigStr);
  } catch {
    return null;
  }
  if (signatureBytes.length !== 64) return null;
  return {
    normalizedCode: `SIBOS-${npsn}-${rawExp}-${sigStr}`,
    npsn,
    expTag: rawExp,
    expiresAt,
    signatureBytes
  };
}
var SHORT_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function isValidIsoDateParts(yyyy, mm, dd) {
  const yNum = Number(yyyy);
  const mNum = Number(mm);
  const dNum = Number(dd);
  if (yNum < 2e3 || yNum > 2199 || mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(yNum, mNum - 1, dNum));
  return dt.getUTCFullYear() === yNum && dt.getUTCMonth() === mNum - 1 && dt.getUTCDate() === dNum;
}
function parseShortRegistrationCode(rawCode) {
  const compact = String(rawCode || "").trim().replace(/\s+/g, "").toUpperCase();
  const permMatch = /^(\d{8})-([23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8})$/.exec(compact);
  if (permMatch) {
    const npsn = permMatch[1];
    const shortTag = permMatch[2];
    return {
      normalizedCode: `${npsn}-${shortTag}`,
      npsn,
      expTag: "PERM",
      expiresAt: null,
      shortTag
    };
  }
  const datedMatch = /^(\d{8})-(\d{8})-([23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8})$/.exec(compact);
  if (datedMatch) {
    const npsn = datedMatch[1];
    const rawExp = datedMatch[2];
    const shortTag = datedMatch[3];
    const yyyy = rawExp.slice(0, 4);
    const mm = rawExp.slice(4, 6);
    const dd = rawExp.slice(6, 8);
    if (!isValidIsoDateParts(yyyy, mm, dd)) return null;
    return {
      normalizedCode: `${npsn}-${rawExp}-${shortTag}`,
      npsn,
      expTag: rawExp,
      expiresAt: `${yyyy}-${mm}-${dd}`,
      shortTag
    };
  }
  return null;
}
async function computeShortRegistrationTag(npsn, expTag, publicJwk = LICENSE_PUBLIC_JWK) {
  const subtle = getSubtleCrypto();
  const seed = `SIBOSKU|REG|V1|${publicJwk.x || ""}|${publicJwk.y || ""}|${npsn}|${expTag}`;
  const hashBuf = await subtle.digest("SHA-256", new TextEncoder().encode(seed));
  const hashBytes = new Uint8Array(hashBuf);
  let tag = "";
  for (let i = 0; i < 8; i++) {
    tag += SHORT_CODE_ALPHABET[hashBytes[i] & 31];
  }
  return tag;
}
function buildCanonicalPayload(npsn, expTag) {
  return new TextEncoder().encode(`SIBOSKU|V1|${npsn}|${expTag}`);
}
async function verifyOfflineActivationCode(rawCode, expectedNpsn, options) {
  const shortParsed = parseShortRegistrationCode(rawCode);
  if (shortParsed) {
    if (expectedNpsn !== void 0 && expectedNpsn.trim() !== "") {
      const normExpected = normalizeNpsn(expectedNpsn);
      if (shortParsed.npsn !== normExpected) {
        return {
          valid: false,
          reason: `Kode registrasi ini diterbitkan untuk NPSN ${shortParsed.npsn}, tidak sesuai dengan NPSN ${normExpected}.`
        };
      }
    }
    const todayIso2 = options?.nowIsoDate || getTodayIsoDate();
    if (shortParsed.expiresAt && shortParsed.expiresAt < todayIso2) {
      return {
        valid: false,
        reason: `Masa berlaku kode registrasi untuk NPSN ${shortParsed.npsn} telah berakhir pada ${shortParsed.expiresAt}.`
      };
    }
    try {
      const expectedTag = await computeShortRegistrationTag(
        shortParsed.npsn,
        shortParsed.expTag,
        options?.publicJwk || LICENSE_PUBLIC_JWK
      );
      const a = new TextEncoder().encode(shortParsed.shortTag);
      const b = new TextEncoder().encode(expectedTag);
      if (!constantTimeEqual(a, b)) {
        return {
          valid: false,
          reason: "Kode registrasi tidak sah atau tidak sesuai dengan NPSN sekolah."
        };
      }
    } catch {
      return {
        valid: false,
        reason: "Gagal memverifikasi keaslian kode registrasi di perangkat ini."
      };
    }
    return {
      valid: true,
      npsn: shortParsed.npsn,
      expiresAt: shortParsed.expiresAt,
      code: shortParsed.normalizedCode
    };
  }
  const parsed = parseActivationCode(rawCode);
  if (!parsed) {
    return {
      valid: false,
      reason: "Format kode aktivasi tidak valid. Pastikan seluruh kode disalin dengan lengkap."
    };
  }
  if (expectedNpsn !== void 0 && expectedNpsn.trim() !== "") {
    const normExpected = normalizeNpsn(expectedNpsn);
    if (parsed.npsn !== normExpected) {
      return {
        valid: false,
        reason: `Kode aktivasi ini diterbitkan untuk NPSN ${parsed.npsn}, tidak sesuai dengan NPSN ${normExpected}.`
      };
    }
  }
  const todayIso = options?.nowIsoDate || getTodayIsoDate();
  if (parsed.expiresAt && parsed.expiresAt < todayIso) {
    return {
      valid: false,
      reason: `Masa berlaku kode aktivasi untuk NPSN ${parsed.npsn} telah berakhir pada ${parsed.expiresAt}.`
    };
  }
  try {
    const subtle = getSubtleCrypto();
    const verifyKey = await subtle.importKey(
      "jwk",
      options?.publicJwk || LICENSE_PUBLIC_JWK,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"]
    );
    const payload = buildCanonicalPayload(parsed.npsn, parsed.expTag);
    const ok = await subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifyKey,
      toArrayBuffer(parsed.signatureBytes),
      toArrayBuffer(payload)
    );
    if (!ok) {
      return {
        valid: false,
        reason: "Tanda tangan digital kode aktivasi tidak sah atau telah diubah."
      };
    }
  } catch {
    return {
      valid: false,
      reason: "Gagal memverifikasi keaslian kode aktivasi di perangkat ini."
    };
  }
  return {
    valid: true,
    npsn: parsed.npsn,
    expiresAt: parsed.expiresAt,
    code: parsed.normalizedCode
  };
}
function validatePasswordStrength(password) {
  const value = String(password || "");
  const minLength = value.length >= 8;
  const hasUppercase = /[A-Z]/.test(value);
  const hasLowercase = /[a-z]/.test(value);
  const hasNumber = /[0-9]/.test(value);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(value);
  const valid = minLength && hasUppercase && hasLowercase && hasNumber && hasSpecial;
  let message = null;
  if (!valid) {
    const missing = [];
    if (!minLength) missing.push("minimal 8 karakter");
    if (!hasUppercase) missing.push("huruf kapital (A\u2013Z)");
    if (!hasLowercase) missing.push("huruf kecil (a\u2013z)");
    if (!hasNumber) missing.push("angka (0\u20139)");
    if (!hasSpecial) missing.push("karakter unik (misal: @, #, !, $, _ )");
    message = `Password belum memenuhi syarat keamanan: wajib memiliki ${missing.join(", ")}.`;
  }
  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    valid,
    message
  };
}
function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// server/sqliteStore.ts
var SCHEMA_VERSION = "2";
var SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_licenses (
  npsn TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  school_name TEXT,
  expires_at TEXT,
  activated_at TEXT NOT NULL,
  password_salt TEXT,
  password_hash TEXT,
  password_algo TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS school_profiles (
  npsn TEXT PRIMARY KEY,
  nama_sekolah TEXT NOT NULL,
  tahun_anggaran TEXT NOT NULL,
  active_role TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS school_rapbs_items (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  kode_kegiatan TEXT NOT NULL,
  kode_rekening TEXT NOT NULL,
  uraian TEXT NOT NULL,
  jumlah_pagu REAL NOT NULL,
  sumber_dana TEXT NOT NULL,
  tahap TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_rapbs_npsn ON school_rapbs_items (npsn, sort_order);

CREATE TABLE IF NOT EXISTS school_bku_transactions (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  tanggal TEXT NOT NULL,
  no_bukti TEXT NOT NULL,
  kode_kegiatan TEXT NOT NULL,
  kode_rekening TEXT NOT NULL,
  uraian TEXT NOT NULL,
  penerima TEXT NOT NULL,
  nama_penyedia TEXT,
  vendor_id TEXT,
  jumlah_bruto REAL NOT NULL,
  total_pajak REAL NOT NULL,
  jumlah_netto REAL NOT NULL,
  spj_status TEXT NOT NULL,
  spj_id TEXT,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_bku_npsn ON school_bku_transactions (npsn, sort_order);
CREATE INDEX IF NOT EXISTS idx_school_bku_tanggal ON school_bku_transactions (npsn, tanggal);
CREATE INDEX IF NOT EXISTS idx_school_bku_no_bukti ON school_bku_transactions (npsn, no_bukti);
CREATE INDEX IF NOT EXISTS idx_school_bku_vendor_id ON school_bku_transactions (npsn, vendor_id);

CREATE TABLE IF NOT EXISTS school_spj_packages (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  transaction_id TEXT NOT NULL,
  nomor_kuitansi TEXT NOT NULL,
  status TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_spj_npsn ON school_spj_packages (npsn, sort_order);
CREATE INDEX IF NOT EXISTS idx_school_spj_tx ON school_spj_packages (npsn, transaction_id);

CREATE TABLE IF NOT EXISTS school_vendors (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  nama TEXT NOT NULL,
  npwp TEXT,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_vendors_npsn ON school_vendors (npsn, sort_order);

CREATE TABLE IF NOT EXISTS school_notifications (
  npsn TEXT NOT NULL,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  spj_id TEXT NOT NULL,
  is_read INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (npsn, id)
);

CREATE INDEX IF NOT EXISTS idx_school_notif_npsn ON school_notifications (npsn, sort_order);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  npsn TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_npsn ON auth_sessions (npsn);
`;
function safeParseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
function normalizeState(rawState, enforcedNpsn) {
  const rapbsList = Array.isArray(rawState.rapbs) ? rawState.rapbs : [];
  const rawTransactions = Array.isArray(rawState.transactions) ? rawState.transactions : [];
  const sortedTransactions = enrichBkuTransactionsWithRapbs(
    sortBkuTransactions(rawTransactions),
    rapbsList
  );
  const sortedSpjs = Array.isArray(rawState.spjPackages) ? syncSpjPackagesWithEnrichedTransactions(
    sortSpjPackagesByBku(rawState.spjPackages, sortedTransactions),
    sortedTransactions
  ) : [];
  const activeRole = rawState.activeRole === "kepala_sekolah" || rawState.activeRole === "verifikator" ? rawState.activeRole : "bendahara";
  const cleanSchool = enforcedNpsn ? { ...rawState.school, npsn: normalizeNpsn(enforcedNpsn) } : rawState.school;
  return {
    school: cleanSchool,
    rapbs: rapbsList,
    transactions: sortedTransactions,
    spjPackages: sortedSpjs,
    vendors: Array.isArray(rawState.vendors) ? rawState.vendors : [],
    notifications: Array.isArray(rawState.notifications) ? rawState.notifications : [],
    activeRole
  };
}
function mapLicenseRow(row) {
  return {
    code: row.code,
    npsn: row.npsn,
    schoolName: row.school_name ?? null,
    expiresAt: row.expires_at ?? null,
    activatedAt: row.activated_at,
    passwordSalt: row.password_salt ?? null,
    passwordHash: row.password_hash ?? null,
    passwordAlgo: row.password_algo ?? null,
    updatedAt: row.updated_at
  };
}
var SqliteBosStore = class {
  constructor(options = {}) {
    this.dataDir = path.resolve(options.dataDir || path.join(process.cwd(), "data"));
    this.dbFileName = path.basename(options.dbFileName || "siap-bosku.sqlite");
    const legacyName = path.basename(options.legacyJsonFileName || "bos-state.json");
    this.dbPath = path.resolve(this.dataDir, this.dbFileName);
    this.legacyJsonPath = path.resolve(this.dataDir, legacyName);
    if (!this.dbPath.startsWith(this.dataDir + path.sep)) {
      throw new Error("Lokasi database SQLite harus berada di dalam folder data.");
    }
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new DatabaseSync(this.dbPath);
    this.configureAndMigrate();
  }
  tableExists(tableName) {
    const row = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName);
    return Boolean(row?.name);
  }
  configureAndMigrate() {
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec(SCHEMA_SQL);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    if (!this.getMeta("migrated_multitenant_v2")) {
      this.migrateLegacySingleTenant(nowIso);
    }
    if (!this.getMeta("initialized_v1")) {
      let initialState = null;
      let migratedFromJson = false;
      if (fs.existsSync(this.legacyJsonPath)) {
        try {
          const raw = fs.readFileSync(this.legacyJsonPath, "utf-8");
          const parsed = JSON.parse(raw);
          if (parsed && parsed.school && Array.isArray(parsed.transactions)) {
            initialState = normalizeState(parsed);
            migratedFromJson = true;
          }
        } catch {
          initialState = null;
        }
      }
      if (!initialState) {
        initialState = normalizeState(createInitialAppState());
      }
      const seedNpsn = normalizeNpsn(initialState.school.npsn || "40307113");
      if (!this.hasSchoolState(seedNpsn)) {
        this.saveState(seedNpsn, initialState);
      }
      this.setMeta("schema_version", SCHEMA_VERSION, nowIso);
      this.setMeta("initialized_v1", "true", nowIso);
      if (migratedFromJson) {
        this.setMeta("migrated_from_json_at", nowIso, nowIso);
      }
    }
  }
  migrateLegacySingleTenant(nowIso) {
    const hasLegacyLicense = this.tableExists("app_license");
    const hasLegacySchool = this.tableExists("school_profile");
    let legacyLicense = null;
    if (hasLegacyLicense) {
      const row = this.db.prepare(`
          SELECT code, npsn, school_name, expires_at, activated_at,
                 password_salt, password_hash, password_algo, updated_at
          FROM app_license
          WHERE id = 1
        `).get();
      if (row) {
        legacyLicense = mapLicenseRow(row);
      }
    }
    let legacyState = null;
    if (hasLegacySchool) {
      const schoolRow = this.db.prepare("SELECT payload_json FROM school_profile WHERE id = 1").get();
      const school = schoolRow?.payload_json ? safeParseJson(schoolRow.payload_json) : null;
      if (school) {
        const readLegacy = (table) => {
          if (!this.tableExists(table)) return [];
          const rows = this.db.prepare(`SELECT payload_json FROM ${table} ORDER BY sort_order ASC`).all();
          return rows.map((r) => r.payload_json);
        };
        const roleMeta = this.getMeta("active_role");
        const activeRole = roleMeta === "kepala_sekolah" || roleMeta === "verifikator" ? roleMeta : "bendahara";
        legacyState = {
          school,
          rapbs: readLegacy("rapbs_items").map((raw) => safeParseJson(raw)).filter((x) => x !== null),
          transactions: readLegacy("bku_transactions").map((raw) => safeParseJson(raw)).filter((x) => x !== null),
          spjPackages: readLegacy("spj_packages").map((raw) => safeParseJson(raw)).filter((x) => x !== null),
          vendors: readLegacy("vendors").map((raw) => safeParseJson(raw)).filter((x) => x !== null),
          notifications: readLegacy("notifications").map((raw) => safeParseJson(raw)).filter((x) => x !== null),
          activeRole
        };
      }
    }
    if (legacyLicense) {
      const cleanNpsn = normalizeNpsn(legacyLicense.npsn);
      if (!this.getLicenseRecord(cleanNpsn)) {
        this.saveLicenseRecord({
          code: legacyLicense.code,
          npsn: cleanNpsn,
          schoolName: legacyLicense.schoolName,
          expiresAt: legacyLicense.expiresAt,
          activatedAt: legacyLicense.activatedAt,
          passwordSalt: legacyLicense.passwordSalt,
          passwordHash: legacyLicense.passwordHash,
          passwordAlgo: legacyLicense.passwordAlgo
        });
      }
    }
    if (legacyState) {
      const targetNpsn = normalizeNpsn(legacyLicense?.npsn || legacyState.school.npsn || "40307113");
      if (!this.hasSchoolState(targetNpsn)) {
        this.saveState(targetNpsn, legacyState);
      }
    }
    this.setMeta("schema_version", SCHEMA_VERSION, nowIso);
    this.setMeta("migrated_multitenant_v2", "true", nowIso);
  }
  getMeta(key) {
    const stmt = this.db.prepare("SELECT value FROM app_meta WHERE key = ?");
    const row = stmt.get(key);
    return typeof row?.value === "string" ? row.value : null;
  }
  setMeta(key, value, nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
    const stmt = this.db.prepare(`
      INSERT INTO app_meta (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `);
    stmt.run(key, value, nowIso);
  }
  hasSchoolState(npsn) {
    const cleanNpsn = normalizeNpsn(npsn);
    if (!cleanNpsn) return false;
    const row = this.db.prepare("SELECT npsn FROM school_profiles WHERE npsn = ?").get(cleanNpsn);
    return Boolean(row?.npsn);
  }
  createOrEnsureSchoolState(npsn, namaSekolah) {
    const cleanNpsn = normalizeNpsn(npsn);
    if (this.hasSchoolState(cleanNpsn)) {
      const existing = this.loadState(cleanNpsn);
      const cleanName = namaSekolah.trim();
      if (cleanName && existing.school.namaSekolah !== cleanName) {
        const updated = {
          ...existing,
          school: { ...existing.school, npsn: cleanNpsn, namaSekolah: cleanName }
        };
        this.saveState(cleanNpsn, updated);
        return updated;
      }
      return existing;
    }
    const fresh = createEmptySchoolState(cleanNpsn, namaSekolah);
    this.saveState(cleanNpsn, fresh);
    return fresh;
  }
  loadState(npsn) {
    const cleanNpsn = normalizeNpsn(npsn);
    const schoolRow = this.db.prepare("SELECT payload_json, active_role FROM school_profiles WHERE npsn = ?").get(cleanNpsn);
    const school = schoolRow?.payload_json ? safeParseJson(schoolRow.payload_json) : null;
    if (!school) {
      const license = this.getLicenseRecord(cleanNpsn);
      const fallback = normalizeState(
        createEmptySchoolState(cleanNpsn, license?.schoolName || `Sekolah ${cleanNpsn}`),
        cleanNpsn
      );
      this.saveState(cleanNpsn, fallback);
      return fallback;
    }
    const rapbsRows = this.db.prepare("SELECT payload_json FROM school_rapbs_items WHERE npsn = ? ORDER BY sort_order ASC").all(cleanNpsn);
    const txRows = this.db.prepare(
      "SELECT payload_json FROM school_bku_transactions WHERE npsn = ? ORDER BY sort_order ASC"
    ).all(cleanNpsn);
    const spjRows = this.db.prepare("SELECT payload_json FROM school_spj_packages WHERE npsn = ? ORDER BY sort_order ASC").all(cleanNpsn);
    const vendorRows = this.db.prepare("SELECT payload_json FROM school_vendors WHERE npsn = ? ORDER BY sort_order ASC").all(cleanNpsn);
    const notifRows = this.db.prepare("SELECT payload_json FROM school_notifications WHERE npsn = ? ORDER BY sort_order ASC").all(cleanNpsn);
    const activeRole = schoolRow?.active_role === "kepala_sekolah" || schoolRow?.active_role === "verifikator" ? schoolRow.active_role : "bendahara";
    return normalizeState(
      {
        school,
        rapbs: rapbsRows.map((r) => safeParseJson(r.payload_json)).filter((x) => x !== null),
        transactions: txRows.map((r) => safeParseJson(r.payload_json)).filter((x) => x !== null),
        spjPackages: spjRows.map((r) => safeParseJson(r.payload_json)).filter((x) => x !== null),
        vendors: vendorRows.map((r) => safeParseJson(r.payload_json)).filter((x) => x !== null),
        notifications: notifRows.map((r) => safeParseJson(r.payload_json)).filter((x) => x !== null),
        activeRole
      },
      cleanNpsn
    );
  }
  saveState(npsn, inputState) {
    const cleanNpsn = normalizeNpsn(npsn);
    const state = normalizeState(inputState, cleanNpsn);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.prepare(`
          INSERT INTO school_profiles (npsn, nama_sekolah, tahun_anggaran, active_role, payload_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(npsn) DO UPDATE SET
            nama_sekolah = excluded.nama_sekolah,
            tahun_anggaran = excluded.tahun_anggaran,
            active_role = excluded.active_role,
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
        `).run(
        cleanNpsn,
        String(state.school.namaSekolah || ""),
        String(state.school.tahunAnggaran || ""),
        state.activeRole,
        JSON.stringify(state.school),
        nowIso
      );
      this.db.prepare("DELETE FROM school_rapbs_items WHERE npsn = ?").run(cleanNpsn);
      const insertRapbs = this.db.prepare(`
        INSERT INTO school_rapbs_items (
          npsn, id, sort_order, kode_kegiatan, kode_rekening, uraian,
          jumlah_pagu, sumber_dana, tahap, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      state.rapbs.forEach((item, idx) => {
        insertRapbs.run(
          cleanNpsn,
          String(item.id),
          idx,
          String(item.kodeKegiatan || ""),
          String(item.kodeRekening || ""),
          String(item.uraian || ""),
          Number(item.jumlahPagu || 0),
          String(item.sumberDana || ""),
          String(item.tahap || ""),
          JSON.stringify(item)
        );
      });
      this.db.prepare("DELETE FROM school_bku_transactions WHERE npsn = ?").run(cleanNpsn);
      const insertTx = this.db.prepare(`
        INSERT INTO school_bku_transactions (
          npsn, id, sort_order, tanggal, no_bukti, kode_kegiatan, kode_rekening,
          uraian, penerima, nama_penyedia, vendor_id, jumlah_bruto,
          total_pajak, jumlah_netto, spj_status, spj_id, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      state.transactions.forEach((tx, idx) => {
        const totalPajak = Number(tx.ppn || 0) + Number(tx.pph21 || 0) + Number(tx.pph22 || 0) + Number(tx.pph23 || 0) + Number(tx.ppd || 0);
        insertTx.run(
          cleanNpsn,
          String(tx.id),
          idx,
          String(tx.tanggal || ""),
          String(tx.noBukti || ""),
          String(tx.kodeKegiatan || ""),
          String(tx.kodeRekening || ""),
          String(tx.uraian || ""),
          String(tx.penerima || ""),
          tx.namaPenyedia ?? null,
          tx.vendorId ?? null,
          Number(tx.jumlahBruto || 0),
          totalPajak,
          Number(tx.jumlahNetto || 0),
          tx.spjId ? "sudah_spj" : "belum_spj",
          tx.spjId ?? null,
          JSON.stringify(tx)
        );
      });
      this.db.prepare("DELETE FROM school_spj_packages WHERE npsn = ?").run(cleanNpsn);
      const insertSpj = this.db.prepare(`
        INSERT INTO school_spj_packages (
          npsn, id, sort_order, transaction_id, nomor_kuitansi, status, fingerprint, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      state.spjPackages.forEach((spj, idx) => {
        insertSpj.run(
          cleanNpsn,
          String(spj.id),
          idx,
          String(spj.transactionId || ""),
          String(spj.nomorKuitansi || ""),
          String(spj.status || "draft"),
          String(spj.documentHash || ""),
          JSON.stringify(spj)
        );
      });
      this.db.prepare("DELETE FROM school_vendors WHERE npsn = ?").run(cleanNpsn);
      const insertVendor = this.db.prepare(`
        INSERT INTO school_vendors (npsn, id, sort_order, nama, npwp, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      (state.vendors || []).forEach((vendor, idx) => {
        insertVendor.run(
          cleanNpsn,
          String(vendor.id),
          idx,
          String(vendor.namaUsaha || vendor.namaPenerima || ""),
          vendor.npwp ?? null,
          JSON.stringify(vendor)
        );
      });
      this.db.prepare("DELETE FROM school_notifications WHERE npsn = ?").run(cleanNpsn);
      const insertNotif = this.db.prepare(`
        INSERT INTO school_notifications (npsn, id, sort_order, spj_id, is_read, created_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      state.notifications.forEach((notif, idx) => {
        insertNotif.run(
          cleanNpsn,
          String(notif.id),
          idx,
          String(notif.spjId || ""),
          notif.read ? 1 : 0,
          String(notif.createdAt || nowIso),
          JSON.stringify(notif)
        );
      });
      this.setMeta("last_saved_at", nowIso, nowIso);
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  getSchoolProfile(npsn) {
    const cleanNpsn = normalizeNpsn(npsn);
    const schoolRow = this.db.prepare("SELECT active_role, payload_json FROM school_profiles WHERE npsn = ?").get(cleanNpsn);
    const parsed = schoolRow ? safeParseJson(schoolRow.payload_json) : null;
    if (parsed) {
      const activeRole = schoolRow?.active_role === "kepala_sekolah" || schoolRow?.active_role === "verifikator" ? schoolRow.active_role : "bendahara";
      return {
        school: { ...parsed, npsn: cleanNpsn },
        activeRole
      };
    }
    const license = this.getLicenseRecord(cleanNpsn);
    const fallback = normalizeState(
      createEmptySchoolState(cleanNpsn, license?.schoolName || `Sekolah ${cleanNpsn}`),
      cleanNpsn
    );
    this.saveState(cleanNpsn, fallback);
    return { school: fallback.school, activeRole: fallback.activeRole };
  }
  getTableCount(npsn, table) {
    const cleanNpsn = normalizeNpsn(npsn);
    let sql;
    switch (table) {
      case "school_rapbs_items":
        sql = "SELECT COUNT(*) AS cnt FROM school_rapbs_items WHERE npsn = ?";
        break;
      case "school_bku_transactions":
        sql = "SELECT COUNT(*) AS cnt FROM school_bku_transactions WHERE npsn = ?";
        break;
      case "school_spj_packages":
        sql = "SELECT COUNT(*) AS cnt FROM school_spj_packages WHERE npsn = ?";
        break;
      case "school_vendors":
        sql = "SELECT COUNT(*) AS cnt FROM school_vendors WHERE npsn = ?";
        break;
      case "school_notifications":
        sql = "SELECT COUNT(*) AS cnt FROM school_notifications WHERE npsn = ?";
        break;
    }
    const row = this.db.prepare(sql).get(cleanNpsn);
    return Number(row?.cnt || 0);
  }
  getTransactionById(npsn, id) {
    const cleanNpsn = normalizeNpsn(npsn);
    const row = this.db.prepare("SELECT payload_json FROM school_bku_transactions WHERE npsn = ? AND id = ?").get(cleanNpsn, String(id));
    return row ? safeParseJson(row.payload_json) : null;
  }
  getSpjById(npsn, id) {
    const cleanNpsn = normalizeNpsn(npsn);
    const row = this.db.prepare("SELECT payload_json FROM school_spj_packages WHERE npsn = ? AND id = ?").get(cleanNpsn, String(id));
    return row ? safeParseJson(row.payload_json) : null;
  }
  getSpjByTransactionId(npsn, txId) {
    const cleanNpsn = normalizeNpsn(npsn);
    const row = this.db.prepare(
      "SELECT payload_json FROM school_spj_packages WHERE npsn = ? AND transaction_id = ? LIMIT 1"
    ).get(cleanNpsn, String(txId));
    return row ? safeParseJson(row.payload_json) : null;
  }
  getVendors(npsn) {
    const cleanNpsn = normalizeNpsn(npsn);
    const rows = this.db.prepare("SELECT payload_json FROM school_vendors WHERE npsn = ? ORDER BY sort_order ASC").all(cleanNpsn);
    return rows.map((r) => safeParseJson(r.payload_json)).filter((x) => x !== null);
  }
  getNotifications(npsn) {
    const cleanNpsn = normalizeNpsn(npsn);
    const rows = this.db.prepare(
      "SELECT payload_json FROM school_notifications WHERE npsn = ? ORDER BY sort_order ASC"
    ).all(cleanNpsn);
    return rows.map((r) => safeParseJson(r.payload_json)).filter((x) => x !== null);
  }
  upsertTransactionAndSpj(npsn, tx, spj) {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const totalPajak = Number(tx.ppn || 0) + Number(tx.pph21 || 0) + Number(tx.pph22 || 0) + Number(tx.pph23 || 0) + Number(tx.ppd || 0);
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const existingTxOrder = this.db.prepare("SELECT sort_order FROM school_bku_transactions WHERE npsn = ? AND id = ?").get(cleanNpsn, String(tx.id));
      const txSortOrder = existingTxOrder?.sort_order !== void 0 ? Number(existingTxOrder.sort_order) : Number(
        this.db.prepare(
          "SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM school_bku_transactions WHERE npsn = ?"
        ).get(cleanNpsn)?.next_order || 0
      );
      this.db.prepare(`
          INSERT INTO school_bku_transactions (
            npsn, id, sort_order, tanggal, no_bukti, kode_kegiatan, kode_rekening,
            uraian, penerima, nama_penyedia, vendor_id, jumlah_bruto,
            total_pajak, jumlah_netto, spj_status, spj_id, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(npsn, id) DO UPDATE SET
            sort_order = excluded.sort_order,
            tanggal = excluded.tanggal,
            no_bukti = excluded.no_bukti,
            kode_kegiatan = excluded.kode_kegiatan,
            kode_rekening = excluded.kode_rekening,
            uraian = excluded.uraian,
            penerima = excluded.penerima,
            nama_penyedia = excluded.nama_penyedia,
            vendor_id = excluded.vendor_id,
            jumlah_bruto = excluded.jumlah_bruto,
            total_pajak = excluded.total_pajak,
            jumlah_netto = excluded.jumlah_netto,
            spj_status = excluded.spj_status,
            spj_id = excluded.spj_id,
            payload_json = excluded.payload_json
        `).run(
        cleanNpsn,
        String(tx.id),
        txSortOrder,
        String(tx.tanggal || ""),
        String(tx.noBukti || ""),
        String(tx.kodeKegiatan || ""),
        String(tx.kodeRekening || ""),
        String(tx.uraian || ""),
        String(tx.penerima || ""),
        tx.namaPenyedia ?? null,
        tx.vendorId ?? null,
        Number(tx.jumlahBruto || 0),
        totalPajak,
        Number(tx.jumlahNetto || 0),
        tx.spjId ? "sudah_spj" : "belum_spj",
        tx.spjId ?? null,
        JSON.stringify(tx)
      );
      if (spj) {
        const existingSpjOrder = this.db.prepare("SELECT sort_order FROM school_spj_packages WHERE npsn = ? AND id = ?").get(cleanNpsn, String(spj.id));
        const spjSortOrder = existingSpjOrder?.sort_order !== void 0 ? Number(existingSpjOrder.sort_order) : Number(
          this.db.prepare(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM school_spj_packages WHERE npsn = ?"
          ).get(cleanNpsn)?.next_order || 0
        );
        this.db.prepare(`
            INSERT INTO school_spj_packages (
              npsn, id, sort_order, transaction_id, nomor_kuitansi, status, fingerprint, payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(npsn, id) DO UPDATE SET
              sort_order = excluded.sort_order,
              transaction_id = excluded.transaction_id,
              nomor_kuitansi = excluded.nomor_kuitansi,
              status = excluded.status,
              fingerprint = excluded.fingerprint,
              payload_json = excluded.payload_json
          `).run(
          cleanNpsn,
          String(spj.id),
          spjSortOrder,
          String(spj.transactionId || ""),
          String(spj.nomorKuitansi || ""),
          String(spj.status || "draft"),
          String(spj.documentHash || ""),
          JSON.stringify(spj)
        );
      }
      this.setMeta("last_saved_at", nowIso, nowIso);
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  upsertSpjPackage(npsn, spj) {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const existingSpjOrder = this.db.prepare("SELECT sort_order FROM school_spj_packages WHERE npsn = ? AND id = ?").get(cleanNpsn, String(spj.id));
      const spjSortOrder = existingSpjOrder?.sort_order !== void 0 ? Number(existingSpjOrder.sort_order) : Number(
        this.db.prepare(
          "SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM school_spj_packages WHERE npsn = ?"
        ).get(cleanNpsn)?.next_order || 0
      );
      this.db.prepare(`
          INSERT INTO school_spj_packages (
            npsn, id, sort_order, transaction_id, nomor_kuitansi, status, fingerprint, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(npsn, id) DO UPDATE SET
            sort_order = excluded.sort_order,
            transaction_id = excluded.transaction_id,
            nomor_kuitansi = excluded.nomor_kuitansi,
            status = excluded.status,
            fingerprint = excluded.fingerprint,
            payload_json = excluded.payload_json
        `).run(
        cleanNpsn,
        String(spj.id),
        spjSortOrder,
        String(spj.transactionId || ""),
        String(spj.nomorKuitansi || ""),
        String(spj.status || "draft"),
        String(spj.documentHash || ""),
        JSON.stringify(spj)
      );
      this.setMeta("last_saved_at", nowIso, nowIso);
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  deleteTransactionAndSpj(npsn, txId, spjId) {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.prepare("DELETE FROM school_bku_transactions WHERE npsn = ? AND id = ?").run(cleanNpsn, String(txId));
      if (spjId) {
        this.db.prepare("DELETE FROM school_spj_packages WHERE npsn = ? AND (transaction_id = ? OR id = ?)").run(cleanNpsn, String(txId), String(spjId));
      } else {
        this.db.prepare("DELETE FROM school_spj_packages WHERE npsn = ? AND transaction_id = ?").run(cleanNpsn, String(txId));
      }
      this.setMeta("last_saved_at", nowIso, nowIso);
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  saveNotification(npsn, notif) {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.prepare("UPDATE school_notifications SET sort_order = sort_order + 1 WHERE npsn = ?").run(cleanNpsn);
      this.db.prepare(`
          INSERT INTO school_notifications (npsn, id, sort_order, spj_id, is_read, created_at, payload_json)
          VALUES (?, ?, 0, ?, ?, ?, ?)
          ON CONFLICT(npsn, id) DO UPDATE SET
            sort_order = 0,
            spj_id = excluded.spj_id,
            is_read = excluded.is_read,
            created_at = excluded.created_at,
            payload_json = excluded.payload_json
        `).run(
        cleanNpsn,
        String(notif.id),
        String(notif.spjId || ""),
        notif.read ? 1 : 0,
        String(notif.createdAt || nowIso),
        JSON.stringify(notif)
      );
      this.db.prepare("DELETE FROM school_notifications WHERE npsn = ? AND sort_order >= 50").run(cleanNpsn);
      this.setMeta("last_saved_at", nowIso, nowIso);
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  saveNotifications(npsn, notifications) {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.prepare("DELETE FROM school_notifications WHERE npsn = ?").run(cleanNpsn);
      const insertNotif = this.db.prepare(`
        INSERT INTO school_notifications (npsn, id, sort_order, spj_id, is_read, created_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      notifications.slice(0, 50).forEach((notif, idx) => {
        insertNotif.run(
          cleanNpsn,
          String(notif.id),
          idx,
          String(notif.spjId || ""),
          notif.read ? 1 : 0,
          String(notif.createdAt || nowIso),
          JSON.stringify(notif)
        );
      });
      this.setMeta("last_saved_at", nowIso, nowIso);
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  saveVendors(npsn, vendors) {
    const cleanNpsn = normalizeNpsn(npsn);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.prepare("DELETE FROM school_vendors WHERE npsn = ?").run(cleanNpsn);
      const insertVendor = this.db.prepare(`
        INSERT INTO school_vendors (npsn, id, sort_order, nama, npwp, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      vendors.forEach((vendor, idx) => {
        insertVendor.run(
          cleanNpsn,
          String(vendor.id),
          idx,
          String(vendor.namaUsaha || vendor.namaPenerima || ""),
          vendor.npwp ?? null,
          JSON.stringify(vendor)
        );
      });
      this.setMeta("last_saved_at", nowIso, nowIso);
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  getStatus(npsn) {
    const cleanNpsn = normalizeNpsn(npsn);
    const journalRow = this.db.prepare("PRAGMA journal_mode;").get();
    const countOf = (table) => {
      let sql;
      switch (table) {
        case "school_rapbs_items":
          sql = "SELECT COUNT(*) AS cnt FROM school_rapbs_items WHERE npsn = ?";
          break;
        case "school_bku_transactions":
          sql = "SELECT COUNT(*) AS cnt FROM school_bku_transactions WHERE npsn = ?";
          break;
        case "school_spj_packages":
          sql = "SELECT COUNT(*) AS cnt FROM school_spj_packages WHERE npsn = ?";
          break;
        case "school_vendors":
          sql = "SELECT COUNT(*) AS cnt FROM school_vendors WHERE npsn = ?";
          break;
        case "school_notifications":
          sql = "SELECT COUNT(*) AS cnt FROM school_notifications WHERE npsn = ?";
          break;
      }
      const row = this.db.prepare(sql).get(cleanNpsn);
      return Number(row?.cnt || 0);
    };
    const schoolCountRow = this.db.prepare("SELECT COUNT(*) AS cnt FROM app_licenses").get();
    let sizeBytes = 0;
    try {
      sizeBytes += fs.statSync(this.dbPath).size;
      const walPath = `${this.dbPath}-wal`;
      if (fs.existsSync(walPath)) {
        sizeBytes += fs.statSync(walPath).size;
      }
    } catch {
      sizeBytes = 0;
    }
    const migratedAt = this.getMeta("migrated_from_json_at");
    const updatedAt = this.getMeta("last_saved_at") || (/* @__PURE__ */ new Date()).toISOString();
    return {
      engine: "SQLite",
      journalMode: String(journalRow?.journal_mode || "wal").toUpperCase(),
      dbFileName: this.dbFileName,
      sizeBytes,
      migratedFromJson: Boolean(migratedAt),
      migratedAt,
      registeredSchoolsCount: Number(schoolCountRow?.cnt || 0),
      counts: {
        rapbs: countOf("school_rapbs_items"),
        transactions: countOf("school_bku_transactions"),
        spjPackages: countOf("school_spj_packages"),
        vendors: countOf("school_vendors"),
        notifications: countOf("school_notifications")
      },
      updatedAt
    };
  }
  listLicenses() {
    const rows = this.db.prepare(`
        SELECT code, npsn, school_name, expires_at, activated_at,
               password_salt, password_hash, password_algo, updated_at
        FROM app_licenses
        ORDER BY activated_at ASC, npsn ASC
      `).all();
    return rows.map(mapLicenseRow);
  }
  getLicenseRecord(npsn) {
    const cleanNpsn = normalizeNpsn(npsn);
    if (!cleanNpsn) return null;
    const row = this.db.prepare(`
        SELECT code, npsn, school_name, expires_at, activated_at,
               password_salt, password_hash, password_algo, updated_at
        FROM app_licenses
        WHERE npsn = ?
      `).get(cleanNpsn);
    return row ? mapLicenseRow(row) : null;
  }
  saveLicenseRecord(record) {
    const cleanNpsn = normalizeNpsn(record.npsn);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const activatedAt = record.activatedAt || nowIso;
    const cleanSchoolName = record.schoolName?.trim() || null;
    this.db.prepare(`
        INSERT INTO app_licenses (
          npsn, code, school_name, expires_at, activated_at,
          password_salt, password_hash, password_algo, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(npsn) DO UPDATE SET
          code = excluded.code,
          school_name = excluded.school_name,
          expires_at = excluded.expires_at,
          activated_at = excluded.activated_at,
          password_salt = excluded.password_salt,
          password_hash = excluded.password_hash,
          password_algo = excluded.password_algo,
          updated_at = excluded.updated_at
      `).run(
      cleanNpsn,
      record.code,
      cleanSchoolName,
      record.expiresAt ?? null,
      activatedAt,
      record.passwordSalt ?? null,
      record.passwordHash ?? null,
      record.passwordAlgo ?? null,
      nowIso
    );
    return {
      code: record.code,
      npsn: cleanNpsn,
      schoolName: cleanSchoolName,
      expiresAt: record.expiresAt ?? null,
      activatedAt,
      passwordSalt: record.passwordSalt ?? null,
      passwordHash: record.passwordHash ?? null,
      passwordAlgo: record.passwordAlgo ?? null,
      updatedAt: nowIso
    };
  }
  deleteLicenseRecord(npsn) {
    const cleanNpsn = normalizeNpsn(npsn);
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.prepare("DELETE FROM app_licenses WHERE npsn = ?").run(cleanNpsn);
      this.db.prepare("DELETE FROM auth_sessions WHERE npsn = ?").run(cleanNpsn);
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  createSession(tokenHash, npsn, ttlMs = 1e3 * 60 * 60 * 24 * 7) {
    const cleanNpsn = normalizeNpsn(npsn);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const expiresIso = new Date(now + ttlMs).toISOString();
    this.db.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?").run(nowIso);
    this.db.prepare(`
        INSERT INTO auth_sessions (token_hash, npsn, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `).run(tokenHash, cleanNpsn, nowIso, expiresIso);
    return {
      tokenHash,
      npsn: cleanNpsn,
      createdAt: nowIso,
      expiresAt: expiresIso
    };
  }
  getSession(tokenHash) {
    const row = this.db.prepare(`
        SELECT token_hash, npsn, created_at, expires_at
        FROM auth_sessions
        WHERE token_hash = ?
      `).get(tokenHash);
    if (!row) return null;
    if (row.expires_at <= (/* @__PURE__ */ new Date()).toISOString()) {
      this.deleteSession(tokenHash);
      return null;
    }
    return {
      tokenHash: row.token_hash,
      npsn: row.npsn,
      createdAt: row.created_at,
      expiresAt: row.expires_at
    };
  }
  deleteSession(tokenHash) {
    this.db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").run(tokenHash);
  }
  deleteSessionsForNpsn(npsn, exceptTokenHash) {
    const cleanNpsn = normalizeNpsn(npsn);
    if (exceptTokenHash) {
      this.db.prepare("DELETE FROM auth_sessions WHERE npsn = ? AND token_hash != ?").run(cleanNpsn, exceptTokenHash);
    } else {
      this.db.prepare("DELETE FROM auth_sessions WHERE npsn = ?").run(cleanNpsn);
    }
  }
  async createBackupSnapshot(destPath) {
    await backup(this.db, destPath);
  }
  restoreFromSnapshotFile(snapshotPath) {
    const resolvedSnap = path.resolve(snapshotPath);
    if (!fs.existsSync(resolvedSnap)) {
      throw new Error("File cadangan SQLite tidak ditemukan.");
    }
    const stat = fs.statSync(resolvedSnap);
    if (stat.size < 100) {
      throw new Error("File SQLite tidak valid atau kosong.");
    }
    const headerBuf = Buffer.alloc(16);
    const fd = fs.openSync(resolvedSnap, "r");
    try {
      fs.readSync(fd, headerBuf, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (headerBuf.toString("ascii", 0, 16) !== "SQLite format 3\0") {
      throw new Error("File yang dipilih bukan database SQLite yang valid.");
    }
    const testDb = new DatabaseSync(resolvedSnap, { readOnly: true });
    try {
      const checkRow = testDb.prepare("PRAGMA integrity_check;").get();
      const checkVal = checkRow ? String(Object.values(checkRow)[0] || "").toLowerCase() : "";
      if (checkVal !== "ok") {
        throw new Error("Integritas file SQLite rusak atau tidak lengkap.");
      }
      const tables = testDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
      const tableNames = new Set(tables.map((t) => t.name));
      const hasKnownSchema = tableNames.has("school_profiles") || tableNames.has("app_licenses") || tableNames.has("school_bku_transactions") || tableNames.has("bku_transactions") || tableNames.has("app_meta");
      if (!hasKnownSchema) {
        throw new Error("Struktur tabel file SQLite tidak sesuai dengan format SIAP-BOSku.");
      }
    } finally {
      testDb.close();
    }
    const bakPath = `${this.dbPath}.before-restore.bak`;
    const walPath = `${this.dbPath}-wal`;
    const shmPath = `${this.dbPath}-shm`;
    try {
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
    }
    try {
      this.db.close();
    } catch {
    }
    if (fs.existsSync(this.dbPath)) {
      fs.copyFileSync(this.dbPath, bakPath);
    }
    try {
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
      fs.copyFileSync(resolvedSnap, this.dbPath);
      this.db = new DatabaseSync(this.dbPath);
      this.configureAndMigrate();
    } catch (err) {
      try {
        this.db.close();
      } catch {
      }
      if (fs.existsSync(bakPath)) {
        if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
        if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
        fs.copyFileSync(bakPath, this.dbPath);
      }
      this.db = new DatabaseSync(this.dbPath);
      this.configureAndMigrate();
      throw err;
    }
    const row = this.db.prepare("SELECT COUNT(*) AS cnt FROM school_profiles").get();
    const licRow = this.db.prepare("SELECT COUNT(*) AS cnt FROM app_licenses").get();
    const restoredSchoolsCount = Math.max(Number(row?.cnt || 0), Number(licRow?.cnt || 0));
    return { restoredSchoolsCount };
  }
  close() {
    this.db.close();
  }
};

// src/utils/arkasPdfExtractor.ts
var arkasIdSeq = 0;
function nextArkasId(prefix) {
  arkasIdSeq += 1;
  return `${prefix}-${Date.now()}-${arkasIdSeq}`;
}
function groupTokensIntoRows(tokens, yTolerance = 3) {
  const buckets = [];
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
function parseIdrNumber(raw) {
  const cleaned = raw.replace(/Rp\.?/gi, "").replace(/\s+/g, "").replace(/,\d{1,2}$/, "").replace(/\./g, "").replace(/[^\d]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}
function normalizeKodeProgram(raw) {
  return raw.replace(/\s+/g, "").replace(/\.+$/, "");
}
function normalizeDateDmyToIso(raw) {
  const m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(raw.trim());
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}
function inferJenisAndVendor(uraian, kodeRekening) {
  const lower = uraian.toLowerCase();
  if (kodeRekening.startsWith("5.1.02.02.01.0027") || kodeRekening.startsWith("5.1.02.02.01.0030") || kodeRekening.startsWith("5.1.02.02.01.0031") || /honorarium|proktor|teknisi|marwia|ophin|tommi/i.test(lower)) {
    return { jenisBelanja: "jasa", penerima: uraian };
  }
  if (/perjalanan dinas|uang harian|transportasi/i.test(lower)) {
    return { jenisBelanja: "jasa", penerima: "Pelaksana Perjalanan Dinas Sekolah" };
  }
  if (/listrik|pln/i.test(lower)) {
    return { jenisBelanja: "jasa", penerima: "PT PLN (Persero)" };
  }
  if (/koran|majalah|metro pendidikan|java news|lintera/i.test(lower)) {
    return { jenisBelanja: "barang", penerima: "Agen / Penerbit Media Pendidikan" };
  }
  if (/registrasi|workshop|pelatihan/i.test(lower)) {
    return { jenisBelanja: "jasa", penerima: "Penyelenggara Kegiatan Diklat" };
  }
  if (/nasi kotak/i.test(lower)) {
    return { jenisBelanja: "barang", penerima: "Penyedia Konsumsi / Katering" };
  }
  if (/fotocopy|kertas|tinta|gunting|lakban|pulpen|spidol|amplop|selotip|map/i.test(lower)) {
    return { jenisBelanja: "barang", penerima: "Toko ATK Mitra Sekolah" };
  }
  if (/sapu|keset|pel|ember|porstex|kebersihan/i.test(lower)) {
    return { jenisBelanja: "barang", penerima: "Toko Perlengkapan Kebersihan" };
  }
  if (/buku/i.test(lower)) {
    return { jenisBelanja: "barang", penerima: "Penerbit / Toko Buku Pendidikan" };
  }
  return {
    jenisBelanja: kodeRekening.startsWith("5.2") ? "modal" : "barang",
    penerima: "Rekanan / Penyedia Terdaftar"
  };
}
function extractSchoolMetadataFromPages(pagesTokens) {
  const schoolPatch = {};
  const bkuMeta = {};
  let paguPenerimaan;
  for (const pageTokens of pagesTokens) {
    const rows = groupTokensIntoRows(pageTokens, 3);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const fullLine = row.tokens.map((t) => t.str).join(" ");
      const taMatch = /TAHUN ANGGARAN\s*:\s*(\d{4})/i.exec(fullLine);
      if (taMatch) schoolPatch.tahunAnggaran = taMatch[1];
      const bkuPeriodMatch = /BULAN\s*:\s*([A-Z]+)\s+TAHUN\s*:\s*(\d{4})/i.exec(fullLine);
      if (bkuPeriodMatch) {
        bkuMeta.bulan = bkuPeriodMatch[1];
        bkuMeta.tahun = bkuPeriodMatch[2];
        schoolPatch.tahunAnggaran = bkuPeriodMatch[2];
      }
      const labelText = row.tokens.filter((t) => t.x < 120).map((t) => t.str).join(" ").toLowerCase();
      const valText = row.tokens.filter((t) => t.x >= 120 && t.x < 680).map((t) => t.str.replace(/^:\s*/, "")).join(" ").trim();
      if (labelText.includes("npsn") && /^\d{6,10}$/.test(valText)) {
        schoolPatch.npsn = valText;
      } else if (labelText.includes("nama sekolah") && valText) {
        schoolPatch.namaSekolah = valText;
      } else if ((labelText.includes("alamat") || labelText.includes("desa/kecamatan")) && valText) {
        schoolPatch.alamat = valText;
        const kecMatch = /Kec\.\s*([^,]+)/i.exec(valText);
        if (kecMatch) schoolPatch.kecamatan = kecMatch[1].trim();
      } else if (labelText.includes("kabupaten") && valText) {
        schoolPatch.kabupaten = valText;
      } else if (labelText.includes("provinsi") && valText) {
        schoolPatch.provinsi = valText;
      }
      if (/Total Penerimaan/i.test(fullLine)) {
        const moneyToken = row.tokens.find((t) => /^\d{1,3}(\.\d{3})+$/.test(t.str));
        if (moneyToken) paguPenerimaan = parseIdrNumber(moneyToken.str);
      }
      if (/Kepala Sekolah/i.test(fullLine) && /Bendahara/i.test(fullLine)) {
        for (let j = i + 1; j < Math.min(rows.length, i + 8); j++) {
          const sigRow = rows[j];
          for (const tok of sigRow.tokens) {
            if (/^NIP[:.\s]/i.test(tok.str)) {
              const nipVal = tok.str.replace(/^NIP[:.\s]*/i, "").trim();
              if (tok.x < 560 && tok.x > 250) {
                schoolPatch.nipKepalaSekolah = nipVal;
              } else if (tok.x >= 560) {
                schoolPatch.nipBendahara = nipVal;
              }
            } else if (tok.str.length > 3 && !/^(Komite|Kepala|Bendahara|Kec\.|Menyetujui|Halaman|Kertas|BKU)/i.test(tok.str)) {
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
    const daerah = (schoolPatch.kabupaten || schoolPatch.provinsi || "").toUpperCase();
    schoolPatch.kopDinas = `PEMERINTAH ${daerah} \xB7 DINAS PENDIDIKAN`;
  }
  return { schoolPatch, paguPenerimaan, bkuMeta };
}
function parseArkasRapbsPages(pagesTokens) {
  const { schoolPatch, bkuMeta } = extractSchoolMetadataFromPages(pagesTokens);
  const rapbsItems = [];
  const warnings = [];
  let currentBulan = bkuMeta.bulan || "Januari 2026";
  for (const pageTokens of pagesTokens) {
    const rows = groupTokensIntoRows(pageTokens, 3);
    const bulanRow = rows.find(
      (r) => r.tokens.some((t) => t.x < 120 && /^Bulan$/i.test(t.str))
    );
    if (bulanRow) {
      const val = bulanRow.tokens.filter((t) => t.x >= 120).map((t) => t.str.replace(/^:\s*/, "")).join(" ").trim();
      if (val) currentBulan = val;
    }
  }
  let currentKegiatanName = "Kegiatan Operasional Sekolah";
  let seq = 1;
  for (const pageTokens of pagesTokens) {
    const rows = groupTokensIntoRows(pageTokens, 3);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const fullLine = row.tokens.map((t) => t.str).join(" ");
      if (/^(Kertas Kerja perBulan|No\.|Urut|Rincian Perhitungan|Jumlah\s+\d)/i.test(fullLine)) {
        continue;
      }
      const noUrutTok = row.tokens.find((t) => t.x < 68 && /^\d+\.$/.test(t.str));
      const kodeRekTok = row.tokens.find(
        (t) => t.x >= 68 && t.x < 160 && /^5\.\d(\.\d{2})+/.test(t.str)
      );
      const kodeProgParts = row.tokens.filter((t) => t.x >= 160 && t.x < 214 && /^\d{2}\.$/.test(t.str)).map((t) => t.str);
      const uraianParts = row.tokens.filter((t) => t.x >= 214 && t.x < 565).map((t) => t.str);
      if (noUrutTok && !kodeRekTok && kodeProgParts.length >= 1) {
        const extraAbove = i > 0 && Math.abs(rows[i - 1].y - row.y) <= 10 && !rows[i - 1].tokens.some((t) => t.x < 160) ? rows[i - 1].tokens.filter((t) => t.x >= 214 && t.x < 565).map((t) => t.str).join(" ") : "";
        const extraBelow = i + 1 < rows.length && Math.abs(row.y - rows[i + 1].y) <= 10 && !rows[i + 1].tokens.some((t) => t.x < 160) ? rows[i + 1].tokens.filter((t) => t.x >= 214 && t.x < 565).map((t) => t.str).join(" ") : "";
        const fullName = [extraAbove, ...uraianParts, extraBelow].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
        if (fullName) currentKegiatanName = fullName;
        continue;
      }
      if (kodeRekTok) {
        const kodeRekening = kodeRekTok.str.trim();
        const kodeKegiatan = normalizeKodeProgram(kodeProgParts.join("")) || "03.03.01";
        const extraUraianAbove = [];
        const extraUraianBelow = [];
        if (i > 0) {
          const prev = rows[i - 1];
          const prevHasNum = prev.tokens.some((t) => t.x < 160);
          if (Math.abs(prev.y - row.y) <= 9 && !prevHasNum) {
            const txt = prev.tokens.filter((t) => t.x >= 214 && t.x < 565).map((t) => t.str).join(" ").trim();
            if (txt) extraUraianAbove.push(txt);
          }
        }
        if (i + 1 < rows.length) {
          const next = rows[i + 1];
          const nextHasNum = next.tokens.some((t) => t.x < 160);
          if (Math.abs(row.y - next.y) <= 9 && !nextHasNum) {
            const txt = next.tokens.filter((t) => t.x >= 214 && t.x < 565).map((t) => t.str).join(" ").trim();
            if (txt) extraUraianBelow.push(txt);
          }
        }
        const uraian = [...extraUraianAbove, ...uraianParts, ...extraUraianBelow].join(" ").replace(/\s+/g, " ").trim();
        const volTokens = row.tokens.filter((t) => t.x >= 565 && t.x < 698);
        const volRaw = volTokens.map((t) => t.str).join(" ").trim();
        const volMatch = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(volRaw);
        const volume = volMatch ? Number(volMatch[1].replace(",", ".")) || 1 : 1;
        const satuan = volMatch && volMatch[2] ? volMatch[2].trim() : "Paket";
        const tarifTok = row.tokens.find((t) => t.x >= 698 && t.x < 810);
        const jumlahTok = row.tokens.find((t) => t.x >= 810);
        const jumlahPagu = jumlahTok ? parseIdrNumber(jumlahTok.str) : 0;
        const hargaSatuan = tarifTok ? parseIdrNumber(tarifTok.str) : volume > 0 ? Math.round(jumlahPagu / volume) : jumlahPagu;
        if (jumlahPagu > 0) {
          rapbsItems.push({
            id: nextArkasId("arkas-rapbs"),
            kodeKegiatan,
            namaKegiatan: currentKegiatanName,
            kodeRekening,
            uraian: uraian || currentKegiatanName,
            volume,
            satuan,
            hargaSatuan,
            jumlahPagu,
            sumberDana: "BOSP Reguler",
            tahap: currentBulan
          });
          seq++;
        }
      }
    }
  }
  if (rapbsItems.length === 0) {
    warnings.push("Tidak ditemukan rincian belanja pada PDF RAPBS.");
  }
  return { schoolPatch, rapbsItems, warnings };
}
function parseArkasBkuPages(pagesTokens, options = { groupByNoBukti: true }) {
  const { schoolPatch, bkuMeta } = extractSchoolMetadataFromPages(pagesTokens);
  const warnings = [];
  const rawRows = [];
  let taxEntriesCount = 0;
  let totalPenerimaan;
  let totalPengeluaran;
  let saldoAkhir;
  let saldoBank;
  let saldoTunai;
  let saldoAwal;
  for (const pageTokens of pagesTokens) {
    const rows = groupTokensIntoRows(pageTokens, 3);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const fullLine = row.tokens.map((t) => t.str).join(" ");
      if (/^Jumlah\s+[\d.]+/i.test(fullLine)) {
        const nums = row.tokens.filter((t) => t.x >= 600 && /^[\d.]+$/.test(t.str)).map((t) => parseIdrNumber(t.str));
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
      const kodeKegiatan = kodeKegTok ? normalizeKodeProgram(kodeKegTok.str) : "";
      const rekFragments = [];
      for (const offset of [-1, 0, 1]) {
        const r = rows[i + offset];
        if (!r || Math.abs(r.y - row.y) > 8) continue;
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
      const kodeRekening = rekFragments.map((f) => f.str).join("").trim();
      const noBuktiTok = row.tokens.find((t) => t.x >= 195 && t.x < 240);
      const noBukti = noBuktiTok ? noBuktiTok.str.trim() : "";
      const uraianParts = row.tokens.filter((t) => t.x >= 240 && t.x < 605).map((t) => t.str);
      if (i + 1 < rows.length) {
        const nextRow = rows[i + 1];
        const nextHasDate = nextRow.tokens.some(
          (t) => t.x < 85 && /^\d{2}[-/]\d{2}[-/]\d{4}$/.test(t.str)
        );
        if (!nextHasDate && Math.abs(row.y - nextRow.y) <= 9) {
          const extra = nextRow.tokens.filter((t) => t.x >= 240 && t.x < 605).map((t) => t.str).join(" ").trim();
          if (extra) uraianParts.push(extra);
        }
      }
      const uraian = uraianParts.join(" ").replace(/\s+/g, " ").trim();
      const penTok = row.tokens.find((t) => t.x >= 605 && t.x < 680);
      const pengTok = row.tokens.find((t) => t.x >= 680 && t.x < 755);
      const saldoTok = row.tokens.find((t) => t.x >= 755);
      const penerimaan = penTok ? parseIdrNumber(penTok.str) : 0;
      const pengeluaran = pengTok ? parseIdrNumber(pengTok.str) : 0;
      const saldo = saldoTok ? parseIdrNumber(saldoTok.str) : 0;
      if (/Saldo Bank Bulan/i.test(uraian) && penerimaan > 0 && saldoAwal === void 0) {
        saldoAwal = penerimaan;
        continue;
      }
      if (/^(Terima|Setor)\s+(PPh|PPN|SSPD)/i.test(uraian)) {
        taxEntriesCount++;
        continue;
      }
      if (!noBukti && /Saldo|Tarik Tunai|Pergeseran Uang|Bunga Bank|Pajak Bunga/i.test(uraian)) {
        continue;
      }
      if (pengeluaran <= 0) continue;
      const { jenisBelanja, penerima } = inferJenisAndVendor(uraian, kodeRekening);
      rawRows.push({
        tanggal,
        kodeKegiatan: kodeKegiatan || "03.03.01",
        kodeRekening: kodeRekening || "5.1.02.01.0001",
        noBukti: noBukti || `BKU-${rawRows.length + 1}`,
        uraian,
        penerima,
        pengeluaran,
        saldo,
        jenisBelanja
      });
    }
  }
  const transactions = [];
  const shouldGroup = options.groupByNoBukti !== false;
  if (shouldGroup) {
    const grouped = /* @__PURE__ */ new Map();
    for (const r of rawRows) {
      const key = `${r.noBukti}|${r.tanggal}`;
      const arr = grouped.get(key) || [];
      arr.push(r);
      grouped.set(key, arr);
    }
    let seq = 1;
    for (const group of grouped.values()) {
      const first = group[0];
      const totalBruto = group.reduce((s, r) => s + r.pengeluaran, 0);
      const items = group.map((r) => ({
        namaBarang: r.uraian,
        spesifikasi: `Kode ${r.kodeKegiatan} \xB7 ${r.kodeRekening}`,
        volume: 1,
        satuan: "Paket",
        hargaSatuan: r.pengeluaran,
        jumlah: r.pengeluaran
      }));
      const combinedUraian = group.length === 1 ? first.uraian : `${first.uraian} (+${group.length - 1} rincian lainnya)`;
      const tax = calculateBosTaxes(totalBruto, first.jenisBelanja, true, true);
      transactions.push({
        id: nextArkasId("arkas-bku"),
        tanggal: first.tanggal,
        noBukti: first.noBukti,
        kodeKegiatan: first.kodeKegiatan,
        kodeRekening: first.kodeRekening,
        uraian: combinedUraian,
        penerima: first.penerima,
        alamatPenerima: schoolPatch.alamat || "Alamat Rekanan Terdaftar",
        npwpPenerima: "-",
        jumlahBruto: totalBruto,
        ppn: tax.ppn,
        pph21: tax.pph21,
        pph22: tax.pph22,
        pph23: tax.pph23,
        jumlahNetto: tax.netto,
        jenisBelanja: first.jenisBelanja,
        items,
        source: "bku_pdf"
      });
      seq++;
    }
  } else {
    rawRows.forEach((r) => {
      const tax = calculateBosTaxes(r.pengeluaran, r.jenisBelanja, true, true);
      transactions.push({
        id: nextArkasId("arkas-bku"),
        tanggal: r.tanggal,
        noBukti: r.noBukti,
        kodeKegiatan: r.kodeKegiatan,
        kodeRekening: r.kodeRekening,
        uraian: r.uraian,
        penerima: r.penerima,
        alamatPenerima: schoolPatch.alamat || "Alamat Rekanan Terdaftar",
        npwpPenerima: "-",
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
            spesifikasi: `Kode ${r.kodeKegiatan} \xB7 ${r.kodeRekening}`,
            volume: 1,
            satuan: "Paket",
            hargaSatuan: r.pengeluaran,
            jumlah: r.pengeluaran
          }
        ],
        source: "bku_pdf"
      });
    });
  }
  if (transactions.length === 0) {
    warnings.push("Tidak ditemukan transaksi belanja BKU pada PDF ini.");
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
      taxEntriesCount
    },
    warnings
  };
}
function detectArkasPdfKind(pagesTokens) {
  const firstPageText = (pagesTokens[0] || []).map((t) => t.str).join(" ").toUpperCase();
  if (firstPageText.includes("RINCIAN KERTAS KERJA PERBULAN") || firstPageText.includes("RENCANA ANGGARAN") || firstPageText.includes("RAPBS") || firstPageText.includes("TARIF HARGA")) {
    return "rapbs";
  }
  if (firstPageText.includes("B U K U K A S U M U M") || firstPageText.includes("BUKU KAS UMUM") || firstPageText.includes("NO. BUKTI") && firstPageText.includes("PENGELUARAN")) {
    return "bku";
  }
  return "unknown";
}
function extractArkasOrFallback(pagesTokens, flatText, docTypeHint, options) {
  const detected = detectArkasPdfKind(pagesTokens);
  const kind = detected !== "unknown" ? detected : docTypeHint || "bku";
  if (detected === "rapbs") {
    const res = parseArkasRapbsPages(pagesTokens);
    return {
      documentType: "rapbs",
      schoolPatch: res.schoolPatch,
      rapbsItems: res.rapbsItems,
      transactions: [],
      warnings: res.warnings
    };
  }
  if (detected === "bku") {
    const res = parseArkasBkuPages(pagesTokens, options);
    return {
      documentType: "bku",
      schoolPatch: res.schoolPatch,
      rapbsItems: [],
      transactions: res.transactions,
      bkuSummary: res.bkuSummary,
      warnings: res.warnings
    };
  }
  const fallback = parseBkuAndRapbsText(flatText, kind);
  return {
    documentType: fallback.documentType,
    schoolPatch: {},
    rapbsItems: fallback.rapbsItems,
    transactions: sortBkuTransactions(fallback.transactions),
    warnings: fallback.warnings
  };
}
function extractMultipleArkasPdfs(entries, options) {
  const schoolPatch = {};
  const rapbsItems = [];
  const transactions = [];
  const bkuSummaries = [];
  const fileReports = [];
  const warningsSet = /* @__PURE__ */ new Set();
  let hasRapbs = false;
  let hasBku = false;
  const resolvedEntries = entries.map((entry) => {
    const autoKind = detectArkasPdfKind(entry.pagesTokens);
    const effectiveHint = entry.hint && entry.hint !== "auto" ? entry.hint : autoKind !== "unknown" ? autoKind : void 0;
    return { entry, effectiveHint, autoKind };
  });
  const orderedEntries = [
    ...resolvedEntries.filter((e) => e.effectiveHint === "rapbs"),
    ...resolvedEntries.filter((e) => e.effectiveHint !== "rapbs")
  ];
  for (const { entry, effectiveHint, autoKind } of orderedEntries) {
    const res = extractArkasOrFallback(
      entry.pagesTokens,
      entry.flatText,
      effectiveHint,
      options
    );
    for (const [k, v] of Object.entries(res.schoolPatch)) {
      if (v === void 0 || v === null || String(v).trim() === "") continue;
      if (k === "paguTotalBos") {
        const currentPagu = Number(schoolPatch.paguTotalBos || 0);
        const incomingPagu = Number(v || 0);
        if (incomingPagu > currentPagu) {
          schoolPatch.paguTotalBos = incomingPagu;
        }
      } else if (!schoolPatch[k]) {
        schoolPatch[k] = v;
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
    const periode = res.bkuSummary?.bulan && res.bkuSummary?.tahun ? `${res.bkuSummary.bulan} ${res.bkuSummary.tahun}` : res.rapbsItems[0]?.tahap;
    fileReports.push({
      fileName: entry.name,
      detectedType: effectiveHint || (autoKind !== "unknown" ? autoKind : res.documentType === "rapbs" ? "rapbs" : "bku"),
      rapbsCount: res.rapbsItems.length,
      transactionCount: res.transactions.length,
      totalNilai: res.transactions.length > 0 ? totalBku : totalRapbs,
      periode,
      warnings: res.warnings
    });
  }
  const enrichedTransactions = enrichBkuTransactionsWithRapbs(
    sortBkuTransactions(transactions),
    rapbsItems
  );
  return {
    documentType: hasRapbs && hasBku ? "bundle" : hasRapbs ? "rapbs" : "bku",
    schoolPatch,
    rapbsItems,
    transactions: enrichedTransactions,
    bkuSummary: bkuSummaries[bkuSummaries.length - 1],
    bkuSummaries,
    fileReports,
    warnings: Array.from(warningsSet)
  };
}

// server.ts
function sha256Hex(value) {
  return crypto2.createHash("sha256").update(value).digest("hex").slice(0, 16).toUpperCase();
}
async function startServer(options = {}) {
  const PORT = options.port !== void 0 ? options.port : Number(process.env.PORT ?? 3e3);
  const HOST = options.host || process.env.HOST || "0.0.0.0";
  const DATA_DIR = path2.resolve(
    options.dataDir || process.env.SIAP_BOSKU_DATA_DIR || path2.join(process.cwd(), "data")
  );
  const PDF_DIR = path2.join(DATA_DIR, "pdfs");
  const DIST_DIR = path2.resolve(
    options.distDir || process.env.SIAP_BOSKU_DIST_DIR || path2.join(process.cwd(), "dist")
  );
  const IS_PRODUCTION = options.isProduction !== void 0 ? options.isProduction : process.env.NODE_ENV === "production";
  function ensureStorageDirs() {
    if (!fs2.existsSync(DATA_DIR)) {
      fs2.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs2.existsSync(PDF_DIR)) {
      fs2.mkdirSync(PDF_DIR, { recursive: true });
    }
  }
  ensureStorageDirs();
  const sqliteStore = new SqliteBosStore({
    dataDir: DATA_DIR,
    dbFileName: "siap-bosku.sqlite",
    legacyJsonFileName: "bos-state.json"
  });
  function loadState(npsn) {
    return sqliteStore.loadState(npsn);
  }
  function saveState(npsn, state) {
    sqliteStore.saveState(npsn, state);
  }
  function getSchoolPdfDir(npsn) {
    const safeNpsn = normalizeNpsn(npsn);
    if (!isValidNpsnFormat(safeNpsn)) {
      throw new Error("NPSN tidak valid untuk folder PDF.");
    }
    const dir = path2.resolve(PDF_DIR, safeNpsn);
    if (!dir.startsWith(PDF_DIR + path2.sep)) {
      throw new Error("Lokasi arsip PDF di luar direktori data.");
    }
    fs2.mkdirSync(dir, { recursive: true });
    return dir;
  }
  const app = express();
  app.use(
    "/api/database/restore",
    express.raw({
      type: ["application/octet-stream", "application/x-sqlite3", "application/vnd.sqlite3"],
      limit: "500mb"
    })
  );
  app.use("/api/state/restore", express.json({ limit: "500mb" }));
  app.use(express.json({ limit: "50mb" }));
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const loginFailures = /* @__PURE__ */ new Map();
  const globalIpFailures = /* @__PURE__ */ new Map();
  const MAX_LOGIN_ATTEMPTS = 5;
  const MAX_GLOBAL_IP_ATTEMPTS = 15;
  const LOCKOUT_MS = 15e3;
  function toPublicLicense(record, includeCode) {
    if (!record) return null;
    return {
      npsn: record.npsn,
      schoolName: record.schoolName || "",
      expiresAt: record.expiresAt ?? null,
      activatedAt: record.activatedAt,
      ...includeCode ? { code: record.code } : {}
    };
  }
  function getSessionFromToken(rawToken) {
    if (!rawToken) return null;
    const tokenHash = hashSessionToken(rawToken);
    const session = sqliteStore.getSession(tokenHash);
    if (!session) return null;
    return { session, tokenHash };
  }
  function getRequestSession(req) {
    return getSessionFromToken(extractBearerToken(req.headers.authorization));
  }
  const wsClients = /* @__PURE__ */ new Map();
  server.on("upgrade", (req, socket, head) => {
    const reqUrl = new URL(req.url || "/", "http://localhost");
    if (reqUrl.pathname === "/ws") {
      const wsToken = reqUrl.searchParams.get("token");
      const auth = getSessionFromToken(wsToken);
      if (!auth) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      const wsNpsn = normalizeNpsn(auth.session.npsn);
      const skipInit = reqUrl.searchParams.get("skipInit") === "1";
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req, wsNpsn, skipInit);
      });
    }
  });
  function closeWsClientsForNpsn(npsn) {
    const targetNpsn = normalizeNpsn(npsn);
    for (const [client, meta] of wsClients.entries()) {
      if (meta.npsn === targetNpsn) {
        try {
          client.close(4001, "Session ended");
        } catch {
        }
      }
    }
  }
  function broadcastEvent(npsn, event, payload) {
    const targetNpsn = normalizeNpsn(npsn);
    const message = JSON.stringify({ event, payload, timestamp: (/* @__PURE__ */ new Date()).toISOString() });
    for (const [client, meta] of wsClients.entries()) {
      if (meta.npsn === targetNpsn && client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }
  function broadcastPresence(npsn) {
    const targetNpsn = normalizeNpsn(npsn);
    const active = Array.from(wsClients.values()).filter((c) => c.npsn === targetNpsn);
    broadcastEvent(targetNpsn, "presence:update", {
      connectedClients: active.length,
      roles: active.map((c) => c.role)
    });
  }
  wss.on(
    "connection",
    (ws, _req, wsNpsn, skipInit = false) => {
      const cleanNpsn = normalizeNpsn(wsNpsn);
      const clientId = crypto2.randomUUID().slice(0, 8);
      wsClients.set(ws, { role: "bendahara", npsn: cleanNpsn, clientId });
      if (!skipInit) {
        const schoolState = loadState(cleanNpsn);
        ws.send(
          JSON.stringify({
            event: "state:init",
            payload: {
              school: schoolState.school,
              rapbs: schoolState.rapbs,
              transactions: schoolState.transactions,
              spjPackages: schoolState.spjPackages,
              vendors: schoolState.vendors || [],
              notifications: schoolState.notifications
            },
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          })
        );
      }
      broadcastPresence(cleanNpsn);
      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.event === "client:role" && msg.role) {
            wsClients.set(ws, { role: msg.role, npsn: cleanNpsn, clientId });
            broadcastPresence(cleanNpsn);
          }
        } catch {
        }
      });
      ws.on("close", () => {
        wsClients.delete(ws);
        broadcastPresence(cleanNpsn);
      });
    }
  );
  function pushNotification(npsn, schoolState, input) {
    const notif = {
      ...input,
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      read: false
    };
    if (schoolState) {
      schoolState.notifications = [notif, ...schoolState.notifications].slice(0, 50);
    }
    sqliteStore.saveNotification(npsn, notif);
    broadcastEvent(npsn, "notification:new", notif);
    return notif;
  }
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, connectedClients: wss.clients.size });
  });
  app.get("/api/auth/status", async (req, res) => {
    try {
      const allLicenses = sqliteStore.listLicenses();
      const validLicenses = [];
      for (const lic of allLicenses) {
        const verifyRes = await verifyOfflineActivationCode(lic.code, lic.npsn);
        if (verifyRes.valid) {
          validLicenses.push(lic);
        } else {
          sqliteStore.deleteLicenseRecord(lic.npsn);
          closeWsClientsForNpsn(lic.npsn);
        }
      }
      if (validLicenses.length === 0) {
        res.json({
          initialized: false,
          schoolCount: 0,
          registeredSchools: [],
          hasPassword: false,
          authenticated: false,
          license: null
        });
        return;
      }
      const activeAuth = getRequestSession(req);
      const sessionLicense = activeAuth ? validLicenses.find(
        (lic) => normalizeNpsn(lic.npsn) === normalizeNpsn(activeAuth.session.npsn)
      ) || null : null;
      const authenticated = Boolean(sessionLicense);
      res.json({
        initialized: true,
        schoolCount: validLicenses.length,
        registeredSchools: validLicenses.map((lic) => ({
          npsn: lic.npsn,
          schoolName: lic.schoolName || `Sekolah ${lic.npsn}`,
          hasPassword: Boolean(lic.passwordHash && lic.passwordSalt)
        })),
        hasPassword: sessionLicense ? Boolean(sessionLicense.passwordHash && sessionLicense.passwordSalt) : validLicenses.every((lic) => Boolean(lic.passwordHash && lic.passwordSalt)),
        authenticated,
        license: sessionLicense ? toPublicLicense(sessionLicense, true) : null
      });
    } catch {
      res.status(500).json({ error: "Gagal memeriksa status lisensi server." });
    }
  });
  app.post("/api/auth/register", async (req, res) => {
    try {
      const body = req.body;
      const cleanNpsn = normalizeNpsn(body?.npsn || "");
      if (!isValidNpsnFormat(cleanNpsn)) {
        res.status(400).json({ error: "Masukkan NPSN sekolah yang valid (8 digit angka)." });
        return;
      }
      const cleanSchoolName = String(body?.schoolName || "").trim();
      if (!cleanSchoolName) {
        res.status(400).json({ error: "Masukkan nama sekolah Anda." });
        return;
      }
      const password = String(body?.password || "");
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        res.status(400).json({
          error: strength.message || "Password belum memenuhi kriteria keamanan."
        });
        return;
      }
      const rawCode = String(body?.code || "").trim();
      if (!rawCode) {
        res.status(400).json({
          error: "Masukkan kode registrasi yang diterbitkan untuk sekolah Anda."
        });
        return;
      }
      const verifyRes = await verifyOfflineActivationCode(rawCode, cleanNpsn);
      if (!verifyRes.valid) {
        res.status(400).json({ error: verifyRes.reason });
        return;
      }
      const digest = await hashServerPassword(password);
      const savedLicense = sqliteStore.saveLicenseRecord({
        code: verifyRes.code,
        npsn: verifyRes.npsn,
        schoolName: cleanSchoolName,
        expiresAt: verifyRes.expiresAt,
        activatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        passwordSalt: digest.salt,
        passwordHash: digest.hash,
        passwordAlgo: digest.algo
      });
      const schoolState = sqliteStore.createOrEnsureSchoolState(verifyRes.npsn, cleanSchoolName);
      sqliteStore.deleteSessionsForNpsn(verifyRes.npsn);
      closeWsClientsForNpsn(verifyRes.npsn);
      const { token, tokenHash } = generateSessionToken();
      sqliteStore.createSession(tokenHash, verifyRes.npsn);
      res.json({
        ok: true,
        token,
        license: toPublicLicense(savedLicense, true),
        school: schoolState.school
      });
    } catch {
      res.status(500).json({ error: "Gagal menyimpan registrasi lisensi di server." });
    }
  });
  app.post("/api/auth/set-password", async (req, res) => {
    try {
      const body = req.body;
      const allLicenses = sqliteStore.listLicenses();
      const requestedNpsn = normalizeNpsn(body?.npsn || "");
      const license = requestedNpsn ? sqliteStore.getLicenseRecord(requestedNpsn) : allLicenses.find((l) => !l.passwordHash || !l.passwordSalt) || null;
      if (!license) {
        res.status(400).json({ error: "Lisensi aplikasi belum aktif untuk NPSN tersebut." });
        return;
      }
      if (license.passwordHash && license.passwordSalt) {
        res.status(409).json({ error: "Password sudah terdaftar. Silakan login." });
        return;
      }
      const password = String(body?.password || "");
      const strength = validatePasswordStrength(password);
      if (!strength.valid) {
        res.status(400).json({
          error: strength.message || "Password belum memenuhi kriteria keamanan."
        });
        return;
      }
      const digest = await hashServerPassword(password);
      const updated = sqliteStore.saveLicenseRecord({
        ...license,
        passwordSalt: digest.salt,
        passwordHash: digest.hash,
        passwordAlgo: digest.algo
      });
      sqliteStore.deleteSessionsForNpsn(updated.npsn);
      const { token, tokenHash } = generateSessionToken();
      sqliteStore.createSession(tokenHash, updated.npsn);
      res.json({
        ok: true,
        token,
        license: toPublicLicense(updated, true)
      });
    } catch {
      res.status(500).json({ error: "Gagal menyimpan password baru di server." });
    }
  });
  app.post("/api/auth/login", async (req, res) => {
    try {
      const body = req.body;
      const cleanNpsn = normalizeNpsn(body?.npsn || "");
      const password = String(body?.password || "");
      const ipKey = req.ip || "local";
      const schoolKey = `${ipKey}:${cleanNpsn || "unknown"}`;
      const now = Date.now();
      const globalFail = globalIpFailures.get(ipKey);
      if (globalFail && globalFail.lockoutUntil > now) {
        const waitSec = Math.ceil((globalFail.lockoutUntil - now) / 1e3);
        res.status(429).json({
          error: `Terlalu banyak percobaan gagal. Silakan tunggu ${waitSec} detik lagi.`
        });
        return;
      }
      const failState = loginFailures.get(schoolKey);
      if (failState && failState.lockoutUntil > now) {
        const waitSec = Math.ceil((failState.lockoutUntil - now) / 1e3);
        res.status(429).json({
          error: `Terlalu banyak percobaan gagal untuk NPSN ini. Silakan tunggu ${waitSec} detik lagi.`
        });
        return;
      }
      const allLicenses = sqliteStore.listLicenses();
      if (allLicenses.length === 0) {
        res.status(400).json({ error: "Belum ada sekolah yang diregistrasi pada server." });
        return;
      }
      const license = isValidNpsnFormat(cleanNpsn) ? sqliteStore.getLicenseRecord(cleanNpsn) : null;
      if (license) {
        const verifyRes = await verifyOfflineActivationCode(license.code, license.npsn);
        if (!verifyRes.valid) {
          sqliteStore.deleteLicenseRecord(license.npsn);
          closeWsClientsForNpsn(license.npsn);
          res.status(403).json({ error: verifyRes.reason });
          return;
        }
      }
      const passMatch = license && license.passwordHash && license.passwordSalt ? await verifyServerPassword(password, license.passwordSalt, license.passwordHash) : false;
      if (!license || !passMatch) {
        const nextSchoolCount = (failState?.count || 0) + 1;
        const nextGlobalCount = (globalFail?.count || 0) + 1;
        if (nextGlobalCount >= MAX_GLOBAL_IP_ATTEMPTS) {
          globalIpFailures.set(ipKey, { count: 0, lockoutUntil: now + LOCKOUT_MS });
          res.status(429).json({
            error: "Terlalu banyak percobaan gagal. Login dikunci sementara selama 15 detik."
          });
          return;
        }
        globalIpFailures.set(ipKey, { count: nextGlobalCount, lockoutUntil: 0 });
        if (nextSchoolCount >= MAX_LOGIN_ATTEMPTS) {
          loginFailures.set(schoolKey, {
            count: 0,
            lockoutUntil: now + LOCKOUT_MS
          });
          res.status(429).json({
            error: "Terlalu banyak percobaan gagal. Login dikunci sementara selama 15 detik."
          });
        } else {
          loginFailures.set(schoolKey, { count: nextSchoolCount, lockoutUntil: 0 });
          res.status(401).json({ error: "NPSN sekolah atau password tidak sesuai." });
        }
        return;
      }
      loginFailures.delete(schoolKey);
      globalIpFailures.delete(ipKey);
      const { token, tokenHash } = generateSessionToken();
      sqliteStore.createSession(tokenHash, license.npsn);
      const { school } = sqliteStore.getSchoolProfile(license.npsn);
      res.json({
        ok: true,
        token,
        license: toPublicLicense(license, true),
        school
      });
    } catch {
      res.status(500).json({ error: "Gagal memverifikasi login di server." });
    }
  });
  app.post("/api/auth/logout", (req, res) => {
    const activeAuth = getRequestSession(req);
    if (activeAuth) {
      sqliteStore.deleteSession(activeAuth.tokenHash);
    }
    res.json({ ok: true });
  });
  const PUBLIC_API_PATHS = /* @__PURE__ */ new Set([
    "/health",
    "/auth/status",
    "/auth/register",
    "/auth/set-password",
    "/auth/login",
    "/auth/logout"
  ]);
  app.use("/api", (req, res, next) => {
    if (PUBLIC_API_PATHS.has(req.path)) {
      next();
      return;
    }
    const activeAuth = getRequestSession(req);
    if (!activeAuth) {
      res.status(401).json({ error: "Sesi login tidak valid atau telah berakhir. Silakan masuk kembali." });
      return;
    }
    const sessionNpsn = normalizeNpsn(activeAuth.session.npsn);
    const license = sqliteStore.getLicenseRecord(sessionNpsn);
    if (!license) {
      sqliteStore.deleteSession(activeAuth.tokenHash);
      res.status(401).json({ error: "Lisensi sekolah tidak ditemukan. Silakan masuk kembali." });
      return;
    }
    res.locals.sessionNpsn = sessionNpsn;
    res.locals.sessionTokenHash = activeAuth.tokenHash;
    next();
  });
  app.post("/api/auth/change-password", async (req, res) => {
    try {
      const sessionNpsn = String(res.locals.sessionNpsn || "");
      const currentTokenHash = String(res.locals.sessionTokenHash || "");
      const license = sqliteStore.getLicenseRecord(sessionNpsn);
      if (!license) {
        res.status(400).json({ error: "Lisensi aplikasi belum aktif." });
        return;
      }
      const body = req.body;
      const currentPassword = String(body?.currentPassword || "");
      const newPassword = String(body?.newPassword || "");
      if (license.passwordHash && license.passwordSalt) {
        const ok = await verifyServerPassword(
          currentPassword,
          license.passwordSalt,
          license.passwordHash
        );
        if (!ok) {
          res.status(400).json({ error: "Password saat ini tidak sesuai." });
          return;
        }
      }
      const strength = validatePasswordStrength(newPassword);
      if (!strength.valid) {
        res.status(400).json({
          error: strength.message || "Password baru belum memenuhi kriteria keamanan."
        });
        return;
      }
      const digest = await hashServerPassword(newPassword);
      sqliteStore.saveLicenseRecord({
        ...license,
        passwordSalt: digest.salt,
        passwordHash: digest.hash,
        passwordAlgo: digest.algo
      });
      sqliteStore.deleteSessionsForNpsn(sessionNpsn, currentTokenHash || void 0);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Gagal memperbarui password di server." });
    }
  });
  app.post("/api/auth/deactivate", (_req, res) => {
    const sessionNpsn = String(res.locals.sessionNpsn || "");
    if (sessionNpsn) {
      sqliteStore.deleteLicenseRecord(sessionNpsn);
      closeWsClientsForNpsn(sessionNpsn);
    }
    res.json({ ok: true });
  });
  app.get("/api/state", (_req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const state = loadState(npsn);
    res.json({
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
      vendors: state.vendors || [],
      notifications: state.notifications
    });
  });
  app.put("/api/school", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const state = loadState(npsn);
    const body = req.body;
    if (!body || !body.namaSekolah) {
      res.status(400).json({ error: "Nama sekolah wajib diisi." });
      return;
    }
    const activeLicense = sqliteStore.getLicenseRecord(npsn);
    state.school = { ...state.school, ...body, npsn };
    if (activeLicense && state.school.namaSekolah.trim()) {
      sqliteStore.saveLicenseRecord({
        ...activeLicense,
        schoolName: state.school.namaSekolah.trim()
      });
    }
    state.spjPackages = state.spjPackages.map(
      (spj) => spj.status === "draft" || spj.status === "perlu_revisi" ? { ...spj, sekolah: { ...state.school }, updatedAt: (/* @__PURE__ */ new Date()).toISOString() } : {
        ...spj,
        sekolah: {
          ...spj.sekolah,
          logoKiri: state.school.logoKiri,
          logoKanan: state.school.logoKanan
        }
      }
    );
    saveState(npsn, state);
    broadcastEvent(npsn, "school:updated", state.school);
    broadcastEvent(npsn, "spj:list", state.spjPackages);
    res.json({ school: state.school });
  });
  app.post("/api/transactions", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { school } = sqliteStore.getSchoolProfile(npsn);
    const body = req.body;
    if (!body.uraian || !body.jumlahBruto || Number(body.jumlahBruto) <= 0) {
      res.status(400).json({ error: "Uraian dan nominal bruto wajib diisi." });
      return;
    }
    const bruto = Math.round(Number(body.jumlahBruto));
    const jenisBelanja = body.jenisBelanja || "barang";
    const normalizedItems = body.items && body.items.length > 0 ? normalizeSpjLineItems(body.items, body.uraian) : [
      {
        namaBarang: body.uraian,
        spesifikasi: "Sesuai nota transaksi BKU",
        volume: 1,
        satuan: "Paket",
        hargaSatuan: bruto,
        jumlah: bruto
      }
    ];
    const fakturFormat = body.fakturFormat || resolveFakturFormat({ fakturFormat: void 0, uraian: body.uraian });
    const hasExplicitManual = Boolean(body.pajakManual) || body.ppn !== void 0 || body.pph21 !== void 0 || body.pph22 !== void 0 || body.pph23 !== void 0 || body.ppd !== void 0;
    const useManualTax = body.pajakManual !== void 0 ? Boolean(body.pajakManual) : hasExplicitManual;
    const tax = computeTransactionTaxes(
      bruto,
      jenisBelanja,
      Boolean(body.npwpPenerima && body.npwpPenerima !== "-"),
      fakturFormat,
      normalizedItems,
      useManualTax ? {
        pajakManual: true,
        ppn: body.ppn,
        pph21: body.pph21,
        pph22: body.pph22,
        pph23: body.pph23,
        ppd: body.ppd
      } : void 0
    );
    const id = `tx-${Date.now()}`;
    const seq = sqliteStore.getTableCount(npsn, "school_bku_transactions") + 1;
    const tx = {
      id,
      tanggal: body.tanggal || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
      noBukti: body.noBukti || `BKU-${String(seq).padStart(3, "0")}`,
      kodeKegiatan: body.kodeKegiatan || "03.03.01",
      kodeRekening: body.kodeRekening || "5.1.02.01.0001",
      uraian: body.uraian,
      penerima: (body.penerima ?? "").trim(),
      ...body.namaPenyedia !== void 0 ? { namaPenyedia: body.namaPenyedia.trim() } : {},
      ...body.vendorId !== void 0 ? { vendorId: body.vendorId.trim() } : {},
      alamatPenerima: body.alamatPenerima || "Alamat Rekanan Terdaftar",
      npwpPenerima: body.npwpPenerima || "-",
      jumlahBruto: bruto,
      ppn: tax.ppn,
      pph21: tax.pph21,
      pph22: tax.pph22,
      pph23: tax.pph23,
      ppd: tax.ppd,
      pajakManual: useManualTax,
      jumlahNetto: useManualTax ? tax.netto : body.jumlahNetto ?? tax.netto,
      jenisBelanja,
      fakturFormat,
      items: normalizedItems,
      source: body.source || "manual",
      nomorNotaPesanan: body.nomorNotaPesanan?.trim() || void 0,
      tanggalNotaPesanan: body.tanggalNotaPesanan?.trim() || void 0,
      nomorFaktur: body.nomorFaktur?.trim() || void 0,
      tanggalFaktur: body.tanggalFaktur?.trim() || void 0,
      nomorBast: body.nomorBast?.trim() || void 0,
      tanggalBast: body.tanggalBast?.trim() || void 0,
      tanggalLunasBayar: body.tanggalLunasBayar?.trim() || void 0
    };
    let createdSpj;
    if (body.autoCreateSpj !== false) {
      const spjSeq = sqliteStore.getTableCount(npsn, "school_spj_packages") + 1;
      createdSpj = createSpjPackageFromTransaction(tx, school, spjSeq);
      tx.spjId = createdSpj.id;
    }
    sqliteStore.upsertTransactionAndSpj(npsn, tx, createdSpj);
    broadcastEvent(npsn, "tx:created", {
      transaction: tx,
      spjPackage: createdSpj
    });
    if (createdSpj) {
      pushNotification(npsn, null, {
        spjId: createdSpj.id,
        nomorKuitansi: createdSpj.nomorKuitansi,
        judul: "Paket SPJ Baru Dibuat",
        pesan: `Kuitansi, BAST, dan Nota Pesanan untuk ${tx.noBukti} (${tx.penerima}) siap ditandatangani.`,
        status: "draft",
        actorName: school.namaBendahara,
        actorRole: "bendahara"
      });
    }
    res.status(201).json({ transaction: tx, spjPackage: createdSpj });
  });
  app.put("/api/transactions/:id", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { id } = req.params;
    const existingTx = sqliteStore.getTransactionById(npsn, id);
    if (!existingTx) {
      res.status(404).json({ error: "Transaksi BKU tidak ditemukan." });
      return;
    }
    const body = req.body;
    if (body.uraian !== void 0 && !body.uraian.trim() || body.jumlahBruto !== void 0 && Number(body.jumlahBruto) <= 0) {
      res.status(400).json({ error: "Uraian dan nominal bruto wajib diisi." });
      return;
    }
    const existingSpj = sqliteStore.getSpjByTransactionId(npsn, id) ?? void 0;
    const { updatedTx, updatedSpj } = applyTransactionUpdate(existingTx, existingSpj, body);
    sqliteStore.upsertTransactionAndSpj(npsn, updatedTx, updatedSpj);
    broadcastEvent(npsn, "tx:updated", {
      transaction: updatedTx,
      spjPackage: updatedSpj
    });
    res.json({ transaction: updatedTx, spjPackage: updatedSpj });
  });
  app.delete("/api/transactions/:id", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { id } = req.params;
    const removed = sqliteStore.getTransactionById(npsn, id);
    if (!removed) {
      res.status(404).json({ error: "Transaksi BKU tidak ditemukan." });
      return;
    }
    sqliteStore.deleteTransactionAndSpj(npsn, id, removed.spjId);
    broadcastEvent(npsn, "tx:deleted", { id, spjId: removed.spjId });
    res.json({ deletedId: id, spjId: removed.spjId });
  });
  app.delete("/api/transactions", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const state = loadState(npsn);
    const includeRapbs = req.query.includeRapbs === "1" || req.query.includeRapbs === "true";
    state.transactions = [];
    state.spjPackages = [];
    if (includeRapbs) {
      state.rapbs = [];
    }
    saveState(npsn, state);
    broadcastEvent(npsn, "state:sync", {
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages
    });
    pushNotification(npsn, state, {
      spjId: "spj-cleared",
      nomorKuitansi: "Data BKU",
      judul: includeRapbs ? "Seluruh Data BKU, SPJ & RAPBS Dihapus" : "Seluruh Data BKU & SPJ Dihapus",
      pesan: includeRapbs ? "Seluruh transaksi BKU, paket SPJ, dan pos RAPBS telah dikosongkan." : "Seluruh transaksi BKU dan paket SPJ telah dikosongkan.",
      status: "draft",
      actorName: state.school.namaBendahara || "Bendahara BOS",
      actorRole: "bendahara"
    });
    res.json({ cleared: true, includeRapbs });
  });
  app.post("/api/spj/generate", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { transactionId } = req.body;
    const tx = transactionId ? sqliteStore.getTransactionById(npsn, transactionId) : null;
    if (!tx) {
      res.status(404).json({ error: "Transaksi BKU tidak ditemukan." });
      return;
    }
    const existing = sqliteStore.getSpjByTransactionId(npsn, tx.id);
    if (existing) {
      res.json({ transaction: tx, spjPackage: existing });
      return;
    }
    const { school } = sqliteStore.getSchoolProfile(npsn);
    const spjSeq = sqliteStore.getTableCount(npsn, "school_spj_packages") + 1;
    const spj = createSpjPackageFromTransaction(tx, school, spjSeq);
    tx.spjId = spj.id;
    sqliteStore.upsertTransactionAndSpj(npsn, tx, spj);
    broadcastEvent(npsn, "tx:updated", {
      transaction: tx,
      spjPackage: spj
    });
    pushNotification(npsn, null, {
      spjId: spj.id,
      nomorKuitansi: spj.nomorKuitansi,
      judul: "SPJ Otomatis Terbentuk",
      pesan: `Dokumen Nota Pesanan, BAST, dan Kuitansi untuk ${tx.noBukti} otomatis dibuat dari BKU.`,
      status: "draft",
      actorName: school.namaBendahara,
      actorRole: "bendahara"
    });
    res.status(201).json({ transaction: tx, spjPackage: spj });
  });
  app.post("/api/spj/generate-all", (_req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const state = loadState(npsn);
    const pendingTxs = state.transactions.filter(
      (tx) => !state.spjPackages.some((spj) => spj.transactionId === tx.id)
    );
    const created = [];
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
      saveState(npsn, state);
      broadcastEvent(npsn, "state:sync", {
        transactions: state.transactions,
        spjPackages: state.spjPackages
      });
      pushNotification(npsn, state, {
        spjId: created[0].id,
        nomorKuitansi: `${created.length} Paket SPJ`,
        judul: `${created.length} Paket SPJ Otomatis Dibuat`,
        pesan: `Seluruh transaksi BKU yang belum memiliki SPJ kini telah dibuatkan Kuitansi, BAST, dan Nota Pesanan.`,
        status: "draft",
        actorName: state.school.namaBendahara,
        actorRole: "bendahara"
      });
    }
    res.json({ createdCount: created.length, spjPackages: state.spjPackages });
  });
  app.post("/api/spj/:id/sign", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { id } = req.params;
    const body = req.body;
    const spj = sqliteStore.getSpjById(npsn, id);
    if (!spj) {
      res.status(404).json({ error: "Paket SPJ tidak ditemukan." });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    if (body.action !== "reject") {
      if (!body.signatureDataUrl || !body.namaPenandatangan) {
        res.status(400).json({ error: "Tanda tangan digital dan nama penandatangan wajib diisi." });
        return;
      }
      const certHash = `SHA256-${sha256Hex(`${spj.id}|${body.role}|${body.namaPenandatangan}|${nowIso}`)}`;
      const verificationCode = `TTE-${sha256Hex(`${spj.documentHash}|${body.role}`).slice(0, 8)}`;
      const signature = {
        role: body.role,
        namaPenandatangan: body.namaPenandatangan,
        nip: body.nip || "-",
        jabatan: body.jabatan,
        signatureDataUrl: body.signatureDataUrl,
        signedAt: nowIso,
        certificateHash: certHash,
        verificationCode
      };
      if (body.role === "bendahara") spj.signatures.bendahara = signature;
      else if (body.role === "kepala_sekolah") spj.signatures.kepalaSekolah = signature;
      else if (body.role === "verifikator") spj.signatures.verifikator = signature;
      else if (body.role === "penyedia") spj.signatures.penyedia = signature;
    }
    let nextStatus = spj.status;
    let notifTitle = "Dokumen Ditandatangani Secara Digital";
    let notifMsg = `${body.namaPenandatangan} (${body.jabatan}) membubuhkan tanda tangan digital pada ${spj.nomorKuitansi}.`;
    if (body.action === "submit") {
      nextStatus = "menunggu_verifikasi";
      spj.catatanRevisi = void 0;
      notifTitle = "Pengajuan Verifikasi SPJ Masuk";
      notifMsg = `Bendahara mengajukan ${spj.nomorKuitansi} (${spj.penerima}) untuk verifikasi & TTE Kepala Sekolah.`;
    } else if (body.action === "approve") {
      nextStatus = "terverifikasi";
      spj.catatanRevisi = void 0;
      notifTitle = "SPJ Disetujui & Terverifikasi TTE";
      notifMsg = `${spj.nomorKuitansi} telah disetujui dan ditandatangani digital oleh ${body.namaPenandatangan}. PDF siap cetak tersedia.`;
    } else if (body.action === "reject") {
      nextStatus = "perlu_revisi";
      spj.catatanRevisi = body.catatanRevisi || "Mohon periksa kembali kelengkapan rincian belanja dan pajak.";
      notifTitle = "SPJ Dikembalikan \u2014 Perlu Revisi";
      notifMsg = `${body.namaPenandatangan} meminta revisi pada ${spj.nomorKuitansi}: "${spj.catatanRevisi}"`;
    }
    spj.status = nextStatus;
    spj.updatedAt = nowIso;
    sqliteStore.upsertSpjPackage(npsn, spj);
    broadcastEvent(npsn, "spj:updated", spj);
    const notification = pushNotification(npsn, null, {
      spjId: spj.id,
      nomorKuitansi: spj.nomorKuitansi,
      judul: notifTitle,
      pesan: notifMsg,
      status: nextStatus,
      actorName: body.namaPenandatangan || "Verifikator",
      actorRole: body.role === "penyedia" ? "bendahara" : body.role
    });
    res.json({ spjPackage: spj, notification });
  });
  app.post("/api/spj/:id/save-pdf", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { id } = req.params;
    const { pdfBase64, fileName } = req.body;
    const spj = sqliteStore.getSpjById(npsn, id);
    if (!spj) {
      res.status(404).json({ error: "Paket SPJ tidak ditemukan." });
      return;
    }
    if (!pdfBase64) {
      res.status(400).json({ error: "Data PDF tidak ditemukan." });
      return;
    }
    ensureStorageDirs();
    const safeId = path2.basename(id);
    if (safeId !== id || !/^[a-zA-Z0-9._-]+$/.test(safeId)) {
      res.status(400).json({ error: "ID arsip PDF tidak valid." });
      return;
    }
    const cleanBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/, "");
    const buffer = Buffer.from(cleanBase64, "base64");
    const schoolPdfDir = getSchoolPdfDir(npsn);
    const safeFile = `${safeId}.pdf`;
    const targetPath = path2.resolve(schoolPdfDir, safeFile);
    if (!targetPath.startsWith(schoolPdfDir + path2.sep)) {
      res.status(400).json({ error: "Lokasi arsip PDF tidak valid." });
      return;
    }
    fs2.writeFileSync(targetPath, buffer);
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    spj.pdfSavedAt = nowIso;
    spj.updatedAt = nowIso;
    sqliteStore.upsertSpjPackage(npsn, spj);
    broadcastEvent(npsn, "spj:updated", spj);
    res.json({
      saved: true,
      fileName: fileName || `${spj.nomorKuitansi.replace(/[/\\]/g, "-")}.pdf`,
      pdfSavedAt: nowIso,
      downloadUrl: `/api/spj/${safeId}/pdf`,
      spjPackage: spj
    });
  });
  app.get("/api/spj/:id/pdf", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const state = loadState(npsn);
    const { id } = req.params;
    const safeId = path2.basename(id);
    if (safeId !== id || !/^[a-zA-Z0-9._-]+$/.test(safeId)) {
      res.status(400).json({ error: "ID arsip PDF tidak valid." });
      return;
    }
    if (!state.spjPackages.some((s) => s.id === safeId)) {
      res.status(404).json({ error: "Paket SPJ tidak ditemukan untuk sekolah ini." });
      return;
    }
    const schoolPdfDir = getSchoolPdfDir(npsn);
    const scopedPath = path2.resolve(schoolPdfDir, `${safeId}.pdf`);
    const legacyPath = path2.resolve(PDF_DIR, `${safeId}.pdf`);
    const pdfPath = scopedPath.startsWith(schoolPdfDir + path2.sep) && fs2.existsSync(scopedPath) ? scopedPath : legacyPath.startsWith(PDF_DIR + path2.sep) && fs2.existsSync(legacyPath) ? legacyPath : null;
    if (!pdfPath) {
      res.status(404).json({ error: "Arsip PDF belum tersimpan di server." });
      return;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="SPJ-${safeId}.pdf"`);
    fs2.createReadStream(pdfPath).pipe(res);
  });
  app.post("/api/import/commit", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const state = loadState(npsn);
    const {
      transactions = [],
      rapbsItems = [],
      schoolPatch,
      autoGenerateSpj = true,
      replaceExisting = false
    } = req.body;
    if (schoolPatch && Object.keys(schoolPatch).length > 0) {
      const safePatch = { ...schoolPatch, npsn };
      state.school = {
        ...state.school,
        ...safePatch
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
    const addedRapbs = rapbsItems.map((r, i) => ({
      ...r,
      id: r.id || `rapbs-imp-${Date.now()}-${i}`
    }));
    const combinedRapbs = [...addedRapbs, ...state.rapbs];
    const existingNoBukti = new Set(state.transactions.map((t) => t.noBukti));
    const rawAddedTxs = [];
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
        noBukti
      });
    }
    const enrichedAddedTxs = enrichBkuTransactionsWithRapbs(rawAddedTxs, combinedRapbs);
    const enrichedExistingTxs = enrichBkuTransactionsWithRapbs(state.transactions, combinedRapbs);
    const addedTxs = [];
    const addedSpjs = [];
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
    saveState(npsn, state);
    broadcastEvent(npsn, "state:sync", {
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages
    });
    if (schoolPatch && Object.keys(schoolPatch).length > 0) {
      broadcastEvent(npsn, "school:updated", state.school);
    }
    pushNotification(npsn, state, {
      spjId: addedSpjs[0]?.id || state.spjPackages[0]?.id || "spj-001",
      nomorKuitansi: addedTxs.length > 0 ? `${addedTxs.length} Transaksi BKU` : `${addedRapbs.length} Pos RAPBS`,
      judul: "Impor RAPBS & BKU Berhasil",
      pesan: `Berhasil mengimpor ${addedTxs.length} transaksi BKU, ${addedRapbs.length} item RAPBS, dan membuat ${addedSpjs.length} paket SPJ otomatis.`,
      status: "draft",
      actorName: state.school.namaBendahara,
      actorRole: "bendahara"
    });
    res.status(201).json({
      addedTransactions: addedTxs.length,
      addedRapbs: addedRapbs.length,
      addedSpj: addedSpjs.length,
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages
    });
  });
  app.post("/api/notifications/read-all", (_req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const updated = sqliteStore.getNotifications(npsn).map((n) => ({ ...n, read: true }));
    sqliteStore.saveNotifications(npsn, updated);
    broadcastEvent(npsn, "notifications:sync", updated);
    res.json({ notifications: updated });
  });
  app.post("/api/notifications/:id/read", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { id } = req.params;
    const updated = sqliteStore.getNotifications(npsn).map(
      (n) => n.id === id ? { ...n, read: true } : n
    );
    sqliteStore.saveNotifications(npsn, updated);
    broadcastEvent(npsn, "notifications:sync", updated);
    res.json({ notifications: updated });
  });
  app.post("/api/vendors", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const body = req.body;
    if (!body?.namaUsaha?.trim() && !body?.namaPenerima?.trim()) {
      res.status(400).json({ error: "Nama PT/CV/Toko atau Nama Penerima wajib diisi." });
      return;
    }
    const vendor = {
      id: `vendor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      namaUsaha: (body.namaUsaha || body.namaPenerima || "").trim(),
      namaPenerima: (body.namaPenerima || body.namaUsaha || "").trim(),
      alamat: (body.alamat || "").trim(),
      npwp: (body.npwp || "").trim() || "-"
    };
    const nextVendors = [...sqliteStore.getVendors(npsn), vendor];
    sqliteStore.saveVendors(npsn, nextVendors);
    broadcastEvent(npsn, "vendors:sync", nextVendors);
    res.status(201).json({ vendor, vendors: nextVendors });
  });
  app.put("/api/vendors/:id", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { id } = req.params;
    const current = sqliteStore.getVendors(npsn);
    const idx = current.findIndex((v) => v.id === id);
    if (idx === -1) {
      res.status(404).json({ error: "Data penyedia/rekanan tidak ditemukan." });
      return;
    }
    const body = req.body;
    const existing = current[idx];
    const updated = {
      ...existing,
      namaUsaha: body.namaUsaha !== void 0 ? body.namaUsaha.trim() : existing.namaUsaha,
      namaPenerima: body.namaPenerima !== void 0 ? body.namaPenerima.trim() : existing.namaPenerima,
      alamat: body.alamat !== void 0 ? body.alamat.trim() : existing.alamat,
      npwp: body.npwp !== void 0 ? body.npwp.trim() || "-" : existing.npwp
    };
    const nextVendors = current.map((v, i) => i === idx ? updated : v);
    sqliteStore.saveVendors(npsn, nextVendors);
    broadcastEvent(npsn, "vendors:sync", nextVendors);
    res.json({ vendor: updated, vendors: nextVendors });
  });
  app.delete("/api/vendors/:id", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const { id } = req.params;
    const current = sqliteStore.getVendors(npsn);
    if (!current.some((v) => v.id === id)) {
      res.status(404).json({ error: "Data penyedia/rekanan tidak ditemukan." });
      return;
    }
    const nextVendors = current.filter((v) => v.id !== id);
    sqliteStore.saveVendors(npsn, nextVendors);
    broadcastEvent(npsn, "vendors:sync", nextVendors);
    res.json({ deletedId: id, vendors: nextVendors });
  });
  app.post("/api/vendors/sync-from-bku", (_req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const state = loadState(npsn);
    const current = state.vendors || [];
    const existingNames = new Set(
      current.flatMap((v) => [
        v.namaUsaha.trim().toLowerCase(),
        v.namaPenerima.trim().toLowerCase()
      ]).filter(Boolean)
    );
    const added = [];
    for (const tx of state.transactions) {
      const nama = (tx.penerima || "").trim();
      if (!nama) continue;
      const key = nama.toLowerCase();
      if (existingNames.has(key)) continue;
      existingNames.add(key);
      added.push({
        id: `vendor-bku-${Date.now()}-${added.length + 1}`,
        namaUsaha: nama,
        namaPenerima: nama,
        alamat: (tx.alamatPenerima || "").trim() || "-",
        npwp: (tx.npwpPenerima || "").trim() || "-"
      });
    }
    state.vendors = [...current, ...added];
    saveState(npsn, state);
    broadcastEvent(npsn, "vendors:sync", state.vendors);
    res.json({ addedCount: added.length, vendors: state.vendors });
  });
  app.post("/api/reset-demo", (_req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const current = loadState(npsn);
    const seed = createInitialAppState();
    const state = {
      ...seed,
      school: {
        ...seed.school,
        npsn,
        namaSekolah: current.school.namaSekolah || seed.school.namaSekolah
      }
    };
    saveState(npsn, state);
    broadcastEvent(npsn, "state:init", {
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
      vendors: state.vendors || [],
      notifications: state.notifications
    });
    res.json({ ok: true });
  });
  app.post("/api/state/restore", (req, res) => {
    const npsn = String(res.locals.sessionNpsn || "");
    const incoming = req.body;
    if (!incoming || !incoming.school || !Array.isArray(incoming.transactions) || !Array.isArray(incoming.rapbs) || !Array.isArray(incoming.spjPackages)) {
      res.status(400).json({ error: "Format cadangan database tidak valid." });
      return;
    }
    const backupNpsn = normalizeNpsn(incoming.school.npsn || "");
    if (backupNpsn !== npsn) {
      res.status(400).json({
        error: `Pemulihan ditolak: file cadangan milik NPSN ${backupNpsn || "(kosong)"}, sedangkan sesi login aktif untuk NPSN ${npsn}.`
      });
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
    const state = {
      school: { ...incoming.school, npsn },
      rapbs: incoming.rapbs,
      transactions: restoredTxs,
      spjPackages: restoredSpjs,
      vendors: Array.isArray(incoming.vendors) ? incoming.vendors : [],
      notifications: Array.isArray(incoming.notifications) ? incoming.notifications : [],
      activeRole: incoming.activeRole || "bendahara"
    };
    saveState(npsn, state);
    broadcastEvent(npsn, "state:init", {
      school: state.school,
      rapbs: state.rapbs,
      transactions: state.transactions,
      spjPackages: state.spjPackages,
      vendors: state.vendors || [],
      notifications: state.notifications
    });
    res.json({ ok: true });
  });
  app.get("/api/database/status", (_req, res) => {
    try {
      const npsn = String(res.locals.sessionNpsn || "");
      res.json(sqliteStore.getStatus(npsn));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal membaca status SQLite.";
      res.status(500).json({ error: msg });
    }
  });
  app.get("/api/database/download", async (_req, res) => {
    const tmpDir = path2.resolve(os.tmpdir());
    const tmpFile = path2.resolve(tmpDir, `siap-bosku-backup-${crypto2.randomUUID()}.sqlite`);
    if (!tmpFile.startsWith(tmpDir + path2.sep)) {
      res.status(500).json({ error: "Gagal menyiapkan file cadangan." });
      return;
    }
    const cleanup = () => {
      try {
        if (fs2.existsSync(tmpFile)) {
          fs2.unlinkSync(tmpFile);
        }
      } catch {
      }
    };
    try {
      await sqliteStore.createBackupSnapshot(tmpFile);
      const dateTag = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      res.download(tmpFile, `SIAP-BOSku-${dateTag}.sqlite`, (err) => {
        cleanup();
        if (err && !res.headersSent) {
          res.status(500).json({ error: "Gagal mengunduh file database SQLite." });
        }
      });
    } catch (err) {
      cleanup();
      const msg = err instanceof Error ? err.message : "Gagal membuat snapshot SQLite.";
      res.status(500).json({ error: msg });
    }
  });
  app.post("/api/database/restore", (req, res) => {
    const sessionNpsn = String(res.locals.sessionNpsn || "");
    const currentTokenHash = String(res.locals.sessionTokenHash || "");
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length < 100) {
      res.status(400).json({ error: "File database SQLite tidak valid atau kosong." });
      return;
    }
    const tmpDir = path2.resolve(os.tmpdir());
    const tmpFile = path2.resolve(tmpDir, `siap-bosku-restore-${crypto2.randomUUID()}.sqlite`);
    if (!tmpFile.startsWith(tmpDir + path2.sep)) {
      res.status(500).json({ error: "Gagal menyiapkan file pemulihan sementara." });
      return;
    }
    try {
      fs2.writeFileSync(tmpFile, body);
      const { restoredSchoolsCount } = sqliteStore.restoreFromSnapshotFile(tmpFile);
      const restoredLicense = sessionNpsn ? sqliteStore.getLicenseRecord(sessionNpsn) : null;
      let requiresRelogin = true;
      if (restoredLicense && currentTokenHash) {
        if (!sqliteStore.getSession(currentTokenHash)) {
          sqliteStore.createSession(currentTokenHash, sessionNpsn);
        }
        requiresRelogin = false;
        const freshState = loadState(sessionNpsn);
        broadcastEvent(sessionNpsn, "state:init", {
          school: freshState.school,
          rapbs: freshState.rapbs,
          transactions: freshState.transactions,
          spjPackages: freshState.spjPackages,
          vendors: freshState.vendors || [],
          notifications: freshState.notifications
        });
      }
      res.json({
        ok: true,
        restoredSchoolsCount,
        requiresRelogin,
        status: requiresRelogin ? null : sqliteStore.getStatus(sessionNpsn)
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal memulihkan file database SQLite.";
      res.status(400).json({ error: msg });
    } finally {
      try {
        if (fs2.existsSync(tmpFile)) {
          fs2.unlinkSync(tmpFile);
        }
      } catch {
      }
    }
  });
  async function readPdfTokensAndText(fileBase64) {
    const cleanBase64 = fileBase64.replace(/^data:application\/pdf;base64,/, "");
    const bytes = new Uint8Array(Buffer.from(cleanBase64, "base64"));
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    const pagesTokens = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const tokens = [];
      for (const item of content.items) {
        const str = (item.str || "").trim();
        if (!str) continue;
        tokens.push({
          x: Math.round(item.transform[4]),
          y: Math.round(item.transform[5]),
          str
        });
      }
      pagesTokens.push(tokens);
    }
    return { pagesTokens, flatText: text || "" };
  }
  app.post("/api/pdf/extract-local", async (req, res) => {
    try {
      const { fileBase64, docType, groupByNoBukti } = req.body;
      if (!fileBase64) {
        res.status(400).json({ error: "File PDF tidak valid atau kosong." });
        return;
      }
      const { pagesTokens, flatText } = await readPdfTokensAndText(fileBase64);
      const parsed = extractArkasOrFallback(pagesTokens, flatText, docType, {
        groupByNoBukti: groupByNoBukti !== false
      });
      res.json({
        method: "local_parser",
        rawTextPreview: flatText.slice(0, 1200),
        ...parsed
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal membaca file PDF.";
      res.status(500).json({ error: `Gagal mengekstrak teks PDF: ${message}` });
    }
  });
  app.post("/api/pdf/extract-bundle", async (req, res) => {
    try {
      const { files, rapbsFileBase64, bkuFileBase64, groupByNoBukti } = req.body;
      const queuedInputs = [];
      if (Array.isArray(files)) {
        files.forEach((f, idx) => {
          if (f?.base64) {
            queuedInputs.push({
              name: f.name || `Dokumen-${idx + 1}.pdf`,
              base64: f.base64,
              hint: f.hint || "auto"
            });
          }
        });
      }
      if (queuedInputs.length === 0) {
        if (rapbsFileBase64) {
          queuedInputs.push({ name: "RAPBS.pdf", base64: rapbsFileBase64, hint: "rapbs" });
        }
        if (bkuFileBase64) {
          queuedInputs.push({ name: "BKU.pdf", base64: bkuFileBase64, hint: "bku" });
        }
      }
      if (queuedInputs.length === 0) {
        res.status(400).json({ error: "Unggah minimal satu file PDF (RAPBS dan/atau BKU Bulanan)." });
        return;
      }
      const entries = [];
      for (const item of queuedInputs) {
        const pdfData = await readPdfTokensAndText(item.base64);
        entries.push({
          name: item.name,
          pagesTokens: pdfData.pagesTokens,
          flatText: pdfData.flatText,
          hint: item.hint
        });
      }
      const result = extractMultipleArkasPdfs(entries, {
        groupByNoBukti: groupByNoBukti !== false
      });
      res.json({
        method: "local_arkas_bundle",
        ...result
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal membaca bundle PDF.";
      res.status(500).json({ error: `Gagal mengekstrak PDF RAPBS & BKU: ${message}` });
    }
  });
  app.post("/api/pdf/extract-ai", async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      res.status(503).json({
        error: "GEMINI_API_KEY belum dikonfigurasi pada Settings > Secrets. Gunakan Ekstrak PDF Lokal untuk PDF teks/ARKAS standar atau tambahkan kunci Gemini API untuk PDF hasil scan."
      });
      return;
    }
    try {
      const { files, fileBase64, rapbsFileBase64, bkuFileBase64, docType } = req.body;
      const pdfParts = [];
      const rawInputs = [];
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
            mimeType: "application/pdf",
            data: raw.replace(/^data:application\/pdf;base64,/, "")
          }
        });
      }
      if (pdfParts.length === 0) {
        res.status(400).json({ error: "File PDF wajib diunggah." });
        return;
      }
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build"
          }
        }
      });
      const prompt = `Anda adalah auditor keuangan sekolah Indonesia ahli ARKAS/BOS.
Ekstrak seluruh data pengeluaran dari ${pdfParts.length > 1 ? `${pdfParts.length} dokumen PDF (RAPBS Bulanan dan/atau Buku Kas Umum Bulanan)` : docType === "rapbs" ? "dokumen PDF RAPBS/RKAS" : "dokumen PDF Buku Kas Umum (BKU) atau RAPBS"} ini.
Kembalikan JSON terstruktur:
- documentType: "bundle" jika mencakup RAPBS dan BKU, "bku" jika hanya transaksi BKU, atau "rapbs" jika hanya pagu RAPBS.
- schoolPatch: identitas sekolah & penandatangan jika terlihat di dokumen (namaSekolah, npsn, alamat, kabupaten, provinsi, namaKepalaSekolah, nipKepalaSekolah, namaBendahara, nipBendahara, paguTotalBos).
- transactions: daftar transaksi pengeluaran riil dari BKU (abaikan Tarik Tunai, Setor Pajak, Pergeseran Uang, dan Saldo; gabungkan item dengan No. Bukti sama seperti BPU01 bila relevan). Sertakan tanggal format YYYY-MM-DD, noBukti, kodeKegiatan, kodeRekening, uraian, penerima/toko, jumlahBruto angka integer Rupiah, jenisBelanja: "barang" | "jasa" | "modal".
- rapbsItems: daftar pos anggaran belanja RAPBS (kodeKegiatan, namaKegiatan, kodeRekening, uraian, volume, satuan, hargaSatuan, jumlahPagu, sumberDana, tahap).
Pastikan semua nominal angka bersih tanpa titik/Rp.`;
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [...pdfParts, { text: prompt }]
        },
        config: {
          responseMimeType: "application/json",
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
                  paguTotalBos: { type: Type.NUMBER }
                }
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
                    jenisBelanja: { type: Type.STRING }
                  }
                }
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
                    tahap: { type: Type.STRING }
                  }
                }
              }
            }
          }
        }
      });
      const parsedJson = JSON.parse((response.text ?? "{}").trim());
      const transactions = (parsedJson.transactions || []).filter((t) => t.uraian && Number(t.jumlahBruto) > 0).map((t, idx) => {
        const bruto = Math.round(Number(t.jumlahBruto || 0));
        const jenis = t.jenisBelanja === "jasa" || t.jenisBelanja === "modal" ? t.jenisBelanja : "barang";
        const uraianText = t.uraian || "Belanja Operasional BOS";
        const fakturFormat = resolveFakturFormat({
          fakturFormat: void 0,
          uraian: uraianText
        });
        const items = [
          {
            namaBarang: uraianText,
            spesifikasi: "Diekstrak otomatis dari PDF melalui Gemini AI",
            volume: 1,
            satuan: "Paket",
            hargaSatuan: bruto,
            jumlah: bruto
          }
        ];
        const tax = computeTransactionTaxes(bruto, jenis, true, fakturFormat, items);
        return {
          id: `ai-bku-${Date.now()}-${idx + 1}`,
          tanggal: t.tanggal || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
          noBukti: t.noBukti || `BKU-AI-${String(idx + 1).padStart(3, "0")}`,
          kodeKegiatan: t.kodeKegiatan || "03.03.01",
          kodeRekening: t.kodeRekening || "5.1.02.01.0001",
          uraian: uraianText,
          penerima: t.penerima || "Mitra Penyedia Sekolah",
          alamatPenerima: "Alamat Mitra Terdaftar",
          npwpPenerima: "-",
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
          source: "bku_pdf"
        };
      });
      const rapbsItems = (parsedJson.rapbsItems || []).filter((r) => r.uraian && Number(r.jumlahPagu) > 0).map((r, idx) => ({
        id: `ai-rapbs-${Date.now()}-${idx + 1}`,
        kodeKegiatan: r.kodeKegiatan || "03.03.01",
        namaKegiatan: r.namaKegiatan || r.uraian || "Kegiatan Operasional Sekolah",
        kodeRekening: r.kodeRekening || "5.1.02.01.0001",
        uraian: r.uraian || "Belanja Operasional",
        volume: Number(r.volume || 1),
        satuan: r.satuan || "Paket",
        hargaSatuan: Math.round(Number(r.hargaSatuan || r.jumlahPagu || 0)),
        jumlahPagu: Math.round(Number(r.jumlahPagu || 0)),
        sumberDana: r.sumberDana || "BOS Reguler",
        tahap: r.tahap || "Tahap 1"
      }));
      const cleanSchoolPatch = {};
      if (parsedJson.schoolPatch) {
        for (const [k, v] of Object.entries(parsedJson.schoolPatch)) {
          if (v !== void 0 && v !== null && String(v).trim() !== "") {
            cleanSchoolPatch[k] = v;
          }
        }
      }
      res.json({
        method: "gemini_ai",
        documentType: parsedJson.documentType || (rapbsFileBase64 && bkuFileBase64 ? "bundle" : docType || "bku"),
        schoolPatch: cleanSchoolPatch,
        transactions: enrichBkuTransactionsWithRapbs(
          sortBkuTransactions(transactions),
          rapbsItems
        ),
        rapbsItems,
        warnings: []
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memproses PDF dengan AI.";
      res.status(502).json({ error: `Gagal mengekstrak PDF via Gemini AI: ${message}` });
    }
  });
  app.use("/api/*", (_req, res) => {
    res.status(404).json({ error: "Endpoint API tidak ditemukan." });
  });
  app.use(
    (err, req, res, next) => {
      if (req.path.startsWith("/api/")) {
        if (err.type === "entity.too.large") {
          const isRestore = req.path === "/api/state/restore" || req.path === "/api/database/restore";
          res.status(413).json({
            error: isRestore ? "Ukuran file cadangan melebihi batas 500 MB." : "Ukuran permintaan terlalu besar. Kurangi jumlah file per unggahan."
          });
          return;
        }
        res.status(err.status || 500).json({
          error: err.message || "Terjadi kesalahan internal pada server API."
        });
        return;
      }
      next(err);
    }
  );
  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR === "true" ? false : { server }
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(DIST_DIR, "index.html"));
    });
  }
  const boundPort = await new Promise((resolve, reject) => {
    const onError = (err) => {
      try {
        wss.close();
      } catch {
      }
      try {
        sqliteStore.close();
      } catch {
      }
      reject(err);
    };
    server.once("error", onError);
    server.listen(PORT, HOST, () => {
      server.off("error", onError);
      const addr = server.address();
      if (addr && typeof addr === "object") {
        resolve(addr.port);
      } else {
        resolve(PORT);
      }
    });
  });
  console.log(
    `SIAP-BOSku server listening on http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${boundPort} (SQLite: ${path2.join(DATA_DIR, sqliteStore.dbFileName)})`
  );
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    try {
      for (const client of wss.clients) {
        try {
          client.close();
        } catch {
        }
      }
      wss.close();
    } catch {
    }
    try {
      sqliteStore.close();
    } catch {
    }
    await new Promise((resolve) => {
      server.close(() => resolve());
    });
  };
  if (options.attachSignalHandlers !== false) {
    const handleShutdown = () => {
      void close().finally(() => {
        process.exit(0);
      });
    };
    process.once("SIGINT", handleShutdown);
    process.once("SIGTERM", handleShutdown);
  }
  return {
    server,
    port: boundPort,
    host: HOST,
    dataDir: DATA_DIR,
    sqliteStore,
    close
  };
}
if (process.env.SIAP_BOSKU_EMBEDDED !== "true") {
  startServer().catch((err) => {
    console.error("Failed to start SI-BOS server:", err);
    process.exit(1);
  });
}
export {
  startServer
};
