import { Router } from 'express';
import { z } from 'zod';
import {
  ACCOUNT_TYPE_LABELS,
  CARD_TYPE_LABELS,
  CurrencyCode,
  INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE,
  KYC_ALLOWED_MIME_TYPES,
  KYC_MAX_FILE_BYTES,
  SUPPORT_EMAIL,
  SUPPORT_WHATSAPP_DISPLAY,
  SUPPORT_WHATSAPP_RAW,
  TRANSFER_VERIFICATION_STEP_CONFIG,
  TX_STATUS_LABELS,
  TX_TYPE_LABELS,
  convertCents,
  formatMoney,
  normalizeBicSwift,
  normalizeIban,
  validateBicSwift,
  validateIban,
} from '../../src/shared/banking.ts';
import { env, isSmtpConfigured } from '../config/env.ts';
import { bankStore } from '../db/store.ts';
import type { DbAccount, DbTransaction } from '../db/types.ts';
import { AuthRequest, requireAuth } from '../middleware/auth.ts';
import { createRateLimiter, getClientMeta } from '../middleware/security.ts';
import {
  buildInstitutionalEmailHtml,
  sendBankEmail,
  sendInstitutionalNotification,
} from '../services/emailService.ts';
import {
  generateFinancingPdf,
  generateStatementPdf,
  generateTransactionReceiptPdf,
} from '../services/pdfService.ts';
import {
  generateCustomAccountIdentifier,
  generateNumericOtp,
  generateRef,
  generateSimAccountNumber,
  generateSimCvv,
  generateSimExpiry,
  generateSimMaskedPan,
  hashToken,
  verifyPassword,
} from '../utils/crypto.ts';

const router = Router();
router.use(requireAuth);

const transferOtpLimiter = createRateLimiter({
  keyPrefix: 'transfer-otp',
  windowMs: 10 * 60 * 1000,
  maxRequests: 15,
  message: 'Trop de demandes de code de vérification pour virement. Veuillez patienter.',
});

function isAccountOperational(
  user: { status: string },
  account: { status: string }
): boolean {
  return user.status === 'active' && account.status === 'active';
}

function sanitizeClientAccount(account: DbAccount) {
  const { securityCodes: _hiddenCodes, ...safe } = account;
  return safe;
}

function sanitizeClientTransaction(tx: DbTransaction) {
  const { verificationData, ...rest } = tx;
  return {
    ...rest,
    verificationState: verificationData
      ? {
          step: verificationData.step,
          progressPercent: verificationData.progressPercent,
        }
      : null,
  };
}

