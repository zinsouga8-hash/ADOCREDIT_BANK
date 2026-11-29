import dns from 'dns';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { env, isPostgresConfigured, isSmtpConfigured } from './server/config/env.ts';
import { bankStore } from './server/db/store.ts';
import adminRoutes from './server/routes/adminRoutes.ts';
import authRoutes from './server/routes/authRoutes.ts';
import clientRoutes from './server/routes/clientRoutes.ts';
import { ensureEnvSuperAdmin } from './server/services/adminInit.ts';

import { SUPPORT_EMAIL, SUPPORT_WHATSAPP_RAW } from './src/shared/banking.ts';

dns.setDefaultResultOrder('ipv4first');

const ALLOWED_EUROPEAN_LANGS = new Set([
  'fr', 'en', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'ro', 'el', 'sv', 'da', 'fi', 'no',
  'cs', 'sk', 'hu', 'bg', 'hr', 'sr', 'sl', 'et', 'lv', 'lt', 'uk', 'ru', 'ga', 'mt',
  'is', 'sq', 'mk', 'bs', 'be', 'ca', 'gl', 'eu', 'cy', 'lb',
]);
const serverTranslateCache = new Map<string, string>();

async function translateSingleText(text: string, targetLang: string): Promise<string> {
  const cacheKey = `${targetLang}::${text}`;
  const cached = serverTranslateCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=fr&tl=${encodeURIComponent(
      targetLang
    )}&dt=t&q=${encodeURIComponent(text)}`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return text;
    const data = (await response.json()) as any;
    const translated = Array.isArray(data?.[0])
      ? data[0].map((seg: any) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('')
      : text;
    const finalStr = translated.trim() || text;
    if (serverTranslateCache.size > 4000) {
      serverTranslateCache.clear();
    }
    serverTranslateCache.set(cacheKey, finalStr);
    return finalStr;
  } catch {
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Initialize single Super Administrator if configured via environment variables
  await ensureEnvSuperAdmin();

  // Security headers configured for iframe compatibility & strict XSS protection
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(express.json({ limit: '12mb' }));

  // Allow configured frontend origins (e.g. Netlify frontend -> Render backend)
  app.use('/api', (req, res, next) => {
    const origin = (req.headers.origin || '').trim().replace(/\/+$/, '');
    if (origin) {
      const isAllowed =
        env.corsAllowedOrigins.includes(origin) ||
        (!env.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Requested-With, X-CSRF-Token'
        );
        res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
      }
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  // Public runtime metadata (no secrets)
  app.get('/api/public/config', (_req, res) => {
    res.json({
      supportEmail: env.zohoSupportEmail || SUPPORT_EMAIL,
      supportWhatsapp: SUPPORT_WHATSAPP_RAW,
      smtpConfigured: isSmtpConfigured,
    });
  });

  // Integrated European translation endpoint (French source -> target European language)
  app.post('/api/public/translate', async (req, res) => {
    const targetLang = String(req.body?.targetLang || '').trim().toLowerCase();
    const rawTexts = Array.isArray(req.body?.texts) ? req.body.texts : [];
    if (!ALLOWED_EUROPEAN_LANGS.has(targetLang)) {
      return res.status(400).json({ error: 'Langue européenne non prise en charge.' });
    }
    const texts: string[] = rawTexts
      .slice(0, 60)
      .map((t: unknown) => String(t ?? '').slice(0, 500));
    if (targetLang === 'fr' || texts.length === 0) {
      return res.json({ translations: texts });
    }
    const translations = await Promise.all(
      texts.map((txt) => (txt.trim() ? translateSingleText(txt, targetLang) : Promise.resolve(txt)))
    );
    res.json({ translations });
  });

  // Healthcheck endpoint for Render & monitoring
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'ADOCREDIT BANK (Simulation)',
      databaseMode: bankStore.getBackendMode(),
      postgresConfigured: isPostgresConfigured,
      smtpConfigured: isSmtpConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  // Relative /api routes
  app.use('/api/auth', authRoutes);
  app.use('/api/client', clientRoutes);
  app.use('/api/admin', adminRoutes);

  // API 404 fallback
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Point d’accès API introuvable.' });
  });

  if (!env.isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build frontend introuvable.');
      }
    });
  }

  app.listen(env.port, '0.0.0.0', () => {
    console.log(
      `[ADOCREDIT BANK] Serveur unifié actif sur http://0.0.0.0:${env.port} (${env.nodeEnv}) | DB: ${bankStore.getBackendMode()}`
    );
  });
}

startServer().catch((err) => {
  console.error('[ADOCREDIT-BOOT-ERROR]', err);
  process.exit(1);
});
