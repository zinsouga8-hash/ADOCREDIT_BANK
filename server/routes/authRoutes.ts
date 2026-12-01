import { Router } from 'express';
import path from 'path';
import { z } from 'zod';
import {
  CurrencyCode,
  KYC_ALLOWED_MIME_TYPES,
  KYC_ID_DOCUMENT_LABELS,
  KYC_MAX_FILE_BYTES,
  REGISTRATION_RECEIVED_MESSAGE,
} from '../../src/shared/banking.ts';
import { env, isSmtpConfigured } from '../config/env.ts';
import { bankStore } from '../db/store.ts';
import type { KycDocumentRecord } from '../db/types.ts';
import { AuthRequest, requireAuth, sanitizeUser } from '../middleware/auth.ts';
import { createRateLimiter, getClientMeta, verifyCsrfHeader } from '../middleware/security.ts';
import {
  buildInstitutionalEmailHtml,
  sendBankEmail,
  sendInstitutionalNotification,
} from '../services/emailService.ts';
import {
  generateCsrfToken,
  generateCustomAccountIdentifier,
  generateNumericOtp,
  generateRef,
  generateSessionToken,
  generateSimAccountNumber,
  hashPassword,
  hashToken,
  signEmailVerificationToken,
  verifyEmailVerificationToken,
  verifyPassword,
} from '../utils/crypto.ts';
import { clearSessionCookie, setSessionCookie } from '../utils/sessionCookie.ts';

const router = Router();

const authLimiter = createRateLimiter({
  keyPrefix: 'auth',
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  message: 'Trop de tentatives d’authentification. Veuillez patienter quelques minutes.',
});

const otpLimiter = createRateLimiter({
  keyPrefix: 'otp',
  windowMs: 10 * 60 * 1000,
  maxRequests: 25,
  message: 'Trop de requêtes OTP. Veuillez patienter avant de réessayer.',
});

// -----------------------------------------------------------------------------
// 1. PRE-REGISTRATION EMAIL OTP FLOW
// -----------------------------------------------------------------------------
const requestPreOtpSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide').max(200),
});

router.post('/register/request-email-otp', verifyCsrfHeader, otpLimiter, async (req, res) => {
  try {
    const parsed = requestPreOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Adresse e-mail invalide.' });
    }
    if (!isSmtpConfigured) {
      return res.status(503).json({
        error:
          "Le service d'envoi d'e-mails n'est pas configuré sur le serveur. Veuillez configurer RESEND_API_KEY (recommandé) ou SMTP dans Render.",
      });
    }

    const settings = await bankStore.getSystemSettings();
    if (!settings.allowNewRegistrations) {
      return res.status(403).json({ error: 'Les nouvelles inscriptions sont temporairement suspendues.' });
    }

    const email = parsed.data.email.toLowerCase();
    const meta = getClientMeta(req);

    const existing = await bankStore.getUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    }

    const latest = await bankStore.getLatestOtpByEmail(email, 'email_verification');
    if (latest) {
      const elapsedSec = (Date.now() - new Date(latest.createdAt).getTime()) / 1000;
      if (elapsedSec < 30) {
        return res.status(429).json({
          error: `Veuillez patienter ${Math.ceil(30 - elapsedSec)} secondes avant de demander un nouveau code.`,
        });
      }
    }

    const otp = generateNumericOtp(6);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const otpRecord = await bankStore.createOtpCode({
      userId: null,
      email,
      purpose: 'email_verification',
      codeHash: hashToken(otp),
      expiresAt,
      maxAttempts: 5,
    });

    const emailRes = await sendBankEmail({
      to: email,
      subject: 'ADOCREDIT BANK — Code de vérification de votre adresse e-mail',
      text: `Bonjour, votre code OTP de vérification ADOCREDIT BANK est : ${otp} (valide 10 minutes).`,
      html: buildInstitutionalEmailHtml(
        'Vérification de votre adresse e-mail',
        [
          'Bonjour,',
          'Vous avez initié une demande d’ouverture de compte client auprès d’ADOCREDIT BANK.',
          'Veuillez saisir le code à usage unique ci-dessous (valide 10 minutes) pour confirmer votre adresse e-mail et accéder au formulaire d’inscription :',
        ],
        otp
      ),
    });

    if (!emailRes.sent) {
      await bankStore.consumeOtp(otpRecord.id).catch(() => {});
      await bankStore
        .recordAuditLog({
          actorUserId: null,
          actorEmail: email,
          action: 'user.register_request_otp',
          operationType: 'auth',
          outcome: 'error',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          detailsJson: { smtpMode: emailRes.mode },
        })
        .catch(() => {});
      return res.status(502).json({
        error:
          emailRes.error ||
          "L'envoi de l'e-mail de vérification a échoué. Vérifiez RESEND_API_KEY ou la configuration SMTP.",
      });
    }

    await bankStore
      .recordAuditLog({
        actorUserId: null,
        actorEmail: email,
        action: 'user.register_request_otp',
        operationType: 'auth',
        outcome: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: { smtpMode: emailRes.mode },
      })
      .catch(() => {});

    res.status(200).json({
      message: 'Un code de vérification à 6 chiffres vient d’être envoyé à votre adresse e-mail.',
      email,
      smtpMode: emailRes.mode,
    });
  } catch (err: any) {
    console.error('[AUTH-PRE-OTP-ERROR]', err);
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    if (
      ['ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'ENETUNREACH', 'EHOSTUNREACH', '28P01'].includes(code) ||
      msg.includes('timeout') ||
      msg.includes('connect')
    ) {
      return res.status(503).json({
        error:
          "Connexion à la base de données impossible. Vérifiez votre variable DATABASE_URL (utilisez l'URI Pooler Supabase).",
      });
    }
    res.status(500).json({ error: 'Impossible d’envoyer le code de vérification.' });
  }
});

