export const LICENSE_STORAGE_KEY = 'sibosku_offline_npsn_license_v1';

export interface EncryptedIssuerKey {
  v: 1;
  iter: number;
  salt: string;
  iv: string;
  ct: string;
}

// Kunci publik verifikasi ECDSA P-256 (hanya dapat memverifikasi tanda tangan, tidak bisa membuat kode)
export const LICENSE_PUBLIC_JWK: JsonWebKey = {
  key_ops: ['verify'],
  ext: true,
  kty: 'EC',
  x: 'ygRZI8vJ9b47w84vOwETEFNyu1HsXDt7MAnomTiPh-E',
  y: 'PeaXts8_IKttO1O_YsK9GlE9Oth2q8le3mefijt5m0g',
  crv: 'P-256',
};

// Kunci privat penandatanganan terenkripsi AES-GCM (PBKDF2 SHA-256) — hanya dapat dibuka dengan Kata Sandi Master Pemilik
export const ENCRYPTED_ISSUER_KEY: EncryptedIssuerKey = {
  v: 1,
  iter: 120000,
  salt: '8Q5nTantX-ZBLM-ahdbVYw',
  iv: '1YqOv2ktsER7gQOO',
  ct: 'tZbxfJnTyOB9O8bd5_-5TnecwdbDke0_MjJzz9ssurGux4N8TeMRvNEUmKfip_ELq61G-mNrlwrjXzkZ874qEgmSaKKpH9md62w-eSckU8zk82L8fcbBhU4bJ4_Ilvm_dFSkgYOf2gV8h_vWo_F4xNS9z9oo8u4LbhbkOmgYQ7G2Epq0LJOGYLq2J7Y51Udw3OzWPT96ajdJKFxNMPO_z9AQ3TQNm9wHVdyd2y8-FBxBSBR1-gASo6Iy0A12bbewmpDy1AO0bx5rXW-coU4mPGDjWHZdQQzNkiKnuqRN',
};

export interface StoredPasswordHash {
  v: 1;
  iter: number;
  salt: string;
  hash: string;
}

export interface PasswordStrengthReport {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  valid: boolean;
  message: string | null;
}

export interface StoredOfflineLicense {
  code: string;
  npsn: string;
  schoolName?: string;
  expiresAt: string | null;
  activatedAt: string;
  passwordHash?: StoredPasswordHash;
}

export type LicenseVerificationResult =
  | {
      valid: true;
      npsn: string;
      expiresAt: string | null;
      code: string;
    }
  | {
      valid: false;
      reason: string;
    };

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API tidak tersedia di lingkungan ini.');
  }
  return subtle;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function normalizeNpsn(input: string): string {
  const cleaned = String(input || '').trim();
  const digits = cleaned.replace(/\D+/g, '');
  return digits || cleaned.toUpperCase();
}

export function isValidNpsnFormat(npsn: string): boolean {
  return /^\d{8}$/.test(normalizeNpsn(npsn));
}

function getTodayIsoDate(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parseActivationCode(rawCode: string): {
  normalizedCode: string;
  npsn: string;
  expTag: string;
  expiresAt: string | null;
  signatureBytes: Uint8Array;
} | null {
  const compact = String(rawCode || '').replace(/\s+/g, '');
  const match = /^sibos-([a-zA-Z0-9]+)-(perm|\d{8})-([A-Za-z0-9_-]+)$/i.exec(compact);
  if (!match) return null;

  const npsn = normalizeNpsn(match[1]);
  const rawExp = match[2].toUpperCase();
  const sigStr = match[3];

  let expiresAt: string | null = null;
  if (rawExp !== 'PERM') {
    const yyyy = rawExp.slice(0, 4);
    const mm = rawExp.slice(4, 6);
    const dd = rawExp.slice(6, 8);
    const mNum = Number(mm);
    const dNum = Number(dd);
    if (mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) return null;
    expiresAt = `${yyyy}-${mm}-${dd}`;
  }

  let signatureBytes: Uint8Array;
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
    signatureBytes,
  };
}

