import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

const runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3000),
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  sessionSecret: (process.env.SESSION_SECRET || '').trim() || runtimeFallbackSecret,
  adminInitialEmail: (process.env.ADMIN_INITIAL_EMAIL || '').trim().toLowerCase(),
  adminInitialPassword: (process.env.ADMIN_INITIAL_PASSWORD || '').trim(),
  adminInitialPin: (process.env.ADMIN_INITIAL_PIN || '').trim(),
  adminInitialUsername: (process.env.ADMIN_INITIAL_USERNAME || 'ADM-PRINCIPAL').trim(),
  smtp: {
    host: (process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_SECURE !== 'false',
    user: (process.env.SMTP_USER || '').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    from: (process.env.SMTP_FROM || 'ADOCREDIT BANK <noreply@adocreditbank.com>').trim(),
  },
  zohoSupportEmail: (process.env.ZOHO_SUPPORT_EMAIL || '').trim(),
};

export const isSmtpConfigured = Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);
export const isPostgresConfigured = Boolean(env.databaseUrl);