const verifyOtpSchema = z.object({
  email: z.string().trim().email(),
  otp: z.string().trim().regex(/^\d{6}$/, 'Le code OTP doit contenir 6 chiffres.'),
});

router.post('/register/verify-email-otp', verifyCsrfHeader, otpLimiter, async (req, res) => {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Code OTP invalide.' });
    }
    const email = parsed.data.email.toLowerCase();
    const { otp } = parsed.data;
    const meta = getClientMeta(req);

    const existing = await bankStore.getUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    }

    const record = await bankStore.getLatestOtpByEmail(email, 'email_verification');
    if (!record) {
      return res.status(400).json({ error: 'Aucun code OTP actif pour cette adresse. Veuillez en demander un nouveau.' });
    }
    if (new Date(record.expiresAt).getTime() <= Date.now()) {
      await bankStore.consumeOtp(record.id);
      return res.status(400).json({ error: 'Ce code OTP a expiré. Veuillez en demander un nouveau.' });
    }
    if (record.attempts >= record.maxAttempts) {
      await bankStore.consumeOtp(record.id);
      return res.status(429).json({ error: 'Nombre maximal de tentatives atteint. Demandez un nouveau code.' });
    }

    if (hashToken(otp) !== record.codeHash) {
      const attempts = await bankStore.incrementOtpAttempts(record.id);
      const remaining = Math.max(0, record.maxAttempts - attempts);
      if (remaining === 0) {
        await bankStore.consumeOtp(record.id);
      }
      await bankStore.recordAuditLog({
        actorUserId: null,
        actorEmail: email,
        action: 'user.register_verify_otp',
        operationType: 'auth',
        outcome: 'denied',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: { remainingAttempts: remaining },
      });
      return res.status(400).json({
        error: `Code OTP incorrect. Tentatives restantes : ${remaining}.`,
      });
    }

    await bankStore.consumeOtp(record.id);
    const verificationToken = signEmailVerificationToken(email);

    await bankStore.recordAuditLog({
      actorUserId: null,
      actorEmail: email,
      action: 'user.register_verify_otp',
      operationType: 'auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {},
    });

    res.json({
      message: 'Adresse e-mail confirmée avec succès. Vous pouvez compléter votre dossier.',
      email,
      verificationToken,
    });
  } catch (err) {
    console.error('[AUTH-VERIFY-PRE-OTP-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la vérification du code OTP.' });
  }
});

const kycFileInputSchema = z.object({
  fileName: z.string().trim().min(1, 'Nom de fichier requis').max(180),
  mimeType: z.enum(KYC_ALLOWED_MIME_TYPES, {
    error: 'Format accepté : JPG, PNG, WEBP ou PDF.',
  }),
  base64Data: z.string().min(16, 'Contenu du document requis').max(6_500_000, 'Fichier trop volumineux (4 Mo max).'),
});

function sanitizeKycFilename(raw: string, mimeType: string): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  if (base && base !== '.' && base !== '..') return base;
  const ext =
    mimeType === 'application/pdf'
      ? 'pdf'
      : mimeType === 'image/png'
      ? 'png'
      : mimeType === 'image/webp'
      ? 'webp'
      : 'jpg';
  return `document.${ext}`;
}