const SHORT_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function isValidIsoDateParts(yyyy: string, mm: string, dd: string): boolean {
  const yNum = Number(yyyy);
  const mNum = Number(mm);
  const dNum = Number(dd);
  if (yNum < 2000 || yNum > 2199 || mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(yNum, mNum - 1, dNum));
  return (
    dt.getUTCFullYear() === yNum &&
    dt.getUTCMonth() === mNum - 1 &&
    dt.getUTCDate() === dNum
  );
}

export function parseShortRegistrationCode(rawCode: string): {
  normalizedCode: string;
  npsn: string;
  expTag: string;
  expiresAt: string | null;
  shortTag: string;
} | null {
  const compact = String(rawCode || '').trim().replace(/\s+/g, '').toUpperCase();
  const permMatch = /^(\d{8})-([23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8})$/.exec(compact);
  if (permMatch) {
    const npsn = permMatch[1];
    const shortTag = permMatch[2];
    return {
      normalizedCode: `${npsn}-${shortTag}`,
      npsn,
      expTag: 'PERM',
      expiresAt: null,
      shortTag,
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
      shortTag,
    };
  }

  return null;
}

export function extractNpsnFromCode(rawCode: string): string | null {
  const shortParsed = parseShortRegistrationCode(rawCode);
  if (shortParsed) return shortParsed.npsn;
  const fullParsed = parseActivationCode(rawCode);
  if (fullParsed) return fullParsed.npsn;
  const prefixMatch = /^\s*(\d{8})\s*-/.exec(String(rawCode || ''));
  return prefixMatch ? prefixMatch[1] : null;
}

async function computeShortRegistrationTag(
  npsn: string,
  expTag: string,
  publicJwk: JsonWebKey = LICENSE_PUBLIC_JWK
): Promise<string> {
  const subtle = getSubtleCrypto();
  const seed = `SIBOSKU|REG|V1|${publicJwk.x || ''}|${publicJwk.y || ''}|${npsn}|${expTag}`;
  const hashBuf = await subtle.digest('SHA-256', new TextEncoder().encode(seed));
  const hashBytes = new Uint8Array(hashBuf);
  let tag = '';
  for (let i = 0; i < 8; i++) {
    tag += SHORT_CODE_ALPHABET[hashBytes[i] & 31];
  }
  return tag;
}

export async function generateShortRegistrationCode(params: {
  npsn: string;
  expiresAt?: string | null;
  publicJwk?: JsonWebKey;
}): Promise<string> {
  const npsn = normalizeNpsn(params.npsn);
  if (!isValidNpsnFormat(npsn)) {
    throw new Error('NPSN harus terdiri dari tepat 8 digit angka.');
  }

  let expTag = 'PERM';
  if (params.expiresAt && params.expiresAt.trim()) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.expiresAt.trim());
    if (!match || !isValidIsoDateParts(match[1], match[2], match[3])) {
      throw new Error('Format tanggal kedaluwarsa harus YYYY-MM-DD yang valid.');
    }
    expTag = `${match[1]}${match[2]}${match[3]}`;
  }

  const tag = await computeShortRegistrationTag(npsn, expTag, params.publicJwk);
  return expTag === 'PERM' ? `${npsn}-${tag}` : `${npsn}-${expTag}-${tag}`;
}

function buildCanonicalPayload(npsn: string, expTag: string): Uint8Array {
  return new TextEncoder().encode(`SIBOSKU|V1|${npsn}|${expTag}`);
}

