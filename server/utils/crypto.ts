import crypto from 'crypto';
import { env } from '../config/env.ts';

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`scrypt:${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = storedHash.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return resolve(false);
    }
    const [, salt, keyHex] = parts;
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      const keyBuf = Buffer.from(keyHex, 'hex');
      if (keyBuf.length !== derivedKey.length) return resolve(false);
      resolve(crypto.timingSafeEqual(keyBuf, derivedKey));
    });
  });
}

export function hashToken(raw: string): string {
  return crypto.createHmac('sha256', env.sessionSecret).update(raw).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(36).toString('base64url');
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function generateNumericOtp(digits = 6): string {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits) - 1;
  return String(crypto.randomInt(min, max + 1));
}

export function signEmailVerificationToken(email: string): string {
  const cleanEmail = email.trim().toLowerCase();
  const exp = Date.now() + 30 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ email: cleanEmail, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', env.sessionSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyEmailVerificationToken(token: string, expectedEmail: string): boolean {
  try {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return false;
    const expectedSig = crypto.createHmac('sha256', env.sessionSecret).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      email: string;
      exp: number;
    };
    if (parsed.exp <= Date.now()) return false;
    return parsed.email === expectedEmail.trim().toLowerCase();
  } catch {
    return false;
  }
}

export function generateRef(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${datePart}-${rand}`;
}

export function generateSimAccountNumber(): string {
  const num = crypto.randomInt(10000000, 99999999);
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ADOC-${num}-${suffix}`;
}

export function generateSimIban(country: string): string {
  const prefix = country === 'Île Maurice' ? 'MU00' : 'FR00';
  const branch = String(crypto.randomInt(10000, 99999));
  const acct = String(crypto.randomInt(1000000000, 9999999999));
  return `${prefix}ADOC${branch}${acct}`;
}

export function generateSimMaskedPan(): string {
  // Format strictement non réel — aucun PAN bancaire valide
  const last4 = String(crypto.randomInt(1000, 9999));
  return `ADOC •••• •••• ${last4}`;
}

export function generateSimExpiry(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = String((now.getFullYear() + 4) % 100).padStart(2, '0');
  return `${month}/${year}`;
}
