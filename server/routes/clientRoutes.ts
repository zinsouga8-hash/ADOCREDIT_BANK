import { Router } from 'express';
import { z } from 'zod';
import {
  ACCOUNT_TYPE_LABELS,
  CARD_TYPE_LABELS,
  CurrencyCode,
  TX_STATUS_LABELS,
  TX_TYPE_LABELS,
  formatMoney,
} from '../../src/shared/banking.ts';
import { env, isSmtpConfigured } from '../config/env.ts';
import { bankStore } from '../db/store.ts';
import { AuthRequest, requireAuth } from '../middleware/auth.ts';
import { getClientMeta } from '../middleware/security.ts';
import { buildInstitutionalEmailHtml, sendBankEmail } from '../services/emailService.ts';
import {
  generateFinancingPdf,
  generateStatementPdf,
  generateTransactionReceiptPdf,
} from '../services/pdfService.ts';
import {
  generateRef,
  generateSimAccountNumber,
  generateSimExpiry,
  generateSimIban,
  generateSimMaskedPan,
} from '../utils/crypto.ts';

const router = Router();
router.use(requireAuth);

// -----------------------------------------------------------------------------
// OVERVIEW
// -----------------------------------------------------------------------------
router.get('/overview', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const [accounts, cards, transactions, notifications, financing, beneficiaries] =
      await Promise.all([
        bankStore.listUserAccounts(userId),
        bankStore.listUserCards(userId),
        bankStore.listUserTransactions(userId),
        bankStore.listUserNotifications(userId),
        bankStore.listUserFinancing(userId),
        bankStore.listUserBeneficiaries(userId),
      ]);

    res.json({
      accounts,
      cards,
      transactions,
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
  res.json({ accounts });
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
      ibanSim: generateSimIban(user.country),
      accountType,
      currency: currency as CurrencyCode,
      label,
      initialBalanceCents: 0,
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'account',
      title: 'Nouveau compte simulé ouvert',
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

    res.status(201).json({ account });
  } catch (err) {
    console.error('[CREATE-ACCOUNT-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de l’ouverture du compte.' });
  }
});

// -----------------------------------------------------------------------------
// TRANSACTIONS (DEPOSIT, WITHDRAWAL, TRANSFERS, MERCHANT PAYMENT)
// -----------------------------------------------------------------------------
router.get('/transactions', async (req: AuthRequest, res) => {
  const transactions = await bankStore.listUserTransactions(req.user!.id);
  res.json({ transactions });
});

const depositSchema = z.object({
  accountId: z.string().uuid(),
  amount: z.number().positive().max(10_000_000),
  description: z.string().trim().min(2).max(200),
});

router.post('/transactions/deposit', async (req: AuthRequest, res) => {
  try {
    const parsed = depositSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Montant ou compte invalide.' });
    }
    const { accountId, amount, description } = parsed.data;
    const user = req.user!;
    const account = await bankStore.getAccountById(accountId);
    if (!account || account.userId !== user.id) {
      return res.status(404).json({ error: 'Compte introuvable.' });
    }
    if (account.status !== 'active') {
      return res.status(400).json({ error: 'Ce compte n’est pas actif.' });
    }

    const amountCents = Math.round(amount * 100);
    const tx = await bankStore.executeAtomicTransaction({
      reference: generateRef('DEP'),
      userId: user.id,
      toAccountId: account.id,
      operationType: 'deposit',
      amountCents,
      currency: account.currency,
      description,
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'transaction',
      title: tx.status === 'pending' ? 'Dépôt simulé en attente' : 'Dépôt simulé crédité',
      message: `${formatMoney(amountCents, account.currency)} sur ${account.label} (${tx.reference}).`,
      emailSent: false,
    });

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'transaction.deposit',
      operationType: 'transaction',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { txId: tx.id, reference: tx.reference, amountCents, currency: account.currency },
    });

    res.status(201).json({ transaction: tx });
  } catch (err: any) {
    console.error('[DEPOSIT-ERROR]', err);
    res.status(400).json({ error: 'Impossible d’effectuer le dépôt simulé.' });
  }
});

const withdrawSchema = z.object({
  accountId: z.string().uuid(),
  amount: z.number().positive().max(10_000_000),
  description: z.string().trim().min(2).max(200),
});

