import { Router } from 'express';
import { z } from 'zod';
import {
  COUNTRIES,
  CurrencyCode,
  DEPOSIT_REQUEST_STATUS_LABELS,
  FINANCING_STATUS_LABELS,
  KYC_ALLOWED_MIME_TYPES,
  PUBLIC_LOAN_STATUS_LABELS,
  TX_STATUS_LABELS,
  formatMoney,
  isValidCustomAccountIdentifier,
  normalizeCustomAccountIdentifier,
} from '../../src/shared/banking.ts';
import { env } from '../config/env.ts';
import { bankStore } from '../db/store.ts';
import {
  AuthRequest,
  requireAdminAccess,
  requireAuth,
  requirePermission,
  sanitizeUser,
} from '../middleware/auth.ts';
import { createRateLimiter, getClientMeta, verifyCsrfHeader } from '../middleware/security.ts';
import { ensureEnvSuperAdmin } from '../services/adminInit.ts';
import { sendInstitutionalNotification } from '../services/emailService.ts';
import {
  generateCsrfToken,
  generateCustomAccountIdentifier,
  generateRef,
  generateSessionToken,
  generateSimAccountNumber,
  generateSimCvv,
  generateSimExpiry,
  generateSimMaskedPan,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../utils/crypto.ts';
import { setSessionCookie } from '../utils/sessionCookie.ts';

const router = Router();

const bootstrapLimiter = createRateLimiter({
  keyPrefix: 'admin-bootstrap',
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Trop de tentatives d’initialisation administrateur.',
});

const adminAuthLimiter = createRateLimiter({
  keyPrefix: 'admin-login',
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Trop de tentatives de connexion administrateur. Veuillez patienter.',
});

// -----------------------------------------------------------------------------
// FIRST-RUN SINGLE SUPER ADMIN STATUS & BOOTSTRAP + DEDICATED ADMIN LOGIN
// -----------------------------------------------------------------------------
router.get('/bootstrap-status', async (_req, res) => {
  await ensureEnvSuperAdmin();
  const hasSuper = await bankStore.hasSuperAdmin();
  res.json({
    needsBootstrap: !hasSuper,
    requiresEnvPasscode: Boolean(env.adminInitialPassword),
  });
});

const bootstrapSchema = z.object({
  clientCode: z.string().trim().min(3).max(40).optional(),
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(200),
  password: z.string().min(10, 'Minimum 10 caractères pour le Super Administrateur').max(128),
  pin: z.string().trim().regex(/^\d{6}$/, 'Le code PIN administrateur doit contenir 6 chiffres'),
  bootstrapPasscode: z.string().optional(),
});

router.post('/bootstrap', verifyCsrfHeader, bootstrapLimiter, async (req, res) => {
  try {
    await ensureEnvSuperAdmin();
    const alreadyExists = await bankStore.hasSuperAdmin();
    if (alreadyExists) {
      return res.status(403).json({
        error: 'Le Super Administrateur principal existe déjà. L’initialisation est verrouillée.',
      });
    }

    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides.' });
    }

    if (env.adminInitialPassword && parsed.data.bootstrapPasscode !== env.adminInitialPassword) {
      return res.status(403).json({ error: 'Code d’initialisation administrateur invalide.' });
    }

    const meta = getClientMeta(req);
    const passwordHash = await hashPassword(parsed.data.password);
    const pinHash = await hashPassword(parsed.data.pin);
    const adminUser = await bankStore.createUser({
      clientCode: parsed.data.clientCode || env.adminInitialUsername || 'ADM-PRINCIPAL',
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      email: parsed.data.email,
      phone: '+33 1 00 00 00 00',
      birthDate: '1990-01-01',
      country: 'France',
      address: '24 Avenue de l’Opéra, 75001 Paris, France',
      passwordHash,
      pinHash,
      preferredCurrency: 'EUR',
      emailVerified: true,
      status: 'active',
      roles: ['super_admin'],
    });

    const rawToken = generateSessionToken();
    const csrfToken = generateCsrfToken();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await bankStore.createSession({
      userId: adminUser.id,
      tokenHash: hashToken(rawToken),
      csrfToken,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      expiresAt,
    });

    await bankStore.recordAuditLog({
      actorUserId: adminUser.id,
      actorEmail: adminUser.email,
      action: 'admin.bootstrap_super_admin',
      operationType: 'admin',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {},
    });

    setSessionCookie(req, res, rawToken, 24 * 60 * 60 * 1000);
    res.status(201).json({
      message: 'Super Administrateur principal initialisé avec succès.',
      token: rawToken,
      csrfToken,
      user: sanitizeUser(adminUser),
    });
  } catch (err: any) {
    console.error('[ADMIN-BOOTSTRAP-ERROR]', err);
    if (err?.message === 'EMAIL_EXISTS') {
      return res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée.' });
    }
    res.status(500).json({ error: 'Erreur lors de l’initialisation du Super Administrateur.' });
  }
});

const adminLoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Identifiant ou adresse e-mail requis').max(200),
  password: z.string().min(1, 'Mot de passe requis'),
  pin: z.string().trim().regex(/^\d{6}$/, 'Code PIN administrateur à 6 chiffres requis'),
});

router.post('/login', verifyCsrfHeader, adminAuthLimiter, async (req, res) => {
  try {
    await ensureEnvSuperAdmin();
    const parsed = adminLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Identifiants ou code PIN administrateur invalides.' });
    }
    const { identifier, password, pin } = parsed.data;
    const meta = getClientMeta(req);
    const user = await bankStore.getUserByEmailOrCode(identifier);

    if (!user || !user.roles.includes('super_admin')) {
      await bankStore.recordAuditLog({
        actorUserId: null,
        actorEmail: identifier.toLowerCase(),
        action: 'admin.login',
        operationType: 'admin_auth',
        outcome: 'denied',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: { reason: 'invalid_admin_identifier' },
      });
      return res.status(401).json({ error: 'Identifiant, mot de passe ou code PIN administrateur incorrect.' });
    }

    if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
      return res.status(423).json({
        error: 'Accès administrateur temporairement verrouillé suite à plusieurs échecs. Réessayez plus tard.',
      });
    }

    if (user.status !== 'active') {
      return res.status(403).json({ error: 'Compte administrateur inactif.' });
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
        action: 'admin.login',
        operationType: 'admin_auth',
        outcome: 'denied',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: { failedAttempts: nextAttempts },
      });
      return res.status(401).json({
        error: lockedUntil
          ? 'Trop de tentatives échouées. Accès verrouillé pendant 15 minutes.'
          : 'Identifiant, mot de passe ou code PIN administrateur incorrect.',
      });
    }

    await bankStore.updateUser(user.id, {
      failedLoginAttempts: 0,
      lockedUntil: null,
    });

    const rawToken = generateSessionToken();
    const csrfToken = generateCsrfToken();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();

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
      action: 'admin.login',
      operationType: 'admin_auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { clientCode: user.clientCode },
    });

    setSessionCookie(req, res, rawToken, 12 * 60 * 60 * 1000);
    res.json({
      token: rawToken,
      csrfToken,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error('[ADMIN-LOGIN-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la connexion administrateur.' });
  }
});

// All routes below require authenticated Super Administrator
router.use(requireAuth, requireAdminAccess);