// -----------------------------------------------------------------------------
// LIVE SYNC STREAM (SSE)
// -----------------------------------------------------------------------------
router.get('/events', (req: AuthRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'connected', at: new Date().toISOString() })}\n\n`);

  const userId = req.user!.id;
  const unsub = bankStore.subscribeBankEvents((ev) => {
    if (!ev.userId || ev.userId === userId) {
      res.write(`data: ${JSON.stringify(ev)}\n\n`);
    }
  });
  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsub();
  });
});

// -----------------------------------------------------------------------------
// OVERVIEW
// -----------------------------------------------------------------------------
router.get('/overview', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const [
      accounts,
      cards,
      transactions,
      notifications,
      financing,
      beneficiaries,
      cardTransactions,
      depositMethods,
      depositRequests,
      deliveryRequests,
    ] = await Promise.all([
      bankStore.listUserAccounts(userId),
      bankStore.listUserCards(userId),
      bankStore.listUserTransactions(userId),
      bankStore.listUserNotifications(userId),
      bankStore.listUserFinancing(userId),
      bankStore.listUserBeneficiaries(userId),
      bankStore.listUserCardTransactions(userId),
      bankStore.listDepositMethods(true),
      bankStore.listDepositRequests({ userId }),
      bankStore.listUserDeliveryRequests(userId),
    ]);

    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const cardMap = new Map(cards.map((c) => [c.id, c]));
    const delivMap = new Map(deliveryRequests.map((d) => [d.cardId, d]));

    const enrichedCards = cards.map((c) => {
      const acc = accMap.get(c.accountId);
      const deliv = delivMap.get(c.id) || null;
      return {
        ...c,
        accountNumber: acc?.accountNumber,
        ibanSim: acc?.ibanSim,
        accountCurrency: acc?.currency,
        deliveryRequest: deliv,
      };
    });

    const enrichedCardTx = cardTransactions.map((ct) => ({
      ...ct,
      cardMaskedPan: cardMap.get(ct.cardId)?.maskedPanSim || '',
    }));

    const enrichedDepositRequests = depositRequests.map(({ proofBase64Data: _raw, ...dr }) => {
      const acc = accMap.get(dr.accountId);
      return {
        ...dr,
        hasProof: Boolean(dr.proofFileName),
        accountNumber: acc?.accountNumber,
        ibanSim: acc?.ibanSim,
      };
    });

    res.json({
      accounts: accounts.map(sanitizeClientAccount),
      cards: enrichedCards,
      cardTransactions: enrichedCardTx,
      depositMethods,
      depositRequests: enrichedDepositRequests,
      transactions: transactions.map(sanitizeClientTransaction),
      notifications,
      financing,
      beneficiariesCount: beneficiaries.length,
    });
  } catch (err) {
    console.error('[CLIENT-OVERVIEW-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger le tableau de bord.' });
  }
});

// -----------------------------------------------------------------------------
// ACCOUNTS
// -----------------------------------------------------------------------------
router.get('/accounts', async (req: AuthRequest, res) => {
  const accounts = await bankStore.listUserAccounts(req.user!.id);
  res.json({ accounts: accounts.map(sanitizeClientAccount) });
});

const createAccountSchema = z.object({
  accountType: z.enum(['checking', 'savings', 'secondary', 'multicurrency']),
  currency: z.enum(['MUR', 'EUR', 'USD', 'GBP', 'CHF']),
  label: z.string().trim().min(2).max(100),
});

router.post('/accounts', async (req: AuthRequest, res) => {
  try {
    const parsed = createAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Paramètres de compte invalides.' });
    }
    const { accountType, currency, label } = parsed.data;
    const user = req.user!;
    const meta = getClientMeta(req);

    const account = await bankStore.createAccount({
      userId: user.id,
      accountNumber: generateSimAccountNumber(),
      ibanSim: generateCustomAccountIdentifier(),
      accountType,
      currency: currency as CurrencyCode,
      label,
      initialBalanceCents: 0,
      status: user.status === 'active' ? 'active' : user.status === 'pending_approval' ? 'pending_approval' : 'inactive',
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'account',
      title: 'Nouveau compte ouvert',
      message: `${ACCOUNT_TYPE_LABELS[accountType]} (${account.accountNumber}) ouvert en ${currency}.`,
      emailSent: false,
    });

    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'account.create',
      operationType: 'account',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { accountId: account.id, accountType, currency },
    });

    res.status(201).json({ account: sanitizeClientAccount(account) });
  } catch (err) {
    console.error('[CREATE-ACCOUNT-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de l’ouverture du compte.' });
  }
});

// -----------------------------------------------------------------------------
// TRANSACTIONS (DEPOSIT, TRANSFERS, MERCHANT PAYMENT)
// -----------------------------------------------------------------------------
router.get('/transactions', async (req: AuthRequest, res) => {
  const transactions = await bankStore.listUserTransactions(req.user!.id);
  res.json({ transactions: transactions.map(sanitizeClientTransaction) });
});

router.post('/transactions/deposit', async (_req: AuthRequest, res) => {
  return res.status(400).json({
    error:
      'Les dépôts directs automatiques sont désactivés. Veuillez sélectionner un moyen de dépôt actif et soumettre une demande de dépôt pour validation administrative.',
  });
});

// -----------------------------------------------------------------------------
// DEPOSIT METHODS & CLIENT DEPOSIT REQUESTS (VALIDATION ADMIN REQUISE)
// -----------------------------------------------------------------------------
router.get('/deposit-methods', async (_req: AuthRequest, res) => {
  const methods = await bankStore.listDepositMethods(true);
  res.json({ methods });
});

router.get('/deposit-requests', async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const [requests, accounts] = await Promise.all([
    bankStore.listDepositRequests({ userId }),
    bankStore.listUserAccounts(userId),
  ]);
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  res.json({
    depositRequests: requests.map(({ proofBase64Data: _raw, ...r }) => ({
      ...r,
      hasProof: Boolean(r.proofFileName),
      accountNumber: accMap.get(r.accountId)?.accountNumber,
      ibanSim: accMap.get(r.accountId)?.ibanSim,
    })),
  });
});

const createDepositRequestSchema = z.object({
  accountId: z.string().uuid(),
  methodId: z.string().uuid(),
  amount: z.number().positive('Le montant doit être strictement supérieur à 0.').max(10_000_000),
  comment: z.string().trim().max(500).optional().default(''),
  proof: z
    .object({
      fileName: z.string().trim().min(1).max(200),
      mimeType: z.string().trim().min(3).max(100),
      base64Data: z.string().min(4).max(7_000_000),
    })
    .nullable()
    .optional(),
});

router.post('/deposit-requests', async (req: AuthRequest, res) => {
  try {
    const parsed = createDepositRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données de dépôt invalides.' });
    }
    const { accountId, methodId, amount, comment, proof } = parsed.data;
    const user = req.user!;
    const account = await bankStore.getAccountById(accountId);
    if (!account || account.userId !== user.id) {
      return res.status(404).json({ error: 'Compte destinataire introuvable.' });
    }
    if (!isAccountOperational(user, account)) {
      return res.status(403).json({
        error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE,
        accountInactive: true,
      });
    }

    const method = await bankStore.getDepositMethodById(methodId);
    if (!method || method.status !== 'active') {
      return res.status(400).json({ error: 'Ce moyen de dépôt est introuvable ou n’est plus actif.' });
    }

    let proofFileName: string | null = null;
    let proofMimeType: string | null = null;
    let proofSizeBytes = 0;
    let proofBase64Data: string | null = null;

    if (proof) {
      if (!KYC_ALLOWED_MIME_TYPES.includes(proof.mimeType as any)) {
        return res.status(400).json({
          error: 'Format de justificatif non autorisé (formats acceptés : JPEG, PNG, WEBP, PDF).',
        });
      }
      const cleanBase64 = proof.base64Data.includes(',')
        ? proof.base64Data.split(',')[1]
        : proof.base64Data;
      const buf = Buffer.from(cleanBase64, 'base64');
      if (!buf.length || buf.length > KYC_MAX_FILE_BYTES) {
        return res.status(400).json({
          error: 'Le fichier justificatif dépasse la taille maximale autorisée de 4 Mo.',
        });
      }
      proofFileName = proof.fileName;
      proofMimeType = proof.mimeType;
      proofSizeBytes = buf.length;
      proofBase64Data = cleanBase64;
    }

    const amountCents = Math.round(amount * 100);
    const depositRequest = await bankStore.createDepositRequest({
      userId: user.id,
      accountId: account.id,
      methodId: method.id,
      amountCents,
      currency: account.currency,
      comment,
      proofFileName,
      proofMimeType,
      proofSizeBytes,
      proofBase64Data,
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'transaction',
      title: `Demande de dépôt enregistrée (${depositRequest.reference})`,
      message: `Montant déclaré : ${formatMoney(amountCents, account.currency)} via ${method.name}. Statut : En attente de validation administrative.`,
      emailSent: false,
    });

    const superAdmin = await bankStore.getSingleSuperAdmin();
    if (superAdmin) {
      await bankStore.createNotification({
        userId: superAdmin.id,
        category: 'admin',
        title: `Nouvelle demande de dépôt (${depositRequest.reference})`,
        message: `${user.firstName} ${user.lastName} (${user.email}) — ${formatMoney(amountCents, account.currency)} via ${method.name}.`,
        emailSent: false,
      });
    }

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'deposit_request.create',
      operationType: 'deposit',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {
        depositRequestId: depositRequest.id,
        reference: depositRequest.reference,
        methodId: method.id,
        amountCents,
        currency: account.currency,
      },
    });

    bankStore.emitBankEvent('deposit_requests_updated', user.id);

    res.status(201).json({
      depositRequest: {
        ...depositRequest,
        hasProof: Boolean(depositRequest.proofFileName),
        accountNumber: account.accountNumber,
        ibanSim: account.ibanSim,
      },
    });
  } catch (err: any) {
    console.error('[CREATE-DEPOSIT-REQUEST-ERROR]', err);
    res.status(400).json({ error: err?.message || 'Impossible d’enregistrer la demande de dépôt.' });
  }
});

router.get('/deposit-requests/:id/proof', async (req: AuthRequest, res) => {
  const dr = await bankStore.getDepositRequestById(req.params.id, true);
  if (!dr || dr.userId !== req.user!.id) {
    return res.status(404).json({ error: 'Demande de dépôt introuvable.' });
  }
  if (!dr.proofBase64Data || !dr.proofFileName) {
    return res.status(404).json({ error: 'Aucun justificatif joint à cette demande.' });
  }
  const buf = Buffer.from(dr.proofBase64Data, 'base64');
  res.setHeader('Content-Type', dr.proofMimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(dr.proofFileName)}"`);
  res.send(buf);
});

router.post('/transactions/transfer/request-otp', transferOtpLimiter, async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const fromAccountId = String(req.body?.fromAccountId || '');
    if (fromAccountId) {
      const acc = await bankStore.getAccountById(fromAccountId);
      if (!acc || acc.userId !== user.id) {
        return res.status(404).json({ error: 'Compte source introuvable.' });
      }
      if (!isAccountOperational(user, acc)) {
        return res.status(403).json({ error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE, accountInactive: true });
      }
    } else if (user.status !== 'active') {
      return res.status(403).json({ error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE, accountInactive: true });
    }

    if (!isSmtpConfigured) {
      return res.status(503).json({
        error:
          "Le service d'envoi d'e-mails n'est pas configuré sur le serveur. Veuillez utiliser votre code PIN personnel.",
      });
    }

    const latest = await bankStore.getLatestOtp(user.id, 'transfer_verification');
    if (latest) {
      const elapsedSec = (Date.now() - new Date(latest.createdAt).getTime()) / 1000;
      if (elapsedSec < 30) {
        return res.status(429).json({
          error: `Veuillez patienter ${Math.ceil(30 - elapsedSec)} secondes avant de demander un nouveau code.`,
        });
      }
    }

    const otp = generateNumericOtp(6);
    const otpRecord = await bankStore.createOtpCode({
      userId: user.id,
      email: user.email,
      purpose: 'transfer_verification',
      codeHash: hashToken(otp),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      maxAttempts: 5,
    });

    const mailRes = await sendBankEmail({
      to: user.email,
      subject: 'ADOCREDIT BANK — Code de confirmation de virement',
      text: `Bonjour ${user.firstName}, votre code OTP de confirmation de virement est : ${otp} (valide 10 minutes).`,
      html: buildInstitutionalEmailHtml(
        'Confirmation de virement bancaire',
        [
          `Bonjour ${user.firstName} ${user.lastName},`,
          'Vous avez demandé un code de vérification supplémentaire pour confirmer un virement bancaire :',
        ],
        otp
      ),
    });

    if (!mailRes.sent) {
      await bankStore.consumeOtp(otpRecord.id);
      return res.status(502).json({
        error: mailRes.error || "Impossible d'envoyer le code de confirmation par e-mail.",
      });
    }

    res.json({
      message: 'Un code de confirmation à 6 chiffres a été envoyé à votre adresse e-mail.',
    });
  } catch (err) {
    console.error('[TRANSFER-OTP-ERROR]', err);
    res.status(500).json({ error: "Impossible d'envoyer le code de confirmation." });
  }
});