function matchesMimeSignature(buf: Buffer, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf.length >= 8 &&
      buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

function validateAndNormalizeKycFile(
  input: z.infer<typeof kycFileInputSchema>,
  label: string
): KycDocumentRecord {
  const stripped = input.base64Data.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    throw new Error(`${label} : encodage du document invalide.`);
  }
  const buf = Buffer.from(stripped, 'base64');
  if (buf.length === 0 || buf.length > KYC_MAX_FILE_BYTES) {
    throw new Error(`${label} : la taille du fichier doit être inférieure ou égale à 4 Mo.`);
  }
  if (!matchesMimeSignature(buf, input.mimeType)) {
    throw new Error(`${label} : le contenu du fichier ne correspond pas à un document JPG, PNG, WEBP ou PDF valide.`);
  }
  return {
    fileName: sanitizeKycFilename(input.fileName, input.mimeType),
    mimeType: input.mimeType,
    sizeBytes: buf.length,
    base64Data: buf.toString('base64'),
    uploadedAt: new Date().toISOString(),
  };
}

const completeRegistrationSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide').max(200),
  verificationToken: z.string().min(10, 'Validation e-mail requise'),
  firstName: z.string().trim().min(2, 'Prénom requis').max(80),
  lastName: z.string().trim().min(2, 'Nom requis').max(80),
  phone: z.string().trim().min(6, 'Numéro de téléphone requis').max(35),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de naissance invalide (AAAA-MM-JJ)'),
  country: z.string().trim().min(2, 'Pays requis').max(80),
  address: z.string().trim().min(4, 'Adresse requise').max(240),
  password: z
    .string()
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères')
    .max(128),
  pin: z.string().trim().regex(/^\d{6}$/, 'Le code PIN doit contenir exactement 6 chiffres'),
  preferredCurrency: z.enum(['EUR', 'USD', 'GBP', 'CHF', 'MUR']).default('EUR'),
  idDocumentType: z.enum(['national_id', 'passport', 'driver_license'], {
    error:
      "Veuillez sélectionner le type de pièce d'identité (carte nationale, passeport ou permis de conduire).",
  }),
  idDocument: kycFileInputSchema,
  proofOfAddress: kycFileInputSchema.optional().nullable(),
});