// -----------------------------------------------------------------------------
// A. ADMIN LIVE SYNC STREAM (SSE) & DASHBOARD
// -----------------------------------------------------------------------------
router.get('/events', requirePermission('admin:dashboard'), (req: AuthRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'connected', at: new Date().toISOString() })}\n\n`);

  const unsub = bankStore.subscribeBankEvents((ev) => {
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  });
  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsub();
  });
});

router.get('/dashboard', requirePermission('admin:dashboard'), async (_req: AuthRequest, res) => {
  try {
    const [users, accounts, cards, transactions, financing, publicLoans, auditLogs, depositRequests] =
      await Promise.all([
        bankStore.listUsers(),
        bankStore.listAllAccounts(),
        bankStore.listAllCards(),
        bankStore.listAllTransactions(),
        bankStore.listAllFinancing(),
        bankStore.listPublicLoanRequests(),
        bankStore.listAuditLogs(),
        bankStore.listDepositRequests(),
      ]);

    const clients = users.filter((u) => u.roles.includes('client'));
    const stats = {
      totalClients: clients.length,
      activeClients: clients.filter((c) => c.status === 'active').length,
      inactiveClients: clients.filter((c) => c.status === 'inactive').length,
      pendingRegistrations: clients.filter((c) => c.status === 'pending_approval').length,
      totalAccounts: accounts.length,
      activeAccounts: accounts.filter((a) => a.status === 'active').length,
      pendingApprovalAccounts: accounts.filter(
        (a) => a.status === 'pending_approval' || a.status === 'inactive'
      ).length,
      suspendedAccounts: accounts.filter((a) => a.status === 'suspended').length,
      totalCards: cards.length,
      activeCards: cards.filter((c) => c.status === 'active').length,
      blockedCards: cards.filter((c) => c.status === 'blocked').length,
      pendingCards: cards.filter((c) => c.status === 'pending').length,
      totalTransactions: transactions.length,
      pendingTransactions: transactions.filter((t) => t.status === 'pending' || t.status === 'processing').length,
      totalFinancing: financing.length + publicLoans.length,
      pendingFinancing:
        financing.filter((f) => f.status === 'submitted' || f.status === 'under_review').length +
        publicLoans.filter((p) => p.status === 'new').length,
      totalPublicLoans: publicLoans.length,
      pendingPublicLoans: publicLoans.filter((p) => p.status === 'new').length,
      totalDepositRequests: depositRequests.length,
      pendingDepositRequests: depositRequests.filter(
        (d) => d.status === 'pending_validation' || d.status === 'info_requested'
      ).length,
      backendMode: bankStore.getBackendMode(),
    };

    res.json({
      stats,
      recentTransactions: transactions.slice(0, 12),
      recentAudit: auditLogs.slice(0, 15),
      financingSummary: financing.slice(0, 8),
    });
  } catch (err) {
    console.error('[ADMIN-DASHBOARD-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les indicateurs administrateur.' });
  }
});

// -----------------------------------------------------------------------------
// B. CLIENTS & PENDING REGISTRATIONS MANAGEMENT
// -----------------------------------------------------------------------------
router.get('/registrations', requirePermission('clients:read'), async (_req, res) => {
  try {
    const [users, accounts] = await Promise.all([bankStore.listUsers(), bankStore.listAllAccounts()]);
    const pendingClients = users
      .filter(
        (u) =>
          u.roles.includes('client') &&
          (u.status === 'pending_approval' || u.status === 'inactive' || u.status === 'rejected')
      )
      .map((u) => ({
        ...sanitizeUser(u),
        accounts: accounts.filter((a) => a.userId === u.id),
      }));
    res.json({ registrations: pendingClients });
  } catch (err) {
    console.error('[ADMIN-REGISTRATIONS-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les demandes d’inscription.' });
  }
});

router.post('/registrations/:id/decision', requirePermission('clients:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      decision: z.enum(['approve', 'reject']),
      reason: z.string().trim().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Décision invalide.' });
    }
    const { decision } = parsed.data;
    const reason =
      parsed.data.reason?.trim() ||
      (decision === 'approve'
        ? "Demande d'ouverture de compte approuvée (en attente d'activation manuelle)."
        : "Demande d'ouverture de compte non retenue.");

    const result = await bankStore.approveOrRejectRegistration({
      userId: req.params.id,
      decision,
      adminId: req.user!.id,
      reason,
    });

    const primaryAccount = result.accounts[0];
    const mailRes = await sendInstitutionalNotification({
      to: result.user.email,
      subject:
        decision === 'approve'
          ? 'ADOCREDIT BANK — Votre compte est approuvé (en attente d’activation)'
          : "ADOCREDIT BANK — Suite donnée à votre demande d'inscription",
      title:
        decision === 'approve'
          ? 'Demande approuvée — Activation en attente'
          : "Demande d'ouverture de compte refusée",
      paragraphs:
        decision === 'approve'
          ? [
              `Bonjour ${result.user.firstName} ${result.user.lastName},`,
              "Votre demande d'inscription auprès d'ADOCREDIT BANK a été approuvée par notre service administratif.",
              "Votre compte bancaire a bien été approuvé avec un solde initial de 0,00, mais il demeure actuellement inactif jusqu'à son activation finale par l'administration.",
            ]
          : [
              `Bonjour ${result.user.firstName} ${result.user.lastName},`,
              "Après examen de votre dossier par notre service administratif, nous ne sommes pas en mesure d'approuver l'ouverture de votre compte à ce stade.",
              `Motif : ${reason}`,
            ],
      summaryRows: [
        { label: 'Identifiant client', value: result.user.clientCode },
        ...(primaryAccount
          ? [
              { label: 'Compte', value: `${primaryAccount.accountNumber} (${primaryAccount.currency})` },
              { label: 'IBAN', value: primaryAccount.ibanSim },
              { label: 'Solde', value: formatMoney(primaryAccount.availableBalanceCents, primaryAccount.currency) },
            ]
          : []),
        {
          label: 'Statut',
          value: decision === 'approve' ? 'Approuvé · Inactif (activation en attente)' : 'Refusé',
        },
      ],
    });

    await bankStore.createNotification({
      userId: result.user.id,
      category: 'account',
      title:
        decision === 'approve'
          ? 'Compte approuvé — Activation en attente'
          : "Demande d'ouverture refusée",
      message:
        decision === 'approve'
          ? `Votre dossier (${result.user.clientCode}) a été approuvé. Votre compte demeure inactif jusqu’à son activation par l’administration.`
          : `Votre demande d'ouverture a été refusée. Motif : ${reason}`,
      emailSent: mailRes.sent,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: result.user.id,
      actionType: `registration.${decision}`,
      reason,
      payloadJson: { resultingStatus: result.user.status },
    });

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: `admin.registration_${decision}`,
      operationType: 'admin',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { targetUserId: result.user.id, resultingStatus: result.user.status },
    });

    res.json({
      client: sanitizeUser(result.user),
      accounts: result.accounts,
      message:
        decision === 'approve'
          ? 'Demande approuvée : le compte est désormais approuvé mais demeure inactif jusqu’à son activation.'
          : "Demande d'inscription refusée.",
    });
  } catch (err: any) {
    console.error('[ADMIN-REGISTRATION-DECISION-ERROR]', err);
    if (err?.message === 'USER_NOT_FOUND') {
      return res.status(404).json({ error: 'Client introuvable.' });
    }
    res.status(500).json({ error: 'Impossible de traiter la décision administrative.' });
  }
});

router.get('/clients', requirePermission('clients:read'), async (_req, res) => {
  try {
    const [users, accounts, cards] = await Promise.all([
      bankStore.listUsers(),
      bankStore.listAllAccounts(),
      bankStore.listAllCards(),
    ]);

    const clients = users
      .filter((u) => u.roles.includes('client'))
      .map((u) => {
        const userAccounts = accounts.filter((a) => a.userId === u.id);
        const userCards = cards.filter((c) => c.userId === u.id);
        return {
          ...sanitizeUser(u),
          accountsCount: userAccounts.length,
          cardsCount: userCards.length,
        };
      });

    res.json({ clients });
  } catch (err) {
    console.error('[ADMIN-CLIENTS-LIST-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger la liste des clients.' });
  }
});

router.get('/clients/:id', requirePermission('clients:read'), async (req, res) => {
  try {
    const client = await bankStore.getUserById(req.params.id);
    if (!client) return res.status(404).json({ error: 'Client introuvable.' });

    const [rawAccounts, cards, transactions, financing, sessions, adminActions] = await Promise.all([
      bankStore.listUserAccounts(client.id),
      bankStore.listUserCards(client.id),
      bankStore.listUserTransactions(client.id),
      bankStore.listUserFinancing(client.id),
      bankStore.listUserSessions(client.id),
      bankStore.listAdminActions(),
    ]);

    const accounts = await Promise.all(
      rawAccounts.map(async (acc) => ({
        ...acc,
        securityCodes: acc.securityCodes || (await bankStore.ensureAccountSecurityCodes(acc.id)),
      }))
    );

    const identifierHistory = adminActions.filter(
      (a) => a.actionType === 'account.identifier_update' && a.targetUserId === client.id
    );

    res.json({
      client: sanitizeUser(client),
      accounts,
      cards,
      transactions: transactions.map(({ verificationData, ...rest }) => ({
        ...rest,
        verificationState: verificationData
          ? {
              step: verificationData.step,
              progressPercent: verificationData.progressPercent,
            }
          : null,
      })),
      financing,
      identifierHistory,
      sessions: sessions.map((s) => ({
        id: s.id,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
      })),
    });
  } catch (err) {
    console.error('[ADMIN-CLIENT-DOSSIER-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger le dossier complet du client.' });
  }
});

router.get('/clients/:id/kyc/:kind', requirePermission('clients:read'), async (req, res) => {
  try {
    const kind = req.params.kind;
    if (kind !== 'id' && kind !== 'address') {
      return res.status(400).json({ error: 'Type de document KYC invalide.' });
    }
    const client = await bankStore.getUserById(req.params.id);
    if (!client) return res.status(404).json({ error: 'Client introuvable.' });

    const doc = kind === 'id' ? client.kycData?.idDocument : client.kycData?.proofOfAddress;
    if (!doc || !doc.base64Data) {
      return res.status(404).json({ error: 'Document KYC introuvable.' });
    }
    if (!(KYC_ALLOWED_MIME_TYPES as readonly string[]).includes(doc.mimeType)) {
      return res.status(400).json({ error: 'Type de fichier non autorisé.' });
    }

    const buffer = Buffer.from(doc.base64Data, 'base64');
    const safeName = (doc.fileName || `kyc-${kind}`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
    res.send(buffer);
  } catch (err) {
    console.error('[ADMIN-KYC-ERROR]', err);
    res.status(500).json({ error: 'Impossible de récupérer le document KYC.' });
  }
});

const adminCreateClientSchema = z.object({
  firstName: z.string().trim().min(2).max(80),
  lastName: z.string().trim().min(2).max(80),
  email: z.string().trim().email(),
  phone: z.string().trim().min(6).max(35),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  country: z.string().trim().min(2).max(80).default(COUNTRIES[0]),
  address: z.string().trim().min(4).max(240),
  password: z.string().min(8).max(128),
  pin: z.string().trim().regex(/^\d{6}$/, 'Code PIN client à 6 chiffres requis'),
  preferredCurrency: z.enum(['EUR', 'USD', 'GBP', 'CHF', 'MUR']).default('EUR'),
});

router.post('/clients', requirePermission('clients:write'), async (req: AuthRequest, res) => {
  try {
    const parsed = adminCreateClientSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données client invalides.' });
    }
    const d = parsed.data;
    const passwordHash = await hashPassword(d.password);
    const pinHash = await hashPassword(d.pin);
    const client = await bankStore.createUser({
      clientCode: generateRef('CLI'),
      firstName: d.firstName,
      lastName: d.lastName,
      email: d.email,
      phone: d.phone,
      birthDate: d.birthDate,
      country: d.country,
      address: d.address,
      passwordHash,
      pinHash,
      preferredCurrency: d.preferredCurrency as CurrencyCode,
      emailVerified: true,
      status: 'inactive',
      roles: ['client'],
      assignedBy: req.user!.id,
    });

    await bankStore.createAccount({
      userId: client.id,
      accountNumber: generateSimAccountNumber(),
      ibanSim: generateCustomAccountIdentifier(),
      accountType: 'checking',
      currency: client.preferredCurrency,
      label: `Compte courant principal (${client.preferredCurrency})`,
      initialBalanceCents: 0,
      status: 'inactive',
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: client.id,
      actionType: 'client.create',
      reason: 'Création manuelle d’un profil client (solde 0,00 — inactif)',
      payloadJson: { clientCode: client.clientCode },
    });

    res.status(201).json({ client: sanitizeUser(client) });
  } catch (err: any) {
    if (err?.message === 'EMAIL_EXISTS') {
      return res.status(409).json({ error: 'Un compte utilise déjà cet e-mail.' });
    }
    res.status(500).json({ error: 'Erreur lors de la création du client.' });
  }
});