const transferSchema = z.object({
  mode: z.enum(['internal', 'beneficiary', 'international']),
  fromAccountId: z.string().uuid(),
  toAccountId: z.string().uuid().optional().nullable(),
  beneficiaryId: z.string().uuid().optional().nullable(),
  beneficiaryFullName: z.string().trim().max(160).optional().default(''),
  bankName: z.string().trim().max(160).optional().default(''),
  bankCountry: z.string().trim().max(100).optional().default(''),
  iban: z.string().trim().max(64).optional().default(''),
  accountNumber: z.string().trim().max(64).optional().default(''),
  bicSwift: z.string().trim().max(24).optional().default(''),
  bankAddress: z.string().trim().max(240).optional().default(''),
  amount: z.number().positive('Le montant doit être supérieur à zéro').max(10_000_000),
  currency: z.enum(['MUR', 'EUR', 'USD', 'GBP', 'CHF']).optional(),
  description: z.string().trim().min(2, 'Le motif du virement est requis').max(200),
  optionalReference: z.string().trim().max(120).optional().default(''),
  pin: z.string().trim().regex(/^\d{6}$/, 'Le code PIN personnel à 6 chiffres est requis pour confirmer le virement.'),
  emailOtp: z.string().trim().regex(/^\d{6}$/).optional(),
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
});

router.post('/transactions/transfer', async (req: AuthRequest, res) => {
  try {
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Paramètres de virement invalides.',
      });
    }
    const d = parsed.data;
    const user = req.user!;
    const meta = getClientMeta(req);

    const fromAccount = await bankStore.getAccountById(d.fromAccountId);
    if (!fromAccount || fromAccount.userId !== user.id) {
      return res.status(404).json({ error: 'Compte source introuvable.' });
    }

    // Strong authentication first: verify 6-digit personal PIN
    const validPin = user.pinHash ? await verifyPassword(d.pin, user.pinHash) : false;
    if (!validPin) {
      await bankStore.recordAuditLog({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'transaction.transfer_pin_check',
        operationType: 'transaction',
        outcome: 'denied',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: { fromAccountId: fromAccount.id },
      });
      return res.status(401).json({ error: 'Code PIN personnel à 6 chiffres incorrect.' });
    }

    if (!isAccountOperational(user, fromAccount)) {
      await bankStore.recordAuditLog({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'transaction.transfer_blocked_inactive',
        operationType: 'transaction',
        outcome: 'denied',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: { userStatus: user.status, accountStatus: fromAccount.status },
      });
      return res.status(403).json({
        error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE,
        accountInactive: true,
        supportEmail: env.zohoSupportEmail || SUPPORT_EMAIL,
        supportWhatsapp: SUPPORT_WHATSAPP_RAW,
      });
    }

    // Optional real email OTP check when supplied
    if (d.emailOtp) {
      const otpRecord = await bankStore.getLatestOtp(user.id, 'transfer_verification');
      if (
        !otpRecord ||
        new Date(otpRecord.expiresAt).getTime() <= Date.now() ||
        otpRecord.attempts >= otpRecord.maxAttempts
      ) {
        return res.status(400).json({ error: 'Code de vérification e-mail expiré ou invalide.' });
      }
      if (hashToken(d.emailOtp) !== otpRecord.codeHash) {
        const attempts = await bankStore.incrementOtpAttempts(otpRecord.id);
        return res.status(400).json({
          error: `Code OTP e-mail incorrect. Tentatives restantes : ${Math.max(0, otpRecord.maxAttempts - attempts)}.`,
        });
      }
      await bankStore.consumeOtp(otpRecord.id);
    }

    const reqCurrency = (d.currency || fromAccount.currency) as CurrencyCode;
    const rawCents = Math.round(d.amount * 100);
    const amountCents =
      reqCurrency === fromAccount.currency
        ? rawCents
        : convertCents(rawCents, reqCurrency, fromAccount.currency).convertedCents;

    let finalToAccountId: string | null = null;
    let finalBeneficiaryId: string | null = null;
    let opType: 'internal_transfer' | 'beneficiary_transfer' | 'international_transfer' =
      'internal_transfer';

    let beneficiaryFullName = d.beneficiaryFullName.trim();
    let bankName = d.bankName.trim();
    let bankCountry = d.bankCountry.trim();
    let iban = d.iban ? normalizeIban(d.iban) : '';
    let accountNumber = d.accountNumber.trim();
    let bicSwift = d.bicSwift ? normalizeBicSwift(d.bicSwift) : '';
    const bankAddress = d.bankAddress.trim();
    const optionalReference = d.optionalReference.trim();

    if (d.mode === 'internal') {
      if (!d.toAccountId || d.toAccountId === d.fromAccountId) {
        return res.status(400).json({ error: 'Veuillez sélectionner un compte destinataire distinct.' });
      }
      const toAcc = await bankStore.getAccountById(d.toAccountId);
      if (!toAcc || toAcc.userId !== user.id) {
        return res.status(404).json({ error: 'Compte destinataire introuvable.' });
      }
      if (toAcc.status !== 'active') {
        return res.status(403).json({
          error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE,
          accountInactive: true,
        });
      }
      finalToAccountId = toAcc.id;
      opType = 'internal_transfer';
      beneficiaryFullName = beneficiaryFullName || `${user.firstName} ${user.lastName}`;
      bankName = bankName || 'ADOCREDIT BANK';
      bankCountry = bankCountry || user.country;
      iban = iban || toAcc.ibanSim;
      accountNumber = accountNumber || toAcc.accountNumber;
      bicSwift = bicSwift || 'ADCRFRPPXXX';
    } else {
      if (d.mode === 'beneficiary' && d.beneficiaryId) {
        const ben = await bankStore.getBeneficiaryById(d.beneficiaryId);
        if (!ben || ben.userId !== user.id) {
          return res.status(404).json({ error: 'Bénéficiaire introuvable.' });
        }
        finalBeneficiaryId = ben.id;
        beneficiaryFullName = beneficiaryFullName || ben.name;
        bankName = bankName || ben.bankName;
        bankCountry = bankCountry || ben.country;
        iban = iban || normalizeIban(ben.accountRefSim);
        opType = 'beneficiary_transfer';
      } else {
        opType = d.mode === 'beneficiary' ? 'beneficiary_transfer' : 'international_transfer';
      }

      if (beneficiaryFullName.length < 2) {
        return res.status(400).json({ error: 'Le nom et prénom du bénéficiaire sont obligatoires.' });
      }
      if (bankName.length < 2) {
        return res.status(400).json({ error: 'Le nom de la banque bénéficiaire est obligatoire.' });
      }
      if (bankCountry.length < 2) {
        return res.status(400).json({ error: 'Le pays de la banque bénéficiaire est obligatoire.' });
      }
      if (!iban || !validateIban(iban)) {
        return res.status(400).json({ error: 'Format IBAN invalide. Vérifiez les caractères saisis.' });
      }
      if (!bicSwift || !validateBicSwift(bicSwift)) {
        return res.status(400).json({ error: 'Format du code BIC/SWIFT invalide (8 ou 11 caractères alphanumériques).' });
      }
    }

    const fullDesc = `${d.description} → ${beneficiaryFullName}${
      reqCurrency !== fromAccount.currency ? ` (${formatMoney(rawCents, reqCurrency)})` : ''
    }`;

    const accountCodes = await bankStore.ensureAccountSecurityCodes(fromAccount.id);

    const tx = await bankStore.executeAtomicTransaction({
      reference: generateRef('VIR'),
      userId: user.id,
      fromAccountId: fromAccount.id,
      toAccountId: finalToAccountId,
      beneficiaryId: finalBeneficiaryId,
      operationType: opType,
      amountCents,
      currency: fromAccount.currency,
      description: fullDesc,
      beneficiaryFullName,
      bankName,
      bankCountry,
      iban,
      accountNumber,
      bicSwift,
      bankAddress,
      optionalReference,
      idempotencyKey: d.idempotencyKey || null,
      forcePending: true,
      progressStage: 'authenticating',
      pendingReason: TRANSFER_VERIFICATION_STEP_CONFIG.cat.promptMessage,
      verificationData: {
        step: 'cat',
        progressPercent: 70,
        catCode: accountCodes.catCode,
        cotCode: accountCodes.cotCode,
        taxCode: accountCodes.taxCode,
        cftCode: accountCodes.cftCode,
        failedAttempts: 0,
      },
    });

    const mailRes = await sendInstitutionalNotification({
      to: user.email,
      subject: `ADOCREDIT BANK — Virement en cours de vérification (${tx.reference})`,
      title: 'Virement enregistré — Vérification de sécurité requise (70 %)',
      paragraphs: [
        `Bonjour ${user.firstName} ${user.lastName},`,
        `Votre ordre de virement (${tx.reference}) de ${formatMoney(tx.amountCents, tx.currency)} a été enregistré et immédiatement débité de votre solde disponible.`,
        `La progression est actuellement arrêtée à 70 % (30 % restants) dans l'attente de votre code de sécurité. Contactez notre service clientèle (${SUPPORT_EMAIL} · WhatsApp ${SUPPORT_WHATSAPP_DISPLAY}) si vous ne disposez pas encore de ce code.`,
      ],
      summaryRows: [
        { label: 'Référence', value: tx.reference },
        { label: 'Bénéficiaire', value: beneficiaryFullName },
        { label: 'Banque bénéficiaire', value: `${bankName} (${bankCountry})` },
        { label: 'IBAN', value: iban },
        { label: 'Code BIC / SWIFT', value: bicSwift },
        { label: 'Montant débité', value: formatMoney(tx.amountCents, tx.currency) },
        { label: 'Motif', value: d.description },
        ...(optionalReference ? [{ label: 'Référence facultative', value: optionalReference }] : []),
        { label: 'Statut', value: `${TX_STATUS_LABELS[tx.status]} (70 % — Vérification de sécurité requise)` },
      ],
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'transaction',
      title: 'Virement en attente de vérification (70 %)',
      message: `${formatMoney(amountCents, fromAccount.currency)} — ${fullDesc} (${tx.reference}). Code de sécurité requis pour poursuivre.`,
      emailSent: mailRes.sent,
    });

    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: `transaction.${opType}`,
      operationType: 'transaction',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {
        txId: tx.id,
        reference: tx.reference,
        amountCents,
        iban,
        bicSwift,
        progressStage: tx.progressStage,
      },
    });

    res.status(201).json({ transaction: sanitizeClientTransaction(tx) });
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_FUNDS') {
      return res.status(400).json({ error: 'Solde disponible insuffisant pour ce virement.' });
    }
    if (err?.message === 'SOURCE_ACCOUNT_UNAVAILABLE' || err?.message === 'TARGET_ACCOUNT_UNAVAILABLE') {
      return res.status(403).json({
        error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE,
        accountInactive: true,
        supportEmail: env.zohoSupportEmail || SUPPORT_EMAIL,
        supportWhatsapp: SUPPORT_WHATSAPP_RAW,
      });
    }
    res.status(400).json({ error: 'Échec lors de l’exécution du virement.' });
  }
});