router.post('/register/complete', verifyCsrfHeader, authLimiter, async (req, res) => {
  try {
    const settings = await bankStore.getSystemSettings();
    if (!settings.allowNewRegistrations) {
      return res.status(403).json({ error: 'Les nouvelles inscriptions sont temporairement suspendues.' });
    }

    const parsed = completeRegistrationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides.' });
    }
    const data = parsed.data;
    const email = data.email.toLowerCase();
    const meta = getClientMeta(req);

    let normalizedIdDoc: KycDocumentRecord;
    let normalizedAddressDoc: KycDocumentRecord | null = null;
    try {
      normalizedIdDoc = validateAndNormalizeKycFile(data.idDocument, "Pièce d'identité");
      if (data.proofOfAddress) {
        normalizedAddressDoc = validateAndNormalizeKycFile(
          data.proofOfAddress,
          'Justificatif de domicile'
        );
      }
    } catch (fileErr: any) {
      return res.status(400).json({ error: fileErr?.message || 'Document justificatif invalide.' });
    }

    if (!verifyEmailVerificationToken(data.verificationToken, email)) {
      return res.status(403).json({
        error: 'La vérification de votre adresse e-mail a expiré. Veuillez valider un nouveau code OTP.',
      });
    }

    const existing = await bankStore.getUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    }

    const passwordHash = await hashPassword(data.password);
    const pinHash = await hashPassword(data.pin);
    const clientCode = generateRef('CLI');
    const user = await bankStore.createUser({
      clientCode,
      firstName: data.firstName,
      lastName: data.lastName,
      email,
      phone: data.phone,
      birthDate: data.birthDate,
      country: data.country,
      address: data.address,
      passwordHash,
      pinHash,
      preferredCurrency: data.preferredCurrency as CurrencyCode,
      emailVerified: true,
      status: 'pending_approval',
      kycData: {
        idDocumentType: data.idDocumentType,
        idDocument: normalizedIdDoc,
        proofOfAddress: normalizedAddressDoc,
      },
      roles: ['client'],
    });

    const currency = user.preferredCurrency || 'EUR';
    const account = await bankStore.createAccount({
      userId: user.id,
      accountNumber: generateSimAccountNumber(),
      ibanSim: generateCustomAccountIdentifier(),
      accountType: 'checking',
      currency,
      label: `Compte courant principal (${currency})`,
      initialBalanceCents: 0,
      status: 'pending_approval',
    });

    const clientMailRes = await sendInstitutionalNotification({
      to: user.email,
      subject: "ADOCREDIT BANK — Demande d'inscription reçue",
      title: "Demande d'ouverture de compte enregistrée",
      paragraphs: [
        `Bonjour ${user.firstName} ${user.lastName},`,
        REGISTRATION_RECEIVED_MESSAGE,
        "Vous pouvez dès à présent vous connecter à votre espace personnel pour consulter votre dossier. Une fois votre demande approuvée puis activée par notre service administratif, toutes vos opérations seront débloquées.",
      ],
      summaryRows: [
        { label: 'Identifiant client', value: user.clientCode },
        { label: 'Titulaire', value: `${user.firstName} ${user.lastName}` },
        { label: 'Compte attribué', value: `${account.accountNumber} (${account.currency})` },
        { label: 'Solde initial', value: `0,00 ${account.currency}` },
        { label: 'Identifiant de compte (fictif)', value: account.ibanSim },
        { label: "Pièce d'identité", value: KYC_ID_DOCUMENT_LABELS[data.idDocumentType] },
        { label: 'Statut du dossier', value: "En attente d'approbation" },
      ],
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'account',
      title: "Demande d'inscription reçue",
      message: REGISTRATION_RECEIVED_MESSAGE,
      emailSent: clientMailRes.sent,
    });

    const superAdmin = await bankStore.getSingleSuperAdmin();
    if (superAdmin) {
      await bankStore.createNotification({
        userId: superAdmin.id,
        category: 'admin',
        title: `Nouvelle inscription client (${user.clientCode})`,
        message: `${user.firstName} ${user.lastName} (${user.email}) — ${user.country} attend l'approbation administrative.`,
        emailSent: false,
      });
    }

    if (isSmtpConfigured) {
      await sendInstitutionalNotification({
        to: env.zohoSupportEmail || 'support@adocreditbank.online',
        subject: `ADOCREDIT BANK — Nouvelle demande d'inscription (${user.clientCode})`,
        title: "Nouvelle demande d'ouverture de compte à examiner",
        paragraphs: [
          "Une nouvelle demande d'inscription client vient d'être soumise avec pièce d'identité et attend la validation du Super Administrateur.",
        ],
        summaryRows: [
          { label: 'Identifiant client', value: user.clientCode },
          { label: 'Nom complet', value: `${user.firstName} ${user.lastName}` },
          { label: 'E-mail', value: user.email },
          { label: 'Pays', value: user.country },
          { label: 'Devise choisie', value: currency },
          { label: "Pièce d'identité", value: KYC_ID_DOCUMENT_LABELS[data.idDocumentType] },
          {
            label: 'Justificatif de domicile',
            value: normalizedAddressDoc ? 'Fourni' : 'Non fourni (optionnel)',
          },
          { label: 'Statut', value: "En attente d'approbation" },
        ],
      });
    }

    const rawToken = generateSessionToken();
    const csrfToken = generateCsrfToken();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await bankStore.createSession({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      csrfToken,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      expiresAt,
    });

    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'user.register_complete',
      operationType: 'auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {
        country: user.country,
        preferredCurrency: user.preferredCurrency,
        idDocumentType: data.idDocumentType,
        hasProofOfAddress: Boolean(normalizedAddressDoc),
        status: 'pending_approval',
      },
    });

    setSessionCookie(req, res, rawToken, 24 * 60 * 60 * 1000);
    res.status(201).json({
      message: REGISTRATION_RECEIVED_MESSAGE,
      token: rawToken,
      csrfToken,
      user: sanitizeUser(user),
    });
  } catch (err: any) {
    console.error('[AUTH-REGISTER-COMPLETE-ERROR]', err);
    if (err?.message === 'EMAIL_EXISTS') {
      return res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    }
    res.status(500).json({ error: 'Erreur lors de la finalisation de l’ouverture de compte.' });
  }
});