export async function verifyOfflineActivationCode(
  rawCode: string,
  expectedNpsn?: string,
  options?: {
    publicJwk?: JsonWebKey;
    nowIsoDate?: string;
  }
): Promise<LicenseVerificationResult> {
  const shortParsed = parseShortRegistrationCode(rawCode);
  if (shortParsed) {
    if (expectedNpsn !== undefined && expectedNpsn.trim() !== '') {
      const normExpected = normalizeNpsn(expectedNpsn);
      if (shortParsed.npsn !== normExpected) {
        return {
          valid: false,
          reason: `Kode registrasi ini diterbitkan untuk NPSN ${shortParsed.npsn}, tidak sesuai dengan NPSN ${normExpected}.`,
        };
      }
    }

    const todayIso = options?.nowIsoDate || getTodayIsoDate();
    if (shortParsed.expiresAt && shortParsed.expiresAt < todayIso) {
      return {
        valid: false,
        reason: `Masa berlaku kode registrasi untuk NPSN ${shortParsed.npsn} telah berakhir pada ${shortParsed.expiresAt}.`,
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
          reason: 'Kode registrasi tidak sah atau tidak sesuai dengan NPSN sekolah.',
        };
      }
    } catch {
      return {
        valid: false,
        reason: 'Gagal memverifikasi keaslian kode registrasi di perangkat ini.',
      };
    }

    return {
      valid: true,
      npsn: shortParsed.npsn,
      expiresAt: shortParsed.expiresAt,
      code: shortParsed.normalizedCode,
    };
  }

  const parsed = parseActivationCode(rawCode);
  if (!parsed) {
    return {
      valid: false,
      reason: 'Format kode aktivasi tidak valid. Pastikan seluruh kode disalin dengan lengkap.',
    };
  }

  if (expectedNpsn !== undefined && expectedNpsn.trim() !== '') {
    const normExpected = normalizeNpsn(expectedNpsn);
    if (parsed.npsn !== normExpected) {
      return {
        valid: false,
        reason: `Kode aktivasi ini diterbitkan untuk NPSN ${parsed.npsn}, tidak sesuai dengan NPSN ${normExpected}.`,
      };
    }
  }

  const todayIso = options?.nowIsoDate || getTodayIsoDate();
  if (parsed.expiresAt && parsed.expiresAt < todayIso) {
    return {
      valid: false,
      reason: `Masa berlaku kode aktivasi untuk NPSN ${parsed.npsn} telah berakhir pada ${parsed.expiresAt}.`,
    };
  }

  try {
    const subtle = getSubtleCrypto();
    const verifyKey = await subtle.importKey(
      'jwk',
      options?.publicJwk || LICENSE_PUBLIC_JWK,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const payload = buildCanonicalPayload(parsed.npsn, parsed.expTag);
    const ok = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      toArrayBuffer(parsed.signatureBytes),
      toArrayBuffer(payload)
    );
    if (!ok) {
      return {
        valid: false,
        reason: 'Tanda tangan digital kode aktivasi tidak sah atau telah diubah.',
      };
    }
  } catch {
    return {
      valid: false,
      reason: 'Gagal memverifikasi keaslian kode aktivasi di perangkat ini.',
    };
  }

  return {
    valid: true,
    npsn: parsed.npsn,
    expiresAt: parsed.expiresAt,
    code: parsed.normalizedCode,
  };
}

export async function unlockIssuerSigningKey(
  passphrase: string,
  encrypted: EncryptedIssuerKey = ENCRYPTED_ISSUER_KEY
): Promise<CryptoKey> {
  const trimmed = passphrase.trim();
  if (!trimmed) {
    throw new Error('Kata sandi Master Admin wajib diisi.');
  }

  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(trimmed),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(base64UrlToBytes(encrypted.salt)),
      iterations: encrypted.iter,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  let privJwkRaw: ArrayBuffer;
  try {
    privJwkRaw = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(base64UrlToBytes(encrypted.iv)) },
      aesKey,
      toArrayBuffer(base64UrlToBytes(encrypted.ct))
    );
  } catch {
    throw new Error('Kata sandi Master Admin salah.');
  }

  const privJwk = JSON.parse(new TextDecoder().decode(privJwkRaw)) as JsonWebKey;
  return subtle.importKey('jwk', privJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

export async function generateOfflineActivationCode(params: {
  npsn: string;
  expiresAt?: string | null;
  privateKey: CryptoKey;
}): Promise<string> {
  const npsn = normalizeNpsn(params.npsn);
  if (!isValidNpsnFormat(npsn)) {
    throw new Error('NPSN harus terdiri dari tepat 8 digit angka.');
  }

  let expTag = 'PERM';
  if (params.expiresAt && params.expiresAt.trim()) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.expiresAt.trim());
    if (!match) {
      throw new Error('Format tanggal kedaluwarsa harus YYYY-MM-DD.');
    }
    expTag = `${match[1]}${match[2]}${match[3]}`;
  }

  const subtle = getSubtleCrypto();
  const payload = buildCanonicalPayload(npsn, expTag);
  const sigBuf = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    params.privateKey,
    toArrayBuffer(payload)
  );
  const sigB64u = bytesToBase64Url(new Uint8Array(sigBuf));
  return `SIBOS-${npsn}-${expTag}-${sigB64u}`;
}