const verifyStepSchema = z.object({
  code: z.string().trim().min(3, 'Veuillez saisir votre code de vérification.').max(40),
});

router.post('/transactions/:id/verify-step', async (req: AuthRequest, res) => {
  try {
    const parsed = verifyStepSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Veuillez saisir votre code de vérification.',
      });
    }
    const user = req.user!;
    const meta = getClientMeta(req);
    const result = await bankStore.verifyTransferStepCode(req.params.id, user.id, parsed.data.code);

    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'transaction.verify_step',
      operationType: 'transaction',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {
        txId: result.transaction.id,
        reference: result.transaction.reference,
        unlockedPercent: result.unlockedPercent,
        completed: result.completed,
      },
    });

    if (result.completed) {
      const mailRes = await sendInstitutionalNotification({
        to: user.email,
        subject: `ADOCREDIT BANK — Virement finalisé (${result.transaction.reference})`,
        title: 'Virement bancaire complété à 100 %',
        paragraphs: [
          `Bonjour ${user.firstName} ${user.lastName},`,
          `Toutes les étapes de vérification de sécurité ont été validées avec succès. Votre virement ${result.transaction.reference} d'un montant de ${formatMoney(
            result.transaction.amountCents,
            result.transaction.currency
          )} est désormais complété.`,
        ],
        summaryRows: [
          { label: 'Référence', value: result.transaction.reference },
          { label: 'Bénéficiaire', value: result.transaction.beneficiaryFullName || result.transaction.description },
          { label: 'Montant', value: formatMoney(result.transaction.amountCents, result.transaction.currency) },
          { label: 'Statut', value: TX_STATUS_LABELS[result.transaction.status] },
        ],
      });
      await bankStore.createNotification({
        userId: user.id,
        category: 'transaction',
        title: `Virement complété (${result.transaction.reference})`,
        message: `Votre virement de ${formatMoney(result.transaction.amountCents, result.transaction.currency)} a été finalisé avec succès.`,
        emailSent: mailRes.sent,
      });
    }

    res.json({
      transaction: sanitizeClientTransaction(result.transaction),
      completed: result.completed,
      unlockedPercent: result.unlockedPercent,
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'TX_NOT_FOUND') {
      return res.status(404).json({ error: 'Transaction introuvable.' });
    }
    if (msg === 'TX_ALREADY_FINALIZED' || msg === 'TX_ALREADY_COMPLETED') {
      return res.status(400).json({ error: 'Ce virement est déjà finalisé.' });
    }
    if (msg === 'INVALID_CODE' || msg.startsWith('INVALID_CODE:')) {
      return res.status(400).json({
        error: `Code de sécurité incorrect. Veuillez vérifier le code fourni par notre service clientèle (${SUPPORT_EMAIL} · WhatsApp ${SUPPORT_WHATSAPP_DISPLAY}).`,
      });
    }
    res.status(400).json({ error: 'Impossible de valider cette étape du virement.' });
  }
});