// Legacy post-verify-otp for any existing pending accounts
router.post('/verify-otp', verifyCsrfHeader, otpLimiter, async (req, res) => {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Code invalide.' });
    }
    const { email, otp } = parsed.data;
    const meta = getClientMeta(req);
    const user = await bankStore.getUserByEmail(email);
    if (!user) {
      return res.status(404).json({ error: 'Compte introuvable.' });
    }
    if (user.emailVerified && user.status !== 'pending_verification') {
      return res.status(400).json({ error: 'Adresse e-mail déjà vérifiée. Veuillez vous connecter.' });
    }

    const record = await bankStore.getLatestOtp(user.id, 'email_verification');
    if (!record || new Date(record.expiresAt).getTime() <= Date.now() || record.attempts >= record.maxAttempts) {
      return res.status(400).json({ error: 'Code OTP expiré ou invalide. Demandez un nouveau code.' });
    }
    if (hashToken(otp) !== record.codeHash) {
      const attempts = await bankStore.incrementOtpAttempts(record.id);
      return res.status(400).json({
        error: `Code OTP incorrect. Tentatives restantes : ${Math.max(0, record.maxAttempts - attempts)}.`,
      });
    }

    await bankStore.consumeOtp(record.id);
    const nextStatus = user.status === 'pending_verification' ? 'pending_approval' : user.status;
    const updatedUser = await bankStore.updateUser(user.id, {
      emailVerified: true,
      status: nextStatus,
    });

    const rawToken = generateSessionToken();
    const csrfToken = generateCsrfToken();
    await bankStore.createSession({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      csrfToken,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    });

    setSessionCookie(req, res, rawToken, 24 * 60 * 60 * 1000);
    res.json({
      message: 'Adresse e-mail confirmée avec succès.',
      token: rawToken,
      csrfToken,
      user: sanitizeUser(updatedUser || user),
    });
  } catch (err) {
    console.error('[AUTH-VERIFY-OTP-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la vérification du code OTP.' });
  }
});