const adminUpdateClientSchema = z.object({
  firstName: z.string().trim().min(2).max(80).optional(),
  lastName: z.string().trim().min(2).max(80).optional(),
  email: z.string().trim().email('Adresse e-mail invalide').max(200).optional(),
  phone: z.string().trim().min(6).max(35).optional(),
  country: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().min(4).max(240).optional(),
  preferredCurrency: z.enum(['MUR', 'EUR', 'USD', 'GBP', 'CHF']).optional(),
  status: z.enum(['pending_approval', 'inactive', 'active', 'rejected', 'suspended', 'disabled']).optional(),
  reason: z.string().trim().max(240).default('Mise à jour administrative'),
});

router.patch('/clients/:id', requirePermission('clients:write'), async (req: AuthRequest, res) => {
  try {
    const parsed = adminUpdateClientSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides.' });
    }
    const { reason, ...patch } = parsed.data;
    const target = await bankStore.getUserById(req.params.id);
    if (!target) return res.status(404).json({ error: 'Client introuvable.' });

    const updated = await bankStore.updateUser(target.id, patch);
    if (patch.status && (patch.status === 'suspended' || patch.status === 'disabled' || patch.status === 'rejected')) {
      await bankStore.revokeOtherSessions(target.id, null);
    }
    if (patch.status) {
      const userAccounts = await bankStore.listUserAccounts(target.id);
      for (const acc of userAccounts) {
        if (
          patch.status === 'active' &&
          (acc.status === 'pending_approval' || acc.status === 'inactive' || acc.status === 'suspended')
        ) {
          await bankStore.updateAccount(acc.id, { status: 'active' });
        } else if (
          patch.status === 'inactive' &&
          (acc.status === 'active' || acc.status === 'pending_approval')
        ) {
          await bankStore.updateAccount(acc.id, { status: 'inactive' });
        } else if (
          patch.status === 'suspended' &&
          (acc.status === 'active' || acc.status === 'inactive' || acc.status === 'pending_approval')
        ) {
          await bankStore.updateAccount(acc.id, { status: 'suspended' });
        } else if (
          (patch.status === 'rejected' || patch.status === 'disabled') &&
          acc.status !== 'closed'
        ) {
          await bankStore.updateAccount(acc.id, {
            status: patch.status === 'rejected' ? 'rejected' : 'closed',
          });
        }
      }
    }

    let emailSent = false;
    if (patch.status && patch.status !== target.status) {
      const mailRes = await sendInstitutionalNotification({
        to: updated!.email,
        subject:
          patch.status === 'active'
            ? 'ADOCREDIT BANK — Votre espace client est activé'
            : 'ADOCREDIT BANK — Mise à jour du statut de votre espace client',
        title:
          patch.status === 'active'
            ? 'Compte client activé'
            : 'Mise à jour administrative de votre compte',
        paragraphs: [
          `Bonjour ${updated!.firstName} ${updated!.lastName},`,
          patch.status === 'active'
            ? 'Votre espace client ADOCREDIT BANK est désormais actif. Vous pouvez effectuer vos opérations bancaires normalement.'
            : `Le statut de votre espace client a été mis à jour (${patch.status}). Motif : ${reason}.`,
        ],
        summaryRows: [
          { label: 'Identifiant client', value: updated!.clientCode },
          { label: 'Nouveau statut', value: patch.status },
          { label: 'Motif', value: reason },
        ],
      });
      emailSent = mailRes.sent;
    }

    await bankStore.createNotification({
      userId: target.id,
      category: 'admin',
      title: 'Mise à jour administrative de votre profil',
      message: `Une action administrative a été appliquée : ${reason}.`,
      emailSent,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: target.id,
      actionType: 'client.update',
      reason,
      payloadJson: patch,
    });

    res.json({ client: sanitizeUser(updated!) });
  } catch (err: any) {
    console.error('[ADMIN-CLIENT-UPDATE-ERROR]', err);
    if (err?.message === 'EMAIL_EXISTS') {
      return res.status(409).json({ error: 'Cette adresse e-mail est déjà attribuée à un autre compte.' });
    }
    res.status(500).json({ error: 'Impossible de mettre à jour le profil client.' });
  }
});

// -----------------------------------------------------------------------------
// C. ACCOUNTS MANAGEMENT
// -----------------------------------------------------------------------------
router.get('/accounts', requirePermission('accounts:read'), async (_req, res) => {
  try {
    const [accounts, users] = await Promise.all([bankStore.listAllAccounts(), bankStore.listUsers()]);
    const userMap = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName} (${u.clientCode})`]));
    res.json({
      accounts: accounts.map((a) => ({
        ...a,
        ownerLabel: userMap.get(a.userId) || 'Client inconnu',
      })),
    });
  } catch (err) {
    console.error('[ADMIN-ACCOUNTS-LIST-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les comptes bancaires.' });
  }
});

router.get('/accounts/identifier-history', requirePermission('accounts:read'), async (_req, res) => {
  try {
    const [adminActions, users] = await Promise.all([
      bankStore.listAdminActions(),
      bankStore.listUsers(),
    ]);
    const userMap = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName} (${u.clientCode})`]));
    const history = adminActions
      .filter((a) => a.actionType === 'account.identifier_update')
      .map((a) => ({
        ...a,
        adminLabel: userMap.get(a.adminUserId) || 'Administrateur',
        targetLabel: a.targetUserId ? userMap.get(a.targetUserId) || 'Client' : 'Client',
      }));
    res.json({ history });
  } catch (err) {
    console.error('[ADMIN-ID-HISTORY-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger l’historique des identifiants.' });
  }
});

router.post('/accounts', requirePermission('accounts:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      userId: z.string().uuid(),
      accountType: z.enum(['checking', 'savings', 'secondary', 'multicurrency']),
      currency: z.enum(['MUR', 'EUR', 'USD', 'GBP', 'CHF']),
      label: z.string().trim().min(2).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Paramètres invalides.' });
    const client = await bankStore.getUserById(parsed.data.userId);
    if (!client) return res.status(404).json({ error: 'Client introuvable.' });

    const account = await bankStore.createAccount({
      userId: client.id,
      accountNumber: generateSimAccountNumber(),
      ibanSim: generateCustomAccountIdentifier(),
      accountType: parsed.data.accountType,
      currency: parsed.data.currency as CurrencyCode,
      label: parsed.data.label,
      initialBalanceCents: 0,
      status: client.status === 'active' ? 'active' : 'inactive',
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: client.id,
      actionType: 'account.create',
      reason: 'Ouverture de compte administratif',
      payloadJson: { accountId: account.id, accountNumber: account.accountNumber },
    });

    res.status(201).json({ account });
  } catch (err) {
    console.error('[ADMIN-ACCOUNT-CREATE-ERROR]', err);
    res.status(500).json({ error: 'Impossible de créer le compte bancaire.' });
  }
});

router.post('/accounts/:id/identifier', requirePermission('accounts:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      identifier: z.string().trim().min(20).max(32),
      reason: z.string().trim().min(3).max(240).default('Modification administrative de l’identifiant de compte'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Format requis : FR76 suivi exactement de 17 chiffres.' });
    }
    const cleanId = normalizeCustomAccountIdentifier(parsed.data.identifier);
    if (!isValidCustomAccountIdentifier(cleanId)) {
      return res.status(400).json({
        error: 'Identifiant invalide. Il doit commencer par FR76 suivi exactement de 17 chiffres.',
      });
    }

    const { account, previousIdentifier } = await bankStore.updateAccountIdentifier(
      req.params.id,
      cleanId
    );

    const owner = await bankStore.getUserById(account.userId);
    let emailSent = false;
    if (owner) {
      const mailRes = await sendInstitutionalNotification({
        to: owner.email,
        subject: `ADOCREDIT BANK — Mise à jour de votre identifiant de compte (${account.accountNumber})`,
        title: 'Identifiant de compte mis à jour',
        paragraphs: [
          `Bonjour ${owner.firstName} ${owner.lastName},`,
          `L'identifiant personnalisé de votre compte ${account.label} (${account.accountNumber}) a été modifié par notre service administratif.`,
        ],
        summaryRows: [
          { label: 'Compte', value: `${account.label} (${account.accountNumber})` },
          { label: 'Ancien identifiant', value: previousIdentifier },
          { label: 'Nouvel identifiant', value: account.ibanSim },
          { label: 'Motif', value: parsed.data.reason },
        ],
      });
      emailSent = mailRes.sent;
      await bankStore.createNotification({
        userId: owner.id,
        category: 'account',
        title: `Identifiant du compte ${account.accountNumber} modifié`,
        message: `Nouvel identifiant personnalisé : ${account.ibanSim} (motif : ${parsed.data.reason}).`,
        emailSent,
      });
    }

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: account.userId,
      actionType: 'account.identifier_update',
      reason: parsed.data.reason,
      payloadJson: {
        accountId: account.id,
        accountNumber: account.accountNumber,
        previousIdentifier,
        newIdentifier: account.ibanSim,
      },
    });

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'admin.account_identifier_update',
      operationType: 'admin',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {
        accountId: account.id,
        previousIdentifier,
        newIdentifier: account.ibanSim,
      },
    });

    res.json({
      account,
      previousIdentifier,
      message: 'Identifiant de compte mis à jour et synchronisé avec succès.',
    });
  } catch (err: any) {
    console.error('[ADMIN-ACCOUNT-ID-UPDATE-ERROR]', err);
    if (err?.message === 'ACCOUNT_NOT_FOUND') {
      return res.status(404).json({ error: 'Compte introuvable.' });
    }
    if (err?.message === 'INVALID_IDENTIFIER_FORMAT') {
      return res.status(400).json({
        error: 'Format invalide : saisissez FR76 suivi de 17 chiffres.',
      });
    }
    if (err?.message === 'IDENTIFIER_EXISTS') {
      return res.status(409).json({
        error: 'Cet identifiant est déjà attribué à un autre compte. Veuillez en saisir un autre.',
      });
    }
    res.status(500).json({ error: 'Impossible de mettre à jour l’identifiant du compte.' });
  }
});