export async function generateTestLicenseKeyPair(passphraseForEnc?: string): Promise<{
  publicJwk: JsonWebKey;
  privateKey: CryptoKey;
  encryptedIssuerKey?: EncryptedIssuerKey;
}> {
  const subtle = getSubtleCrypto();
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const publicJwk = await subtle.exportKey('jwk', kp.publicKey);
  if (!passphraseForEnc) {
    return { publicJwk, privateKey: kp.privateKey };
  }

  const privJwk = await subtle.exportKey('jwk', kp.privateKey);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphraseForEnc),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await subtle.deriveKey(
    { name: 'PBKDF2', salt: toArrayBuffer(salt), iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const ctBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    new TextEncoder().encode(JSON.stringify(privJwk))
  );
  return {
    publicJwk,
    privateKey: kp.privateKey,
    encryptedIssuerKey: {
      v: 1,
      iter: 120000,
      salt: bytesToBase64Url(salt),
      iv: bytesToBase64Url(iv),
      ct: bytesToBase64Url(new Uint8Array(ctBuf)),
    },
  };
}

const PASSWORD_PBKDF2_ITERATIONS = 120000;

export function validatePasswordStrength(password: string): PasswordStrengthReport {
  const value = String(password || '');
  const minLength = value.length >= 8;
  const hasUppercase = /[A-Z]/.test(value);
  const hasLowercase = /[a-z]/.test(value);
  const hasNumber = /[0-9]/.test(value);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(value);
  const valid = minLength && hasUppercase && hasLowercase && hasNumber && hasSpecial;

  let message: string | null = null;
  if (!valid) {
    const missing: string[] = [];
    if (!minLength) missing.push('minimal 8 karakter');
    if (!hasUppercase) missing.push('huruf kapital (A–Z)');
    if (!hasLowercase) missing.push('huruf kecil (a–z)');
    if (!hasNumber) missing.push('angka (0–9)');
    if (!hasSpecial) missing.push('karakter unik (misal: @, #, !, $, _ )');
    message = `Password belum memenuhi syarat keamanan: wajib memiliki ${missing.join(', ')}.`;
  }

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    valid,
    message,
  };
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function hashOfflinePassword(password: string): Promise<StoredPasswordHash> {
  const report = validatePasswordStrength(password);
  if (!report.valid) {
    throw new Error(report.message || 'Password tidak memenuhi syarat keamanan.');
  }

  const subtle = getSubtleCrypto();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PASSWORD_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );

  return {
    v: 1,
    iter: PASSWORD_PBKDF2_ITERATIONS,
    salt: bytesToBase64Url(salt),
    hash: bytesToBase64Url(new Uint8Array(bits)),
  };
}

export async function verifyOfflinePassword(
  password: string,
  stored?: StoredPasswordHash | null
): Promise<boolean> {
  if (!password || !stored || stored.v !== 1 || !stored.salt || !stored.hash) {
    return false;
  }

  try {
    const subtle = getSubtleCrypto();
    const saltBytes = base64UrlToBytes(stored.salt);
    const expectedHashBytes = base64UrlToBytes(stored.hash);
    const baseKey = await subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: toArrayBuffer(saltBytes),
        iterations: stored.iter || PASSWORD_PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      baseKey,
      256
    );
    return constantTimeEqual(new Uint8Array(bits), expectedHashBytes);
  } catch {
    return false;
  }
}

function isValidStoredPasswordHash(raw: unknown): raw is StoredPasswordHash {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<StoredPasswordHash>;
  return (
    candidate.v === 1 &&
    typeof candidate.iter === 'number' &&
    candidate.iter > 0 &&
    typeof candidate.salt === 'string' &&
    candidate.salt.length > 0 &&
    typeof candidate.hash === 'string' &&
    candidate.hash.length > 0
  );
}