router.post('/transactions/:id/resend-code', transferOtpLimiter, async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const meta = getClientMeta(req);
    const tx = await bankStore.getTransactionById(req.params.id);
    if (!tx || tx.userId !== user.id) {
      return res.status(404).json({ error: 'Transaction introuvable.' });
    }
    if (tx.status !== 'pending' && tx.status !== 'processing') {
      return res.status(400).json({ error: 'Ce virement est déjà finalisé.' });
    }
    if (!tx.verificationData || tx.verificationData.step === 'completed') {
      return res.status(400).json({ error: 'Aucune vérification en cours pour ce virement.' });
    }

    const supportAddr = env.zohoSupportEmail || SUPPORT_EMAIL;
    await sendBankEmail({
      to: supportAddr,
      replyTo: user.email,
      subject: `[ADOCREDIT] Demande de code de sécurité — Virement ${tx.reference}`,
      text: `Client: ${user.firstName} ${user.lastName} (${user.clientCode} / ${user.email})\nVirement: ${tx.reference}\nMontant: ${formatMoney(tx.amountCents, tx.currency)}\nProgression: ${tx.verificationData.progressPercent} %`,
      html: buildInstitutionalEmailHtml(`Demande d'assistance code — ${tx.reference}`, [
        `Le client ${user.firstName} ${user.lastName} (${user.clientCode}) sollicite la communication de son code de sécurité pour finaliser le virement ${tx.reference}.`,
        `E-mail client : ${user.email} · Progression actuelle : ${tx.verificationData.progressPercent} %.`,
      ]),
    }).catch(() => {});

    await bankStore.createNotification({
      userId: user.id,
      category: 'transaction',
      title: `Demande d'assistance transmise (${tx.reference})`,
      message: `Votre demande de code de sécurité pour l'opération ${tx.reference} (${tx.verificationData.progressPercent} %) a été transmise au service clientèle (${supportAddr}).`,
      emailSent: false,
    });

    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'transaction.resend_code_request',
      operationType: 'transaction',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {
        txId: tx.id,
        reference: tx.reference,
        progressPercent: tx.verificationData.progressPercent,
      },
    });

    res.json({
      message: `Votre demande de communication du code de sécurité a été transmise à notre service clientèle (${supportAddr} · WhatsApp ${SUPPORT_WHATSAPP_DISPLAY}).`,
    });
  } catch (err) {
    console.error('[RESEND-TRANSFER-CODE-ERROR]', err);
    res.status(500).json({ error: 'Impossible de transmettre la demande de code.' });
  }
});

const merchantSchema = z.object({
  cardId: z.string().uuid(),
  merchantName: z.string().trim().min(2).max(120),
  amount: z.number().positive().max(1_000_000),
});

router.post('/transactions/merchant-payment', async (req: AuthRequest, res) => {
  try {
    const parsed = merchantSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Paramètres de paiement marchand invalides.' });
    }
    const { cardId, merchantName, amount } = parsed.data;
    const user = req.user!;
    const card = await bankStore.getCardById(cardId);
    if (!card || card.userId !== user.id) {
      return res.status(404).json({ error: 'Carte introuvable.' });
    }
    if (card.status !== 'active') {
      return res.status(400).json({ error: 'Cette carte n’est pas active.' });
    }
    const amountCents = Math.round(amount * 100);
    if (amountCents > card.dailyLimitCents) {
      return res.status(400).json({ error: 'Montant supérieur au plafond journalier autorisé de la carte.' });
    }

    const account = await bankStore.getAccountById(card.accountId);
    if (!account) return res.status(404).json({ error: 'Compte associé introuvable.' });
    if (!isAccountOperational(user, account)) {
      return res.status(403).json({
        error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE,
        accountInactive: true,
      });
    }

    const tx = await bankStore.executeAtomicTransaction({
      reference: generateRef('PAY'),
      userId: user.id,
      fromAccountId: account.id,
      cardId: card.id,
      operationType: 'merchant_payment',
      amountCents,
      currency: account.currency,
      description: `Paiement par carte chez ${merchantName} (${card.maskedPanSim})`,
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'card',
      title: 'Paiement par carte effectué',
      message: `${formatMoney(amountCents, account.currency)} chez ${merchantName} (${card.maskedPanSim}).`,
      emailSent: false,
    });

    res.status(201).json({ transaction: tx });
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_FUNDS') {
      return res.status(400).json({ error: 'Solde insuffisant sur le compte rattaché à la carte.' });
    }
    res.status(400).json({ error: 'Impossible d’effectuer le paiement par carte.' });
  }
});

// -----------------------------------------------------------------------------
// CARDS (VIRTUAL, DEBIT, PREPAID, PREMIUM), TOP-UPS & DELIVERY TRACKING
// -----------------------------------------------------------------------------
router.get('/cards', async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const [cards, accounts, deliveries] = await Promise.all([
    bankStore.listUserCards(userId),
    bankStore.listUserAccounts(userId),
    bankStore.listUserDeliveryRequests(userId),
  ]);
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const delivMap = new Map(deliveries.map((d) => [d.cardId, d]));
  res.json({
    cards: cards.map((c) => ({
      ...c,
      accountNumber: accMap.get(c.accountId)?.accountNumber,
      ibanSim: accMap.get(c.accountId)?.ibanSim,
      accountCurrency: accMap.get(c.accountId)?.currency,
      deliveryRequest: delivMap.get(c.id) || null,
    })),
  });
});

const requestCardSchema = z.object({
  accountId: z.string().uuid(),
  cardType: z.enum(['virtual', 'debit', 'prepaid', 'premium']),
});

router.post('/cards', async (req: AuthRequest, res) => {
  try {
    const parsed = requestCardSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Demande de carte invalide.' });
    }
    const { accountId, cardType } = parsed.data;
    const user = req.user!;
    const account = await bankStore.getAccountById(accountId);
    if (!account || account.userId !== user.id) {
      return res.status(404).json({ error: 'Compte associé introuvable.' });
    }
    if (account.status === 'closed' || account.status === 'rejected' || account.status === 'suspended') {
      return res.status(400).json({ error: 'Ce compte ne permet pas la demande de carte.' });
    }

    const operational = isAccountOperational(user, account);
    const initialStatus =
      operational && (cardType === 'virtual' || cardType === 'prepaid') ? 'active' : 'pending';
    const dailyLimitCents =
      cardType === 'premium' ? 50000000 : cardType === 'debit' ? 20000000 : 10000000;
    const monthlyLimitCents = dailyLimitCents * 4;

    const card = await bankStore.createCard({
      userId: user.id,
      accountId: account.id,
      cardUid: generateRef('CRD'),
      maskedPanSim: generateSimMaskedPan(),
      cardType,
      tierLabel: CARD_TYPE_LABELS[cardType],
      holderName: `${user.firstName} ${user.lastName}`.toUpperCase(),
      expirySim: generateSimExpiry(),
      cvvSim: generateSimCvv(),
      balanceCents: 0,
      dailyLimitCents,
      monthlyLimitCents,
      status: initialStatus,
      replacedFromCardId: null,
    });

    const delivery = await bankStore.ensureDeliveryRequestForCard({
      cardId: card.id,
      userId: user.id,
      recipientName: `${user.firstName} ${user.lastName}`,
      shippingAddress: `${user.address}, ${user.country}`,
      initialStep: initialStatus === 'active' ? 2 : 1,
    });

    const mailRes = await sendInstitutionalNotification({
      to: user.email,
      subject: `ADOCREDIT BANK — ${
        initialStatus === 'active' ? 'Nouvelle carte bancaire émise' : 'Demande de carte bancaire reçue'
      }`,
      title: initialStatus === 'active' ? 'Carte bancaire activée' : 'Demande de carte enregistrée',
      paragraphs: [
        `Bonjour ${user.firstName} ${user.lastName},`,
        initialStatus === 'active'
          ? 'Votre carte bancaire ADOCREDIT BANK vient d’être émise et activée.'
          : 'Votre demande de carte bancaire a bien été enregistrée et sera examinée par notre service administratif.',
      ],
      summaryRows: [
        { label: 'Référence carte', value: card.cardUid },
        { label: 'Type de carte', value: CARD_TYPE_LABELS[cardType] },
        { label: 'Numéro masqué', value: card.maskedPanSim },
        { label: 'Compte rattaché', value: `${account.label} (${account.accountNumber})` },
        { label: 'Statut', value: initialStatus === 'active' ? 'Active' : "En attente d'approbation" },
      ],
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'card',
      title:
        initialStatus === 'active'
          ? 'Nouvelle carte bancaire émise'
          : 'Demande de carte enregistrée',
      message: `${CARD_TYPE_LABELS[cardType]} (${card.maskedPanSim}) — Statut : ${
        initialStatus === 'active' ? 'Active' : 'En attente de validation'
      }.`,
      emailSent: mailRes.sent,
    });

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'card.request',
      operationType: 'card',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { cardId: card.id, cardType, status: initialStatus },
    });

    bankStore.emitBankEvent('cards_updated', user.id);

    res.status(201).json({
      card: {
        ...card,
        accountNumber: account.accountNumber,
        ibanSim: account.ibanSim,
        accountCurrency: account.currency,
        deliveryRequest: { ...delivery.request, steps: delivery.steps },
      },
    });
  } catch (err) {
    console.error('[CREATE-CARD-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la demande de carte.' });
  }
});