router.post('/accounts/:id/regenerate-codes', requirePermission('accounts:write'), async (req: AuthRequest, res) => {
  try {
    const { account, securityCodes } = await bankStore.regenerateAccountSecurityCodes(req.params.id);

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: account.userId,
      actionType: 'account.security_codes_regenerate',
      reason: 'Régénération administrative des codes de sécurité (CAT, COT, CCF, CFT)',
      payloadJson: { accountId: account.id, accountNumber: account.accountNumber },
    });

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'admin.account_codes_regenerate',
      operationType: 'admin',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { accountId: account.id, accountNumber: account.accountNumber },
    });

    res.json({
      account,
      securityCodes,
      message: 'Nouveaux codes de sécurité générés et synchronisés avec les opérations en cours.',
    });
  } catch (err: any) {
    console.error('[ADMIN-CODES-REGEN-ERROR]', err);
    if (err?.message === 'ACCOUNT_NOT_FOUND') {
      return res.status(404).json({ error: 'Compte introuvable.' });
    }
    res.status(500).json({ error: 'Impossible de régénérer les codes de sécurité.' });
  }
});

router.patch('/accounts/:id', requirePermission('accounts:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      status: z.enum(['pending_approval', 'inactive', 'active', 'rejected', 'suspended', 'closed']).optional(),
      accountType: z.enum(['checking', 'savings', 'secondary', 'multicurrency']).optional(),
      label: z.string().trim().min(2).max(100).optional(),
      reason: z.string().trim().max(240).default('Mise à jour de compte'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Paramètres invalides.' });
    const { reason, ...patch } = parsed.data;
    const account = await bankStore.getAccountById(req.params.id);
    if (!account) return res.status(404).json({ error: 'Compte introuvable.' });

    const owner = await bankStore.getUserById(account.userId);
    if (patch.status === 'active' && owner?.status === 'pending_approval') {
      return res.status(400).json({
        error: 'Veuillez d’abord approuver la demande d’inscription du client avant d’activer ce compte.',
      });
    }

    const updated = await bankStore.updateAccount(account.id, patch);

    if (patch.status && owner) {
      if (patch.status === 'active' && (owner.status === 'inactive' || owner.status === 'suspended')) {
        await bankStore.updateUser(owner.id, { status: 'active' });
      } else if (patch.status === 'inactive' || patch.status === 'suspended') {
        const allUserAccounts = await bankStore.listUserAccounts(owner.id);
        const hasOtherActive = allUserAccounts.some((a) => a.id !== account.id && a.status === 'active');
        if (!hasOtherActive && owner.status === 'active') {
          await bankStore.updateUser(owner.id, { status: patch.status });
        }
        if (patch.status === 'suspended') {
          await bankStore.revokeOtherSessions(owner.id, null);
        }
      }
    }

    if (patch.status && patch.status !== account.status && owner) {
      const mailRes = await sendInstitutionalNotification({
        to: owner.email,
        subject:
          patch.status === 'active'
            ? `ADOCREDIT BANK — Compte ${account.accountNumber} activé`
            : `ADOCREDIT BANK — Statut du compte ${account.accountNumber} modifié`,
        title:
          patch.status === 'active'
            ? 'Activation de votre compte bancaire'
            : 'Mise à jour du statut de votre compte',
        paragraphs: [
          `Bonjour ${owner.firstName} ${owner.lastName},`,
          patch.status === 'active'
            ? `Votre compte ${account.label} (${account.accountNumber}) est désormais actif.`
            : `Le statut de votre compte ${account.label} (${account.accountNumber}) est désormais « ${patch.status} ». Motif : ${reason}.`,
        ],
        summaryRows: [
          { label: 'Compte', value: `${account.label} (${account.accountNumber})` },
          { label: 'IBAN', value: account.ibanSim },
          { label: 'Nouveau statut', value: patch.status },
          { label: 'Motif', value: reason },
        ],
      });
      await bankStore.createNotification({
        userId: owner.id,
        category: 'account',
        title:
          patch.status === 'active'
            ? `Compte ${account.accountNumber} activé`
            : `Statut du compte ${account.accountNumber} mis à jour`,
        message: `${account.label} — Nouveau statut : ${patch.status}. Motif : ${reason}.`,
        emailSent: mailRes.sent,
      });
    }
    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: account.userId,
      actionType: 'account.update',
      reason,
      payloadJson: { accountId: account.id, ...patch },
    });

    res.json({ account: updated });
  } catch (err) {
    console.error('[ADMIN-ACCOUNT-UPDATE-ERROR]', err);
    res.status(500).json({ error: 'Impossible de mettre à jour le compte.' });
  }
});

router.post('/accounts/:id/adjust-balance', requirePermission('accounts:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      direction: z.enum(['credit', 'debit']),
      amount: z.number().positive().max(50_000_000),
      reason: z.string().trim().min(4).max(240),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Montant et justification obligatoires.' });
    }
    const account = await bankStore.getAccountById(req.params.id);
    if (!account) return res.status(404).json({ error: 'Compte introuvable.' });

    const amountCents = Math.round(parsed.data.amount * 100);
    const tx = await bankStore.executeAtomicTransaction({
      reference: generateRef('REG'),
      userId: account.userId,
      fromAccountId: parsed.data.direction === 'debit' ? account.id : null,
      toAccountId: parsed.data.direction === 'credit' ? account.id : null,
      operationType: 'admin_adjustment',
      amountCents,
      currency: account.currency,
      description: `Ajustement administratif (${parsed.data.direction === 'credit' ? 'Crédit' : 'Débit'}) : ${parsed.data.reason}`,
      reviewedBy: req.user!.id,
      reviewNote: parsed.data.reason,
      adminDirection: parsed.data.direction,
    });

    await bankStore.createNotification({
      userId: account.userId,
      category: 'admin',
      title: 'Régularisation administrative de solde',
      message: `${parsed.data.direction === 'credit' ? '+' : '-'}${formatMoney(amountCents, account.currency)} sur ${account.label} — Motif : ${parsed.data.reason}`,
      emailSent: false,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: account.userId,
      actionType: 'account.balance_adjustment',
      reason: parsed.data.reason,
      payloadJson: {
        accountId: account.id,
        direction: parsed.data.direction,
        amountCents,
        txRef: tx.reference,
      },
    });

    res.json({ transaction: tx });
  } catch (err: any) {
    if (err?.message === 'INSUFFICIENT_FUNDS') {
      return res.status(400).json({ error: 'Solde disponible insuffisant pour ce débit administratif.' });
    }
    res.status(400).json({ error: 'Impossible d’ajuster le solde.' });
  }
});

// -----------------------------------------------------------------------------
// D. CARDS MANAGEMENT, BALANCE ADJUSTMENT (CREDIT/DEBIT) & 6-STEP DELIVERY
// -----------------------------------------------------------------------------
router.get('/cards', requirePermission('cards:read'), async (_req, res) => {
  try {
    const [cards, users, accounts] = await Promise.all([
      bankStore.listAllCards(),
      bankStore.listUsers(),
      bankStore.listAllAccounts(),
    ]);
    const userObjMap = new Map(users.map((u) => [u.id, u]));
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const enriched = await Promise.all(
      cards.map(async (c) => {
        const u = userObjMap.get(c.userId);
        const acc = accMap.get(c.accountId);
        const deliv = await bankStore.getDeliveryRequestByCardId(c.id);
        return {
          ...c,
          ownerLabel: u ? `${u.firstName} ${u.lastName} (${u.clientCode})` : 'Inconnu',
          ownerName: u ? `${u.firstName} ${u.lastName}` : 'Client inconnu',
          ownerEmail: u?.email || '',
          accountNumber: acc?.accountNumber || '',
          ibanSim: acc?.ibanSim || '',
          accountCurrency: acc?.currency || 'EUR',
          deliveryRequest: deliv ? { ...deliv.request, steps: deliv.steps } : null,
        };
      })
    );
    res.json({ cards: enriched });
  } catch (err) {
    console.error('[ADMIN-CARDS-LIST-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les cartes bancaires.' });
  }
});