export const LICENSES_MAP_STORAGE_KEY = 'sibosku_offline_npsn_licenses_v2';

export interface RegisteredSchoolSummary {
  npsn: string;
  schoolName: string;
  hasPassword: boolean;
}

function normalizeStoredLicense(raw: unknown): StoredOfflineLicense | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<StoredOfflineLicense>;
  if (typeof parsed.code !== 'string' || typeof parsed.npsn !== 'string') {
    return null;
  }
  const cleanNpsn = normalizeNpsn(parsed.npsn);
  if (!cleanNpsn) return null;
  return {
    code: parsed.code,
    npsn: cleanNpsn,
    schoolName:
      typeof parsed.schoolName === 'string' && parsed.schoolName.trim()
        ? parsed.schoolName.trim()
        : undefined,
    expiresAt: parsed.expiresAt ?? null,
    activatedAt: parsed.activatedAt || '',
    passwordHash: isValidStoredPasswordHash(parsed.passwordHash)
      ? parsed.passwordHash
      : undefined,
  };
}

export function loadStoredOfflineLicenses(): StoredOfflineLicense[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const map = new Map<string, StoredOfflineLicense>();

    const rawV2 = window.localStorage.getItem(LICENSES_MAP_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const norm = normalizeStoredLicense(item);
          if (norm) map.set(norm.npsn, norm);
        }
      }
    }

    const rawLegacy = window.localStorage.getItem(LICENSE_STORAGE_KEY);
    if (rawLegacy) {
      const legacy = normalizeStoredLicense(JSON.parse(rawLegacy));
      if (legacy && !map.has(legacy.npsn)) {
        map.set(legacy.npsn, legacy);
        window.localStorage.setItem(LICENSES_MAP_STORAGE_KEY, JSON.stringify(Array.from(map.values())));
      }
    }

    return Array.from(map.values());
  } catch {
    return [];
  }
}

export function getStoredOfflineLicense(npsn: string): StoredOfflineLicense | null {
  const cleanNpsn = normalizeNpsn(npsn);
  if (!cleanNpsn) return null;
  return loadStoredOfflineLicenses().find((l) => l.npsn === cleanNpsn) || null;
}

export function listRegisteredOfflineSchools(): RegisteredSchoolSummary[] {
  return loadStoredOfflineLicenses().map((lic) => ({
    npsn: lic.npsn,
    schoolName: lic.schoolName || `Sekolah ${lic.npsn}`,
    hasPassword: Boolean(lic.passwordHash),
  }));
}

export function loadStoredOfflineLicense(): StoredOfflineLicense | null {
  const list = loadStoredOfflineLicenses();
  return list[0] || null;
}

export function saveStoredOfflineLicense(lic: StoredOfflineLicense): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const norm = normalizeStoredLicense(lic);
    if (!norm) return;
    const existing = loadStoredOfflineLicenses().filter((item) => item.npsn !== norm.npsn);
    const next = [...existing, norm];
    window.localStorage.setItem(LICENSES_MAP_STORAGE_KEY, JSON.stringify(next));
    window.localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify(norm));
  } catch {
    // Ignore quota errors
  }
}

export function removeStoredOfflineLicense(npsn: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const cleanNpsn = normalizeNpsn(npsn);
    const next = loadStoredOfflineLicenses().filter((item) => item.npsn !== cleanNpsn);
    window.localStorage.setItem(LICENSES_MAP_STORAGE_KEY, JSON.stringify(next));
    const legacyRaw = window.localStorage.getItem(LICENSE_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = normalizeStoredLicense(JSON.parse(legacyRaw));
      if (legacy?.npsn === cleanNpsn) {
        if (next.length > 0) {
          window.localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify(next[0]));
        } else {
          window.localStorage.removeItem(LICENSE_STORAGE_KEY);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearStoredOfflineLicense(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(LICENSE_STORAGE_KEY);
    window.localStorage.removeItem(LICENSES_MAP_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