router.post('/transactions/withdraw', async (req: AuthRequest, res) => {
  try {
    const parsed = withdrawSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Paramètres de retrait invalides.' });
    }
    const { accountId, amount, description } = parsed.data;
    const user = req.user!;
    const account = await bankStore.getAccountById(accountId);
    if (!account || account.userId !== user.id) {
      return res.status(404).json({ error: 'Compte introuvable.' });
    }
    if (account.status !== 'active') {
      return res.status(400).json({ error: 'Ce compte n’est pas actif.' });
    }

    const amountCents = Math.round(amount * 100);
    const tx = await bankStore.executeAtomicTransaction({
      reference: generateRef('RET'),
      userId: user.id,
      fromAccountId: account.id,
      operationType: 'withdrawal',
      amountCents,
      currency: account.currency,
      description,
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'transaction',
      title: tx.status === 'pending' ? 'Retrait simulé en attente' : 'Retrait simulé effectué',
      message: `${formatMoney(amountCents, account.currency)} depuis ${account.label} (${tx.reference}).`,
      emailSent: false,
    });

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'transaction.withdraw',
      operationType: 'transaction',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { txId: tx.id, reference: tx.reference, amountCents },
    });

    res.status(201).json({ transaction: tx });
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_FUNDS') {
      return res.status(400).json({ error: 'Solde disponible insuffisant pour ce retrait.' });
    }
    res.status(400).json({ error: 'Impossible d’effectuer le retrait simulé.' });
  }
});

const transferSchema = z.object({
  mode: z.enum(['internal', 'beneficiary', 'international']),
  fromAccountId: z.string().uuid(),
  toAccountId: z.string().uuid().optional(),
  beneficiaryId: z.string().uuid().optional(),
  recipientLabel: z.string().trim().max(160).optional(),
  amount: z.number().positive().max(10_000_000),
  description: z.string().trim().min(2).max(200),
});

router.post('/transactions/transfer', async (req: AuthRequest, res) => {
  try {
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Paramètres de virement invalides.' });
    }
    const { mode, fromAccountId, toAccountId, beneficiaryId, recipientLabel, amount, description } =
      parsed.data;
    const user = req.user!;
    const fromAccount = await bankStore.getAccountById(fromAccountId);
    if (!fromAccount || fromAccount.userId !== user.id) {
      return res.status(404).json({ error: 'Compte source introuvable.' });
    }
    if (fromAccount.status !== 'active') {
      return res.status(400).json({ error: 'Compte source inactif ou suspendu.' });
    }

    const amountCents = Math.round(amount * 100);
    let finalToAccountId: string | null = null;
    let finalBeneficiaryId: string | null = null;
    let opType: 'internal_transfer' | 'beneficiary_transfer' | 'international_transfer' =
      'internal_transfer';
    let fullDesc = description;

    if (mode === 'internal') {
      if (!toAccountId || toAccountId === fromAccountId) {
        return res.status(400).json({ error: 'Veuillez sélectionner un compte destinataire distinct.' });
      }
      const toAcc = await bankStore.getAccountById(toAccountId);
      if (!toAcc || toAcc.userId !== user.id) {
        return res.status(404).json({ error: 'Compte destinataire introuvable.' });
      }
      finalToAccountId = toAcc.id;
      opType = 'internal_transfer';
      fullDesc = `${description} → ${toAcc.label}`;
    } else if (mode === 'beneficiary') {
      if (!beneficiaryId) {
        return res.status(400).json({ error: 'Veuillez sélectionner un bénéficiaire.' });
      }
      const ben = await bankStore.getBeneficiaryById(beneficiaryId);
      if (!ben || ben.userId !== user.id) {
        return res.status(404).json({ error: 'Bénéficiaire introuvable.' });
      }
      finalBeneficiaryId = ben.id;
      opType = 'beneficiary_transfer';
      fullDesc = `${description} → ${ben.name} (${ben.accountRefSim})`;
    } else {
      opType = 'international_transfer';
      fullDesc = `${description}${recipientLabel ? ` → ${recipientLabel}` : ''}`;
    }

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
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'transaction',
      title: tx.status === 'pending' ? 'Virement en attente de validation' : 'Virement simulé exécuté',
      message: `${formatMoney(amountCents, fromAccount.currency)} — ${fullDesc} (${tx.reference}).`,
      emailSent: isSmtpConfigured,
    });

    if (isSmtpConfigured) {
      await sendBankEmail({
        to: user.email,
        subject: `ADOCREDIT BANK — Confirmation de virement simulé (${tx.reference})`,
        text: `Virement simulé de ${formatMoney(amountCents, fromAccount.currency)} (${TX_STATUS_LABELS[tx.status]}).`,
        html: buildInstitutionalEmailHtml('Opération de virement enregistrée', [
          `Bonjour ${user.firstName},`,
          `Votre virement simulé référencé ${tx.reference} d’un montant de ${formatMoney(amountCents, fromAccount.currency)} a été enregistré avec le statut : ${TX_STATUS_LABELS[tx.status]}.`,
          `Description : ${fullDesc}`,
        ]),
      });
    }

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: `transaction.${opType}`,
      operationType: 'transaction',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { txId: tx.id, reference: tx.reference, amountCents },
    });

    res.status(201).json({ transaction: tx });
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_FUNDS') {
      return res.status(400).json({ error: 'Solde disponible insuffisant pour ce virement.' });
    }
    res.status(400).json({ error: 'Échec lors du virement simulé.' });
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
      return res.status(400).json({ error: 'Montant supérieur au plafond journalier simulé de la carte.' });
    }

    const account = await bankStore.getAccountById(card.accountId);
    if (!account) return res.status(404).json({ error: 'Compte associé introuvable.' });

    const tx = await bankStore.executeAtomicTransaction({
      reference: generateRef('PAY'),
      userId: user.id,
      fromAccountId: account.id,
      cardId: card.id,
      operationType: 'merchant_payment',
      amountCents,
      currency: account.currency,
      description: `Paiement simulé chez ${merchantName} (${card.maskedPanSim})`,
    });

    await bankStore.createNotification({
      userId: user.id,
      category: 'card',
      title: 'Paiement marchand simulé',
      message: `${formatMoney(amountCents, account.currency)} chez ${merchantName} (${card.maskedPanSim}).`,
      emailSent: false,
    });

    res.status(201).json({ transaction: tx });
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_FUNDS') {
      return res.status(400).json({ error: 'Solde insuffisant sur le compte rattaché à la carte.' });
    }
    res.status(400).json({ error: 'Impossible d’effectuer le paiement marchand simulé.' });
  }
});