router.post('/resend-otp', verifyCsrfHeader, otpLimiter, async (req, res) => {
  try {
    if (!isSmtpConfigured) {
      return res.status(503).json({
        error:
          "Le service d'envoi d'e-mails n'est pas configuré sur le serveur. Veuillez configurer RESEND_API_KEY (recommandé) ou SMTP dans Render.",
      });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const purpose = req.body?.purpose === 'password_reset' ? 'password_reset' : 'email_verification';
    if (!email) return res.status(400).json({ error: 'Adresse e-mail requise.' });

    const user = await bankStore.getUserByEmail(email);
    if (!user) {
      return res.status(404).json({ error: 'Aucun compte trouvé pour cette adresse e-mail.' });
    }

    const latest = await bankStore.getLatestOtp(user.id, purpose);
    if (latest) {
      const elapsedSec = (Date.now() - new Date(latest.createdAt).getTime()) / 1000;
      if (elapsedSec < 45) {
        return res.status(429).json({
          error: `Veuillez patienter ${Math.ceil(45 - elapsedSec)} secondes avant de renvoyer un code.`,
        });
      }
    }

    const otp = generateNumericOtp(6);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const otpRecord = await bankStore.createOtpCode({
      userId: user.id,
      email: user.email,
      purpose,
      codeHash: hashToken(otp),
      expiresAt,
      maxAttempts: 5,
    });

    const mailRes = await sendBankEmail({
      to: user.email,
      subject: 'ADOCREDIT BANK — Nouveau code OTP de vérification',
      text: `Votre nouveau code OTP ADOCREDIT BANK est : ${otp} (valide 10 minutes).`,
      html: buildInstitutionalEmailHtml(
        'Nouveau code de vérification',
        [
          `Bonjour ${user.firstName},`,
          'Voici votre nouveau code OTP à usage unique (valide 10 minutes) :',
        ],
        otp
      ),
    });

    if (!mailRes.sent) {
      await bankStore.consumeOtp(otpRecord.id);
      return res.status(502).json({
        error: mailRes.error || "L'envoi du code par e-mail a échoué.",
      });
    }

    res.json({
      message: 'Un nouveau code de vérification a été envoyé à votre adresse e-mail.',
    });
  } catch (err) {
    console.error('[AUTH-RESEND-OTP-ERROR]', err);
    res.status(500).json({ error: 'Impossible de renvoyer le code OTP.' });
  }
});

// -----------------------------------------------------------------------------
// 2. CLIENT LOGIN (SEPARATE FROM HIDDEN /admin ROUTE)
// -----------------------------------------------------------------------------
const loginSchema = z.object({
  email: z.string().trim().min(3),
  password: z.string().min(1),
  pin: z.string().trim().regex(/^\d{6}$/, 'Le code PIN à 6 chiffres est requis.'),
});

router.post('/login', verifyCsrfHeader, authLimiter, async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Identifiants ou code PIN invalides.' });
    }
    const { email, password, pin } = parsed.data;
    const meta = getClientMeta(req);
    const user = await bankStore.getUserByEmailOrCode(email);

    // Public client login only authenticates client accounts (admin must use dedicated /admin route)
    if (!user || !user.roles.includes('client')) {
      await bankStore.recordAuditLog({
        actorUserId: null,
        actorEmail: email.toLowerCase(),
        action: 'user.login',
        operationType: 'auth',
        outcome: 'denied',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: { reason: 'unknown_or_non_client' },
      });
      return res.status(401).json({ error: 'Identifiant, mot de passe ou code PIN incorrect.' });
    }

    if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
      return res.status(423).json({
        error: 'Compte temporairement verrouillé suite à plusieurs échecs. Réessayez dans quelques minutes.',
      });
    }

    if (user.status === 'rejected') {
      return res.status(403).json({
        error: "Votre demande d'ouverture de compte n'a pas été retenue. Contactez notre service clientèle pour plus d'informations.",
      });
    }

    if (user.status === 'suspended' || user.status === 'disabled') {
      return res.status(403).json({ error: 'Ce compte est suspendu ou désactivé.' });
    }

    const [validPassword, validPin] = await Promise.all([
      verifyPassword(password, user.passwordHash),
      user.pinHash ? verifyPassword(pin, user.pinHash) : Promise.resolve(false),
    ]);
    if (!validPassword || !validPin) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const lockedUntil =
        nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      await bankStore.updateUser(user.id, {
        failedLoginAttempts: nextAttempts,
        lockedUntil,
      });
      await bankStore.recordAuditLog({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'user.login',
        operationType: 'auth',
        outcome: 'denied',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: { failedAttempts: nextAttempts },
      });
      return res.status(401).json({
        error: lockedUntil
          ? 'Trop de tentatives échouées. Compte verrouillé pendant 15 minutes.'
          : 'Identifiant, mot de passe ou code PIN incorrect.',
      });
    }

    await bankStore.updateUser(user.id, {
      failedLoginAttempts: 0,
      lockedUntil: null,
    });

    if (!user.emailVerified || user.status === 'pending_verification') {
      if (!isSmtpConfigured) {
        return res.status(503).json({
          error:
            "Votre adresse e-mail n'est pas encore vérifiée et le service d'envoi d'e-mails n'est pas configuré sur le serveur.",
        });
      }
      const otp = generateNumericOtp(6);
      const otpRecord = await bankStore.createOtpCode({
        userId: user.id,
        email: user.email,
        purpose: 'email_verification',
        codeHash: hashToken(otp),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });
      const mailRes = await sendBankEmail({
        to: user.email,
        subject: 'ADOCREDIT BANK — Code OTP de vérification requis',
        text: `Votre code OTP ADOCREDIT BANK est : ${otp}`,
        html: buildInstitutionalEmailHtml('Vérification e-mail requise', [
          `Bonjour ${user.firstName}, veuillez valider votre adresse e-mail avec ce code OTP :`,
        ], otp),
      });
      if (!mailRes.sent) {
        await bankStore.consumeOtp(otpRecord.id);
        return res.status(502).json({
          error: mailRes.error || "Impossible d'envoyer le code de vérification par e-mail.",
        });
      }
      return res.status(403).json({
        error: 'Votre adresse e-mail doit être vérifiée avant la connexion. Un code a été envoyé à votre boîte e-mail.',
        requiresOtpVerification: true,
        email: user.email,
      });
    }

    const rawToken = generateSessionToken();
    const csrfToken = generateCsrfToken();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    await bankStore.createSession({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      csrfToken,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      expiresAt,
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'security',
      title: 'Nouvelle connexion à votre espace',
      message: `Connexion effectuée le ${new Date().toLocaleString('fr-FR')} depuis ${meta.ipAddress}.`,
      emailSent: false,
    });

    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'user.login',
      operationType: 'auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { roles: user.roles },
    });

    setSessionCookie(req, res, rawToken, 24 * 60 * 60 * 1000);
    res.json({
      token: rawToken,
      csrfToken,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error('[AUTH-LOGIN-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la connexion.' });
  }
});