router.get('/cards/:id/details', requirePermission('cards:read'), async (req, res) => {
  try {
    const card = await bankStore.getCardById(req.params.id);
    if (!card) return res.status(404).json({ error: 'Carte introuvable.' });

    const [owner, account, cardTransactions] = await Promise.all([
      bankStore.getUserById(card.userId),
      bankStore.getAccountById(card.accountId),
      bankStore.listCardTransactionsByCard(card.id),
    ]);
    const delivery = await bankStore.ensureDeliveryRequestForCard({
      cardId: card.id,
      userId: card.userId,
      recipientName: card.holderName,
      shippingAddress: owner ? `${owner.address}, ${owner.country}` : 'Adresse client vérifiée',
      initialStep: card.status === 'active' ? 2 : 1,
    });

    res.json({
      card: {
        ...card,
        ownerLabel: owner ? `${owner.firstName} ${owner.lastName} (${owner.clientCode})` : 'Inconnu',
        ownerName: owner ? `${owner.firstName} ${owner.lastName}` : 'Client inconnu',
        ownerEmail: owner?.email || '',
        accountNumber: account?.accountNumber || '',
        ibanSim: account?.ibanSim || '',
        accountCurrency: account?.currency || 'EUR',
        deliveryRequest: { ...delivery.request, steps: delivery.steps },
      },
      owner: owner ? sanitizeUser(owner) : null,
      account,
      cardTransactions,
      deliveryRequest: { ...delivery.request, steps: delivery.steps },
    });
  } catch (err) {
    console.error('[ADMIN-CARD-DETAILS-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger le détail de la carte.' });
  }
});

router.post('/cards/:id/balance', requirePermission('cards:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      direction: z.enum(['credit', 'debit']),
      amount: z.number().positive('Le montant doit être strictement positif.').max(10_000_000),
      currency: z.enum(['EUR', 'USD', 'GBP', 'CHF', 'MUR']).default('EUR'),
      reason: z.string().trim().min(2, 'Veuillez saisir un motif ou commentaire.').max(240),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Paramètres invalides.' });
    }

    const amountCents = Math.round(parsed.data.amount * 100);
    const result = await bankStore.adminAdjustCardBalance({
      cardId: req.params.id,
      direction: parsed.data.direction,
      amountCents,
      currency: parsed.data.currency as CurrencyCode,
      reason: parsed.data.reason,
      adminUserId: req.user!.id,
    });

    await bankStore.createNotification({
      userId: result.card.userId,
      category: 'card',
      title:
        parsed.data.direction === 'credit'
          ? `Carte créditée (${result.card.maskedPanSim})`
          : `Carte débitée (${result.card.maskedPanSim})`,
      message: `${parsed.data.direction === 'credit' ? '+' : '-'}${formatMoney(
        result.cardTx.amountCents,
        result.cardTx.currency
      )} sur votre carte ${result.card.maskedPanSim} — Motif : ${parsed.data.reason}`,
      emailSent: false,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: result.card.userId,
      actionType: `card.balance_${parsed.data.direction}`,
      reason: parsed.data.reason,
      payloadJson: {
        cardId: result.card.id,
        direction: parsed.data.direction,
        amountCents: result.cardTx.amountCents,
        currency: result.cardTx.currency,
        balanceAfterCents: result.card.balanceCents,
        cardTxRef: result.cardTx.reference,
      },
    });

    const meta = getClientMeta(req);
    await bankStore.recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: `admin.card_${parsed.data.direction}`,
      operationType: 'card',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {
        cardId: result.card.id,
        amountCents: result.cardTx.amountCents,
        currency: result.cardTx.currency,
        reason: parsed.data.reason,
      },
    });

    bankStore.emitBankEvent('card_balance_updated', result.card.userId);
    bankStore.emitBankEvent('cards_updated', result.card.userId);
    bankStore.emitBankEvent('transactions_updated', result.card.userId);

    res.status(201).json({
      card: result.card,
      cardTx: result.cardTx,
      transaction: result.linkedTx,
    });
  } catch (err: any) {
    const code = String(err?.message || '');
    if (code === 'INSUFFICIENT_CARD_FUNDS') {
      return res.status(400).json({
        error: 'Solde de la carte insuffisant pour effectuer ce débit.',
      });
    }
    if (code === 'CARD_NOT_FOUND') {
      return res.status(404).json({ error: 'Carte introuvable.' });
    }
    console.error('[ADMIN-CARD-BALANCE-ERROR]', err);
    res.status(400).json({ error: 'Impossible de modifier le solde de la carte.' });
  }
});

router.post('/cards/:id/delivery/advance', requirePermission('cards:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      stepNumber: z.number().int().min(1).max(6),
      trackingNote: z.string().trim().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Étape de livraison invalide (1 à 6).' });
    }

    const result = await bankStore.updateCardDeliveryStep({
      cardId: req.params.id,
      stepNumber: parsed.data.stepNumber,
      trackingNote: parsed.data.trackingNote,
    });

    await bankStore.createNotification({
      userId: result.request.userId,
      category: 'card',
      title: `Suivi livraison carte (${result.request.reference})`,
      message: `Étape ${result.request.currentStep}/6 atteinte : ${
        result.steps.find((s) => s.stepNumber === result.request.currentStep)?.title || 'Mise à jour'
      }.`,
      emailSent: false,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: result.request.userId,
      actionType: 'card.delivery_update',
      reason: parsed.data.trackingNote || `Passage à l'étape ${parsed.data.stepNumber}/6`,
      payloadJson: { cardId: req.params.id, stepNumber: parsed.data.stepNumber },
    });

    bankStore.emitBankEvent('delivery_updated', result.request.userId);
    bankStore.emitBankEvent('cards_updated', result.request.userId);

    res.json({ deliveryRequest: { ...result.request, steps: result.steps } });
  } catch (err: any) {
    if (err?.message === 'CARD_NOT_FOUND') {
      return res.status(404).json({ error: 'Carte introuvable.' });
    }
    res.status(400).json({ error: 'Impossible de mettre à jour le suivi de livraison.' });
  }
});

router.post('/cards/:id/decision', requirePermission('cards:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      action: z.enum(['approve', 'reject', 'activate', 'deactivate', 'block', 'unblock', 'replace']),
      reason: z.string().trim().max(240).default('Décision administrative carte'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Action invalide.' });
    const card = await bankStore.getCardById(req.params.id);
    if (!card) return res.status(404).json({ error: 'Carte introuvable.' });

    const { action, reason } = parsed.data;
    let updated = card;

    if (action === 'replace') {
      await bankStore.updateCard(card.id, { status: 'replaced' });
      updated = await bankStore.createCard({
        userId: card.userId,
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
        status: 'active',
        replacedFromCardId: card.id,
      });
      const owner = await bankStore.getUserById(card.userId);
      await bankStore.ensureDeliveryRequestForCard({
        cardId: updated.id,
        userId: updated.userId,
        recipientName: updated.holderName,
        shippingAddress: owner ? `${owner.address}, ${owner.country}` : 'Adresse vérifiée',
        initialStep: 2,
      });
    } else {
      const statusMap: Record<string, typeof card.status> = {
        approve: 'active',
        activate: 'active',
        unblock: 'active',
        reject: 'rejected',
        deactivate: 'deactivated',
        block: 'blocked',
      };
      updated = (await bankStore.updateCard(card.id, { status: statusMap[action] }))!;
      if (action === 'approve' || action === 'activate') {
        const currentDeliv = await bankStore.getDeliveryRequestByCardId(card.id);
        if (!currentDeliv || currentDeliv.request.currentStep < 2) {
          await bankStore.updateCardDeliveryStep({
            cardId: card.id,
            stepNumber: 2,
            trackingNote: 'Carte approuvée et activée par l’administration',
          });
        }
      }
    }

    await bankStore.createNotification({
      userId: card.userId,
      category: 'card',
      title: 'Mise à jour de votre carte bancaire',
      message: `Action « ${action} » appliquée à la carte ${card.maskedPanSim}. Motif : ${reason}.`,
      emailSent: false,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: card.userId,
      actionType: `card.${action}`,
      reason,
      payloadJson: { cardId: card.id },
    });

    bankStore.emitBankEvent('cards_updated', card.userId);
    res.json({ card: updated });
  } catch (err) {
    console.error('[ADMIN-CARD-DECISION-ERROR]', err);
    res.status(500).json({ error: 'Impossible de statuer sur la carte.' });
  }
});

router.patch('/cards/:id/limits', requirePermission('cards:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      dailyLimit: z.number().positive().max(10_000_000),
      monthlyLimit: z.number().positive().max(50_000_000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Plafonds invalides.' });
    const card = await bankStore.getCardById(req.params.id);
    if (!card) return res.status(404).json({ error: 'Carte introuvable.' });

    const updated = await bankStore.updateCard(card.id, {
      dailyLimitCents: Math.round(parsed.data.dailyLimit * 100),
      monthlyLimitCents: Math.round(parsed.data.monthlyLimit * 100),
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: card.userId,
      actionType: 'card.limits_update',
      reason: 'Modification des plafonds de carte',
      payloadJson: { cardId: card.id, ...parsed.data },
    });

    bankStore.emitBankEvent('cards_updated', card.userId);
    res.json({ card: updated });
  } catch (err) {
    console.error('[ADMIN-CARD-LIMITS-ERROR]', err);
    res.status(500).json({ error: 'Impossible de modifier les plafonds de la carte.' });
  }
});