const cardTopupSchema = z.object({
  accountId: z.string().uuid(),
  amount: z.number().positive('Le montant de rechargement doit être positif.').max(10_000_000),
  currency: z.enum(['EUR', 'USD', 'GBP', 'CHF', 'MUR']).optional(),
  pin: z.string().trim().regex(/^\d{6}$/, 'Veuillez saisir votre code PIN de sécurité à 6 chiffres.'),
  idempotencyKey: z.string().trim().min(6).max(100),
});

router.post('/cards/:id/topup', async (req: AuthRequest, res) => {
  try {
    const parsed = cardTopupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Paramètres de rechargement invalides.' });
    }
    const { accountId, amount, currency, pin, idempotencyKey } = parsed.data;
    const user = req.user!;

    if (!user.pinHash) {
      return res.status(403).json({
        error: 'Aucun code PIN à 6 chiffres configuré sur votre profil. Veuillez définir votre PIN dans Profil & paramètres.',
      });
    }
    const pinValid = await verifyPassword(pin, user.pinHash);
    if (!pinValid) {
      return res.status(401).json({ error: 'Code PIN à 6 chiffres incorrect.' });
    }

    const account = await bankStore.getAccountById(accountId);
    if (!account || account.userId !== user.id) {
      return res.status(404).json({ error: 'Compte source introuvable.' });
    }
    if (!isAccountOperational(user, account)) {
      return res.status(403).json({
        error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE,
        accountInactive: true,
      });
    }

    const amountCents = Math.round(amount * 100);
    const result = await bankStore.topupCardFromAccount({
      userId: user.id,
      cardId: req.params.id,
      accountId: account.id,
      amountCents,
      currency: (currency || account.currency) as CurrencyCode,
      idempotencyKey,
    });

    if (!result.alreadyProcessed) {
      await bankStore.createNotification({
        userId: user.id,
        category: 'card',
        title: 'Rechargement de carte effectué',
        message: `${formatMoney(result.cardTx.amountCents, result.cardTx.currency)} crédités sur la carte ${result.card.maskedPanSim} depuis ${account.label}.`,
        emailSent: false,
      });

      const meta = getClientMeta(req);
      await bankStore.recordAuditLog({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'card.topup_from_account',
        operationType: 'card',
        outcome: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: {
          cardId: result.card.id,
          accountId: account.id,
          amountCents: result.cardTx.amountCents,
          currency: result.cardTx.currency,
          reference: result.cardTx.reference,
        },
      });

      bankStore.emitBankEvent('card_balance_updated', user.id);
      bankStore.emitBankEvent('accounts_updated', user.id);
      bankStore.emitBankEvent('transactions_updated', user.id);
    }

    res.status(result.alreadyProcessed ? 200 : 201).json({
      card: result.card,
      account: sanitizeClientAccount(result.account),
      cardTx: result.cardTx,
      transaction: sanitizeClientTransaction(result.transaction),
      alreadyProcessed: result.alreadyProcessed,
    });
  } catch (err: any) {
    const code = String(err?.message || '');
    if (code === 'INSUFFICIENT_FUNDS') {
      return res.status(400).json({ error: 'Solde disponible insuffisant sur le compte sélectionné.' });
    }
    if (code === 'CARD_NOT_ACTIVE') {
      return res.status(400).json({ error: 'La carte doit être active pour être rechargée.' });
    }
    if (code === 'CARD_NOT_FOUND') {
      return res.status(404).json({ error: 'Carte introuvable.' });
    }
    if (code === 'SOURCE_ACCOUNT_UNAVAILABLE') {
      return res.status(403).json({ error: INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE, accountInactive: true });
    }
    console.error('[CARD-TOPUP-ERROR]', err);
    res.status(400).json({ error: 'Impossible d’effectuer le rechargement de la carte.' });
  }
});

router.get('/cards/:id/transactions', async (req: AuthRequest, res) => {
  const card = await bankStore.getCardById(req.params.id);
  if (!card || card.userId !== req.user!.id) {
    return res.status(404).json({ error: 'Carte introuvable.' });
  }
  const cardTransactions = await bankStore.listCardTransactionsByCard(card.id);
  res.json({ cardTransactions });
});

router.get('/cards/:id/delivery', async (req: AuthRequest, res) => {
  const card = await bankStore.getCardById(req.params.id);
  if (!card || card.userId !== req.user!.id) {
    return res.status(404).json({ error: 'Carte introuvable.' });
  }
  const deliv = await bankStore.ensureDeliveryRequestForCard({
    cardId: card.id,
    userId: card.userId,
    recipientName: card.holderName,
    shippingAddress: `${req.user!.address}, ${req.user!.country}`,
    initialStep: card.status === 'active' ? 2 : 1,
  });
  res.json({ deliveryRequest: { ...deliv.request, steps: deliv.steps } });
});

router.post('/cards/:id/toggle-block', async (req: AuthRequest, res) => {
  const card = await bankStore.getCardById(req.params.id);
  if (!card || card.userId !== req.user!.id) {
    return res.status(404).json({ error: 'Carte introuvable.' });
  }
  if (card.status !== 'active' && card.status !== 'blocked') {
    return res.status(400).json({ error: 'Cette carte ne peut pas être bloquée/débloquée dans son état actuel.' });
  }
  const nextStatus = card.status === 'active' ? 'blocked' : 'active';
  const updated = await bankStore.updateCard(card.id, { status: nextStatus });

  await bankStore.createNotification({
    userId: req.user!.id,
    category: 'card',
    title: nextStatus === 'blocked' ? 'Carte bancaire bloquée' : 'Carte bancaire débloquée',
    message: `La carte ${card.maskedPanSim} est désormais ${nextStatus === 'blocked' ? 'bloquée' : 'active'}.`,
    emailSent: false,
  });

  bankStore.emitBankEvent('cards_updated', req.user!.id);
  res.json({ card: updated });
});

router.post('/cards/:id/toggle-active', async (req: AuthRequest, res) => {
  const card = await bankStore.getCardById(req.params.id);
  if (!card || card.userId !== req.user!.id) {
    return res.status(404).json({ error: 'Carte introuvable.' });
  }
  if (card.status !== 'active' && card.status !== 'deactivated') {
    return res.status(400).json({ error: 'Action impossible pour le statut actuel de la carte.' });
  }
  const nextStatus = card.status === 'active' ? 'deactivated' : 'active';
  const updated = await bankStore.updateCard(card.id, { status: nextStatus });
  bankStore.emitBankEvent('cards_updated', req.user!.id);
  res.json({ card: updated });
});

