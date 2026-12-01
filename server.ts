import dns from 'dns';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { z } from 'zod';
import { env, isPostgresConfigured, isSmtpConfigured } from './server/config/env.ts';
import { bankStore } from './server/db/store.ts';
import { createRateLimiter, getClientMeta, verifyCsrfHeader } from './server/middleware/security.ts';
import adminRoutes from './server/routes/adminRoutes.ts';
import authRoutes from './server/routes/authRoutes.ts';
import clientRoutes from './server/routes/clientRoutes.ts';
import { ensureEnvSuperAdmin } from './server/services/adminInit.ts';
import { sendInstitutionalNotification } from './server/services/emailService.ts';
import { generateRef } from './server/utils/crypto.ts';

import {
  CurrencyCode,
  FINANCING_OFFERS,
  FINANCING_OFFER_RATES,
  SUPPORT_EMAIL,
  SUPPORT_WHATSAPP_RAW,
  computeMonthlyLoanPaymentCents,
  formatMoney,
} from './src/shared/banking.ts';

dns.setDefaultResultOrder('ipv4first');

const publicLoanLimiter = createRateLimiter({
  keyPrefix: 'public-loan',
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Trop de demandes envoyées. Veuillez patienter quelques minutes.',
});

const publicLoanSchema = z.object({
  fullName: z.string().trim().min(2, 'Nom complet requis').max(140),
  email: z.string().trim().email('Adresse e-mail invalide').max(200),
  phone: z.string().trim().min(6, 'Numéro de téléphone requis').max(40),
  offerId: z.enum(['personal', 'auto', 'mortgage', 'student', 'business']),
  amount: z.number().positive('Montant invalide').max(50_000_000),
  monthlyIncome: z.number().positive('Veuillez renseigner votre revenu mensuel.').max(50_000_000),
  currency: z.enum(['EUR', 'USD', 'GBP', 'CHF', 'MUR']).default('EUR'),
  durationMonths: z.number().int().min(3).max(360),
  message: z.string().trim().max(800).optional().default(''),
});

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

  // Public loan simulator request (no client account required)
  app.post('/api/public/loan-requests', verifyCsrfHeader, publicLoanLimiter, async (req, res) => {
    try {
      const parsed = publicLoanSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données de demande invalides.' });
      }
      const d = parsed.data;
      const offer = FINANCING_OFFERS.find((o) => o.id === d.offerId) || FINANCING_OFFERS[0];
      const rateConfig = FINANCING_OFFER_RATES[offer.id] || FINANCING_OFFER_RATES.personal;
      const amountCents = Math.round(d.amount * 100);
      const monthlyIncomeCents = Math.round(d.monthlyIncome * 100);
      const estimatedMonthlyCents = computeMonthlyLoanPaymentCents(
        amountCents,
        rateConfig.annualRatePercent,
        d.durationMonths
      );
      const reference = generateRef('PRET');

      const record = await bankStore.createPublicLoanRequest({
        reference,
        fullName: d.fullName,
        email: d.email.toLowerCase(),
        phone: d.phone,
        offerId: offer.id,
        offerTitle: offer.title,
        amountCents,
        monthlyIncomeCents,
        currency: d.currency as CurrencyCode,
        durationMonths: d.durationMonths,
        annualRatePercent: rateConfig.annualRatePercent,
        estimatedMonthlyCents,
        message: d.message || '',
        status: 'new',
      });

      const meta = getClientMeta(req);
      await bankStore.recordAuditLog({
        actorUserId: null,
        actorEmail: record.email,
        action: 'public.loan_request_created',
        operationType: 'financing',
        outcome: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: {
          reference: record.reference,
          offerId: record.offerId,
          amountCents: record.amountCents,
          monthlyIncomeCents: record.monthlyIncomeCents,
          currency: record.currency,
          durationMonths: record.durationMonths,
        },
      });

      const superAdmin = await bankStore.getSingleSuperAdmin();
      if (superAdmin) {
        await bankStore.createNotification({
          userId: superAdmin.id,
          category: 'financing',
          title: `Nouvelle demande de prêt visiteur (${record.reference})`,
          message: `${record.fullName} (${record.email} / ${record.phone}) — ${record.offerTitle} : ${formatMoney(record.amountCents, record.currency)} sur ${record.durationMonths} mois · Revenu mensuel déclaré : ${formatMoney(record.monthlyIncomeCents, record.currency)}.`,
          emailSent: false,
        });
      }

      const supportEmail = env.zohoSupportEmail || SUPPORT_EMAIL;
      void Promise.allSettled([
        sendInstitutionalNotification({
          to: supportEmail,
          replyTo: record.email,
          subject: `ADOCREDIT BANK — Nouvelle demande de prêt visiteur (${record.reference})`,
          title: `Demande de prêt enregistrée depuis l'accueil (${record.reference})`,
          paragraphs: [
            `Un visiteur a soumis une simulation et demande de prêt sans compte client sur adocreditbank.online.`,
            record.message ? `Précisions du demandeur : ${record.message}` : 'Aucun commentaire additionnel.',
          ],
          summaryRows: [
            { label: 'Référence', value: record.reference },
            { label: 'Demandeur', value: record.fullName },
            { label: 'E-mail', value: record.email },
            { label: 'Téléphone', value: record.phone },
            { label: 'Revenu mensuel déclaré', value: formatMoney(record.monthlyIncomeCents, record.currency) },
            { label: 'Type de prêt', value: record.offerTitle },
            { label: 'Montant souhaité', value: formatMoney(record.amountCents, record.currency) },
            { label: 'Durée', value: `${record.durationMonths} mois` },
            { label: 'Taux d’intérêt fixe', value: `${record.annualRatePercent.toFixed(2).replace('.', ',')} %` },
            { label: 'Mensualité indicative', value: formatMoney(record.estimatedMonthlyCents, record.currency) },
          ],
        }),
        sendInstitutionalNotification({
          to: record.email,
          subject: `ADOCREDIT BANK — Confirmation de votre demande de prêt (${record.reference})`,
          title: 'Demande de financement bien enregistrée',
          paragraphs: [
            `Bonjour ${record.fullName},`,
            `Nous avons bien enregistré votre simulation et demande de prêt (${record.reference}). Un conseiller ADOCREDIT BANK vous recontactera prochainement par e-mail ou par téléphone.`,
          ],
          summaryRows: [
            { label: 'Référence', value: record.reference },
            { label: 'Offre', value: record.offerTitle },
            { label: 'Montant', value: formatMoney(record.amountCents, record.currency) },
            { label: 'Durée', value: `${record.durationMonths} mois` },
            { label: 'Taux d’intérêt fixe', value: `${record.annualRatePercent.toFixed(2).replace('.', ',')} %` },
            { label: 'Mensualité indicative', value: formatMoney(record.estimatedMonthlyCents, record.currency) },
            { label: 'Revenu mensuel déclaré', value: formatMoney(record.monthlyIncomeCents, record.currency) },
            { label: 'Téléphone de contact', value: record.phone },
          ],
        }),
      ]);

      res.status(201).json({
        loanRequest: record,
        message: `Votre demande de prêt (${record.reference}) a bien été transmise à nos conseillers. Vous serez recontacté au ${record.phone} ou par e-mail à ${record.email}.`,
      });
    } catch (err) {
      console.error('[PUBLIC-LOAN-REQUEST-ERROR]', err);
      res.status(500).json({ error: 'Impossible d’enregistrer votre demande de prêt pour le moment.' });
    }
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