// -----------------------------------------------------------------------------
// E. TRANSACTIONS MANAGEMENT
// -----------------------------------------------------------------------------
router.get('/transactions', requirePermission('transactions:read'), async (_req, res) => {
  try {
    const [transactions, users] = await Promise.all([
      bankStore.listAllTransactions(),
      bankStore.listUsers(),
    ]);
    const userMap = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName} (${u.clientCode})`]));
    res.json({
      transactions: transactions.map((t) => {
        const { verificationData, ...rest } = t;
        return {
          ...rest,
          ownerLabel: userMap.get(t.userId) || 'Inconnu',
          verificationState: verificationData
            ? {
                step: verificationData.step,
                progressPercent: verificationData.progressPercent,
              }
            : null,
        };
      }),
    });
  } catch (err) {
    console.error('[ADMIN-TRANSACTIONS-LIST-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les transactions.' });
  }
});

router.post('/transactions/:id/decision', requirePermission('transactions:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      decision: z.enum(['approve', 'reject', 'cancel']),
      note: z.string().trim().max(240).default('Décision administrative'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Décision invalide.' });

    const tx = await bankStore.resolvePendingTransaction(
      req.params.id,
      parsed.data.decision,
      req.user!.id,
      parsed.data.note
    );

    const owner = await bankStore.getUserById(tx.userId);
    let emailSent = false;
    const actionWord =
      parsed.data.decision === 'approve'
        ? 'approuvée'
        : parsed.data.decision === 'reject'
        ? 'refusée'
        : 'annulée';

    if (owner) {
      const mailRes = await sendInstitutionalNotification({
        to: owner.email,
        subject: `ADOCREDIT BANK — Opération ${tx.reference} : ${TX_STATUS_LABELS[tx.status]}`,
        title:
          parsed.data.decision === 'approve'
            ? `Opération ${tx.reference} validée et terminée`
            : `Opération ${tx.reference} ${actionWord}`,
        paragraphs: [
          `Bonjour ${owner.firstName} ${owner.lastName},`,
          parsed.data.decision === 'approve'
            ? 'Votre opération bancaire en attente a été examinée, validée et exécutée.'
            : `Votre opération en attente a été ${actionWord} (${TX_STATUS_LABELS[tx.status]}). Le montant débité a été recrédité sur votre solde disponible.`,
        ],
        summaryRows: [
          { label: 'Référence', value: tx.reference },
          { label: 'Montant', value: formatMoney(tx.amountCents, tx.currency) },
          ...(tx.beneficiaryFullName
            ? [{ label: 'Bénéficiaire', value: tx.beneficiaryFullName }]
            : []),
          { label: 'Statut', value: TX_STATUS_LABELS[tx.status] },
          { label: 'Note administrative', value: parsed.data.note },
        ],
      });
      emailSent = mailRes.sent;
    }

    await bankStore.createNotification({
      userId: tx.userId,
      category: 'transaction',
      title: `Opération ${tx.reference} ${actionWord}`,
      message: `${formatMoney(tx.amountCents, tx.currency)} — ${parsed.data.note}`,
      emailSent,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: tx.userId,
      actionType: `transaction.${parsed.data.decision}`,
      reason: parsed.data.note,
      payloadJson: { txId: tx.id, reference: tx.reference },
    });

    res.json({ transaction: tx });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Impossible de statuer sur la transaction.' });
  }
});

router.post('/transactions/:id/regularize', requirePermission('transactions:write'), async (req: AuthRequest, res) => {
  try {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 4) {
      return res.status(400).json({ error: 'Un motif de régularisation (4 caractères min.) est requis.' });
    }
    const regTx = await bankStore.regularizeTransaction(
      req.params.id,
      req.user!.id,
      generateRef('REV'),
      reason
    );

    await bankStore.createNotification({
      userId: regTx.userId,
      category: 'transaction',
      title: 'Écriture de régularisation émise',
      message: `${regTx.description} (${regTx.reference}).`,
      emailSent: false,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: regTx.userId,
      actionType: 'transaction.regularize',
      reason,
      payloadJson: { originalTxId: req.params.id, regularizationRef: regTx.reference },
    });

    res.status(201).json({ transaction: regTx });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Impossible de régulariser cette transaction.' });
  }
});

// -----------------------------------------------------------------------------
// F. FINANCING MANAGEMENT
// -----------------------------------------------------------------------------
router.get('/financing', requirePermission('financing:read'), async (_req, res) => {
  try {
    const [financing, users] = await Promise.all([
      bankStore.listAllFinancing(),
      bankStore.listUsers(),
    ]);
    const userMap = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName} (${u.clientCode})`]));
    res.json({
      financing: financing.map((f) => ({
        ...f,
        ownerLabel: userMap.get(f.userId) || 'Client',
      })),
    });
  } catch (err) {
    console.error('[ADMIN-FINANCING-LIST-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les demandes de financement.' });
  }
});

router.post('/financing/:id/decision', requirePermission('financing:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      status: z.enum(['under_review', 'approved', 'rejected', 'completed']),
      adminComment: z.string().trim().max(500).default(''),
      disburseToAccount: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Décision invalide.' });

    const existing = await bankStore.getFinancingById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Demande de financement introuvable.' });

    const isAlreadyFinalized =
      existing.status === 'approved' ||
      existing.status === 'completed' ||
      existing.status === 'rejected';
    if (isAlreadyFinalized) {
      return res.status(400).json({
        error: 'Ce dossier de financement a déjà fait l’objet d’une décision définitive.',
      });
    }

    const shouldDisburse =
      parsed.data.disburseToAccount &&
      (parsed.data.status === 'approved' || parsed.data.status === 'completed');

    let disbursementTx: Awaited<ReturnType<typeof bankStore.executeAtomicTransaction>> | null = null;
    if (shouldDisburse) {
      let targetAcc = existing.accountId
        ? await bankStore.getAccountById(existing.accountId)
        : null;
      if (targetAcc && (targetAcc.status === 'closed' || targetAcc.status === 'rejected')) {
        targetAcc = null;
      }
      if (!targetAcc) {
        const userAccounts = await bankStore.listUserAccounts(existing.userId);
        targetAcc =
          userAccounts.find((a) => a.status === 'active') ||
          userAccounts.find((a) => a.status !== 'closed' && a.status !== 'rejected') ||
          null;
      }
      if (!targetAcc) {
        return res.status(400).json({
          error: 'Aucun compte client valide trouvé pour effectuer le versement du financement.',
        });
      }

      disbursementTx = await bankStore.executeAtomicTransaction({
        reference: generateRef('FIN'),
        userId: existing.userId,
        toAccountId: targetAcc.id,
        operationType: 'financing_disbursement',
        amountCents: existing.amountCents,
        currency: existing.currency,
        description: `Versement de financement (${existing.reference})`,
        reviewedBy: req.user!.id,
      });
    }

    const updated = await bankStore.updateFinancingRequest(existing.id, {
      status: parsed.data.status,
      adminComment: parsed.data.adminComment,
      reviewedBy: req.user!.id,
    });

    const owner = await bankStore.getUserById(existing.userId);
    let emailSent = false;
    if (owner) {
      const mailRes = await sendInstitutionalNotification({
        to: owner.email,
        subject: `ADOCREDIT BANK — Financement ${existing.reference} : ${FINANCING_STATUS_LABELS[parsed.data.status]}`,
        title: disbursementTx
          ? `Financement ${existing.reference} approuvé et crédité`
          : `Dossier de financement ${existing.reference} : ${FINANCING_STATUS_LABELS[parsed.data.status]}`,
        paragraphs: [
          `Bonjour ${owner.firstName} ${owner.lastName},`,
          disbursementTx
            ? `Votre demande de financement a été approuvée et le montant de ${formatMoney(
                disbursementTx.convertedAmountCents,
                disbursementTx.targetCurrency
              )} vient d'être immédiatement crédité sur votre compte.`
            : parsed.data.adminComment ||
              `Le statut de votre demande de financement est désormais : ${FINANCING_STATUS_LABELS[parsed.data.status]}.`,
        ],
        summaryRows: [
          { label: 'Référence dossier', value: existing.reference },
          { label: 'Montant demandé', value: formatMoney(existing.amountCents, existing.currency) },
          ...(disbursementTx
            ? [
                {
                  label: 'Montant crédité',
                  value: formatMoney(disbursementTx.convertedAmountCents, disbursementTx.targetCurrency),
                },
                { label: 'Référence versement', value: disbursementTx.reference },
              ]
            : []),
          { label: 'Statut', value: FINANCING_STATUS_LABELS[parsed.data.status] },
        ],
      });
      emailSent = mailRes.sent;
    }

    await bankStore.createNotification({
      userId: existing.userId,
      category: 'financing',
      title: disbursementTx
        ? `Financement ${existing.reference} approuvé et versé`
        : `Dossier financement ${existing.reference} : ${FINANCING_STATUS_LABELS[parsed.data.status]}`,
      message: disbursementTx
        ? `Votre compte a été crédité de ${formatMoney(
            disbursementTx.convertedAmountCents,
            disbursementTx.targetCurrency
          )} (${disbursementTx.reference}).`
        : parsed.data.adminComment ||
          `Le statut de votre demande est désormais : ${FINANCING_STATUS_LABELS[parsed.data.status]}.`,
      emailSent,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: existing.userId,
      actionType: 'financing.decision',
      reason: parsed.data.adminComment || parsed.data.status,
      payloadJson: {
        financingId: existing.id,
        status: parsed.data.status,
        disbursedTxId: disbursementTx?.id || null,
      },
    });

    res.json({
      financingRequest: updated,
      creditedAccountId: disbursementTx?.toAccountId || null,
      creditedAmountCents: disbursementTx?.convertedAmountCents || null,
      creditedCurrency: disbursementTx?.targetCurrency || null,
    });
  } catch (err) {
    console.error('[ADMIN-FINANCING-ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la décision sur le financement.' });
  }
});

// Public visitor loan requests management
router.get('/public-loans', requirePermission('financing:read'), async (_req, res) => {
  try {
    const publicLoans = await bankStore.listPublicLoanRequests();
    res.json({ publicLoans });
  } catch (err) {
    console.error('[ADMIN-PUBLIC-LOANS-LIST-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les demandes de prêt visiteurs.' });
  }
});