// -----------------------------------------------------------------------------
// 3. PASSWORD RESET & SESSION MANAGEMENT
// -----------------------------------------------------------------------------
router.post('/forgot-password', verifyCsrfHeader, otpLimiter, async (req, res) => {
  try {
    if (!isSmtpConfigured) {
      return res.status(503).json({
        error:
          "Le service d'envoi d'e-mails n'est pas configuré sur le serveur. Veuillez configurer RESEND_API_KEY (recommandé) ou SMTP dans Render.",
      });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: 'Adresse e-mail requise.' });

    const user = await bankStore.getUserByEmail(email);
    if (!user || !user.roles.includes('client')) {
      return res.json({
        message: 'Si un compte client est associé à cette adresse, un code OTP de réinitialisation a été envoyé.',
      });
    }

    const otp = generateNumericOtp(6);
    const otpRecord = await bankStore.createOtpCode({
      userId: user.id,
      email: user.email,
      purpose: 'password_reset',
      codeHash: hashToken(otp),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });

    const mailRes = await sendBankEmail({
      to: user.email,
      subject: 'ADOCREDIT BANK — Réinitialisation de mot de passe',
      text: `Votre code OTP de réinitialisation ADOCREDIT BANK est : ${otp}`,
      html: buildInstitutionalEmailHtml(
        'Réinitialisation de votre mot de passe',
        [
          `Bonjour ${user.firstName},`,
          'Vous avez demandé la réinitialisation de votre mot de passe. Utilisez le code OTP ci-dessous :',
        ],
        otp
      ),
    });

    if (!mailRes.sent) {
      await bankStore.consumeOtp(otpRecord.id);
      return res.status(502).json({
        error: mailRes.error || "L'envoi du code de réinitialisation par e-mail a échoué.",
      });
    }

    res.json({
      message: 'Un code OTP de réinitialisation a été envoyé à votre adresse e-mail.',
    });
  } catch (err) {
    console.error('[AUTH-FORGOT-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la demande de réinitialisation.' });
  }
});

const resetSchema = z.object({
  email: z.string().trim().email(),
  otp: z.string().trim().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(128),
});

router.post('/reset-password', verifyCsrfHeader, otpLimiter, async (req, res) => {
  try {
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Paramètres de réinitialisation invalides.' });
    }
    const { email, otp, newPassword } = parsed.data;
    const meta = getClientMeta(req);
    const user = await bankStore.getUserByEmail(email);
    if (!user || !user.roles.includes('client')) {
      return res.status(400).json({ error: 'Code ou e-mail invalide.' });
    }

    const record = await bankStore.getLatestOtp(user.id, 'password_reset');
    if (!record || new Date(record.expiresAt).getTime() <= Date.now()) {
      return res.status(400).json({ error: 'Code OTP expiré ou inexistant.' });
    }
    if (record.attempts >= record.maxAttempts) {
      return res.status(429).json({ error: 'Trop de tentatives. Demandez un nouveau code.' });
    }
    if (hashToken(otp) !== record.codeHash) {
      await bankStore.incrementOtpAttempts(record.id);
      return res.status(400).json({ error: 'Code OTP incorrect.' });
    }

    await bankStore.consumeOtp(record.id);
    const passwordHash = await hashPassword(newPassword);
    await bankStore.updateUser(user.id, {
      passwordHash,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    await bankStore.revokeOtherSessions(user.id, '');

    await bankStore.createNotification({
      userId: user.id,
      category: 'security',
      title: 'Mot de passe réinitialisé',
      message: 'Votre mot de passe a été modifié avec succès.',
      emailSent: false,
    });

    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'user.reset_password',
      operationType: 'auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {},
    });

    res.json({ message: 'Mot de passe réinitialisé avec succès. Vous pouvez vous connecter.' });
  } catch (err) {
    console.error('[AUTH-RESET-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la réinitialisation.' });
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({
    user: sanitizeUser(req.user!),
    csrfToken: req.session!.csrfToken,
  });
});

router.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const meta = getClientMeta(req);
    await bankStore.revokeSession(req.session!.id);
    clearSessionCookie(req, res);
    await bankStore.recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'user.logout',
      operationType: 'auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {},
    });
    res.json({ message: 'Déconnexion réussie.' });
  } catch {
    res.status(500).json({ error: 'Erreur lors de la déconnexion.' });
  }
});

router.get('/sessions', requireAuth, async (req: AuthRequest, res) => {
  const sessions = await bankStore.listUserSessions(req.user!.id);
  res.json({
    sessions: sessions.map((s) => ({
      id: s.id,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      isCurrent: s.id === req.session!.id,
    })),
  });
});

router.post('/sessions/:id/revoke', requireAuth, async (req: AuthRequest, res) => {
  const sessions = await bankStore.listUserSessions(req.user!.id);
  const target = sessions.find((s) => s.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'Session introuvable.' });
  await bankStore.revokeSession(target.id);
  res.json({ message: 'Session révoquée.' });
});

const profileUpdateSchema = z.object({
  phone: z.string().trim().min(6).max(35),
  address: z.string().trim().min(4).max(240),
  preferredCurrency: z.enum(['MUR', 'EUR', 'USD', 'GBP', 'CHF']),
});