router.post('/cards/:id/replace', async (req: AuthRequest, res) => {
  const card = await bankStore.getCardById(req.params.id);
  if (!card || card.userId !== req.user!.id) {
    return res.status(404).json({ error: 'Carte introuvable.' });
  }
  if (card.status === 'replaced' || card.status === 'rejected') {
    return res.status(400).json({ error: 'Cette carte a déjà été remplacée ou refusée.' });
  }

  await bankStore.updateCard(card.id, { status: 'replaced' });
  const replacement = await bankStore.createCard({
    userId: req.user!.id,
    accountId: card.accountId,
    cardUid: generateRef('CRD'),
    maskedPanSim: generateSimMaskedPan(),
    cardType: card.cardType,
    tierLabel: card.tierLabel,
    holderName: card.holderName,
    expirySim: generateSimExpiry(),
    cvvSim: generateSimCvv(),
    balanceCents: card.balanceCents || 0,
    dailyLimitCents: card.dailyLimitCents,
    monthlyLimitCents: card.monthlyLimitCents,
    status: card.cardType === 'virtual' || card.cardType === 'prepaid' ? 'active' : 'pending',
    replacedFromCardId: card.id,
  });

  await bankStore.ensureDeliveryRequestForCard({
    cardId: replacement.id,
    userId: req.user!.id,
    recipientName: replacement.holderName,
    shippingAddress: `${req.user!.address}, ${req.user!.country}`,
    initialStep: replacement.status === 'active' ? 2 : 1,
  });

  await bankStore.createNotification({
    userId: req.user!.id,
    category: 'card',
    title: 'Remplacement de carte demandé',
    message: `Votre ancienne carte ${card.maskedPanSim} a été remplacée par ${replacement.maskedPanSim}.`,
    emailSent: false,
  });

  bankStore.emitBankEvent('cards_updated', req.user!.id);
  res.status(201).json({ card: replacement });
});

// -----------------------------------------------------------------------------
// BENEFICIARIES
// -----------------------------------------------------------------------------
router.get('/beneficiaries', async (req: AuthRequest, res) => {
  const beneficiaries = await bankStore.listUserBeneficiaries(req.user!.id);
  res.json({ beneficiaries });
});

const beneficiarySchema = z.object({
  name: z.string().trim().min(2).max(120),
  bankName: z.string().trim().min(2).max(120),
  country: z.string().trim().min(2).max(80),
  accountRefSim: z.string().trim().min(6).max(64),
  currency: z.enum(['EUR', 'USD', 'GBP', 'CHF', 'MUR']).default('EUR'),
  notes: z.string().trim().max(240).default(''),
});

router.post('/beneficiaries', async (req: AuthRequest, res) => {
  const parsed = beneficiarySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Informations du bénéficiaire invalides.' });
  }
  const beneficiary = await bankStore.createBeneficiary({
    userId: req.user!.id,
    ...parsed.data,
  });
  res.status(201).json({ beneficiary });
});

router.patch('/beneficiaries/:id', async (req: AuthRequest, res) => {
  const parsed = beneficiarySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Données invalides.' });
  }
  const updated = await bankStore.updateBeneficiary(req.params.id, req.user!.id, parsed.data);
  if (!updated) return res.status(404).json({ error: 'Bénéficiaire introuvable.' });
  res.json({ beneficiary: updated });
});

router.delete('/beneficiaries/:id', async (req: AuthRequest, res) => {
  const deleted = await bankStore.deleteBeneficiary(req.params.id, req.user!.id);
  if (!deleted) return res.status(404).json({ error: 'Bénéficiaire introuvable.' });
  res.json({ message: 'Bénéficiaire supprimé.' });
});

// -----------------------------------------------------------------------------
// FINANCING REQUESTS
// -----------------------------------------------------------------------------
router.get('/financing', async (req: AuthRequest, res) => {
  const financing = await bankStore.listUserFinancing(req.user!.id);
  res.json({ financing });
});

const financingSchema = z.object({
  accountId: z.string().uuid().optional().nullable(),
  amount: z.number().positive().max(50_000_000),
  currency: z.enum(['EUR', 'USD', 'GBP', 'CHF', 'MUR']).default('EUR'),
  durationMonths: z.number().int().min(3).max(120),
  purpose: z.string().trim().min(4).max(300),
  employmentInfo: z.string().trim().min(3).max(240),
  monthlyIncome: z.number().positive('Veuillez renseigner votre revenu mensuel.').max(10_000_000),
  saveAsDraft: z.boolean().default(false),
});

router.post('/financing', async (req: AuthRequest, res) => {
  const parsed = financingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Formulaire de financement invalide.' });
  }
  const d = parsed.data;
  const user = req.user!;
  const status = d.saveAsDraft ? 'draft' : 'submitted';
  const reqRecord = await bankStore.createFinancingRequest({
    reference: generateRef('FIN'),
    userId: user.id,
    accountId: d.accountId || null,
    amountCents: Math.round(d.amount * 100),
    currency: d.currency as CurrencyCode,
    durationMonths: d.durationMonths,
    purpose: d.purpose,
    employmentInfo: d.employmentInfo,
    monthlyIncomeCents: Math.round(d.monthlyIncome * 100),
    status,
  });

  if (!d.saveAsDraft) {
    const mailRes = await sendInstitutionalNotification({
      to: user.email,
      subject: `ADOCREDIT BANK — Demande de financement reçue (${reqRecord.reference})`,
      title: 'Demande de financement enregistrée',
      paragraphs: [
        `Bonjour ${user.firstName} ${user.lastName},`,
        'Votre demande de financement a bien été reçue par ADOCREDIT BANK et transmise à notre service d’analyse.',
      ],
      summaryRows: [
        { label: 'Référence dossier', value: reqRecord.reference },
        { label: 'Montant demandé', value: formatMoney(reqRecord.amountCents, reqRecord.currency) },
        { label: 'Durée', value: `${reqRecord.durationMonths} mois` },
        { label: 'Taux d’intérêt annuel', value: '2,00 %' },
        { label: 'Revenu mensuel déclaré', value: formatMoney(reqRecord.monthlyIncomeCents, reqRecord.currency) },
        { label: 'Objet', value: reqRecord.purpose },
        { label: 'Statut', value: 'Soumise' },
      ],
    });
    await bankStore.createNotification({
      userId: user.id,
      category: 'financing',
      title: 'Demande de financement soumise',
      message: `Votre demande ${reqRecord.reference} (${formatMoney(reqRecord.amountCents, reqRecord.currency)}) est en attente d’examen.`,
      emailSent: mailRes.sent,
    });
  }

  res.status(201).json({ financingRequest: reqRecord });
});

router.post('/financing/:id/submit', async (req: AuthRequest, res) => {
  const f = await bankStore.getFinancingById(req.params.id);
  if (!f || f.userId !== req.user!.id) {
    return res.status(404).json({ error: 'Dossier introuvable.' });
  }
  if (f.status !== 'draft') {
    return res.status(400).json({ error: 'Ce dossier a déjà été soumis.' });
  }
  const updated = await bankStore.updateFinancingRequest(f.id, { status: 'submitted' });
  const mailRes = await sendInstitutionalNotification({
    to: req.user!.email,
    subject: `ADOCREDIT BANK — Demande de financement transmise (${f.reference})`,
    title: 'Demande de financement soumise',
    paragraphs: [
      `Bonjour ${req.user!.firstName} ${req.user!.lastName},`,
      'Votre dossier de financement enregistré en brouillon vient d’être transmis pour examen.',
    ],
    summaryRows: [
      { label: 'Référence dossier', value: f.reference },
      { label: 'Montant demandé', value: formatMoney(f.amountCents, f.currency) },
      { label: 'Durée', value: `${f.durationMonths} mois` },
      { label: 'Statut', value: 'Soumise' },
    ],
  });
  await bankStore.createNotification({
    userId: req.user!.id,
    category: 'financing',
    title: 'Demande de financement soumise',
    message: `Votre dossier ${f.reference} a été transmis pour examen.`,
    emailSent: mailRes.sent,
  });
  res.json({ financingRequest: updated });
});

// -----------------------------------------------------------------------------
// NOTIFICATIONS
// -----------------------------------------------------------------------------
router.get('/notifications', async (req: AuthRequest, res) => {
  const notifications = await bankStore.listUserNotifications(req.user!.id);
  res.json({ notifications });
});