router.post('/public-loans/:id/decision', requirePermission('financing:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      status: z.enum(['contacted', 'approved', 'rejected']),
      adminComment: z.string().trim().max(500).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Statut ou commentaire invalide.' });
    }
    const existing = await bankStore.getPublicLoanRequestById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Demande de prêt visiteur introuvable.' });
    }

    const updated = await bankStore.updatePublicLoanRequest(existing.id, {
      status: parsed.data.status,
      adminComment: parsed.data.adminComment,
      reviewedBy: req.user!.id,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: null,
      actionType: 'public_loan.decision',
      reason: parsed.data.adminComment || PUBLIC_LOAN_STATUS_LABELS[parsed.data.status],
      payloadJson: {
        publicLoanId: existing.id,
        reference: existing.reference,
        status: parsed.data.status,
      },
    });

    if (parsed.data.status === 'approved' || parsed.data.status === 'rejected') {
      void sendInstitutionalNotification({
        to: existing.email,
        subject: `ADOCREDIT BANK — Suivi de votre demande de prêt (${existing.reference})`,
        title: `Mise à jour de votre dossier ${existing.reference}`,
        paragraphs: [
          `Bonjour ${existing.fullName},`,
          parsed.data.adminComment ||
            `Le statut de votre demande de prêt (${existing.offerTitle}) est désormais : ${PUBLIC_LOAN_STATUS_LABELS[parsed.data.status]}.`,
        ],
        summaryRows: [
          { label: 'Référence', value: existing.reference },
          { label: 'Type de prêt', value: existing.offerTitle },
          { label: 'Montant', value: formatMoney(existing.amountCents, existing.currency) },
          { label: 'Statut', value: PUBLIC_LOAN_STATUS_LABELS[parsed.data.status] },
        ],
      });
    }

    res.json({
      publicLoan: updated,
      message: `Demande visiteur ${existing.reference} mise à jour : ${PUBLIC_LOAN_STATUS_LABELS[parsed.data.status]}.`,
    });
  } catch (err) {
    console.error('[ADMIN-PUBLIC-LOAN-DECISION-ERROR]', err);
    res.status(500).json({ error: 'Impossible de mettre à jour la demande de prêt visiteur.' });
  }
});

// -----------------------------------------------------------------------------
// G. SINGLE SUPER ADMIN PROFILE & SECURITY SETTINGS
// -----------------------------------------------------------------------------
router.get('/staff', requirePermission('admins:manage'), async (_req, res) => {
  try {
    const superAdmin = await bankStore.getSingleSuperAdmin();
    res.json({ staff: superAdmin ? [sanitizeUser(superAdmin)] : [] });
  } catch (err) {
    console.error('[ADMIN-STAFF-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger le profil administrateur.' });
  }
});

router.post('/staff', requirePermission('admins:manage'), async (_req, res) => {
  return res.status(403).json({
    error: 'Architecture à administrateur unique : aucun administrateur supplémentaire ne peut être créé.',
  });
});

router.patch('/profile', requirePermission('admins:manage'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      clientCode: z
        .string()
        .trim()
        .min(3, 'Identifiant administrateur (3 caractères min.)')
        .max(40)
        .regex(/^[A-Za-z0-9_-]+$/, 'Identifiant alphanumérique uniquement (- et _ autorisés)'),
      email: z.string().trim().email('Adresse e-mail invalide').max(200),
      firstName: z.string().trim().min(2).max(80),
      lastName: z.string().trim().min(2).max(80),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Paramètres invalides.' });
    }

    const updated = await bankStore.updateUser(req.user!.id, {
      clientCode: parsed.data.clientCode,
      email: parsed.data.email,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
    });

    const meta = getClientMeta(req);
    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: req.user!.id,
      actionType: 'admin.profile_update',
      reason: 'Mise à jour de l’identifiant ou des coordonnées Super Administrateur',
      payloadJson: {
        clientCode: parsed.data.clientCode,
        email: parsed.data.email,
      },
    });
    await bankStore.recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: updated!.email,
      action: 'admin.profile_update',
      operationType: 'admin_auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: { clientCode: updated!.clientCode },
    });

    res.json({ user: sanitizeUser(updated!), message: 'Profil administrateur mis à jour.' });
  } catch (err: any) {
    if (err?.message === 'EMAIL_EXISTS') {
      return res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée.' });
    }
    if (err?.message === 'CLIENT_CODE_EXISTS') {
      return res.status(409).json({ error: 'Cet identifiant est déjà utilisé.' });
    }
    res.status(500).json({ error: 'Impossible de mettre à jour le profil administrateur.' });
  }
});

router.post('/change-password', requirePermission('admins:manage'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      currentPassword: z.string().min(1, 'Mot de passe actuel requis'),
      newPassword: z.string().min(10, 'Le nouveau mot de passe doit contenir au moins 10 caractères').max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Paramètres invalides.' });
    }
    const valid = await verifyPassword(parsed.data.currentPassword, req.user!.passwordHash);
    if (!valid) {
      return res.status(400).json({ error: 'Mot de passe actuel incorrect.' });
    }
    const passwordHash = await hashPassword(parsed.data.newPassword);
    await bankStore.updateUser(req.user!.id, { passwordHash });
    await bankStore.revokeOtherSessions(req.user!.id, req.session!.id);

    const meta = getClientMeta(req);
    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: req.user!.id,
      actionType: 'admin.password_change',
      reason: 'Modification du mot de passe Super Administrateur',
      payloadJson: {},
    });
    await bankStore.recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'admin.password_change',
      operationType: 'admin_auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {},
    });

    res.json({ message: 'Mot de passe administrateur mis à jour et autres sessions révoquées.' });
  } catch (err) {
    console.error('[ADMIN-PASSWORD-CHANGE-ERROR]', err);
    res.status(500).json({ error: 'Impossible de modifier le mot de passe administrateur.' });
  }
});

router.post('/change-pin', requirePermission('admins:manage'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      currentPassword: z.string().min(1, 'Mot de passe actuel requis'),
      currentPin: z.string().trim().regex(/^\d{6}$/, 'Code PIN actuel à 6 chiffres requis'),
      newPin: z.string().trim().regex(/^\d{6}$/, 'Le nouveau code PIN doit contenir exactement 6 chiffres'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Paramètres invalides.' });
    }
    const [validPass, validPin] = await Promise.all([
      verifyPassword(parsed.data.currentPassword, req.user!.passwordHash),
      req.user!.pinHash ? verifyPassword(parsed.data.currentPin, req.user!.pinHash) : Promise.resolve(false),
    ]);
    if (!validPass || !validPin) {
      return res.status(400).json({ error: 'Mot de passe ou code PIN actuel incorrect.' });
    }
    const pinHash = await hashPassword(parsed.data.newPin);
    await bankStore.updateUser(req.user!.id, { pinHash });
    await bankStore.revokeOtherSessions(req.user!.id, req.session!.id);

    const meta = getClientMeta(req);
    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: req.user!.id,
      actionType: 'admin.pin_change',
      reason: 'Modification du code PIN à 6 chiffres du Super Administrateur',
      payloadJson: {},
    });
    await bankStore.recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'admin.pin_change',
      operationType: 'admin_auth',
      outcome: 'success',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      detailsJson: {},
    });

    res.json({ message: 'Code PIN administrateur mis à jour et autres sessions révoquées.' });
  } catch (err) {
    console.error('[ADMIN-PIN-CHANGE-ERROR]', err);
    res.status(500).json({ error: 'Impossible de modifier le code PIN administrateur.' });
  }
});

// -----------------------------------------------------------------------------
// H. AUDIT LOGS, SETTINGS & BACKUP
// -----------------------------------------------------------------------------
router.get('/audit', requirePermission('audit:read'), async (_req, res) => {
  try {
    const [auditLogs, adminActions] = await Promise.all([
      bankStore.listAuditLogs(),
      bankStore.listAdminActions(),
    ]);
    res.json({ auditLogs, adminActions });
  } catch (err) {
    console.error('[ADMIN-AUDIT-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les journaux d’audit.' });
  }
});

router.get('/settings', requirePermission('admin:dashboard'), async (_req, res) => {
  try {
    const settings = await bankStore.getSystemSettings();
    res.json({ settings });
  } catch (err) {
    console.error('[ADMIN-SETTINGS-GET-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les paramètres système.' });
  }
});

router.patch('/settings', requirePermission('system:backup'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      pendingTxThresholdEur: z.number().min(100).max(10_000_000).optional(),
      allowNewRegistrations: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Paramètres invalides.' });
    const updated = await bankStore.updateSystemSettings(parsed.data, req.user!.id);
    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: null,
      actionType: 'system.settings_update',
      reason: 'Modification des paramètres globaux',
      payloadJson: parsed.data,
    });
    res.json({ settings: updated });
  } catch (err) {
    console.error('[ADMIN-SETTINGS-PATCH-ERROR]', err);
    res.status(500).json({ error: 'Impossible de sauvegarder les paramètres.' });
  }
});

router.get('/backup', requirePermission('system:backup'), async (req: AuthRequest, res) => {
  try {
    const snapshot = await bankStore.exportBackupSnapshot();
    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: null,
      actionType: 'system.backup_export',
      reason: 'Export complet de sauvegarde système',
      payloadJson: {},
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="adocredit-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(snapshot, null, 2));
  } catch (err) {
    console.error('[ADMIN-BACKUP-ERROR]', err);
    res.status(500).json({ error: 'Impossible d’exporter la sauvegarde.' });
  }
});

// -----------------------------------------------------------------------------
// I. MOYENS DE DÉPÔT (CRUD) & DEMANDES DE DÉPÔT (VALIDATION ADMIN)
// -----------------------------------------------------------------------------
router.get('/deposit-methods', requirePermission('accounts:read'), async (_req, res) => {
  const methods = await bankStore.listDepositMethods(false);
  res.json({ methods });
});

