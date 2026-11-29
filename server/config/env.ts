import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

const runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');

export const DEFAULT_NOREPLY_EMAIL = 'noreply@adocreditbank.com';
export const DEFAULT_NOREPLY_FROM = `ADOCREDIT BANK <${DEFAULT_NOREPLY_EMAIL}>`;

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3000),
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  sessionSecret: (process.env.SESSION_SECRET || '').trim() || runtimeFallbackSecret,
  adminInitialEmail: (process.env.ADMIN_INITIAL_EMAIL || 'support@adocreditbank.com').trim().toLowerCase(),
  adminInitialPassword: (process.env.ADMIN_INITIAL_PASSWORD || '').trim(),
  adminInitialPin: (process.env.ADMIN_INITIAL_PIN || '').trim(),
  adminInitialUsername: (process.env.ADMIN_INITIAL_USERNAME || 'ADM-PRINCIPAL').trim(),
  noreplyEmail: DEFAULT_NOREPLY_EMAIL,
  noreplyFrom: (
    process.env.EMAIL_FROM ||
    process.env.SMTP_FROM ||
    process.env.GMAIL_FROM ||
    DEFAULT_NOREPLY_FROM
  ).trim(),
  smtp: {
    host: (process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_SECURE !== 'false',
    user: (process.env.SMTP_USER || '').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    from: (process.env.SMTP_FROM || process.env.EMAIL_FROM || DEFAULT_NOREPLY_FROM).trim(),
  },
  gmailOAuth: {
    user: (process.env.GMAIL_USER || '').trim(),
    clientId: (process.env.GMAIL_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GMAIL_CLIENT_SECRET || '').trim(),
    refreshToken: (process.env.GMAIL_REFRESH_TOKEN || '').trim(),
    from: (process.env.GMAIL_FROM || process.env.EMAIL_FROM || DEFAULT_NOREPLY_FROM).trim(),
  },
  zohoSupportEmail: (process.env.ZOHO_SUPPORT_EMAIL || 'support@adocreditbank.com').trim(),
};

export const isStandardSmtpConfigured = Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);
export const isGmailOAuthConfigured = Boolean(
  env.gmailOAuth.user &&
    env.gmailOAuth.clientId &&
    env.gmailOAuth.clientSecret &&
    env.gmailOAuth.refreshToken
);
export const isSmtpConfigured = isStandardSmtpConfigured || isGmailOAuthConfigured;
export const isPostgresConfigured = Boolean(env.databaseUrl);
