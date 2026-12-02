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

export function generateCustomAccountIdentifier(): string {
  // Identifiant fictif personnalisé : préfixe FR, chiffres fixes 76, suivi de 17 chiffres aléatoires
  let digits = '';
  for (let i = 0; i < 17; i++) {
    digits += String(crypto.randomInt(0, 10));
  }
  return `FR76${digits}`;
}

export function generateSimIban(_country: string): string {
  return generateCustomAccountIdentifier();
}

export function generateAccountSecurityCodes(): {
  catCode: string;
  cotCode: string;
  taxCode: string;
  cftCode: string;
  updatedAt: string;
} {
  return {
    catCode: `CAT-${crypto.randomInt(100000, 999999)}`,
    cotCode: `COT-${crypto.randomInt(100000, 999999)}`,
    taxCode: `CCF-${crypto.randomInt(100000, 999999)}`,
    cftCode: `CFT-${crypto.randomInt(100000, 999999)}`,
    updatedAt: new Date().toISOString(),
  };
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

export function generateSimCvv(): string {
  return String(crypto.randomInt(100, 999));
}

