import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

export interface ServerPasswordDigest {
  salt: string;
  hash: string;
  algo: 'scrypt-v1';
}

export async function hashServerPassword(password: string): Promise<ServerPasswordDigest> {
  const salt = crypto.randomBytes(16).toString('base64url');
  const derived = (await scryptAsync(password, salt, 32)) as Buffer;
  return {
    salt,
    hash: derived.toString('base64url'),
    algo: 'scrypt-v1',
  };
}

export async function verifyServerPassword(
  password: string,
  salt?: string | null,
  expectedHash?: string | null
): Promise<boolean> {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = (await scryptAsync(password, salt, 32)) as Buffer;
    const expected = Buffer.from(expectedHash, 'base64url');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateSessionToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, tokenHash: hashSessionToken(token) };
}

export function extractBearerToken(headerValue?: string | string[]): string | null {
  if (typeof headerValue !== 'string') return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(headerValue.trim());
  return match ? match[1] : null;
}