router.post('/notifications/:id/read', async (req: AuthRequest, res) => {
  await bankStore.markNotificationRead(req.params.id, req.user!.id);
  res.json({ ok: true });
});

router.post('/notifications/read-all', async (req: AuthRequest, res) => {
  await bankStore.markAllNotificationsRead(req.user!.id);
  res.json({ ok: true });
});

// -----------------------------------------------------------------------------
// DOCUMENTS & PDF STATEMENTS
// -----------------------------------------------------------------------------
router.get('/documents', async (req: AuthRequest, res) => {
  const documents = await bankStore.listUserDocuments(req.user!.id);
  res.json({ documents });
});

router.get('/documents/statement/:accountId/pdf', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const account = await bankStore.getAccountById(req.params.accountId);
    if (!account || account.userId !== user.id) {
      return res.status(404).json({ error: 'Compte introuvable.' });
    }
    const allTxs = await bankStore.listUserTransactions(user.id);
    const accTxs = allTxs
      .filter((t) => t.fromAccountId === account.id || t.toAccountId === account.id)
      .map((t) => ({
        createdAt: t.createdAt,
        reference: t.reference,
        operationType: t.operationType,
        description: t.description,
        amountCents: t.toAccountId === account.id ? t.convertedAmountCents : t.amountCents,
        currency: account.currency,
        status: t.status,
        isCredit: t.toAccountId === account.id,
      }));

    const reference = generateRef('REL');
    await bankStore.createDocument({
      userId: user.id,
      docType: 'statement',
      title: `Relevé bancaire — ${account.label}`,
      reference,
      metadataJson: { accountId: account.id },
    });

    const pdf = await generateStatementPdf({
      reference,
      clientName: `${user.firstName} ${user.lastName}`,
      clientCode: user.clientCode,
      clientAddress: user.address,
      clientCountry: user.country,
      account,
      transactions: accTxs,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ADOCREDIT-Releve-${reference}.pdf"`);
    res.send(pdf);
  } catch (err) {
    console.error('[PDF-STATEMENT-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la génération du relevé PDF.' });
  }
});

router.get('/documents/receipt/:txId/pdf', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const tx = await bankStore.getTransactionById(req.params.txId);
    if (!tx || tx.userId !== user.id) {
      return res.status(404).json({ error: 'Transaction introuvable.' });
    }
    const fromAcc = tx.fromAccountId ? await bankStore.getAccountById(tx.fromAccountId) : null;
    const toAcc = tx.toAccountId ? await bankStore.getAccountById(tx.toAccountId) : null;
    const reference = generateRef('JUS');

    await bankStore.createDocument({
      userId: user.id,
      docType: 'tx_receipt',
      title: `Justificatif d’opération — ${tx.reference}`,
      reference,
      metadataJson: { txId: tx.id },
    });

    const pdf = await generateTransactionReceiptPdf({
      reference,
      clientName: `${user.firstName} ${user.lastName}`,
      clientCode: user.clientCode,
      operationType: tx.operationType,
      status: tx.status,
      amountCents: tx.amountCents,
      currency: tx.currency,
      convertedAmountCents: tx.convertedAmountCents,
      targetCurrency: tx.targetCurrency,
      description: tx.description,
      fromAccountNumber: fromAcc?.accountNumber,
      toAccountLabel: toAcc ? `${toAcc.label} (${toAcc.accountNumber})` : tx.description,
      createdAt: tx.createdAt,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ADOCREDIT-Justificatif-${tx.reference}.pdf"`);
    res.send(pdf);
  } catch (err) {
    console.error('[PDF-RECEIPT-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la génération du justificatif PDF.' });
  }
});

router.get('/documents/financing/:financingId/pdf', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const f = await bankStore.getFinancingById(req.params.financingId);
    if (!f || f.userId !== user.id) {
      return res.status(404).json({ error: 'Dossier introuvable.' });
    }

    const pdf = await generateFinancingPdf({
      reference: f.reference,
      clientName: `${user.firstName} ${user.lastName}`,
      clientCode: user.clientCode,
      amountCents: f.amountCents,
      currency: f.currency,
      durationMonths: f.durationMonths,
      purpose: f.purpose,
      employmentInfo: f.employmentInfo,
      monthlyIncomeCents: f.monthlyIncomeCents,
      status: f.status,
      adminComment: f.adminComment,
      createdAt: f.createdAt,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ADOCREDIT-Financement-${f.reference}.pdf"`);
    res.send(pdf);
  } catch (err) {
    console.error('[PDF-FINANCING-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la génération du dossier PDF.' });
  }
});

router.get('/documents/transactions/csv', async (req: AuthRequest, res) => {
  const txs = await bankStore.listUserTransactions(req.user!.id);
  const header = 'Reference,Date,Type,Montant,Devise,Statut,Description\n';
  const rows = txs
    .map((t) => {
      const type = TX_TYPE_LABELS[t.operationType] || t.operationType;
      const status = TX_STATUS_LABELS[t.status] || t.status;
      const amt = (t.amountCents / 100).toFixed(2);
      const desc = `"${t.description.replace(/"/g, '""')}"`;
      return `${t.reference},${t.createdAt},${type},${amt},${t.currency},${status},${desc}`;
    })
    .join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ADOCREDIT-Historique.csv"');
  res.send('\uFEFF' + header + rows);
});

// -----------------------------------------------------------------------------
// ASSISTANCE CLIENTÈLE — ZOHO MAIL
// -----------------------------------------------------------------------------
router.get('/support', async (req: AuthRequest, res) => {
  const tickets = await bankStore.listUserSupportTickets(req.user!.id);
  res.json({
    tickets,
    supportEmail: env.zohoSupportEmail || SUPPORT_EMAIL,
    supportWhatsapp: SUPPORT_WHATSAPP_RAW,
  });
});

const supportSchema = z.object({
  subject: z.string().trim().min(3).max(160),
  category: z.string().trim().min(2).max(60),
  message: z.string().trim().min(10).max(2000),
});

router.post('/support', async (req: AuthRequest, res) => {
  try {
    const parsed = supportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Veuillez renseigner un objet et un message détaillé.' });
    }
    const user = req.user!;
    const reference = generateRef('SUP');

    const supportAddr = env.zohoSupportEmail || SUPPORT_EMAIL;
    const mailRes = await sendBankEmail({
      to: supportAddr,
      replyTo: user.email,
      subject: `[ADOCREDIT SUPPORT ${reference}] ${parsed.data.subject}`,
      text: `Client: ${user.firstName} ${user.lastName} (${user.clientCode} - ${user.email})\nCatégorie: ${parsed.data.category}\n\n${parsed.data.message}`,
      html: buildInstitutionalEmailHtml(`Nouveau message client (${reference})`, [
        `Client : ${user.firstName} ${user.lastName} (${user.clientCode})`,
        `E-mail de réponse (Reply-To) : ${user.email}`,
        `Pays : ${user.country} · Catégorie : ${parsed.data.category}`,
        `Message : ${parsed.data.message}`,
      ]),
    });

    const ticket = await bankStore.createSupportTicket({
      reference,
      userId: user.id,
      subject: parsed.data.subject,
      category: parsed.data.category,
      message: parsed.data.message,
      zohoForwarded: mailRes.sent,
      status: 'open',
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'support',
      title: `Demande d’assistance ${reference} enregistrée`,
      message: `Votre message a été transmis au service clientèle (${supportAddr}).`,
      emailSent: false,
    });

    res.status(201).json({
      ticket,
      supportEmail: supportAddr,
      supportWhatsapp: SUPPORT_WHATSAPP_RAW,
    });
  } catch (err) {
    console.error('[SUPPORT-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de l’envoi du message au service clientèle.' });
  }
});

export default router;