const depositMethodSchema = z.object({
  name: z.string().trim().min(2, 'Nom requis').max(140),
  shortDescription: z.string().trim().min(2, 'Description courte requise').max(400),
  instructions: z.string().trim().min(2, 'Instructions requises').max(2000),
  displayInfo: z.string().trim().max(500).default(''),
  currency: z.enum(['EUR', 'USD', 'GBP', 'CHF', 'MUR']).default('EUR'),
  status: z.enum(['active', 'inactive']).default('active'),
  isUsdtDemo: z.boolean().default(false),
});

router.post('/deposit-methods', requirePermission('accounts:write'), async (req: AuthRequest, res) => {
  try {
    const parsed = depositMethodSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Données invalides.' });
    }
    const method = await bankStore.createDepositMethod({
      ...parsed.data,
      currency: parsed.data.currency as CurrencyCode,
      createdBy: req.user!.id,
    });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: null,
      actionType: 'deposit_method.create',
      reason: `Création du moyen de dépôt : ${method.name}`,
      payloadJson: { methodId: method.id, status: method.status, currency: method.currency },
    });

    bankStore.emitBankEvent('deposit_methods_updated');
    res.status(201).json({ method });
  } catch (err) {
    console.error('[ADMIN-CREATE-DEPOSIT-METHOD-ERROR]', err);
    res.status(500).json({ error: 'Impossible de créer le moyen de dépôt.' });
  }
});

router.patch('/deposit-methods/:id', requirePermission('accounts:write'), async (req: AuthRequest, res) => {
  try {
    const parsed = depositMethodSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Paramètres invalides.' });
    }
    const updated = await bankStore.updateDepositMethod(req.params.id, {
      ...parsed.data,
      ...(parsed.data.currency ? { currency: parsed.data.currency as CurrencyCode } : {}),
    });
    if (!updated) return res.status(404).json({ error: 'Moyen de dépôt introuvable.' });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: null,
      actionType: 'deposit_method.update',
      reason: `Mise à jour du moyen de dépôt : ${updated.name}`,
      payloadJson: { methodId: updated.id, patch: parsed.data },
    });

    bankStore.emitBankEvent('deposit_methods_updated');
    res.json({ method: updated });
  } catch (err) {
    console.error('[ADMIN-UPDATE-DEPOSIT-METHOD-ERROR]', err);
    res.status(500).json({ error: 'Impossible de mettre à jour le moyen de dépôt.' });
  }
});

router.delete('/deposit-methods/:id', requirePermission('accounts:write'), async (req: AuthRequest, res) => {
  try {
    const deleted = await bankStore.deleteDepositMethod(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Moyen de dépôt introuvable.' });

    await bankStore.recordAdminAction({
      adminUserId: req.user!.id,
      targetUserId: null,
      actionType: 'deposit_method.delete',
      reason: 'Suppression d’un moyen de dépôt',
      payloadJson: { methodId: req.params.id },
    });

    bankStore.emitBankEvent('deposit_methods_updated');
    res.json({ message: 'Moyen de dépôt supprimé.' });
  } catch (err: any) {
    if (err?.message === 'METHOD_IN_USE') {
      return res.status(400).json({
        error:
          'Ce moyen de dépôt est rattaché à des demandes existantes : veuillez le désactiver plutôt que le supprimer.',
      });
    }
    res.status(500).json({ error: 'Impossible de supprimer ce moyen de dépôt.' });
  }
});

router.get('/deposit-requests', requirePermission('transactions:read'), async (_req, res) => {
  try {
    const [requests, users, accounts] = await Promise.all([
      bankStore.listDepositRequests(),
      bankStore.listUsers(),
      bankStore.listAllAccounts(),
    ]);
    const userMap = new Map(users.map((u) => [u.id, u]));
    const accMap = new Map(accounts.map((a) => [a.id, a]));

    res.json({
      depositRequests: requests.map(({ proofBase64Data: _raw, ...r }) => {
        const u = userMap.get(r.userId);
        const acc = accMap.get(r.accountId);
        return {
          ...r,
          hasProof: Boolean(r.proofFileName),
          ownerName: u ? `${u.firstName} ${u.lastName}` : 'Client inconnu',
          ownerEmail: u?.email || '',
          accountNumber: acc?.accountNumber || '',
          ibanSim: acc?.ibanSim || '',
        };
      }),
    });
  } catch (err) {
    console.error('[ADMIN-DEPOSIT-REQUESTS-ERROR]', err);
    res.status(500).json({ error: 'Impossible de charger les demandes de dépôt.' });
  }
});

router.get('/deposit-requests/:id/proof', requirePermission('transactions:read'), async (req, res) => {
  const dr = await bankStore.getDepositRequestById(req.params.id, true);
  if (!dr) return res.status(404).json({ error: 'Demande de dépôt introuvable.' });
  if (!dr.proofBase64Data || !dr.proofFileName) {
    return res.status(404).json({ error: 'Aucun justificatif attaché.' });
  }
  const buf = Buffer.from(dr.proofBase64Data, 'base64');
  res.setHeader('Content-Type', dr.proofMimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(dr.proofFileName)}"`);
  res.send(buf);
});

router.post('/deposit-requests/:id/decision', requirePermission('transactions:write'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      action: z.enum(['approve', 'reject', 'request_info']),
      comment: z.string().trim().max(500).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Décision invalide.' });

    const { action, comment } = parsed.data;
    if ((action === 'reject' || action === 'request_info') && comment.trim().length < 3) {
      return res.status(400).json({
        error: 'Un motif ou commentaire explicatif (3 caractères min.) est obligatoire pour ce statut.',
      });
    }

    const adminLabel = `${req.user!.firstName} ${req.user!.lastName} (${req.user!.clientCode})`;
    const result = await bankStore.reviewDepositRequest({
      requestId: req.params.id,
      adminUserId: req.user!.id,
      adminLabel,
      action,
      comment,
    });

    if (!result.alreadyProcessed) {
      const owner = await bankStore.getUserById(result.request.userId);
      const statusLabel = DEPOSIT_REQUEST_STATUS_LABELS[result.request.status];
      const titleMap: Record<string, string> = {
        approve: `Dépôt validé et crédité (${result.request.reference})`,
        reject: `Demande de dépôt rejetée (${result.request.reference})`,
        request_info: `Informations complémentaires demandées (${result.request.reference})`,
      };

      await bankStore.createNotification({
        userId: result.request.userId,
        category: 'transaction',
        title: titleMap[action],
        message: `${formatMoney(result.request.amountCents, result.request.currency)} (${result.request.methodName}) — ${
          action === 'approve'
            ? 'Le montant a été crédité sur votre compte.'
            : result.request.adminComment
        }`,
        emailSent: false,
      });

      if (owner) {
        void sendInstitutionalNotification({
          to: owner.email,
          subject: `ADOCREDIT BANK — Dépôt ${result.request.reference} : ${statusLabel}`,
          title: titleMap[action],
          paragraphs: [
            `Bonjour ${owner.firstName} ${owner.lastName},`,
            action === 'approve'
              ? 'Votre demande de dépôt a été approuvée par notre administration et créditée sur votre compte.'
              : `Votre demande de dépôt est désormais au statut « ${statusLabel} ». Commentaire : ${result.request.adminComment}`,
          ],
          summaryRows: [
            { label: 'Référence', value: result.request.reference },
            { label: 'Moyen de dépôt', value: result.request.methodName },
            { label: 'Montant', value: formatMoney(result.request.amountCents, result.request.currency) },
            { label: 'Statut', value: statusLabel },
          ],
        }).catch(() => {});
      }

      await bankStore.recordAdminAction({
        adminUserId: req.user!.id,
        targetUserId: result.request.userId,
        actionType: `deposit_request.${action}`,
        reason: result.request.adminComment || `Décision ${action}`,
        payloadJson: {
          depositRequestId: result.request.id,
          reference: result.request.reference,
          amountCents: result.request.amountCents,
          transactionId: result.request.transactionId,
        },
      });

      const meta = getClientMeta(req);
      await bankStore.recordAuditLog({
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: `admin.deposit_request_${action}`,
        operationType: 'deposit',
        outcome: 'success',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        detailsJson: {
          depositRequestId: result.request.id,
          reference: result.request.reference,
          amountCents: result.request.amountCents,
        },
      });

      bankStore.emitBankEvent('deposit_requests_updated', result.request.userId);
      if (action === 'approve') {
        bankStore.emitBankEvent('accounts_updated', result.request.userId);
        bankStore.emitBankEvent('transactions_updated', result.request.userId);
      }
    }

    res.json({
      depositRequest: {
        ...result.request,
        hasProof: Boolean(result.request.proofFileName),
      },
      transaction: result.transaction,
      alreadyProcessed: result.alreadyProcessed,
      message: result.alreadyProcessed
        ? 'Cette demande a déjà été validée et créditée (aucun double crédit effectué).'
        : undefined,
    });
  } catch (err: any) {
    const code = String(err?.message || '');
    if (code === 'DEPOSIT_REQUEST_NOT_FOUND') {
      return res.status(404).json({ error: 'Demande de dépôt introuvable.' });
    }
    if (code === 'DEPOSIT_ALREADY_APPROVED' || code === 'DEPOSIT_ALREADY_REJECTED') {
      return res.status(400).json({ error: 'Cette demande de dépôt a déjà reçu une décision définitive.' });
    }
    console.error('[ADMIN-DEPOSIT-DECISION-ERROR]', err);
    res.status(400).json({ error: err?.message || 'Impossible de traiter cette demande de dépôt.' });
  }
});

export default router;