// -----------------------------------------------------------------------------
// CARDS (VIRTUAL, DEBIT, PREPAID, PREMIUM — STRICTLY TEST / SIMULATION)
// -----------------------------------------------------------------------------
router.get('/cards', async (req: AuthRequest, res) => {
  const cards = await bankStore.listUserCards(req.user!.id);
  res.json({ cards });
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
    if (account.status !== 'active') {
      return res.status(400).json({ error: 'Le compte associé doit être actif.' });
    }

    // Virtual & prepaid test cards are provisioned immediately; physical debit/premium await admin approval
    const initialStatus = cardType === 'virtual' || cardType === 'prepaid' ? 'active' : 'pending';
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
      dailyLimitCents,
      monthlyLimitCents,
      status: initialStatus,
      replacedFromCardId: null,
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
      emailSent: false,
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

    res.status(201).json({ card });
  } catch (err) {
    console.error('[CREATE-CARD-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la demande de carte.' });
  }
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
    dailyLimitCents: card.dailyLimitCents,
    monthlyLimitCents: card.monthlyLimitCents,
    status: card.cardType === 'virtual' || card.cardType === 'prepaid' ? 'active' : 'pending',
    replacedFromCardId: card.id,
  });

  await bankStore.createNotification({
    userId: req.user!.id,
    category: 'card',
    title: 'Remplacement de carte demandé',
    message: `Votre ancienne carte ${card.maskedPanSim} a été remplacée par ${replacement.maskedPanSim}.`,
    emailSent: false,
  });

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
  currency: z.enum(['MUR', 'EUR', 'USD', 'GBP', 'CHF']).default('MUR'),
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
  currency: z.enum(['MUR', 'EUR', 'USD', 'GBP', 'CHF']).default('MUR'),
  durationMonths: z.number().int().min(3).max(120),
  purpose: z.string().trim().min(4).max(300),
  employmentInfo: z.string().trim().min(3).max(240),
  monthlyIncome: z.number().nonnegative().max(10_000_000),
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
    await bankStore.createNotification({
      userId: user.id,
      category: 'financing',
      title: 'Demande de financement soumise',
      message: `Votre demande ${reqRecord.reference} (${formatMoney(reqRecord.amountCents, reqRecord.currency)}) est en attente d’examen.`,
      emailSent: false,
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
  await bankStore.createNotification({
    userId: req.user!.id,
    category: 'financing',
    title: 'Demande de financement soumise',
    message: `Votre dossier ${f.reference} a été transmis pour examen.`,
    emailSent: false,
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
      title: `Relevé simulé — ${account.label}`,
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
      title: `Justificatif simulé — ${tx.reference}`,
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
  res.setHeader('Content-Disposition', 'attachment; filename="ADOCREDIT-Historique-Simulation.csv"');
  res.send('\uFEFF' + header + rows);
});

// -----------------------------------------------------------------------------
// ASSISTANCE CLIENTÈLE — ZOHO MAIL
// -----------------------------------------------------------------------------
router.get('/support', async (req: AuthRequest, res) => {
  const tickets = await bankStore.listUserSupportTickets(req.user!.id);
  res.json({ tickets, supportEmail: env.zohoSupportEmail });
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

    const supportAddr = env.zohoSupportEmail || 'support@adocreditbank.com';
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
      message: env.zohoSupportEmail
        ? `Votre message a été transmis au service clientèle (${env.zohoSupportEmail}).`
        : 'Votre demande d’assistance a bien été enregistrée par notre service clientèle.',
      emailSent: false,
    });

    res.status(201).json({ ticket, supportEmail: env.zohoSupportEmail });
  } catch (err) {
    console.error('[SUPPORT-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de l’envoi du message au service clientèle.' });
  }
});

export default router;