router.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Informations de profil invalides.' });
  }
  const updated = await bankStore.updateUser(req.user!.id, parsed.data);
  const mailRes = await sendInstitutionalNotification({
    to: req.user!.email,
    subject: 'ADOCREDIT BANK — Mise à jour de votre profil',
    title: 'Modification de vos coordonnées personnelles',
    paragraphs: [
      `Bonjour ${req.user!.firstName},`,
      'Vos coordonnées personnelles associées à votre espace client ADOCREDIT BANK ont été mises à jour.',
    ],
    summaryRows: [
      { label: 'Téléphone', value: parsed.data.phone },
      { label: 'Adresse', value: parsed.data.address },
      { label: 'Devise préférée', value: parsed.data.preferredCurrency },
    ],
  });
  await bankStore.createNotification({
    userId: req.user!.id,
    category: 'security',
    title: 'Profil mis à jour',
    message: 'Vos coordonnées personnelles ont été actualisées.',
    emailSent: mailRes.sent,
  });
  const meta = getClientMeta(req);
  await bankStore.recordAuditLog({
    actorUserId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'user.profile_update',
    operationType: 'profile',
    outcome: 'success',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    detailsJson: parsed.data,
  });
  res.json({ user: sanitizeUser(updated!) });
});

router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(128),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Mot de passe invalide (8 caractères minimum).' });
  }
  const valid = await verifyPassword(parsed.data.currentPassword, req.user!.passwordHash);
  if (!valid) {
    return res.status(400).json({ error: 'Mot de passe actuel incorrect.' });
  }
  const passwordHash = await hashPassword(parsed.data.newPassword);
  await bankStore.updateUser(req.user!.id, { passwordHash });
  await bankStore.revokeOtherSessions(req.user!.id, req.session!.id);
  const mailRes = await sendInstitutionalNotification({
    to: req.user!.email,
    subject: 'ADOCREDIT BANK — Alerte de sécurité : Mot de passe modifié',
    title: 'Modification de votre mot de passe',
    paragraphs: [
      `Bonjour ${req.user!.firstName},`,
      'Le mot de passe de votre espace client ADOCREDIT BANK vient d’être modifié. Toutes vos autres sessions actives ont été déconnectées.',
      "Si vous n'êtes pas à l'origine de cette opération, contactez immédiatement notre service clientèle.",
    ],
  });
  await bankStore.createNotification({
    userId: req.user!.id,
    category: 'security',
    title: 'Mot de passe modifié',
    message: 'Votre mot de passe a été modifié et les autres sessions ont été fermées.',
    emailSent: mailRes.sent,
  });
  res.json({ message: 'Mot de passe mis à jour avec succès.' });
});

router.post('/change-pin', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1, 'Mot de passe actuel requis'),
    currentPin: z.string().trim().regex(/^\d{6}$/, 'Code PIN actuel à 6 chiffres requis').optional(),
    newPin: z.string().trim().regex(/^\d{6}$/, 'Le nouveau code PIN doit contenir exactement 6 chiffres'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Code PIN invalide.' });
  }
  const validPassword = await verifyPassword(parsed.data.currentPassword, req.user!.passwordHash);
  const validPin = req.user!.pinHash
    ? Boolean(parsed.data.currentPin && (await verifyPassword(parsed.data.currentPin, req.user!.pinHash)))
    : true;
  if (!validPassword || !validPin) {
    return res.status(400).json({ error: 'Mot de passe ou code PIN actuel incorrect.' });
  }
  const pinHash = await hashPassword(parsed.data.newPin);
  await bankStore.updateUser(req.user!.id, { pinHash });
  await bankStore.revokeOtherSessions(req.user!.id, req.session!.id);
  const meta = getClientMeta(req);
  const mailRes = await sendInstitutionalNotification({
    to: req.user!.email,
    subject: 'ADOCREDIT BANK — Alerte de sécurité : Code PIN modifié',
    title: 'Modification de votre code PIN personnel',
    paragraphs: [
      `Bonjour ${req.user!.firstName},`,
      'Votre code PIN à 6 chiffres a été mis à jour avec succès. Toutes vos autres sessions ont été fermées par mesure de sécurité.',
      "Si vous n'êtes pas à l'origine de ce changement, contactez immédiatement notre service clientèle.",
    ],
  });
  await bankStore.createNotification({
    userId: req.user!.id,
    category: 'security',
    title: 'Code PIN modifié',
    message: 'Votre code PIN de connexion à 6 chiffres a été mis à jour avec succès.',
    emailSent: mailRes.sent,
  });
  await bankStore.recordAuditLog({
    actorUserId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'user.pin_change',
    operationType: 'auth',
    outcome: 'success',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    detailsJson: {},
  });
  res.json({ message: 'Code PIN à 6 chiffres mis à jour avec succès.' });
});

export default router;
