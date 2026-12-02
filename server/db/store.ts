import crypto from 'crypto';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { Pool, PoolClient } from 'pg';
import { env, isPostgresConfigured } from '../config/env.ts';
import { runPostgresMigrations } from './migrate.ts';
import type {
  AccountSecurityCodes,
  DbAccount,
  DbAdminAction,
  DbAuditLog,
  DbBeneficiary,
  DbCard,
  DbCardTransaction,
  DbDeliveryRequest,
  DbDeliveryStep,
  DbDepositMethod,
  DbDepositRequest,
  DbDocument,
  DbFinancingRequest,
  DbNotification,
  DbOtpCode,
  DbPublicLoanRequest,
  DbSession,
  DbSupportTicket,
  DbTransaction,
  DbUser,
  OtpPurpose,
  SystemSettingsMap,
  TransferVerificationData,
  UserKycData,
} from './types.ts';
import {
  CARD_DELIVERY_STEPS,
  CURRENCIES,
  CardTransactionType,
  CurrencyCode,
  DepositMethodStatus,
  DepositRequestStatus,
  PublicLoanRequestStatus,
  RoleCode,
  TRANSFER_VERIFICATION_STEP_CONFIG,
  TransferStage,
  convertCents,
  isValidCustomAccountIdentifier,
  normalizeCustomAccountIdentifier,
} from '../../src/shared/banking.ts';
import {
  generateAccountSecurityCodes,
  generateCustomAccountIdentifier,
  generateRef,
  generateSimCvv,
} from '../utils/crypto.ts';

export interface BankLiveEvent {
  type:
    | 'cards_updated'
    | 'card_balance_updated'
    | 'deposit_methods_updated'
    | 'deposit_requests_updated'
    | 'accounts_updated'
    | 'transactions_updated'
    | 'delivery_updated';
  userId?: string | null;
  at: string;
}

interface LocalDbState {
  users: DbUser[];
  otpCodes: DbOtpCode[];
  sessions: DbSession[];
  accounts: DbAccount[];
  cards: DbCard[];
  cardTransactions: DbCardTransaction[];
  depositMethods: DbDepositMethod[];
  depositRequests: DbDepositRequest[];
  deliveryRequests: DbDeliveryRequest[];
  deliverySteps: DbDeliveryStep[];
  beneficiaries: DbBeneficiary[];
  transactions: DbTransaction[];
  financingRequests: DbFinancingRequest[];
  publicLoanRequests: DbPublicLoanRequest[];
  notifications: DbNotification[];
  documents: DbDocument[];
  supportTickets: DbSupportTicket[];
  adminActions: DbAdminAction[];
  auditLogs: DbAuditLog[];
  settings: SystemSettingsMap;
}

function buildDefaultDemoDepositMethods(): DbDepositMethod[] {
  const now = new Date().toISOString();
  return [
    {
      id: '11111111-1111-4111-8111-111111111101',
      name: 'Virement bancaire de démonstration (EUR)',
      shortDescription:
        'Méthode de démonstration standard par référence interne sans collecte réelle de fonds.',
      instructions:
        'Indiquez le montant souhaité ci-dessous, saisissez votre commentaire éventuel et joignez un justificatif de test si disponible. Votre demande sera vérifiée par un administrateur avant tout crédit de démonstration.',
      displayInfo: 'Référence de simulation : DEMO-SEPA-ADOCREDIT · Délai de validation admin : sous contrôle manuel',
      currency: 'EUR',
      status: 'active',
      isUsdtDemo: false,
      createdBy: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: '11111111-1111-4111-8111-111111111102',
      name: 'Dépôt USDT TRC20 (Démonstration fictive)',
      shortDescription:
        'Présentation visuelle fictive de dépôt USDT — aucune adresse réelle générée, aucun transfert crypto réel.',
      instructions:
        'Cette option sert uniquement à démontrer le parcours de soumission USDT dans la plateforme. Ne transférez aucun actif numérique réel. Soumettez simplement votre demande pour examen administratif.',
      displayInfo: 'MODE DÉMONSTRATION FICTIF UNIQUEMENT — Réseau affiché : TRC20 (Simulé, sans adresse active)',
      currency: 'USD',
      status: 'active',
      isUsdtDemo: true,
      createdBy: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

const DEFAULT_SETTINGS: SystemSettingsMap = {
  pendingTxThresholdEur: 25000,
  allowNewRegistrations: true,
  simulationNotice:
    'ADOCREDIT BANK — Banque numérique.',
};

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'adocredit_store.json');

class BankStore {
  private pool: Pool | null = null;
  private pgReady = false;
  private pgInitPromise: Promise<void> | null = null;
  private localState: LocalDbState | null = null;
  private lockQueue: Promise<unknown> = Promise.resolve();
  private eventBus = new EventEmitter();

  constructor() {
    this.eventBus.setMaxListeners(200);
  }

  emitBankEvent(type: BankLiveEvent['type'], userId?: string | null) {
    this.eventBus.emit('bank_event', {
      type,
      userId: userId || null,
      at: new Date().toISOString(),
    } satisfies BankLiveEvent);
  }

  subscribeBankEvents(listener: (event: BankLiveEvent) => void): () => void {
    this.eventBus.on('bank_event', listener);
    return () => {
      this.eventBus.off('bank_event', listener);
    };
  }

  getBackendMode(): 'postgresql' | 'local_simulation' {
    return isPostgresConfigured ? 'postgresql' : 'local_simulation';
  }

  private async getPool(): Promise<Pool> {
    if (!this.pool) {
      this.pool = new Pool({
        connectionString: env.databaseUrl,
        max: 10,
        connectionTimeoutMillis: 12000,
        ssl: env.databaseUrl.includes('localhost') || env.databaseUrl.includes('127.0.0.1')
          ? false
          : { rejectUnauthorized: false },
      });
      this.pool.on('error', (err) => {
        console.error('[PG-POOL-ERROR]', err.message);
      });
    }
    if (!this.pgReady) {
      if (!this.pgInitPromise) {
        this.pgInitPromise = (async () => {
          await runPostgresMigrations(this.pool!);
          await this.ensureDefaultPgDepositMethods(this.pool!);
          this.pgReady = true;
        })().catch((err) => {
          this.pgInitPromise = null;
          throw err;
        });
      }
      await this.pgInitPromise;
    }
    return this.pool;
  }

  private async ensureDefaultPgDepositMethods(pool: Pool): Promise<void> {
    const existing = await pool.query('SELECT COUNT(*)::int AS c FROM deposit_methods');
    if (Number(existing.rows[0]?.c || 0) > 0) return;
    for (const m of buildDefaultDemoDepositMethods()) {
      await pool.query(
        `INSERT INTO deposit_methods (id, name, short_description, instructions, display_info, currency, status, is_usdt_demo)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO NOTHING`,
        [m.id, m.name, m.shortDescription, m.instructions, m.displayInfo, m.currency, m.status, m.isUsdtDemo]
      );
    }
  }

  private loadLocalState(): LocalDbState {
    if (this.localState) return this.localState;
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LocalDbState>;
        const normalizedCards = (parsed.cards || []).map((c) => ({
          ...c,
          balanceCents: Number.isFinite((c as any).balanceCents) ? Number((c as any).balanceCents) : 0,
          cvvSim: (c as any).cvvSim || generateSimCvv(),
        }));
        const hasMethods = Array.isArray(parsed.depositMethods) && parsed.depositMethods.length > 0;
        this.localState = {
          users: parsed.users || [],
          otpCodes: parsed.otpCodes || [],
          sessions: parsed.sessions || [],
          accounts: parsed.accounts || [],
          cards: normalizedCards,
          cardTransactions: parsed.cardTransactions || [],
          depositMethods: hasMethods ? parsed.depositMethods! : buildDefaultDemoDepositMethods(),
          depositRequests: parsed.depositRequests || [],
          deliveryRequests: parsed.deliveryRequests || [],
          deliverySteps: parsed.deliverySteps || [],
          beneficiaries: parsed.beneficiaries || [],
          transactions: parsed.transactions || [],
          financingRequests: parsed.financingRequests || [],
          publicLoanRequests: parsed.publicLoanRequests || [],
          notifications: parsed.notifications || [],
          documents: parsed.documents || [],
          supportTickets: parsed.supportTickets || [],
          adminActions: parsed.adminActions || [],
          auditLogs: parsed.auditLogs || [],
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        };
        return this.localState;
      } catch {
        // Fallback to fresh state if file corrupted
      }
    }
    this.localState = {
      users: [],
      otpCodes: [],
      sessions: [],
      accounts: [],
      cards: [],
      cardTransactions: [],
      depositMethods: buildDefaultDemoDepositMethods(),
      depositRequests: [],
      deliveryRequests: [],
      deliverySteps: [],
      beneficiaries: [],
      transactions: [],
      financingRequests: [],
      publicLoanRequests: [],
      notifications: [],
      documents: [],
      supportTickets: [],
      adminActions: [],
      auditLogs: [],
      settings: { ...DEFAULT_SETTINGS },
    };
    this.persistLocalState(this.localState);
    return this.localState;
  }

  private persistLocalState(state: LocalDbState) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  }

  private withLocalLock<T>(fn: (state: LocalDbState) => T | Promise<T>): Promise<T> {
    const next = this.lockQueue.then(async () => {
      const state = this.loadLocalState();
      const result = await fn(state);
      this.persistLocalState(state);
      return result;
    });
    this.lockQueue = next.catch(() => {});
    return next;
  }

  private async withPgTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const pool = await this.getPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // ---------------------------------------------------------------------------
  // USERS & ROLES
  // ---------------------------------------------------------------------------
  async hasSuperAdmin(): Promise<boolean> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.users.some((u) => u.roles.includes('super_admin'))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT 1 FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE r.code = 'super_admin' LIMIT 1`
    );
    return res.rowCount! > 0;
  }

  async getSingleSuperAdmin(): Promise<DbUser | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const u = s.users.find((x) => x.roles.includes('super_admin'));
        return u ? { ...u, roles: [...u.roles] } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT u.* FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
       WHERE r.code = 'super_admin'
       ORDER BY u.created_at ASC LIMIT 1`
    );
    if (res.rowCount === 0) return null;
    const rolesRes = await pool.query(
      `SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1`,
      [res.rows[0].id]
    );
    return this.mapPgUser(
      res.rows[0],
      rolesRes.rows.map((r) => r.code as RoleCode)
    );
  }

  async getUserByEmailOrCode(identifier: string): Promise<DbUser | null> {
    const clean = identifier.trim().toLowerCase();
    if (!clean) return null;
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const u = s.users.find(
          (x) => x.email.toLowerCase() === clean || x.clientCode.toLowerCase() === clean
        );
        return u ? { ...u, roles: [...u.roles] } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1) OR LOWER(client_code) = LOWER($1) LIMIT 1',
      [clean]
    );
    if (res.rowCount === 0) return null;
    const rolesRes = await pool.query(
      `SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1`,
      [res.rows[0].id]
    );
    return this.mapPgUser(
      res.rows[0],
      rolesRes.rows.map((r) => r.code as RoleCode)
    );
  }

  private mapPgUser(row: any, roles: RoleCode[]): DbUser {
    return {
      id: row.id,
      clientCode: row.client_code,
      firstName: row.first_name,
      lastName: row.last_name,
      email: row.email,
      phone: row.phone,
      birthDate:
        row.birth_date instanceof Date
          ? row.birth_date.toISOString().slice(0, 10)
          : String(row.birth_date).slice(0, 10),
      country: row.country,
      address: row.address,
      passwordHash: row.password_hash,
      pinHash: row.pin_hash || '',
      preferredCurrency: row.preferred_currency as CurrencyCode,
      emailVerified: Boolean(row.email_verified),
      status: row.status,
      failedLoginAttempts: Number(row.failed_login_attempts || 0),
      lockedUntil: row.locked_until ? new Date(row.locked_until).toISOString() : null,
      kycData:
        row.kyc_data && typeof row.kyc_data === 'object'
          ? (row.kyc_data as UserKycData)
          : undefined,
      roles,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async createUser(input: {
    clientCode: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    birthDate: string;
    country: string;
    address: string;
    passwordHash: string;
    pinHash?: string;
    preferredCurrency: CurrencyCode;
    emailVerified?: boolean;
    status?: DbUser['status'];
    kycData?: UserKycData;
    roles?: RoleCode[];
    assignedBy?: string | null;
  }): Promise<DbUser> {
    const email = input.email.trim().toLowerCase();
    const roles: RoleCode[] = input.roles && input.roles.length > 0 ? input.roles : ['client'];
    const now = new Date().toISOString();

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        if (s.users.some((u) => u.email.toLowerCase() === email)) {
          throw new Error('EMAIL_EXISTS');
        }
        const user: DbUser = {
          id: crypto.randomUUID(),
          clientCode: input.clientCode,
          firstName: input.firstName,
          lastName: input.lastName,
          email,
          phone: input.phone,
          birthDate: input.birthDate,
          country: input.country,
          address: input.address,
          passwordHash: input.passwordHash,
          pinHash: input.pinHash || '',
          preferredCurrency: input.preferredCurrency,
          emailVerified: input.emailVerified ?? false,
          status: input.status ?? 'pending_verification',
          failedLoginAttempts: 0,
          lockedUntil: null,
          kycData: input.kycData,
          roles,
          createdAt: now,
          updatedAt: now,
        };
        s.users.push(user);
        return { ...user };
      });
    }

    return this.withPgTx(async (client) => {
      const existing = await client.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email]);
      if (existing.rowCount! > 0) throw new Error('EMAIL_EXISTS');

      const res = await client.query(
        `INSERT INTO users (client_code, first_name, last_name, email, phone, birth_date, country, address, password_hash, pin_hash, preferred_currency, email_verified, status, kyc_data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
         RETURNING *`,
        [
          input.clientCode,
          input.firstName,
          input.lastName,
          email,
          input.phone,
          input.birthDate,
          input.country,
          input.address,
          input.passwordHash,
          input.pinHash || '',
          input.preferredCurrency,
          input.emailVerified ?? false,
          input.status ?? 'pending_verification',
          JSON.stringify(input.kycData || {}),
        ]
      );
      const userRow = res.rows[0];
      for (const roleCode of roles) {
        const r = await client.query('SELECT id FROM roles WHERE code = $1', [roleCode]);
        if (r.rowCount! > 0) {
          await client.query(
            `INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [userRow.id, r.rows[0].id, input.assignedBy || null]
          );
        }
      }
      return this.mapPgUser(userRow, roles);
    });
  }

  async getUserByEmail(email: string): Promise<DbUser | null> {
    const clean = email.trim().toLowerCase();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const u = s.users.find((x) => x.email.toLowerCase() === clean);
        return u ? { ...u, roles: [...u.roles] } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [clean]);
    if (res.rowCount === 0) return null;
    const rolesRes = await pool.query(
      `SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1`,
      [res.rows[0].id]
    );
    return this.mapPgUser(
      res.rows[0],
      rolesRes.rows.map((r) => r.code as RoleCode)
    );
  }

  async getUserById(id: string): Promise<DbUser | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const u = s.users.find((x) => x.id === id);
        return u ? { ...u, roles: [...u.roles] } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    if (res.rowCount === 0) return null;
    const rolesRes = await pool.query(
      `SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1`,
      [id]
    );
    return this.mapPgUser(
      res.rows[0],
      rolesRes.rows.map((r) => r.code as RoleCode)
    );
  }

  async listUsers(): Promise<DbUser[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        [...s.users]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((u) => ({ ...u, roles: [...u.roles] }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM users ORDER BY created_at DESC');
    const rolesRes = await pool.query(
      `SELECT ur.user_id, r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id`
    );
    const roleMap = new Map<string, RoleCode[]>();
    for (const row of rolesRes.rows) {
      const list = roleMap.get(row.user_id) || [];
      list.push(row.code as RoleCode);
      roleMap.set(row.user_id, list);
    }
    return res.rows.map((row) => this.mapPgUser(row, roleMap.get(row.id) || ['client']));
  }

  async updateUser(
    id: string,
    patch: Partial<
      Pick<
        DbUser,
        | 'clientCode'
        | 'email'
        | 'firstName'
        | 'lastName'
        | 'phone'
        | 'country'
        | 'address'
        | 'passwordHash'
        | 'pinHash'
        | 'preferredCurrency'
        | 'emailVerified'
        | 'status'
        | 'failedLoginAttempts'
        | 'lockedUntil'
      >
    >
  ): Promise<DbUser | null> {
    const now = new Date().toISOString();
    const cleanPatch = { ...patch };
    if (cleanPatch.email !== undefined) {
      cleanPatch.email = cleanPatch.email.trim().toLowerCase();
    }
    if (cleanPatch.clientCode !== undefined) {
      cleanPatch.clientCode = cleanPatch.clientCode.trim();
    }

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const u = s.users.find((x) => x.id === id);
        if (!u) return null;
        if (
          cleanPatch.email &&
          s.users.some((x) => x.id !== id && x.email.toLowerCase() === cleanPatch.email)
        ) {
          throw new Error('EMAIL_EXISTS');
        }
        if (
          cleanPatch.clientCode &&
          s.users.some(
            (x) => x.id !== id && x.clientCode.toLowerCase() === cleanPatch.clientCode!.toLowerCase()
          )
        ) {
          throw new Error('CLIENT_CODE_EXISTS');
        }
        Object.assign(u, cleanPatch, { updatedAt: now });
        return { ...u, roles: [...u.roles] };
      });
    }

    const pool = await this.getPool();
    if (cleanPatch.email) {
      const dup = await pool.query(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1',
        [cleanPatch.email, id]
      );
      if (dup.rowCount! > 0) throw new Error('EMAIL_EXISTS');
    }
    if (cleanPatch.clientCode) {
      const dup = await pool.query(
        'SELECT id FROM users WHERE LOWER(client_code) = LOWER($1) AND id <> $2 LIMIT 1',
        [cleanPatch.clientCode, id]
      );
      if (dup.rowCount! > 0) throw new Error('CLIENT_CODE_EXISTS');
    }

    const colMap: Record<string, string> = {
      clientCode: 'client_code',
      email: 'email',
      firstName: 'first_name',
      lastName: 'last_name',
      phone: 'phone',
      country: 'country',
      address: 'address',
      passwordHash: 'password_hash',
      pinHash: 'pin_hash',
      preferredCurrency: 'preferred_currency',
      emailVerified: 'email_verified',
      status: 'status',
      failedLoginAttempts: 'failed_login_attempts',
      lockedUntil: 'locked_until',
    };
    const sets: string[] = ['updated_at = NOW()'];
    const vals: unknown[] = [];
    let idx = 1;
    for (const [k, v] of Object.entries(cleanPatch)) {
      if (v !== undefined && colMap[k]) {
        sets.push(`${colMap[k]} = $${idx++}`);
        vals.push(v);
      }
    }
    vals.push(id);
    await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${idx}`, vals);
    return this.getUserById(id);
  }

  async setUserRoles(userId: string, roles: RoleCode[], assignedBy: string | null): Promise<DbUser | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const u = s.users.find((x) => x.id === userId);
        if (!u) return null;
        u.roles = [...roles];
        u.updatedAt = new Date().toISOString();
        return { ...u, roles: [...u.roles] };
      });
    }
    await this.withPgTx(async (client) => {
      await client.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
      for (const code of roles) {
        const r = await client.query('SELECT id FROM roles WHERE code = $1', [code]);
        if (r.rowCount! > 0) {
          await client.query(
            `INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1,$2,$3)`,
            [userId, r.rows[0].id, assignedBy]
          );
        }
      }
      await client.query('UPDATE users SET updated_at = NOW() WHERE id = $1', [userId]);
    });
    return this.getUserById(userId);
  }

  // ---------------------------------------------------------------------------
  // OTP & SESSIONS
  // ---------------------------------------------------------------------------
  async createOtpCode(input: {
    userId: string | null;
    email: string;
    purpose: OtpPurpose;
    codeHash: string;
    expiresAt: string;
    maxAttempts?: number;
  }): Promise<DbOtpCode> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const otp: DbOtpCode = {
          id: crypto.randomUUID(),
          userId: input.userId,
          email: input.email.toLowerCase(),
          purpose: input.purpose,
          codeHash: input.codeHash,
          attempts: 0,
          maxAttempts: input.maxAttempts ?? 5,
          expiresAt: input.expiresAt,
          consumedAt: null,
          createdAt: now,
        };
        s.otpCodes.push(otp);
        return { ...otp };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO otp_codes (user_id, email, purpose, code_hash, max_attempts, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [input.userId, input.email.toLowerCase(), input.purpose, input.codeHash, input.maxAttempts ?? 5, input.expiresAt]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      email: r.email,
      purpose: r.purpose,
      codeHash: r.code_hash,
      attempts: r.attempts,
      maxAttempts: r.max_attempts,
      expiresAt: new Date(r.expires_at).toISOString(),
      consumedAt: r.consumed_at ? new Date(r.consumed_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async getLatestOtp(userId: string, purpose: OtpPurpose): Promise<DbOtpCode | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const matches = s.otpCodes
          .filter((o) => o.userId === userId && o.purpose === purpose && !o.consumedAt)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return matches[0] ? { ...matches[0] } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT * FROM otp_codes WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [userId, purpose]
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      email: r.email,
      purpose: r.purpose,
      codeHash: r.code_hash,
      attempts: r.attempts,
      maxAttempts: r.max_attempts,
      expiresAt: new Date(r.expires_at).toISOString(),
      consumedAt: null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async getLatestOtpByEmail(email: string, purpose: OtpPurpose): Promise<DbOtpCode | null> {
    const clean = email.trim().toLowerCase();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const matches = s.otpCodes
          .filter((o) => o.email.toLowerCase() === clean && o.purpose === purpose && !o.consumedAt)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return matches[0] ? { ...matches[0] } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT * FROM otp_codes WHERE LOWER(email) = LOWER($1) AND purpose = $2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [clean, purpose]
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      email: r.email,
      purpose: r.purpose,
      codeHash: r.code_hash,
      attempts: r.attempts,
      maxAttempts: r.max_attempts,
      expiresAt: new Date(r.expires_at).toISOString(),
      consumedAt: null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async incrementOtpAttempts(otpId: string): Promise<number> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const o = s.otpCodes.find((x) => x.id === otpId);
        if (!o) return 99;
        o.attempts += 1;
        return o.attempts;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts`,
      [otpId]
    );
    return res.rows[0]?.attempts ?? 99;
  }

  async consumeOtp(otpId: string): Promise<void> {
    if (!isPostgresConfigured) {
      await this.withLocalLock((s) => {
        const o = s.otpCodes.find((x) => x.id === otpId);
        if (o) o.consumedAt = new Date().toISOString();
      });
      return;
    }
    const pool = await this.getPool();
    await pool.query(`UPDATE otp_codes SET consumed_at = NOW() WHERE id = $1`, [otpId]);
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    csrfToken: string;
    ipAddress: string;
    userAgent: string;
    expiresAt: string;
  }): Promise<DbSession> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const sess: DbSession = {
          id: crypto.randomUUID(),
          ...input,
          revokedAt: null,
          createdAt: now,
        };
        s.sessions.push(sess);
        return { ...sess };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO sessions (user_id, token_hash, csrf_token, ip_address, user_agent, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [input.userId, input.tokenHash, input.csrfToken, input.ipAddress, input.userAgent, input.expiresAt]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      tokenHash: r.token_hash,
      csrfToken: r.csrf_token,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      expiresAt: new Date(r.expires_at).toISOString(),
      revokedAt: null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async getSessionByTokenHash(tokenHash: string): Promise<DbSession | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const found = s.sessions.find((x) => x.tokenHash === tokenHash && !x.revokedAt);
        return found ? { ...found } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT * FROM sessions WHERE token_hash = $1 AND revoked_at IS NULL LIMIT 1`,
      [tokenHash]
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      tokenHash: r.token_hash,
      csrfToken: r.csrf_token,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      expiresAt: new Date(r.expires_at).toISOString(),
      revokedAt: null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listUserSessions(userId: string): Promise<DbSession[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.sessions
          .filter((x) => x.userId === userId && !x.revokedAt)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT * FROM sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      tokenHash: r.token_hash,
      csrfToken: r.csrf_token,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      expiresAt: new Date(r.expires_at).toISOString(),
      revokedAt: null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async revokeSession(sessionId: string): Promise<void> {
    if (!isPostgresConfigured) {
      await this.withLocalLock((s) => {
        const found = s.sessions.find((x) => x.id === sessionId);
        if (found) found.revokedAt = new Date().toISOString();
      });
      return;
    }
    const pool = await this.getPool();
    await pool.query(`UPDATE sessions SET revoked_at = NOW() WHERE id = $1`, [sessionId]);
  }

  async revokeOtherSessions(userId: string, currentSessionId?: string | null): Promise<void> {
    if (!isPostgresConfigured) {
      await this.withLocalLock((s) => {
        const now = new Date().toISOString();
        for (const sess of s.sessions) {
          if (
            sess.userId === userId &&
            (!currentSessionId || sess.id !== currentSessionId) &&
            !sess.revokedAt
          ) {
            sess.revokedAt = now;
          }
        }
      });
      return;
    }
    const pool = await this.getPool();
    if (!currentSessionId) {
      await pool.query(
        `UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId]
      );
      return;
    }
    await pool.query(
      `UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [userId, currentSessionId]
    );
  }

  // ---------------------------------------------------------------------------
  // ACCOUNTS
  // ---------------------------------------------------------------------------
  private parseSecurityCodes(raw: unknown): AccountSecurityCodes | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const obj = raw as Record<string, unknown>;
    if (obj.catCode && obj.cotCode && obj.taxCode && obj.cftCode) {
      return {
        catCode: String(obj.catCode),
        cotCode: String(obj.cotCode),
        taxCode: String(obj.taxCode),
        cftCode: String(obj.cftCode),
        updatedAt: obj.updatedAt ? String(obj.updatedAt) : undefined,
      };
    }
    return undefined;
  }

  private mapPgAccount(r: any): DbAccount {
    return {
      id: r.id,
      userId: r.user_id,
      accountNumber: r.account_number,
      ibanSim: r.iban_sim,
      accountType: r.account_type,
      currency: r.currency,
      label: r.label,
      status: r.status,
      availableBalanceCents: Number(r.available_balance_cents || 0),
      ledgerBalanceCents: Number(r.ledger_balance_cents || 0),
      securityCodes: this.parseSecurityCodes(r.security_codes_json),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async createAccount(input: {
    userId: string;
    accountNumber: string;
    ibanSim?: string;
    accountType: DbAccount['accountType'];
    currency: CurrencyCode;
    label: string;
    initialBalanceCents?: number;
    status?: DbAccount['status'];
    securityCodes?: AccountSecurityCodes;
  }): Promise<DbAccount> {
    const initial = Math.max(0, Math.round(input.initialBalanceCents || 0));
    const status = input.status ?? 'active';
    const now = new Date().toISOString();
    const securityCodes = input.securityCodes || generateAccountSecurityCodes();

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        let candidate = input.ibanSim ? normalizeCustomAccountIdentifier(input.ibanSim) : generateCustomAccountIdentifier();
        for (let attempt = 0; attempt < 10; attempt++) {
          const exists = s.accounts.some((a) => a.ibanSim.toUpperCase() === candidate);
          if (!exists) break;
          if (input.ibanSim && attempt === 0) {
            throw new Error('IDENTIFIER_EXISTS');
          }
          candidate = generateCustomAccountIdentifier();
        }
        const acc: DbAccount = {
          id: crypto.randomUUID(),
          userId: input.userId,
          accountNumber: input.accountNumber,
          ibanSim: candidate,
          accountType: input.accountType,
          currency: input.currency,
          label: input.label,
          status,
          availableBalanceCents: initial,
          ledgerBalanceCents: initial,
          securityCodes,
          createdAt: now,
          updatedAt: now,
        };
        s.accounts.push(acc);
        return { ...acc };
      });
    }

    return this.withPgTx(async (client) => {
      let candidate = input.ibanSim ? normalizeCustomAccountIdentifier(input.ibanSim) : generateCustomAccountIdentifier();
      for (let attempt = 0; attempt < 10; attempt++) {
        const dup = await client.query('SELECT id FROM accounts WHERE UPPER(iban_sim) = UPPER($1) LIMIT 1', [candidate]);
        if (dup.rowCount === 0) break;
        if (input.ibanSim && attempt === 0) {
          throw new Error('IDENTIFIER_EXISTS');
        }
        candidate = generateCustomAccountIdentifier();
      }
      const res = await client.query(
        `INSERT INTO accounts (user_id, account_number, iban_sim, account_type, currency, label, status, security_codes_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING *`,
        [
          input.userId,
          input.accountNumber,
          candidate,
          input.accountType,
          input.currency,
          input.label,
          status,
          JSON.stringify(securityCodes),
        ]
      );
      const a = res.rows[0];
      await client.query(
        `INSERT INTO account_balances (account_id, available_balance_cents, ledger_balance_cents)
         VALUES ($1,$2,$2)`,
        [a.id, initial]
      );
      return this.mapPgAccount({
        ...a,
        available_balance_cents: initial,
        ledger_balance_cents: initial,
      });
    });
  }

  async ensureAccountSecurityCodes(accountId: string): Promise<AccountSecurityCodes> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const acc = s.accounts.find((a) => a.id === accountId);
        if (!acc) throw new Error('ACCOUNT_NOT_FOUND');
        if (!acc.securityCodes || !acc.securityCodes.catCode || !acc.securityCodes.cotCode || !acc.securityCodes.taxCode || !acc.securityCodes.cftCode) {
          acc.securityCodes = generateAccountSecurityCodes();
          acc.updatedAt = new Date().toISOString();
        }
        return { ...acc.securityCodes };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT security_codes_json FROM accounts WHERE id = $1 LIMIT 1', [accountId]);
    if (res.rowCount === 0) throw new Error('ACCOUNT_NOT_FOUND');
    const existing = this.parseSecurityCodes(res.rows[0].security_codes_json);
    if (existing) return existing;
    const generated = generateAccountSecurityCodes();
    await pool.query('UPDATE accounts SET security_codes_json = $1::jsonb, updated_at = NOW() WHERE id = $2', [
      JSON.stringify(generated),
      accountId,
    ]);
    return generated;
  }

  async regenerateAccountSecurityCodes(accountId: string): Promise<{
    account: DbAccount;
    securityCodes: AccountSecurityCodes;
  }> {
    const newCodes = generateAccountSecurityCodes();
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const acc = s.accounts.find((a) => a.id === accountId);
        if (!acc) throw new Error('ACCOUNT_NOT_FOUND');
        acc.securityCodes = newCodes;
        acc.updatedAt = now;
        for (const tx of s.transactions) {
          if (
            tx.fromAccountId === accountId &&
            (tx.status === 'pending' || tx.status === 'processing') &&
            tx.verificationData &&
            tx.verificationData.step !== 'completed'
          ) {
            tx.verificationData = {
              ...tx.verificationData,
              catCode: newCodes.catCode,
              cotCode: newCodes.cotCode,
              taxCode: newCodes.taxCode,
              cftCode: newCodes.cftCode,
            };
            tx.updatedAt = now;
          }
        }
        return { account: { ...acc }, securityCodes: { ...newCodes } };
      });
    }

    return this.withPgTx(async (client) => {
      const check = await client.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
      if (check.rowCount === 0) throw new Error('ACCOUNT_NOT_FOUND');
      await client.query(
        'UPDATE accounts SET security_codes_json = $1::jsonb, updated_at = NOW() WHERE id = $2',
        [JSON.stringify(newCodes), accountId]
      );
      const openTxs = await client.query(
        `SELECT id, verification_data FROM transactions
         WHERE from_account_id = $1 AND status IN ('pending', 'processing')`,
        [accountId]
      );
      for (const row of openTxs.rows) {
        const vd = row.verification_data;
        if (vd && typeof vd === 'object' && vd.step && vd.step !== 'completed') {
          const updatedVd = {
            ...vd,
            catCode: newCodes.catCode,
            cotCode: newCodes.cotCode,
            taxCode: newCodes.taxCode,
            cftCode: newCodes.cftCode,
          };
          await client.query(
            'UPDATE transactions SET verification_data = $1::jsonb, updated_at = NOW() WHERE id = $2',
            [JSON.stringify(updatedVd), row.id]
          );
        }
      }
      const accRes = await client.query(
        `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents
         FROM accounts a JOIN account_balances b ON b.account_id = a.id
         WHERE a.id = $1 LIMIT 1`,
        [accountId]
      );
      return { account: this.mapPgAccount(accRes.rows[0]), securityCodes: newCodes };
    });
  }

  async updateAccountIdentifier(
    accountId: string,
    rawIdentifier: string
  ): Promise<{ account: DbAccount; previousIdentifier: string }> {
    const clean = normalizeCustomAccountIdentifier(rawIdentifier);
    if (!isValidCustomAccountIdentifier(clean)) {
      throw new Error('INVALID_IDENTIFIER_FORMAT');
    }
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const acc = s.accounts.find((a) => a.id === accountId);
        if (!acc) throw new Error('ACCOUNT_NOT_FOUND');
        if (s.accounts.some((a) => a.id !== accountId && a.ibanSim.toUpperCase() === clean)) {
          throw new Error('IDENTIFIER_EXISTS');
        }
        const previousIdentifier = acc.ibanSim;
        acc.ibanSim = clean;
        acc.updatedAt = now;
        return { account: { ...acc }, previousIdentifier };
      });
    }

    return this.withPgTx(async (client) => {
      const cur = await client.query('SELECT id, iban_sim FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
      if (cur.rowCount === 0) throw new Error('ACCOUNT_NOT_FOUND');
      const dup = await client.query(
        'SELECT id FROM accounts WHERE UPPER(iban_sim) = UPPER($1) AND id <> $2 LIMIT 1',
        [clean, accountId]
      );
      if (dup.rowCount! > 0) throw new Error('IDENTIFIER_EXISTS');
      const previousIdentifier = cur.rows[0].iban_sim;
      await client.query('UPDATE accounts SET iban_sim = $1, updated_at = NOW() WHERE id = $2', [
        clean,
        accountId,
      ]);
      const accRes = await client.query(
        `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents
         FROM accounts a JOIN account_balances b ON b.account_id = a.id
         WHERE a.id = $1 LIMIT 1`,
        [accountId]
      );
      return { account: this.mapPgAccount(accRes.rows[0]), previousIdentifier };
    });
  }

  async approveOrRejectRegistration(input: {
    userId: string;
    decision: 'approve' | 'reject';
    adminId: string;
    reason: string;
  }): Promise<{ user: DbUser; accounts: DbAccount[] }> {
    const now = new Date().toISOString();

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const u = s.users.find((x) => x.id === input.userId);
        if (!u) throw new Error('USER_NOT_FOUND');

        if (input.decision === 'approve') {
          // Approbation uniquement : le compte est approuvé mais demeure inactif jusqu'à activation explicite.
          u.status = 'inactive';
          u.updatedAt = now;
          const userAccounts = s.accounts.filter((a) => a.userId === u.id);
          for (const a of userAccounts) {
            if (a.status === 'pending_approval') {
              a.status = 'inactive';
              a.updatedAt = now;
            }
          }
          return {
            user: { ...u, roles: [...u.roles] },
            accounts: userAccounts.map((a) => ({ ...a })),
          };
        } else {
          u.status = 'rejected';
          u.updatedAt = now;
          const userAccounts = s.accounts.filter((a) => a.userId === u.id);
          for (const a of userAccounts) {
            if (a.status === 'pending_approval' || a.status === 'inactive') {
              a.status = 'rejected';
              a.updatedAt = now;
            }
          }
          for (const sess of s.sessions) {
            if (sess.userId === u.id && !sess.revokedAt) {
              sess.revokedAt = now;
            }
          }
          return {
            user: { ...u, roles: [...u.roles] },
            accounts: userAccounts.map((a) => ({ ...a })),
          };
        }
      });
    }

    await this.withPgTx(async (client) => {
      const userRes = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [input.userId]);
      if (userRes.rowCount === 0) throw new Error('USER_NOT_FOUND');

      if (input.decision === 'approve') {
        await client.query(`UPDATE users SET status = 'inactive', updated_at = NOW() WHERE id = $1`, [input.userId]);
        await client.query(
          `UPDATE accounts SET status = 'inactive', updated_at = NOW()
           WHERE user_id = $1 AND status = 'pending_approval'`,
          [input.userId]
        );
      } else {
        await client.query(`UPDATE users SET status = 'rejected', updated_at = NOW() WHERE id = $1`, [input.userId]);
        await client.query(
          `UPDATE accounts SET status = 'rejected', updated_at = NOW()
           WHERE user_id = $1 AND status IN ('pending_approval', 'inactive')`,
          [input.userId]
        );
        await client.query(`UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [
          input.userId,
        ]);
      }
    });

    const [user, accounts] = await Promise.all([
      this.getUserById(input.userId),
      this.listUserAccounts(input.userId),
    ]);
    if (!user) throw new Error('USER_NOT_FOUND');
    return { user, accounts };
  }

  async listUserAccounts(userId: string): Promise<DbAccount[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.accounts
          .filter((a) => a.userId === userId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((a) => ({ ...a }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents
       FROM accounts a JOIN account_balances b ON b.account_id = a.id
       WHERE a.user_id = $1 ORDER BY a.created_at ASC`,
      [userId]
    );
    return res.rows.map((r) => this.mapPgAccount(r));
  }

  async listAllAccounts(): Promise<DbAccount[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        [...s.accounts]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((a) => ({ ...a }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents
       FROM accounts a JOIN account_balances b ON b.account_id = a.id
       ORDER BY a.created_at DESC`
    );
    return res.rows.map((r) => this.mapPgAccount(r));
  }

  async getAccountById(id: string): Promise<DbAccount | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const a = s.accounts.find((x) => x.id === id);
        return a ? { ...a } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents
       FROM accounts a JOIN account_balances b ON b.account_id = a.id
       WHERE a.id = $1 LIMIT 1`,
      [id]
    );
    return res.rowCount ? this.mapPgAccount(res.rows[0]) : null;
  }

  async updateAccount(
    id: string,
    patch: Partial<Pick<DbAccount, 'label' | 'accountType' | 'status'>>
  ): Promise<DbAccount | null> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const a = s.accounts.find((x) => x.id === id);
        if (!a) return null;
        Object.assign(a, patch, { updatedAt: now });
        return { ...a };
      });
    }
    const sets: string[] = ['updated_at = NOW()'];
    const vals: unknown[] = [];
    let idx = 1;
    if (patch.label !== undefined) {
      sets.push(`label = $${idx++}`);
      vals.push(patch.label);
    }
    if (patch.accountType !== undefined) {
      sets.push(`account_type = $${idx++}`);
      vals.push(patch.accountType);
    }
    if (patch.status !== undefined) {
      sets.push(`status = $${idx++}`);
      vals.push(patch.status);
    }
    vals.push(id);
    const pool = await this.getPool();
    await pool.query(`UPDATE accounts SET ${sets.join(', ')} WHERE id = $${idx}`, vals);
    return this.getAccountById(id);
  }

  // ---------------------------------------------------------------------------
  // CARDS
  // ---------------------------------------------------------------------------
  private mapPgCard(r: any): DbCard {
    return {
      id: r.id,
      userId: r.user_id,
      accountId: r.account_id,
      cardUid: r.card_uid,
      maskedPanSim: r.masked_pan_sim,
      cardType: r.card_type,
      tierLabel: r.tier_label,
      holderName: r.holder_name,
      expirySim: r.expiry_sim,
      cvvSim: r.cvv_sim || '',
      balanceCents: Number(r.balance_cents || 0),
      dailyLimitCents: Number(r.daily_limit_cents),
      monthlyLimitCents: Number(r.monthly_limit_cents),
      status: r.status,
      replacedFromCardId: r.replaced_from_card_id,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async createCard(
    input: Omit<DbCard, 'id' | 'createdAt' | 'updatedAt' | 'cvvSim' | 'balanceCents'> & {
      cvvSim?: string;
      balanceCents?: number;
    }
  ): Promise<DbCard> {
    const now = new Date().toISOString();
    const cvvSim = input.cvvSim || generateSimCvv();
    const balanceCents = input.balanceCents ?? 0;
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const card: DbCard = {
          id: crypto.randomUUID(),
          ...input,
          cvvSim,
          balanceCents,
          createdAt: now,
          updatedAt: now,
        };
        s.cards.push(card);
        return { ...card };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO cards (user_id, account_id, card_uid, masked_pan_sim, card_type, tier_label, holder_name, expiry_sim, cvv_sim, balance_cents, daily_limit_cents, monthly_limit_cents, status, replaced_from_card_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        input.userId,
        input.accountId,
        input.cardUid,
        input.maskedPanSim,
        input.cardType,
        input.tierLabel,
        input.holderName,
        input.expirySim,
        cvvSim,
        balanceCents,
        input.dailyLimitCents,
        input.monthlyLimitCents,
        input.status,
        input.replacedFromCardId,
      ]
    );
    return this.mapPgCard(res.rows[0]);
  }

  async listUserCards(userId: string): Promise<DbCard[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.cards
          .filter((c) => c.userId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((c) => ({ ...c }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM cards WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
    return res.rows.map((r) => this.mapPgCard(r));
  }

  async listAllCards(): Promise<DbCard[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        [...s.cards].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => ({ ...c }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM cards ORDER BY created_at DESC');
    return res.rows.map((r) => this.mapPgCard(r));
  }

  async getCardById(id: string): Promise<DbCard | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const c = s.cards.find((x) => x.id === id);
        return c ? { ...c } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM cards WHERE id = $1 LIMIT 1', [id]);
    return res.rowCount ? this.mapPgCard(res.rows[0]) : null;
  }

  async updateCard(
    id: string,
    patch: Partial<Pick<DbCard, 'status' | 'dailyLimitCents' | 'monthlyLimitCents'>>
  ): Promise<DbCard | null> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const c = s.cards.find((x) => x.id === id);
        if (!c) return null;
        Object.assign(c, patch, { updatedAt: now });
        return { ...c };
      });
    }
    const sets: string[] = ['updated_at = NOW()'];
    const vals: unknown[] = [];
    let idx = 1;
    if (patch.status !== undefined) {
      sets.push(`status = $${idx++}`);
      vals.push(patch.status);
    }
    if (patch.dailyLimitCents !== undefined) {
      sets.push(`daily_limit_cents = $${idx++}`);
      vals.push(patch.dailyLimitCents);
    }
    if (patch.monthlyLimitCents !== undefined) {
      sets.push(`monthly_limit_cents = $${idx++}`);
      vals.push(patch.monthlyLimitCents);
    }
    vals.push(id);
    const pool = await this.getPool();
    const res = await pool.query(`UPDATE cards SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`, vals);
    return res.rowCount ? this.mapPgCard(res.rows[0]) : null;
  }

  // ---------------------------------------------------------------------------
  // BENEFICIARIES
  // ---------------------------------------------------------------------------
  private mapPgBeneficiary(r: any): DbBeneficiary {
    return {
      id: r.id,
      userId: r.user_id,
      name: r.name,
      bankName: r.bank_name,
      country: r.country,
      accountRefSim: r.account_ref_sim,
      currency: r.currency,
      notes: r.notes,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async createBeneficiary(input: Omit<DbBeneficiary, 'id' | 'createdAt' | 'updatedAt'>): Promise<DbBeneficiary> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const b: DbBeneficiary = { id: crypto.randomUUID(), ...input, createdAt: now, updatedAt: now };
        s.beneficiaries.push(b);
        return { ...b };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO beneficiaries (user_id, name, bank_name, country, account_ref_sim, currency, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [input.userId, input.name, input.bankName, input.country, input.accountRefSim, input.currency, input.notes]
    );
    return this.mapPgBeneficiary(res.rows[0]);
  }

  async listUserBeneficiaries(userId: string): Promise<DbBeneficiary[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.beneficiaries
          .filter((b) => b.userId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((b) => ({ ...b }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM beneficiaries WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
    return res.rows.map((r) => this.mapPgBeneficiary(r));
  }

  async getBeneficiaryById(id: string): Promise<DbBeneficiary | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const b = s.beneficiaries.find((x) => x.id === id);
        return b ? { ...b } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM beneficiaries WHERE id = $1 LIMIT 1', [id]);
    return res.rowCount ? this.mapPgBeneficiary(res.rows[0]) : null;
  }

  async updateBeneficiary(
    id: string,
    userId: string,
    patch: Partial<Pick<DbBeneficiary, 'name' | 'bankName' | 'country' | 'accountRefSim' | 'currency' | 'notes'>>
  ): Promise<DbBeneficiary | null> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const b = s.beneficiaries.find((x) => x.id === id && x.userId === userId);
        if (!b) return null;
        Object.assign(b, patch, { updatedAt: now });
        return { ...b };
      });
    }
    const colMap: Record<string, string> = {
      name: 'name',
      bankName: 'bank_name',
      country: 'country',
      accountRefSim: 'account_ref_sim',
      currency: 'currency',
      notes: 'notes',
    };
    const sets: string[] = ['updated_at = NOW()'];
    const vals: unknown[] = [];
    let idx = 1;
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined && colMap[k]) {
        sets.push(`${colMap[k]} = $${idx++}`);
        vals.push(v);
      }
    }
    vals.push(id, userId);
    const pool = await this.getPool();
    const res = await pool.query(
      `UPDATE beneficiaries SET ${sets.join(', ')} WHERE id = $${idx++} AND user_id = $${idx} RETURNING *`,
      vals
    );
    return res.rowCount ? this.mapPgBeneficiary(res.rows[0]) : null;
  }

  async deleteBeneficiary(id: string, userId: string): Promise<boolean> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const idx = s.beneficiaries.findIndex((x) => x.id === id && x.userId === userId);
        if (idx === -1) return false;
        s.beneficiaries.splice(idx, 1);
        return true;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('DELETE FROM beneficiaries WHERE id = $1 AND user_id = $2', [id, userId]);
    return res.rowCount! > 0;
  }

  // ---------------------------------------------------------------------------
  // ATOMIC TRANSACTION ENGINE
  // ---------------------------------------------------------------------------
  private mapPgTx(r: any): DbTransaction {
    return {
      id: r.id,
      reference: r.reference,
      userId: r.user_id,
      fromAccountId: r.from_account_id,
      toAccountId: r.to_account_id,
      beneficiaryId: r.beneficiary_id,
      cardId: r.card_id,
      operationType: r.operation_type,
      amountCents: Number(r.amount_cents),
      currency: r.currency,
      exchangeRate: Number(r.exchange_rate),
      convertedAmountCents: Number(r.converted_amount_cents),
      targetCurrency: r.target_currency,
      description: r.description,
      status: r.status,
      beneficiaryFullName: r.beneficiary_full_name || '',
      bankName: r.bank_name || '',
      bankCountry: r.bank_country || '',
      iban: r.iban || '',
      accountNumber: r.account_number || '',
      bicSwift: r.bic_swift || '',
      bankAddress: r.bank_address || '',
      optionalReference: r.optional_reference || '',
      idempotencyKey: r.idempotency_key || null,
      progressStage: (r.progress_stage as TransferStage) || null,
      pendingReason: r.pending_reason || '',
      verificationData:
        r.verification_data && typeof r.verification_data === 'object' && r.verification_data.step
          ? (r.verification_data as TransferVerificationData)
          : null,
      reviewedBy: r.reviewed_by,
      reviewNote: r.review_note || '',
      reversedByTxId: r.reversed_by_tx_id,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async executeAtomicTransaction(input: {
    reference: string;
    userId: string;
    fromAccountId?: string | null;
    toAccountId?: string | null;
    beneficiaryId?: string | null;
    cardId?: string | null;
    operationType: DbTransaction['operationType'];
    amountCents: number;
    currency: CurrencyCode;
    description: string;
    beneficiaryFullName?: string;
    bankName?: string;
    bankCountry?: string;
    iban?: string;
    accountNumber?: string;
    bicSwift?: string;
    bankAddress?: string;
    optionalReference?: string;
    idempotencyKey?: string | null;
    progressStage?: TransferStage | null;
    pendingReason?: string;
    verificationData?: TransferVerificationData | null;
    forcePending?: boolean;
    reviewedBy?: string | null;
    reviewNote?: string;
    adminDirection?: 'credit' | 'debit';
  }): Promise<DbTransaction> {
    if (input.amountCents <= 0 || !Number.isInteger(input.amountCents)) {
      throw new Error('INVALID_AMOUNT');
    }

    const settings = await this.getSystemSettings();
    const eurEquiv = (input.amountCents / 100) * (CURRENCIES[input.currency]?.rateToEur ?? 1);
    const shouldHoldPending =
      input.operationType !== 'admin_adjustment' &&
      input.operationType !== 'regularization' &&
      input.operationType !== 'financing_disbursement' &&
      (Boolean(input.forcePending) || eurEquiv > settings.pendingTxThresholdEur);

    const status: DbTransaction['status'] = shouldHoldPending ? 'pending' : 'completed';
    const progressStage: TransferStage =
      input.progressStage || (shouldHoldPending ? 'pending' : 'completed');
    const pendingReason = shouldHoldPending
      ? input.pendingReason ||
        'Opération soumise à un contrôle administratif et de conformité avant libération des fonds.'
      : input.pendingReason || '';

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        if (input.idempotencyKey) {
          const existing = s.transactions.find(
            (t) => t.userId === input.userId && t.idempotencyKey === input.idempotencyKey
          );
          if (existing) {
            return { ...existing };
          }
        }

        const now = new Date().toISOString();
        const fromAcc = input.fromAccountId ? s.accounts.find((a) => a.id === input.fromAccountId) : null;
        const toAcc = input.toAccountId ? s.accounts.find((a) => a.id === input.toAccountId) : null;

        if (input.fromAccountId && (!fromAcc || fromAcc.status !== 'active')) {
          throw new Error('SOURCE_ACCOUNT_UNAVAILABLE');
        }
        const allowTargetNonActive = input.operationType === 'financing_disbursement';
        if (
          input.toAccountId &&
          (!toAcc ||
            toAcc.status === 'closed' ||
            toAcc.status === 'rejected' ||
            (!allowTargetNonActive && toAcc.status !== 'active'))
        ) {
          throw new Error('TARGET_ACCOUNT_UNAVAILABLE');
        }

        const targetCurrency: CurrencyCode = toAcc ? toAcc.currency : input.currency;
        const { rate, convertedCents } = convertCents(input.amountCents, input.currency, targetCurrency);

        if (input.operationType === 'admin_adjustment') {
          if (!toAcc && !fromAcc) throw new Error('ACCOUNT_REQUIRED');
          const target = toAcc || fromAcc!;
          if (input.adminDirection === 'debit') {
            if (target.availableBalanceCents < input.amountCents) throw new Error('INSUFFICIENT_FUNDS');
            target.availableBalanceCents -= input.amountCents;
            target.ledgerBalanceCents -= input.amountCents;
          } else {
            target.availableBalanceCents += input.amountCents;
            target.ledgerBalanceCents += input.amountCents;
          }
          target.updatedAt = now;
        } else {
          if (fromAcc) {
            if (fromAcc.availableBalanceCents < input.amountCents) {
              throw new Error('INSUFFICIENT_FUNDS');
            }
            fromAcc.availableBalanceCents -= input.amountCents;
            if (!shouldHoldPending) {
              fromAcc.ledgerBalanceCents -= input.amountCents;
            }
            fromAcc.updatedAt = now;
          }
          if (toAcc) {
            if (shouldHoldPending) {
              toAcc.ledgerBalanceCents += convertedCents;
            } else {
              toAcc.availableBalanceCents += convertedCents;
              toAcc.ledgerBalanceCents += convertedCents;
            }
            toAcc.updatedAt = now;
          }
        }

        const tx: DbTransaction = {
          id: crypto.randomUUID(),
          reference: input.reference,
          userId: input.userId,
          fromAccountId: input.fromAccountId || null,
          toAccountId: input.toAccountId || null,
          beneficiaryId: input.beneficiaryId || null,
          cardId: input.cardId || null,
          operationType: input.operationType,
          amountCents: input.amountCents,
          currency: input.currency,
          exchangeRate: rate,
          convertedAmountCents: convertedCents,
          targetCurrency,
          description: input.description,
          status,
          beneficiaryFullName: input.beneficiaryFullName || '',
          bankName: input.bankName || '',
          bankCountry: input.bankCountry || '',
          iban: input.iban || '',
          accountNumber: input.accountNumber || '',
          bicSwift: input.bicSwift || '',
          bankAddress: input.bankAddress || '',
          optionalReference: input.optionalReference || '',
          idempotencyKey: input.idempotencyKey || null,
          progressStage,
          pendingReason,
          verificationData: input.verificationData || null,
          reviewedBy: input.reviewedBy || null,
          reviewNote: input.reviewNote || '',
          reversedByTxId: null,
          createdAt: now,
          updatedAt: now,
        };
        s.transactions.push(tx);
        return { ...tx };
      });
    }

    return this.withPgTx(async (client) => {
      if (input.idempotencyKey) {
        const dupRes = await client.query(
          'SELECT * FROM transactions WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1',
          [input.userId, input.idempotencyKey]
        );
        if (dupRes.rowCount! > 0) {
          return this.mapPgTx(dupRes.rows[0]);
        }
      }

      // Lock involved accounts in deterministic UUID order to prevent deadlocks
      const lockIds = [input.fromAccountId, input.toAccountId]
        .filter((x): x is string => Boolean(x))
        .sort();

      const accMap = new Map<string, { status: string; currency: CurrencyCode; avail: number; ledger: number }>();
      for (const accId of lockIds) {
        const res = await client.query(
          `SELECT a.id, a.status, a.currency, b.available_balance_cents, b.ledger_balance_cents
           FROM accounts a JOIN account_balances b ON b.account_id = a.id
           WHERE a.id = $1 FOR UPDATE`,
          [accId]
        );
        if (res.rowCount === 0) throw new Error('ACCOUNT_NOT_FOUND');
        const row = res.rows[0];
        accMap.set(accId, {
          status: row.status,
          currency: row.currency as CurrencyCode,
          avail: Number(row.available_balance_cents),
          ledger: Number(row.ledger_balance_cents),
        });
      }

      const fromAcc = input.fromAccountId ? accMap.get(input.fromAccountId) : undefined;
      const toAcc = input.toAccountId ? accMap.get(input.toAccountId) : undefined;

      if (input.fromAccountId && (!fromAcc || fromAcc.status !== 'active')) {
        throw new Error('SOURCE_ACCOUNT_UNAVAILABLE');
      }
      const allowTargetNonActive = input.operationType === 'financing_disbursement';
      if (
        input.toAccountId &&
        (!toAcc ||
          toAcc.status === 'closed' ||
          toAcc.status === 'rejected' ||
          (!allowTargetNonActive && toAcc.status !== 'active'))
      ) {
        throw new Error('TARGET_ACCOUNT_UNAVAILABLE');
      }

      const targetCurrency: CurrencyCode = toAcc ? toAcc.currency : input.currency;
      const { rate, convertedCents } = convertCents(input.amountCents, input.currency, targetCurrency);

      if (input.operationType === 'admin_adjustment') {
        const targetId = input.toAccountId || input.fromAccountId;
        const target = targetId ? accMap.get(targetId) : undefined;
        if (!targetId || !target) throw new Error('ACCOUNT_REQUIRED');
        if (input.adminDirection === 'debit') {
          if (target.avail < input.amountCents) throw new Error('INSUFFICIENT_FUNDS');
          await client.query(
            `UPDATE account_balances SET available_balance_cents = available_balance_cents - $1, ledger_balance_cents = ledger_balance_cents - $1, updated_at = NOW() WHERE account_id = $2`,
            [input.amountCents, targetId]
          );
        } else {
          await client.query(
            `UPDATE account_balances SET available_balance_cents = available_balance_cents + $1, ledger_balance_cents = ledger_balance_cents + $1, updated_at = NOW() WHERE account_id = $2`,
            [input.amountCents, targetId]
          );
        }
      } else {
        if (input.fromAccountId && fromAcc) {
          if (fromAcc.avail < input.amountCents) throw new Error('INSUFFICIENT_FUNDS');
          await client.query(
            `UPDATE account_balances
             SET available_balance_cents = available_balance_cents - $1,
                 ledger_balance_cents = ledger_balance_cents - $2,
                 updated_at = NOW()
             WHERE account_id = $3`,
            [input.amountCents, shouldHoldPending ? 0 : input.amountCents, input.fromAccountId]
          );
        }
        if (input.toAccountId && toAcc) {
          await client.query(
            `UPDATE account_balances
             SET available_balance_cents = available_balance_cents + $1,
                 ledger_balance_cents = ledger_balance_cents + $2,
                 updated_at = NOW()
             WHERE account_id = $3`,
            [shouldHoldPending ? 0 : convertedCents, convertedCents, input.toAccountId]
          );
        }
      }

      const ins = await client.query(
        `INSERT INTO transactions (
           reference, user_id, from_account_id, to_account_id, beneficiary_id, card_id,
           operation_type, amount_cents, currency, exchange_rate, converted_amount_cents, target_currency,
           description, status, beneficiary_full_name, bank_name, bank_country, iban, account_number,
           bic_swift, bank_address, optional_reference, idempotency_key, progress_stage, pending_reason,
           verification_data, reviewed_by, review_note
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)
         RETURNING *`,
        [
          input.reference,
          input.userId,
          input.fromAccountId || null,
          input.toAccountId || null,
          input.beneficiaryId || null,
          input.cardId || null,
          input.operationType,
          input.amountCents,
          input.currency,
          rate,
          convertedCents,
          targetCurrency,
          input.description,
          status,
          input.beneficiaryFullName || '',
          input.bankName || '',
          input.bankCountry || '',
          input.iban || '',
          input.accountNumber || '',
          input.bicSwift || '',
          input.bankAddress || '',
          input.optionalReference || '',
          input.idempotencyKey || null,
          progressStage,
          pendingReason,
          JSON.stringify(input.verificationData || {}),
          input.reviewedBy || null,
          input.reviewNote || '',
        ]
      );
      return this.mapPgTx(ins.rows[0]);
    });
  }

  async verifyTransferStepCode(
    txId: string,
    userId: string,
    submittedCode: string
  ): Promise<{ transaction: DbTransaction; completed: boolean; unlockedPercent: number }> {
    const cleanInput = submittedCode.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanInput) {
      throw new Error('CODE_REQUIRED');
    }

    const computeNextState = (vd: TransferVerificationData) => {
      const currentStep = vd.step;
      if (currentStep === 'completed') {
        throw new Error('TX_ALREADY_COMPLETED');
      }
      const expected =
        currentStep === 'cat'
          ? vd.catCode
          : currentStep === 'cot'
          ? vd.cotCode
          : currentStep === 'tax'
          ? vd.taxCode
          : vd.cftCode;

      const a = Buffer.from(cleanInput);
      const b = Buffer.from(String(expected || '').trim().toUpperCase());
      const matches = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (!matches) {
        return { matched: false as const, currentStep };
      }

      const nextStep: TransferVerificationData['step'] =
        currentStep === 'cat'
          ? 'cot'
          : currentStep === 'cot'
          ? 'tax'
          : currentStep === 'tax'
          ? 'cft'
          : 'completed';
      const nextPercent =
        nextStep === 'cot'
          ? 80
          : nextStep === 'tax'
          ? 90
          : nextStep === 'cft'
          ? 98
          : 100;
      const nextProgressStage: TransferStage =
        nextStep === 'cot'
          ? 'verifying'
          : nextStep === 'tax'
          ? 'pending'
          : nextStep === 'cft'
          ? 'validated'
          : 'completed';
      const nextPendingReason =
        nextStep === 'completed'
          ? ''
          : TRANSFER_VERIFICATION_STEP_CONFIG[nextStep].promptMessage;

      return {
        matched: true as const,
        nextStep,
        nextPercent,
        nextProgressStage,
        nextPendingReason,
      };
    };

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const tx = s.transactions.find((t) => t.id === txId && t.userId === userId);
        if (!tx) throw new Error('TX_NOT_FOUND');
        if (tx.status !== 'pending' && tx.status !== 'processing') {
          throw new Error('TX_ALREADY_FINALIZED');
        }
        if (!tx.verificationData || !tx.verificationData.step) {
          throw new Error('NO_VERIFICATION_FLOW');
        }

        const res = computeNextState(tx.verificationData);
        const now = new Date().toISOString();
        if (!res.matched) {
          tx.verificationData = {
            ...tx.verificationData,
            failedAttempts: (tx.verificationData.failedAttempts || 0) + 1,
          };
          tx.updatedAt = now;
          throw new Error('INVALID_CODE');
        }

        tx.verificationData = {
          ...tx.verificationData,
          step: res.nextStep,
          progressPercent: res.nextPercent,
          ...(res.nextStep === 'completed' ? { completedAt: now } : {}),
        };
        tx.progressStage = res.nextProgressStage;
        tx.pendingReason = res.nextPendingReason;
        tx.updatedAt = now;

        if (res.nextStep === 'completed') {
          tx.status = 'completed';
          const fromAcc = tx.fromAccountId ? s.accounts.find((a) => a.id === tx.fromAccountId) : null;
          const toAcc = tx.toAccountId ? s.accounts.find((a) => a.id === tx.toAccountId) : null;
          if (fromAcc) {
            fromAcc.ledgerBalanceCents = Math.max(0, fromAcc.ledgerBalanceCents - tx.amountCents);
            fromAcc.updatedAt = now;
          }
          if (toAcc) {
            toAcc.availableBalanceCents += tx.convertedAmountCents;
            toAcc.updatedAt = now;
          }
        }

        return {
          transaction: { ...tx },
          completed: res.nextStep === 'completed',
          unlockedPercent: res.nextPercent,
        };
      });
    }

    return this.withPgTx(async (client) => {
      const txRes = await client.query(
        'SELECT * FROM transactions WHERE id = $1 AND user_id = $2 FOR UPDATE',
        [txId, userId]
      );
      if (txRes.rowCount === 0) throw new Error('TX_NOT_FOUND');
      const raw = txRes.rows[0];
      if (raw.status !== 'pending' && raw.status !== 'processing') {
        throw new Error('TX_ALREADY_FINALIZED');
      }
      const vd = raw.verification_data as TransferVerificationData | null;
      if (!vd || !vd.step) {
        throw new Error('NO_VERIFICATION_FLOW');
      }

      const res = computeNextState(vd);
      if (!res.matched) {
        const updatedVd = { ...vd, failedAttempts: (vd.failedAttempts || 0) + 1 };
        await client.query(
          'UPDATE transactions SET verification_data = $1, updated_at = NOW() WHERE id = $2',
          [JSON.stringify(updatedVd), txId]
        );
        throw new Error('INVALID_CODE');
      }

      const nextVd: TransferVerificationData = {
        ...vd,
        step: res.nextStep,
        progressPercent: res.nextPercent,
        ...(res.nextStep === 'completed' ? { completedAt: new Date().toISOString() } : {}),
      };
      const nextStatus = res.nextStep === 'completed' ? 'completed' : 'pending';

      if (res.nextStep === 'completed') {
        if (raw.from_account_id) {
          await client.query(
            `UPDATE account_balances SET ledger_balance_cents = GREATEST(0, ledger_balance_cents - $1), updated_at = NOW() WHERE account_id = $2`,
            [raw.amount_cents, raw.from_account_id]
          );
        }
        if (raw.to_account_id) {
          await client.query(
            `UPDATE account_balances SET available_balance_cents = available_balance_cents + $1, updated_at = NOW() WHERE account_id = $2`,
            [raw.converted_amount_cents, raw.to_account_id]
          );
        }
      }

      const upd = await client.query(
        `UPDATE transactions
         SET status = $1, progress_stage = $2, pending_reason = $3, verification_data = $4, updated_at = NOW()
         WHERE id = $5 RETURNING *`,
        [nextStatus, res.nextProgressStage, res.nextPendingReason, JSON.stringify(nextVd), txId]
      );
      return {
        transaction: this.mapPgTx(upd.rows[0]),
        completed: res.nextStep === 'completed',
        unlockedPercent: res.nextPercent,
      };
    });
  }

  async resolvePendingTransaction(
    txId: string,
    decision: 'approve' | 'reject' | 'cancel',
    adminUserId: string,
    reviewNote: string
  ): Promise<DbTransaction> {
    const nextStatus: DbTransaction['status'] =
      decision === 'approve' ? 'completed' : decision === 'reject' ? 'rejected' : 'cancelled';
    const nextProgressStage: TransferStage = decision === 'approve' ? 'completed' : 'pending';
    const nextPendingReason =
      decision === 'approve'
        ? ''
        : reviewNote ||
          (decision === 'reject'
            ? 'Opération refusée par le service de conformité.'
            : 'Opération annulée.');

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const tx = s.transactions.find((t) => t.id === txId);
        if (!tx) throw new Error('TX_NOT_FOUND');
        if (tx.status !== 'pending' && tx.status !== 'processing') {
          throw new Error('TX_ALREADY_FINALIZED');
        }
        const now = new Date().toISOString();
        const fromAcc = tx.fromAccountId ? s.accounts.find((a) => a.id === tx.fromAccountId) : null;
        const toAcc = tx.toAccountId ? s.accounts.find((a) => a.id === tx.toAccountId) : null;

        if (decision === 'approve') {
          if (fromAcc) {
            fromAcc.ledgerBalanceCents = Math.max(0, fromAcc.ledgerBalanceCents - tx.amountCents);
            fromAcc.updatedAt = now;
          }
          if (toAcc) {
            toAcc.availableBalanceCents += tx.convertedAmountCents;
            toAcc.updatedAt = now;
          }
          if (tx.verificationData) {
            tx.verificationData = {
              ...tx.verificationData,
              step: 'completed',
              progressPercent: 100,
              completedAt: now,
            };
          }
        } else {
          if (fromAcc) {
            fromAcc.availableBalanceCents += tx.amountCents;
            fromAcc.updatedAt = now;
          }
          if (toAcc) {
            toAcc.ledgerBalanceCents = Math.max(0, toAcc.ledgerBalanceCents - tx.convertedAmountCents);
            toAcc.updatedAt = now;
          }
        }

        tx.status = nextStatus;
        tx.progressStage = nextProgressStage;
        tx.pendingReason = nextPendingReason;
        tx.reviewedBy = adminUserId;
        tx.reviewNote = reviewNote;
        tx.updatedAt = now;
        return { ...tx };
      });
    }

    return this.withPgTx(async (client) => {
      const res = await client.query('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [txId]);
      if (res.rowCount === 0) throw new Error('TX_NOT_FOUND');
      const tx = res.rows[0];
      if (tx.status !== 'pending' && tx.status !== 'processing') {
        throw new Error('TX_ALREADY_FINALIZED');
      }

      if (decision === 'approve') {
        if (tx.from_account_id) {
          await client.query(
            `UPDATE account_balances SET ledger_balance_cents = GREATEST(0, ledger_balance_cents - $1), updated_at = NOW() WHERE account_id = $2`,
            [tx.amount_cents, tx.from_account_id]
          );
        }
        if (tx.to_account_id) {
          await client.query(
            `UPDATE account_balances SET available_balance_cents = available_balance_cents + $1, updated_at = NOW() WHERE account_id = $2`,
            [tx.converted_amount_cents, tx.to_account_id]
          );
        }
      } else {
        if (tx.from_account_id) {
          await client.query(
            `UPDATE account_balances SET available_balance_cents = available_balance_cents + $1, updated_at = NOW() WHERE account_id = $2`,
            [tx.amount_cents, tx.from_account_id]
          );
        }
        if (tx.to_account_id) {
          await client.query(
            `UPDATE account_balances SET ledger_balance_cents = GREATEST(0, ledger_balance_cents - $1), updated_at = NOW() WHERE account_id = $2`,
            [tx.converted_amount_cents, tx.to_account_id]
          );
        }
      }

      let nextVd = tx.verification_data;
      if (decision === 'approve' && nextVd && typeof nextVd === 'object' && nextVd.step) {
        nextVd = {
          ...nextVd,
          step: 'completed',
          progressPercent: 100,
          completedAt: new Date().toISOString(),
        };
      }

      const upd = await client.query(
        `UPDATE transactions
         SET status = $1, progress_stage = $2, pending_reason = $3, verification_data = $4, reviewed_by = $5, review_note = $6, updated_at = NOW()
         WHERE id = $7 RETURNING *`,
        [
          nextStatus,
          nextProgressStage,
          nextPendingReason,
          JSON.stringify(nextVd || {}),
          adminUserId,
          reviewNote,
          txId,
        ]
      );
      return this.mapPgTx(upd.rows[0]);
    });
  }

  async regularizeTransaction(
    txId: string,
    adminUserId: string,
    reference: string,
    reason: string
  ): Promise<DbTransaction> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const orig = s.transactions.find((t) => t.id === txId);
        if (!orig) throw new Error('TX_NOT_FOUND');
        if (orig.status !== 'completed') throw new Error('ONLY_COMPLETED_CAN_REGULARIZE');
        if (orig.reversedByTxId) throw new Error('ALREADY_REGULARIZED');
        const now = new Date().toISOString();

        // Reverse financial movement without deleting original
        if (orig.fromAccountId) {
          const fromAcc = s.accounts.find((a) => a.id === orig.fromAccountId);
          if (fromAcc) {
            fromAcc.availableBalanceCents += orig.amountCents;
            fromAcc.ledgerBalanceCents += orig.amountCents;
            fromAcc.updatedAt = now;
          }
        }
        if (orig.toAccountId) {
          const toAcc = s.accounts.find((a) => a.id === orig.toAccountId);
          if (toAcc) {
            if (toAcc.availableBalanceCents < orig.convertedAmountCents) {
              throw new Error('TARGET_BALANCE_INSUFFICIENT_FOR_REVERSAL');
            }
            toAcc.availableBalanceCents -= orig.convertedAmountCents;
            toAcc.ledgerBalanceCents -= orig.convertedAmountCents;
            toAcc.updatedAt = now;
          }
        }

        const reg: DbTransaction = {
          id: crypto.randomUUID(),
          reference,
          userId: orig.userId,
          fromAccountId: orig.toAccountId,
          toAccountId: orig.fromAccountId,
          beneficiaryId: null,
          cardId: null,
          operationType: 'regularization',
          amountCents: orig.convertedAmountCents,
          currency: orig.targetCurrency,
          exchangeRate: 1,
          convertedAmountCents: orig.amountCents,
          targetCurrency: orig.currency,
          description: `Régularisation de ${orig.reference} : ${reason}`,
          status: 'completed',
          progressStage: 'completed',
          reviewedBy: adminUserId,
          reviewNote: reason,
          reversedByTxId: null,
          createdAt: now,
          updatedAt: now,
        };
        orig.reversedByTxId = reg.id;
        orig.updatedAt = now;
        s.transactions.push(reg);
        return { ...reg };
      });
    }

    return this.withPgTx(async (client) => {
      const res = await client.query('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [txId]);
      if (res.rowCount === 0) throw new Error('TX_NOT_FOUND');
      const orig = res.rows[0];
      if (orig.status !== 'completed') throw new Error('ONLY_COMPLETED_CAN_REGULARIZE');
      if (orig.reversed_by_tx_id) throw new Error('ALREADY_REGULARIZED');

      if (orig.from_account_id) {
        await client.query(
          `UPDATE account_balances SET available_balance_cents = available_balance_cents + $1, ledger_balance_cents = ledger_balance_cents + $1, updated_at = NOW() WHERE account_id = $2`,
          [orig.amount_cents, orig.from_account_id]
        );
      }
      if (orig.to_account_id) {
        const balRes = await client.query('SELECT available_balance_cents FROM account_balances WHERE account_id = $1 FOR UPDATE', [orig.to_account_id]);
        if (Number(balRes.rows[0]?.available_balance_cents || 0) < Number(orig.converted_amount_cents)) {
          throw new Error('TARGET_BALANCE_INSUFFICIENT_FOR_REVERSAL');
        }
        await client.query(
          `UPDATE account_balances SET available_balance_cents = available_balance_cents - $1, ledger_balance_cents = ledger_balance_cents - $1, updated_at = NOW() WHERE account_id = $2`,
          [orig.converted_amount_cents, orig.to_account_id]
        );
      }

      const regRes = await client.query(
        `INSERT INTO transactions (reference, user_id, from_account_id, to_account_id, operation_type, amount_cents, currency, exchange_rate, converted_amount_cents, target_currency, description, status, progress_stage, reviewed_by, review_note)
         VALUES ($1,$2,$3,$4,'regularization',$5,$6,1,$7,$8,$9,'completed','completed',$10,$11) RETURNING *`,
        [
          reference,
          orig.user_id,
          orig.to_account_id,
          orig.from_account_id,
          orig.converted_amount_cents,
          orig.target_currency,
          orig.amount_cents,
          orig.currency,
          `Régularisation de ${orig.reference} : ${reason}`,
          adminUserId,
          reason,
        ]
      );
      await client.query('UPDATE transactions SET reversed_by_tx_id = $1, updated_at = NOW() WHERE id = $2', [
        regRes.rows[0].id,
        txId,
      ]);
      return this.mapPgTx(regRes.rows[0]);
    });
  }

  async listUserTransactions(userId: string): Promise<DbTransaction[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const userAccIds = new Set(s.accounts.filter((a) => a.userId === userId).map((a) => a.id));
        return s.transactions
          .filter(
            (t) =>
              t.userId === userId ||
              (t.fromAccountId && userAccIds.has(t.fromAccountId)) ||
              (t.toAccountId && userAccIds.has(t.toAccountId))
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((t) => ({ ...t }));
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `SELECT DISTINCT t.* FROM transactions t
       LEFT JOIN accounts a1 ON a1.id = t.from_account_id
       LEFT JOIN accounts a2 ON a2.id = t.to_account_id
       WHERE t.user_id = $1 OR a1.user_id = $1 OR a2.user_id = $1
       ORDER BY t.created_at DESC`,
      [userId]
    );
    return res.rows.map((r) => this.mapPgTx(r));
  }

  async listAllTransactions(): Promise<DbTransaction[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        [...s.transactions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((t) => ({ ...t }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM transactions ORDER BY created_at DESC LIMIT 500');
    return res.rows.map((r) => this.mapPgTx(r));
  }

  async getTransactionById(id: string): Promise<DbTransaction | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const t = s.transactions.find((x) => x.id === id);
        return t ? { ...t } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM transactions WHERE id = $1 LIMIT 1', [id]);
    return res.rowCount ? this.mapPgTx(res.rows[0]) : null;
  }

  // ---------------------------------------------------------------------------
  // FINANCING REQUESTS
  // ---------------------------------------------------------------------------
  private mapPgFinancing(r: any): DbFinancingRequest {
    return {
      id: r.id,
      reference: r.reference,
      userId: r.user_id,
      accountId: r.account_id,
      amountCents: Number(r.amount_cents),
      currency: r.currency,
      durationMonths: Number(r.duration_months),
      purpose: r.purpose,
      employmentInfo: r.employment_info,
      monthlyIncomeCents: Number(r.monthly_income_cents),
      status: r.status,
      adminComment: r.admin_comment || '',
      reviewedBy: r.reviewed_by,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async createFinancingRequest(
    input: Omit<DbFinancingRequest, 'id' | 'adminComment' | 'reviewedBy' | 'createdAt' | 'updatedAt'>
  ): Promise<DbFinancingRequest> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const fr: DbFinancingRequest = {
          id: crypto.randomUUID(),
          ...input,
          adminComment: '',
          reviewedBy: null,
          createdAt: now,
          updatedAt: now,
        };
        s.financingRequests.push(fr);
        return { ...fr };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO financing_requests (reference, user_id, account_id, amount_cents, currency, duration_months, purpose, employment_info, monthly_income_cents, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        input.reference,
        input.userId,
        input.accountId,
        input.amountCents,
        input.currency,
        input.durationMonths,
        input.purpose,
        input.employmentInfo,
        input.monthlyIncomeCents,
        input.status,
      ]
    );
    return this.mapPgFinancing(res.rows[0]);
  }

  async listUserFinancing(userId: string): Promise<DbFinancingRequest[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.financingRequests
          .filter((f) => f.userId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((f) => ({ ...f }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      'SELECT * FROM financing_requests WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );
    return res.rows.map((r) => this.mapPgFinancing(r));
  }

  async listAllFinancing(): Promise<DbFinancingRequest[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        [...s.financingRequests].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((f) => ({ ...f }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM financing_requests ORDER BY created_at DESC');
    return res.rows.map((r) => this.mapPgFinancing(r));
  }

  async getFinancingById(id: string): Promise<DbFinancingRequest | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const f = s.financingRequests.find((x) => x.id === id);
        return f ? { ...f } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM financing_requests WHERE id = $1 LIMIT 1', [id]);
    return res.rowCount ? this.mapPgFinancing(res.rows[0]) : null;
  }

  async updateFinancingRequest(
    id: string,
    patch: Partial<Pick<DbFinancingRequest, 'status' | 'adminComment' | 'reviewedBy'>>
  ): Promise<DbFinancingRequest | null> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const f = s.financingRequests.find((x) => x.id === id);
        if (!f) return null;
        Object.assign(f, patch, { updatedAt: now });
        return { ...f };
      });
    }
    const sets: string[] = ['updated_at = NOW()'];
    const vals: unknown[] = [];
    let idx = 1;
    if (patch.status !== undefined) {
      sets.push(`status = $${idx++}`);
      vals.push(patch.status);
    }
    if (patch.adminComment !== undefined) {
      sets.push(`admin_comment = $${idx++}`);
      vals.push(patch.adminComment);
    }
    if (patch.reviewedBy !== undefined) {
      sets.push(`reviewed_by = $${idx++}`);
      vals.push(patch.reviewedBy);
    }
    vals.push(id);
    const pool = await this.getPool();
    const res = await pool.query(
      `UPDATE financing_requests SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
      vals
    );
    return res.rowCount ? this.mapPgFinancing(res.rows[0]) : null;
  }

  // ---------------------------------------------------------------------------
  // PUBLIC LOAN REQUESTS (VISITEURS SANS COMPTE CLIENT)
  // ---------------------------------------------------------------------------
  private mapPgPublicLoan(r: any): DbPublicLoanRequest {
    return {
      id: r.id,
      reference: r.reference,
      fullName: r.full_name,
      email: r.email,
      phone: r.phone,
      offerId: r.offer_id,
      offerTitle: r.offer_title,
      amountCents: Number(r.amount_cents),
      currency: r.currency as CurrencyCode,
      durationMonths: Number(r.duration_months),
      annualRatePercent: Number(r.annual_rate_percent),
      estimatedMonthlyCents: Number(r.estimated_monthly_cents),
      monthlyIncomeCents: Number(r.monthly_income_cents ?? 0),
      message: r.message || '',
      status: r.status as PublicLoanRequestStatus,
      adminComment: r.admin_comment || '',
      reviewedBy: r.reviewed_by || null,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async createPublicLoanRequest(
    input: Omit<DbPublicLoanRequest, 'id' | 'adminComment' | 'reviewedBy' | 'createdAt' | 'updatedAt'>
  ): Promise<DbPublicLoanRequest> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const rec: DbPublicLoanRequest = {
          id: crypto.randomUUID(),
          ...input,
          adminComment: '',
          reviewedBy: null,
          createdAt: now,
          updatedAt: now,
        };
        s.publicLoanRequests.push(rec);
        return { ...rec };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO public_loan_requests (
         reference, full_name, email, phone, offer_id, offer_title,
         amount_cents, currency, duration_months, annual_rate_percent,
         estimated_monthly_cents, monthly_income_cents, message, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        input.reference,
        input.fullName,
        input.email,
        input.phone,
        input.offerId,
        input.offerTitle,
        input.amountCents,
        input.currency,
        input.durationMonths,
        input.annualRatePercent,
        input.estimatedMonthlyCents,
        input.monthlyIncomeCents,
        input.message,
        input.status,
      ]
    );
    return this.mapPgPublicLoan(res.rows[0]);
  }

  async listPublicLoanRequests(): Promise<DbPublicLoanRequest[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        [...s.publicLoanRequests]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => ({ ...r }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM public_loan_requests ORDER BY created_at DESC');
    return res.rows.map((r) => this.mapPgPublicLoan(r));
  }

  async getPublicLoanRequestById(id: string): Promise<DbPublicLoanRequest | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const r = s.publicLoanRequests.find((x) => x.id === id);
        return r ? { ...r } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM public_loan_requests WHERE id = $1', [id]);
    return res.rowCount ? this.mapPgPublicLoan(res.rows[0]) : null;
  }

  async updatePublicLoanRequest(
    id: string,
    patch: Partial<Pick<DbPublicLoanRequest, 'status' | 'adminComment' | 'reviewedBy'>>
  ): Promise<DbPublicLoanRequest | null> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const r = s.publicLoanRequests.find((x) => x.id === id);
        if (!r) return null;
        Object.assign(r, patch, { updatedAt: now });
        return { ...r };
      });
    }
    const sets: string[] = ['updated_at = NOW()'];
    const vals: unknown[] = [];
    let idx = 1;
    if (patch.status !== undefined) {
      sets.push(`status = $${idx++}`);
      vals.push(patch.status);
    }
    if (patch.adminComment !== undefined) {
      sets.push(`admin_comment = $${idx++}`);
      vals.push(patch.adminComment);
    }
    if (patch.reviewedBy !== undefined) {
      sets.push(`reviewed_by = $${idx++}`);
      vals.push(patch.reviewedBy);
    }
    vals.push(id);
    const pool = await this.getPool();
    const res = await pool.query(
      `UPDATE public_loan_requests SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
      vals
    );
    return res.rowCount ? this.mapPgPublicLoan(res.rows[0]) : null;
  }

  // ---------------------------------------------------------------------------
  // NOTIFICATIONS, DOCUMENTS & SUPPORT TICKETS
  // ---------------------------------------------------------------------------
  async createNotification(input: {
    userId: string;
    category: string;
    title: string;
    message: string;
    emailSent?: boolean;
  }): Promise<DbNotification> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const n: DbNotification = {
          id: crypto.randomUUID(),
          userId: input.userId,
          category: input.category,
          title: input.title,
          message: input.message,
          isRead: false,
          emailSent: Boolean(input.emailSent),
          createdAt: now,
        };
        s.notifications.push(n);
        return { ...n };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO notifications (user_id, category, title, message, email_sent) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [input.userId, input.category, input.title, input.message, Boolean(input.emailSent)]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      category: r.category,
      title: r.title,
      message: r.message,
      isRead: r.is_read,
      emailSent: r.email_sent,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listUserNotifications(userId: string): Promise<DbNotification[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.notifications
          .filter((n) => n.userId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 100)
          .map((n) => ({ ...n }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100',
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      category: r.category,
      title: r.title,
      message: r.message,
      isRead: r.is_read,
      emailSent: r.email_sent,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async markNotificationRead(id: string, userId: string): Promise<void> {
    if (!isPostgresConfigured) {
      await this.withLocalLock((s) => {
        const n = s.notifications.find((x) => x.id === id && x.userId === userId);
        if (n) n.isRead = true;
      });
      return;
    }
    const pool = await this.getPool();
    await pool.query('UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2', [id, userId]);
  }

  async markAllNotificationsRead(userId: string): Promise<void> {
    if (!isPostgresConfigured) {
      await this.withLocalLock((s) => {
        for (const n of s.notifications) {
          if (n.userId === userId) n.isRead = true;
        }
      });
      return;
    }
    const pool = await this.getPool();
    await pool.query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1', [userId]);
  }

  async createDocument(input: Omit<DbDocument, 'id' | 'createdAt'>): Promise<DbDocument> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const d: DbDocument = { id: crypto.randomUUID(), ...input, createdAt: now };
        s.documents.push(d);
        return { ...d };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO documents (user_id, doc_type, title, reference, metadata_json) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [input.userId, input.docType, input.title, input.reference, JSON.stringify(input.metadataJson)]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      docType: r.doc_type,
      title: r.title,
      reference: r.reference,
      metadataJson: r.metadata_json,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listUserDocuments(userId: string): Promise<DbDocument[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.documents
          .filter((d) => d.userId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((d) => ({ ...d }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM documents WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      docType: r.doc_type,
      title: r.title,
      reference: r.reference,
      metadataJson: r.metadata_json,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async createSupportTicket(input: Omit<DbSupportTicket, 'id' | 'createdAt'>): Promise<DbSupportTicket> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const t: DbSupportTicket = { id: crypto.randomUUID(), ...input, createdAt: now };
        s.supportTickets.push(t);
        return { ...t };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO support_tickets (reference, user_id, subject, category, message, zoho_forwarded, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [input.reference, input.userId, input.subject, input.category, input.message, input.zohoForwarded, input.status]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      reference: r.reference,
      userId: r.user_id,
      subject: r.subject,
      category: r.category,
      message: r.message,
      zohoForwarded: r.zoho_forwarded,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listUserSupportTickets(userId: string): Promise<DbSupportTicket[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.supportTickets
          .filter((t) => t.userId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((t) => ({ ...t }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
    return res.rows.map((r) => ({
      id: r.id,
      reference: r.reference,
      userId: r.user_id,
      subject: r.subject,
      category: r.category,
      message: r.message,
      zohoForwarded: r.zoho_forwarded,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  // ---------------------------------------------------------------------------
  // AUDIT LOGS, ADMIN ACTIONS & SETTINGS
  // ---------------------------------------------------------------------------
  async recordAdminAction(input: Omit<DbAdminAction, 'id' | 'createdAt'>): Promise<void> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      await this.withLocalLock((s) => {
        s.adminActions.push({ id: crypto.randomUUID(), ...input, createdAt: now });
      });
      return;
    }
    const pool = await this.getPool();
    await pool.query(
      `INSERT INTO admin_actions (admin_user_id, target_user_id, action_type, reason, payload_json)
       VALUES ($1,$2,$3,$4,$5)`,
      [input.adminUserId, input.targetUserId, input.actionType, input.reason, JSON.stringify(input.payloadJson)]
    );
  }

  async listAdminActions(): Promise<DbAdminAction[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        [...s.adminActions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200)
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM admin_actions ORDER BY created_at DESC LIMIT 200');
    return res.rows.map((r) => ({
      id: r.id,
      adminUserId: r.admin_user_id,
      targetUserId: r.target_user_id,
      actionType: r.action_type,
      reason: r.reason,
      payloadJson: r.payload_json,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async recordAuditLog(input: Omit<DbAuditLog, 'id' | 'createdAt'>): Promise<void> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      await this.withLocalLock((s) => {
        s.auditLogs.push({ id: crypto.randomUUID(), ...input, createdAt: now });
        if (s.auditLogs.length > 2000) {
          s.auditLogs = s.auditLogs.slice(-2000);
        }
      });
      return;
    }
    const pool = await this.getPool();
    await pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_email, action, operation_type, outcome, ip_address, user_agent, details_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        input.actorUserId,
        input.actorEmail,
        input.action,
        input.operationType,
        input.outcome,
        input.ipAddress,
        input.userAgent,
        JSON.stringify(input.detailsJson),
      ]
    );
  }

  async listAuditLogs(): Promise<DbAuditLog[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        [...s.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300)
      );
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 300');
    return res.rows.map((r) => ({
      id: r.id,
      actorUserId: r.actor_user_id,
      actorEmail: r.actor_email,
      action: r.action,
      operationType: r.operation_type,
      outcome: r.outcome,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      detailsJson: r.details_json,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async getSystemSettings(): Promise<SystemSettingsMap> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => ({ ...s.settings }));
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT key, value_json FROM system_settings');
    const out = { ...DEFAULT_SETTINGS };
    for (const r of res.rows) {
      if (r.key === 'pendingTxThresholdEur') out.pendingTxThresholdEur = Number(r.value_json);
      if (r.key === 'allowNewRegistrations') out.allowNewRegistrations = Boolean(r.value_json);
      if (r.key === 'simulationNotice') out.simulationNotice = String(r.value_json);
    }
    return out;
  }

  async updateSystemSettings(patch: Partial<SystemSettingsMap>, adminId: string): Promise<SystemSettingsMap> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        s.settings = { ...s.settings, ...patch };
        return { ...s.settings };
      });
    }
    const pool = await this.getPool();
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        await pool.query(
          `INSERT INTO system_settings (key, value_json, updated_by, updated_at)
           VALUES ($1,$2,$3,NOW())
           ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          [k, JSON.stringify(v), adminId]
        );
      }
    }
    return this.getSystemSettings();
  }

  // ---------------------------------------------------------------------------
  // CARD BALANCE, CARD TRANSACTIONS & TOP-UPS
  // ---------------------------------------------------------------------------
  private mapPgCardTx(r: any): DbCardTransaction {
    return {
      id: r.id,
      reference: r.reference,
      cardId: r.card_id,
      userId: r.user_id,
      accountId: r.account_id,
      operationType: r.operation_type as CardTransactionType,
      direction: r.direction,
      amountCents: Number(r.amount_cents),
      currency: r.currency as CurrencyCode,
      balanceAfterCents: Number(r.balance_after_cents),
      description: r.description || '',
      reason: r.reason || '',
      status: r.status,
      idempotencyKey: r.idempotency_key || null,
      adminUserId: r.admin_user_id || null,
      linkedTransactionId: r.linked_transaction_id || null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listCardTransactionsByCard(cardId: string): Promise<DbCardTransaction[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.cardTransactions
          .filter((ct) => ct.cardId === cardId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((ct) => ({ ...ct }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      'SELECT * FROM card_transactions WHERE card_id = $1 ORDER BY created_at DESC LIMIT 200',
      [cardId]
    );
    return res.rows.map((r) => this.mapPgCardTx(r));
  }

  async listUserCardTransactions(userId: string): Promise<DbCardTransaction[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.cardTransactions
          .filter((ct) => ct.userId === userId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((ct) => ({ ...ct }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      'SELECT * FROM card_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 300',
      [userId]
    );
    return res.rows.map((r) => this.mapPgCardTx(r));
  }

  async adminAdjustCardBalance(input: {
    cardId: string;
    direction: 'credit' | 'debit';
    amountCents: number;
    currency: CurrencyCode;
    reason: string;
    adminUserId: string;
  }): Promise<{ card: DbCard; cardTx: DbCardTransaction; linkedTx: DbTransaction }> {
    if (input.amountCents <= 0 || !Number.isInteger(input.amountCents)) {
      throw new Error('INVALID_AMOUNT');
    }
    const now = new Date().toISOString();
    const cardTxRef = generateRef(input.direction === 'credit' ? 'CRDC' : 'DBTC');
    const ledgerRef = generateRef('CADM');

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const card = s.cards.find((c) => c.id === input.cardId);
        if (!card) throw new Error('CARD_NOT_FOUND');
        const account = s.accounts.find((a) => a.id === card.accountId);
        const cardCurrency: CurrencyCode = account?.currency || input.currency;
        const { convertedCents, rate } = convertCents(input.amountCents, input.currency, cardCurrency);
        const currentBalance = Number(card.balanceCents || 0);

        if (input.direction === 'debit' && currentBalance < convertedCents) {
          throw new Error('INSUFFICIENT_CARD_FUNDS');
        }

        const nextBalance =
          input.direction === 'credit'
            ? currentBalance + convertedCents
            : currentBalance - convertedCents;

        card.balanceCents = nextBalance;
        card.updatedAt = now;

        const opTypeTx: DbTransaction['operationType'] =
          input.direction === 'credit' ? 'card_admin_credit' : 'card_admin_debit';
        const opTypeCard: CardTransactionType =
          input.direction === 'credit' ? 'admin_credit' : 'admin_debit';

        const linkedTx: DbTransaction = {
          id: crypto.randomUUID(),
          reference: ledgerRef,
          userId: card.userId,
          fromAccountId: null,
          toAccountId: null,
          beneficiaryId: null,
          cardId: card.id,
          operationType: opTypeTx,
          amountCents: input.amountCents,
          currency: input.currency,
          exchangeRate: rate,
          convertedAmountCents: convertedCents,
          targetCurrency: cardCurrency,
          description: `${
            input.direction === 'credit' ? 'Crédit carte par administration' : 'Débit carte par administration'
          } (${card.maskedPanSim}) — ${input.reason}`,
          status: 'completed',
          reviewedBy: input.adminUserId,
          reviewNote: input.reason,
          reversedByTxId: null,
          createdAt: now,
          updatedAt: now,
        };
        s.transactions.push(linkedTx);

        const cardTx: DbCardTransaction = {
          id: crypto.randomUUID(),
          reference: cardTxRef,
          cardId: card.id,
          userId: card.userId,
          accountId: card.accountId,
          operationType: opTypeCard,
          direction: input.direction,
          amountCents: convertedCents,
          currency: cardCurrency,
          balanceAfterCents: nextBalance,
          description: linkedTx.description,
          reason: input.reason,
          status: 'completed',
          idempotencyKey: null,
          adminUserId: input.adminUserId,
          linkedTransactionId: linkedTx.id,
          createdAt: now,
        };
        s.cardTransactions.push(cardTx);

        return { card: { ...card }, cardTx: { ...cardTx }, linkedTx: { ...linkedTx } };
      });
    }

    return this.withPgTx(async (client) => {
      const cardRes = await client.query('SELECT * FROM cards WHERE id = $1 FOR UPDATE', [input.cardId]);
      if (cardRes.rowCount === 0) throw new Error('CARD_NOT_FOUND');
      const cardRow = cardRes.rows[0];

      const accRes = await client.query('SELECT currency FROM accounts WHERE id = $1 LIMIT 1', [
        cardRow.account_id,
      ]);
      const cardCurrency: CurrencyCode = (accRes.rows[0]?.currency as CurrencyCode) || input.currency;
      const { convertedCents, rate } = convertCents(input.amountCents, input.currency, cardCurrency);
      const currentBalance = Number(cardRow.balance_cents || 0);

      if (input.direction === 'debit' && currentBalance < convertedCents) {
        throw new Error('INSUFFICIENT_CARD_FUNDS');
      }

      const nextBalance =
        input.direction === 'credit' ? currentBalance + convertedCents : currentBalance - convertedCents;

      const updCard = await client.query(
        'UPDATE cards SET balance_cents = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
        [nextBalance, input.cardId]
      );

      const opTypeTx: DbTransaction['operationType'] =
        input.direction === 'credit' ? 'card_admin_credit' : 'card_admin_debit';
      const opTypeCard: CardTransactionType =
        input.direction === 'credit' ? 'admin_credit' : 'admin_debit';
      const desc = `${
        input.direction === 'credit' ? 'Crédit carte par administration' : 'Débit carte par administration'
      } (${cardRow.masked_pan_sim}) — ${input.reason}`;

      const insTx = await client.query(
        `INSERT INTO transactions (
           reference, user_id, card_id, operation_type, amount_cents, currency,
           exchange_rate, converted_amount_cents, target_currency, description, status, reviewed_by, review_note
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'completed',$11,$12) RETURNING *`,
        [
          ledgerRef,
          cardRow.user_id,
          cardRow.id,
          opTypeTx,
          input.amountCents,
          input.currency,
          rate,
          convertedCents,
          cardCurrency,
          desc,
          input.adminUserId,
          input.reason,
        ]
      );

      const insCardTx = await client.query(
        `INSERT INTO card_transactions (
           reference, card_id, user_id, account_id, operation_type, direction,
           amount_cents, currency, balance_after_cents, description, reason, status, admin_user_id, linked_transaction_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'completed',$12,$13) RETURNING *`,
        [
          cardTxRef,
          cardRow.id,
          cardRow.user_id,
          cardRow.account_id,
          opTypeCard,
          input.direction,
          convertedCents,
          cardCurrency,
          nextBalance,
          desc,
          input.reason,
          input.adminUserId,
          insTx.rows[0].id,
        ]
      );

      return {
        card: this.mapPgCard(updCard.rows[0]),
        cardTx: this.mapPgCardTx(insCardTx.rows[0]),
        linkedTx: this.mapPgTx(insTx.rows[0]),
      };
    });
  }

  async topupCardFromAccount(input: {
    userId: string;
    cardId: string;
    accountId: string;
    amountCents: number;
    currency: CurrencyCode;
    idempotencyKey?: string | null;
  }): Promise<{
    card: DbCard;
    account: DbAccount;
    cardTx: DbCardTransaction;
    transaction: DbTransaction;
    alreadyProcessed: boolean;
  }> {
    if (input.amountCents <= 0 || !Number.isInteger(input.amountCents)) {
      throw new Error('INVALID_AMOUNT');
    }
    const now = new Date().toISOString();
    const txRef = generateRef('RECH');
    const cardTxRef = generateRef('CRTP');

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        if (input.idempotencyKey) {
          const existingCardTx = s.cardTransactions.find(
            (ct) => ct.userId === input.userId && ct.idempotencyKey === input.idempotencyKey
          );
          if (existingCardTx) {
            const card = s.cards.find((c) => c.id === existingCardTx.cardId)!;
            const account = s.accounts.find((a) => a.id === existingCardTx.accountId)!;
            const transaction = s.transactions.find((t) => t.id === existingCardTx.linkedTransactionId)!;
            return {
              card: { ...card },
              account: { ...account },
              cardTx: { ...existingCardTx },
              transaction: { ...transaction },
              alreadyProcessed: true,
            };
          }
        }

        const card = s.cards.find((c) => c.id === input.cardId && c.userId === input.userId);
        if (!card) throw new Error('CARD_NOT_FOUND');
        if (card.status !== 'active') throw new Error('CARD_NOT_ACTIVE');

        const account = s.accounts.find((a) => a.id === input.accountId && a.userId === input.userId);
        if (!account) throw new Error('ACCOUNT_NOT_FOUND');
        if (account.status !== 'active') throw new Error('SOURCE_ACCOUNT_UNAVAILABLE');

        const cardHostAccount = s.accounts.find((a) => a.id === card.accountId) || account;
        const { convertedCents: accountDebitCents } = convertCents(
          input.amountCents,
          input.currency,
          account.currency
        );
        const { rate, convertedCents: cardCreditCents } = convertCents(
          input.amountCents,
          input.currency,
          cardHostAccount.currency
        );

        if (account.availableBalanceCents < accountDebitCents) {
          throw new Error('INSUFFICIENT_FUNDS');
        }

        account.availableBalanceCents -= accountDebitCents;
        account.ledgerBalanceCents -= accountDebitCents;
        account.updatedAt = now;

        const nextCardBalance = Number(card.balanceCents || 0) + cardCreditCents;
        card.balanceCents = nextCardBalance;
        card.updatedAt = now;

        const desc = `Rechargement carte ${card.maskedPanSim} depuis compte ${account.accountNumber}`;
        const tx: DbTransaction = {
          id: crypto.randomUUID(),
          reference: txRef,
          userId: input.userId,
          fromAccountId: account.id,
          toAccountId: null,
          beneficiaryId: null,
          cardId: card.id,
          operationType: 'card_topup',
          amountCents: accountDebitCents,
          currency: account.currency,
          exchangeRate: rate,
          convertedAmountCents: cardCreditCents,
          targetCurrency: cardHostAccount.currency,
          description: desc,
          status: 'completed',
          idempotencyKey: input.idempotencyKey || null,
          progressStage: 'completed',
          reviewedBy: null,
          reviewNote: 'Rechargement instantané validé par PIN client',
          reversedByTxId: null,
          createdAt: now,
          updatedAt: now,
        };
        s.transactions.push(tx);

        const cardTx: DbCardTransaction = {
          id: crypto.randomUUID(),
          reference: cardTxRef,
          cardId: card.id,
          userId: input.userId,
          accountId: account.id,
          operationType: 'account_topup',
          direction: 'credit',
          amountCents: cardCreditCents,
          currency: cardHostAccount.currency,
          balanceAfterCents: nextCardBalance,
          description: desc,
          reason: 'Transfert depuis le compte principal',
          status: 'completed',
          idempotencyKey: input.idempotencyKey || null,
          adminUserId: null,
          linkedTransactionId: tx.id,
          createdAt: now,
        };
        s.cardTransactions.push(cardTx);

        return {
          card: { ...card },
          account: { ...account },
          cardTx: { ...cardTx },
          transaction: { ...tx },
          alreadyProcessed: false,
        };
      });
    }

    return this.withPgTx(async (client) => {
      if (input.idempotencyKey) {
        const dupRes = await client.query(
          'SELECT * FROM card_transactions WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1',
          [input.userId, input.idempotencyKey]
        );
        if (dupRes.rowCount! > 0) {
          const ct = this.mapPgCardTx(dupRes.rows[0]);
          const [cardR, accR, txR] = await Promise.all([
            client.query('SELECT * FROM cards WHERE id = $1', [ct.cardId]),
            client.query(
              `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents FROM accounts a JOIN account_balances b ON b.account_id = a.id WHERE a.id = $1`,
              [ct.accountId]
            ),
            client.query('SELECT * FROM transactions WHERE id = $1', [ct.linkedTransactionId]),
          ]);
          return {
            card: this.mapPgCard(cardR.rows[0]),
            account: this.mapPgAccount(accR.rows[0]),
            cardTx: ct,
            transaction: this.mapPgTx(txR.rows[0]),
            alreadyProcessed: true,
          };
        }
      }

      const accRes = await client.query(
        `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents
         FROM accounts a JOIN account_balances b ON b.account_id = a.id
         WHERE a.id = $1 AND a.user_id = $2 FOR UPDATE`,
        [input.accountId, input.userId]
      );
      if (accRes.rowCount === 0) throw new Error('ACCOUNT_NOT_FOUND');
      const accRow = accRes.rows[0];
      if (accRow.status !== 'active') throw new Error('SOURCE_ACCOUNT_UNAVAILABLE');

      const cardRes = await client.query(
        'SELECT * FROM cards WHERE id = $1 AND user_id = $2 FOR UPDATE',
        [input.cardId, input.userId]
      );
      if (cardRes.rowCount === 0) throw new Error('CARD_NOT_FOUND');
      const cardRow = cardRes.rows[0];
      if (cardRow.status !== 'active') throw new Error('CARD_NOT_ACTIVE');

      const hostAccRes = await client.query('SELECT currency FROM accounts WHERE id = $1', [
        cardRow.account_id,
      ]);
      const cardCurrency: CurrencyCode =
        (hostAccRes.rows[0]?.currency as CurrencyCode) || (accRow.currency as CurrencyCode);
      const accountCurrency = accRow.currency as CurrencyCode;

      const { convertedCents: accountDebitCents } = convertCents(
        input.amountCents,
        input.currency,
        accountCurrency
      );
      const { rate, convertedCents: cardCreditCents } = convertCents(
        input.amountCents,
        input.currency,
        cardCurrency
      );

      if (Number(accRow.available_balance_cents) < accountDebitCents) {
        throw new Error('INSUFFICIENT_FUNDS');
      }

      await client.query(
        `UPDATE account_balances
         SET available_balance_cents = available_balance_cents - $1,
             ledger_balance_cents = ledger_balance_cents - $1,
             updated_at = NOW()
         WHERE account_id = $2`,
        [accountDebitCents, input.accountId]
      );

      const nextCardBalance = Number(cardRow.balance_cents || 0) + cardCreditCents;
      const updCard = await client.query(
        'UPDATE cards SET balance_cents = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
        [nextCardBalance, input.cardId]
      );

      const desc = `Rechargement carte ${cardRow.masked_pan_sim} depuis compte ${accRow.account_number}`;
      const insTx = await client.query(
        `INSERT INTO transactions (
           reference, user_id, from_account_id, card_id, operation_type,
           amount_cents, currency, exchange_rate, converted_amount_cents, target_currency,
           description, status, idempotency_key, progress_stage, review_note
         ) VALUES ($1,$2,$3,$4,'card_topup',$5,$6,$7,$8,$9,$10,'completed',$11,'completed','Rechargement instantané validé par PIN client')
         RETURNING *`,
        [
          txRef,
          input.userId,
          input.accountId,
          input.cardId,
          accountDebitCents,
          accountCurrency,
          rate,
          cardCreditCents,
          cardCurrency,
          desc,
          input.idempotencyKey || null,
        ]
      );

      const insCardTx = await client.query(
        `INSERT INTO card_transactions (
           reference, card_id, user_id, account_id, operation_type, direction,
           amount_cents, currency, balance_after_cents, description, reason, status, idempotency_key, linked_transaction_id
         ) VALUES ($1,$2,$3,$4,'account_topup','credit',$5,$6,$7,$8,'Transfert depuis le compte principal','completed',$9,$10)
         RETURNING *`,
        [
          cardTxRef,
          input.cardId,
          input.userId,
          input.accountId,
          cardCreditCents,
          cardCurrency,
          nextCardBalance,
          desc,
          input.idempotencyKey || null,
          insTx.rows[0].id,
        ]
      );

      const updatedAcc = await client.query(
        `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents
         FROM accounts a JOIN account_balances b ON b.account_id = a.id WHERE a.id = $1`,
        [input.accountId]
      );

      return {
        card: this.mapPgCard(updCard.rows[0]),
        account: this.mapPgAccount(updatedAcc.rows[0]),
        cardTx: this.mapPgCardTx(insCardTx.rows[0]),
        transaction: this.mapPgTx(insTx.rows[0]),
        alreadyProcessed: false,
      };
    });
  }

  // ---------------------------------------------------------------------------
  // SUIVI DE LIVRAISON DE CARTE (6 ÉTAPES)
  // ---------------------------------------------------------------------------
  async ensureDeliveryRequestForCard(input: {
    cardId: string;
    userId: string;
    recipientName: string;
    shippingAddress: string;
    initialStep?: number;
  }): Promise<{ request: DbDeliveryRequest; steps: DbDeliveryStep[] }> {
    const stepNum = Math.min(6, Math.max(1, input.initialStep ?? 1));
    const now = new Date().toISOString();
    const deliveryStatus: DbDeliveryRequest['status'] =
      stepNum >= 6 ? 'delivered' : stepNum >= 5 ? 'shipped' : stepNum >= 2 ? 'in_progress' : 'pending';

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        let req = s.deliveryRequests.find((d) => d.cardId === input.cardId);
        if (!req) {
          req = {
            id: crypto.randomUUID(),
            reference: generateRef('LIVR'),
            cardId: input.cardId,
            userId: input.userId,
            recipientName: input.recipientName,
            shippingAddress: input.shippingAddress,
            currentStep: stepNum,
            status: deliveryStatus,
            trackingNote: 'Dossier de fabrication initialisé',
            createdAt: now,
            updatedAt: now,
          };
          s.deliveryRequests.push(req);
          for (const st of CARD_DELIVERY_STEPS) {
            const stStatus =
              st.stepNumber < stepNum
                ? 'completed'
                : st.stepNumber === stepNum
                ? stepNum === 6
                  ? 'completed'
                  : 'in_progress'
                : 'pending';
            s.deliverySteps.push({
              id: crypto.randomUUID(),
              deliveryRequestId: req.id,
              stepNumber: st.stepNumber,
              stepKey: st.key,
              title: st.label,
              description: st.description,
              status: stStatus,
              completedAt: stStatus === 'completed' ? now : null,
              updatedAt: now,
            });
          }
        }
        const steps = s.deliverySteps
          .filter((st) => st.deliveryRequestId === req!.id)
          .sort((a, b) => a.stepNumber - b.stepNumber)
          .map((st) => ({ ...st }));
        return { request: { ...req }, steps };
      });
    }

    return this.withPgTx(async (client) => {
      const existing = await client.query('SELECT * FROM delivery_requests WHERE card_id = $1 LIMIT 1', [
        input.cardId,
      ]);
      let reqRow = existing.rows[0];
      if (!reqRow) {
        const ins = await client.query(
          `INSERT INTO delivery_requests (reference, card_id, user_id, recipient_name, shipping_address, current_step, status, tracking_note)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [
            generateRef('LIVR'),
            input.cardId,
            input.userId,
            input.recipientName,
            input.shippingAddress,
            stepNum,
            deliveryStatus,
            'Dossier de fabrication initialisé',
          ]
        );
        reqRow = ins.rows[0];
        for (const st of CARD_DELIVERY_STEPS) {
          const stStatus =
            st.stepNumber < stepNum
              ? 'completed'
              : st.stepNumber === stepNum
              ? stepNum === 6
                ? 'completed'
                : 'in_progress'
              : 'pending';
          await client.query(
            `INSERT INTO delivery_steps (delivery_request_id, step_number, step_key, title, description, status, completed_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [
              reqRow.id,
              st.stepNumber,
              st.key,
              st.label,
              st.description,
              stStatus,
              stStatus === 'completed' ? now : null,
            ]
          );
        }
      }
      const stepsRes = await client.query(
        'SELECT * FROM delivery_steps WHERE delivery_request_id = $1 ORDER BY step_number ASC',
        [reqRow.id]
      );
      return {
        request: this.mapPgDeliveryRequest(reqRow),
        steps: stepsRes.rows.map((r) => this.mapPgDeliveryStep(r)),
      };
    });
  }

  private mapPgDeliveryRequest(r: any): DbDeliveryRequest {
    return {
      id: r.id,
      reference: r.reference,
      cardId: r.card_id,
      userId: r.user_id,
      recipientName: r.recipient_name,
      shippingAddress: r.shipping_address || '',
      currentStep: Number(r.current_step),
      status: r.status,
      trackingNote: r.tracking_note || '',
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  private mapPgDeliveryStep(r: any): DbDeliveryStep {
    return {
      id: r.id,
      deliveryRequestId: r.delivery_request_id,
      stepNumber: Number(r.step_number),
      stepKey: r.step_key,
      title: r.title,
      description: r.description || '',
      status: r.status,
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async getDeliveryRequestByCardId(
    cardId: string
  ): Promise<{ request: DbDeliveryRequest; steps: DbDeliveryStep[] } | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const req = s.deliveryRequests.find((d) => d.cardId === cardId);
        if (!req) return null;
        const steps = s.deliverySteps
          .filter((st) => st.deliveryRequestId === req.id)
          .sort((a, b) => a.stepNumber - b.stepNumber)
          .map((st) => ({ ...st }));
        return { request: { ...req }, steps };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM delivery_requests WHERE card_id = $1 LIMIT 1', [cardId]);
    if (res.rowCount === 0) return null;
    const req = this.mapPgDeliveryRequest(res.rows[0]);
    const stepsRes = await pool.query(
      'SELECT * FROM delivery_steps WHERE delivery_request_id = $1 ORDER BY step_number ASC',
      [req.id]
    );
    return { request: req, steps: stepsRes.rows.map((r) => this.mapPgDeliveryStep(r)) };
  }

  async listUserDeliveryRequests(
    userId: string
  ): Promise<Array<DbDeliveryRequest & { steps: DbDeliveryStep[] }>> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.deliveryRequests
          .filter((d) => d.userId === userId)
          .map((d) => ({
            ...d,
            steps: s.deliverySteps
              .filter((st) => st.deliveryRequestId === d.id)
              .sort((a, b) => a.stepNumber - b.stepNumber)
              .map((st) => ({ ...st })),
          }))
      );
    }
    const pool = await this.getPool();
    const res = await pool.query(
      'SELECT * FROM delivery_requests WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );
    const out: Array<DbDeliveryRequest & { steps: DbDeliveryStep[] }> = [];
    for (const row of res.rows) {
      const req = this.mapPgDeliveryRequest(row);
      const stepsRes = await pool.query(
        'SELECT * FROM delivery_steps WHERE delivery_request_id = $1 ORDER BY step_number ASC',
        [req.id]
      );
      out.push({ ...req, steps: stepsRes.rows.map((r) => this.mapPgDeliveryStep(r)) });
    }
    return out;
  }

  async updateCardDeliveryStep(input: {
    cardId: string;
    stepNumber: number;
    trackingNote?: string;
  }): Promise<{ request: DbDeliveryRequest; steps: DbDeliveryStep[] }> {
    const stepNum = Math.min(6, Math.max(1, Math.round(input.stepNumber)));
    const now = new Date().toISOString();
    const deliveryStatus: DbDeliveryRequest['status'] =
      stepNum >= 6 ? 'delivered' : stepNum >= 5 ? 'shipped' : stepNum >= 2 ? 'in_progress' : 'pending';

    // Ensure delivery record exists first
    const card = await this.getCardById(input.cardId);
    if (!card) throw new Error('CARD_NOT_FOUND');
    const owner = await this.getUserById(card.userId);
    await this.ensureDeliveryRequestForCard({
      cardId: card.id,
      userId: card.userId,
      recipientName: card.holderName,
      shippingAddress: owner ? `${owner.address}, ${owner.country}` : 'Adresse client vérifiée',
      initialStep: stepNum,
    });

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const req = s.deliveryRequests.find((d) => d.cardId === input.cardId)!;
        req.currentStep = stepNum;
        req.status = deliveryStatus;
        if (input.trackingNote !== undefined) req.trackingNote = input.trackingNote;
        req.updatedAt = now;

        const steps = s.deliverySteps
          .filter((st) => st.deliveryRequestId === req.id)
          .sort((a, b) => a.stepNumber - b.stepNumber);

        for (const st of steps) {
          if (st.stepNumber < stepNum || (stepNum === 6 && st.stepNumber === 6)) {
            st.status = 'completed';
            st.completedAt = st.completedAt || now;
          } else if (st.stepNumber === stepNum) {
            st.status = 'in_progress';
            st.completedAt = null;
          } else {
            st.status = 'pending';
            st.completedAt = null;
          }
          st.updatedAt = now;
        }
        return { request: { ...req }, steps: steps.map((st) => ({ ...st })) };
      });
    }

    return this.withPgTx(async (client) => {
      const upd = await client.query(
        `UPDATE delivery_requests
         SET current_step = $1, status = $2, tracking_note = COALESCE(NULLIF($3, ''), tracking_note), updated_at = NOW()
         WHERE card_id = $4 RETURNING *`,
        [stepNum, deliveryStatus, input.trackingNote || '', input.cardId]
      );
      const req = this.mapPgDeliveryRequest(upd.rows[0]);
      const stepsRes = await client.query(
        'SELECT * FROM delivery_steps WHERE delivery_request_id = $1 ORDER BY step_number ASC',
        [req.id]
      );
      for (const st of stepsRes.rows) {
        const n = Number(st.step_number);
        const stStatus =
          n < stepNum || (stepNum === 6 && n === 6)
            ? 'completed'
            : n === stepNum
            ? 'in_progress'
            : 'pending';
        await client.query(
          `UPDATE delivery_steps
           SET status = $1, completed_at = CASE WHEN $1 = 'completed' THEN COALESCE(completed_at, NOW()) ELSE NULL END, updated_at = NOW()
           WHERE id = $2`,
          [stStatus, st.id]
        );
      }
      const freshSteps = await client.query(
        'SELECT * FROM delivery_steps WHERE delivery_request_id = $1 ORDER BY step_number ASC',
        [req.id]
      );
      return { request: req, steps: freshSteps.rows.map((r) => this.mapPgDeliveryStep(r)) };
    });
  }

  // ---------------------------------------------------------------------------
  // MOYENS DE DÉPÔT (CRUD ADMIN) & DEMANDES DE DÉPÔT (CLIENT -> ADMIN)
  // ---------------------------------------------------------------------------
  private mapPgDepositMethod(r: any): DbDepositMethod {
    return {
      id: r.id,
      name: r.name,
      shortDescription: r.short_description || '',
      instructions: r.instructions || '',
      displayInfo: r.display_info || '',
      currency: (r.currency || 'EUR') as CurrencyCode,
      status: r.status as DepositMethodStatus,
      isUsdtDemo: Boolean(r.is_usdt_demo),
      createdBy: r.created_by || null,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async listDepositMethods(activeOnly = false): Promise<DbDepositMethod[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.depositMethods
          .filter((m) => (!activeOnly ? true : m.status === 'active'))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((m) => ({ ...m }))
      );
    }
    const pool = await this.getPool();
    const res = activeOnly
      ? await pool.query("SELECT * FROM deposit_methods WHERE status = 'active' ORDER BY created_at ASC")
      : await pool.query('SELECT * FROM deposit_methods ORDER BY created_at ASC');
    return res.rows.map((r) => this.mapPgDepositMethod(r));
  }

  async getDepositMethodById(id: string): Promise<DbDepositMethod | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const m = s.depositMethods.find((x) => x.id === id);
        return m ? { ...m } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM deposit_methods WHERE id = $1 LIMIT 1', [id]);
    return res.rowCount ? this.mapPgDepositMethod(res.rows[0]) : null;
  }

  async createDepositMethod(input: {
    name: string;
    shortDescription: string;
    instructions: string;
    displayInfo: string;
    currency: CurrencyCode;
    status: DepositMethodStatus;
    isUsdtDemo: boolean;
    createdBy: string;
  }): Promise<DbDepositMethod> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const m: DbDepositMethod = {
          id: crypto.randomUUID(),
          ...input,
          createdAt: now,
          updatedAt: now,
        };
        s.depositMethods.push(m);
        return { ...m };
      });
    }
    const pool = await this.getPool();
    const res = await pool.query(
      `INSERT INTO deposit_methods (name, short_description, instructions, display_info, currency, status, is_usdt_demo, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        input.name,
        input.shortDescription,
        input.instructions,
        input.displayInfo,
        input.currency,
        input.status,
        input.isUsdtDemo,
        input.createdBy,
      ]
    );
    return this.mapPgDepositMethod(res.rows[0]);
  }

  async updateDepositMethod(
    id: string,
    patch: Partial<
      Pick<
        DbDepositMethod,
        'name' | 'shortDescription' | 'instructions' | 'displayInfo' | 'currency' | 'status' | 'isUsdtDemo'
      >
    >
  ): Promise<DbDepositMethod | null> {
    const now = new Date().toISOString();
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const m = s.depositMethods.find((x) => x.id === id);
        if (!m) return null;
        Object.assign(m, patch, { updatedAt: now });
        return { ...m };
      });
    }
    const sets: string[] = ['updated_at = NOW()'];
    const vals: unknown[] = [];
    let idx = 1;
    if (patch.name !== undefined) {
      sets.push(`name = $${idx++}`);
      vals.push(patch.name);
    }
    if (patch.shortDescription !== undefined) {
      sets.push(`short_description = $${idx++}`);
      vals.push(patch.shortDescription);
    }
    if (patch.instructions !== undefined) {
      sets.push(`instructions = $${idx++}`);
      vals.push(patch.instructions);
    }
    if (patch.displayInfo !== undefined) {
      sets.push(`display_info = $${idx++}`);
      vals.push(patch.displayInfo);
    }
    if (patch.currency !== undefined) {
      sets.push(`currency = $${idx++}`);
      vals.push(patch.currency);
    }
    if (patch.status !== undefined) {
      sets.push(`status = $${idx++}`);
      vals.push(patch.status);
    }
    if (patch.isUsdtDemo !== undefined) {
      sets.push(`is_usdt_demo = $${idx++}`);
      vals.push(patch.isUsdtDemo);
    }
    vals.push(id);
    const pool = await this.getPool();
    const res = await pool.query(
      `UPDATE deposit_methods SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
      vals
    );
    return res.rowCount ? this.mapPgDepositMethod(res.rows[0]) : null;
  }

  async deleteDepositMethod(id: string): Promise<boolean> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        if (s.depositRequests.some((dr) => dr.methodId === id)) {
          throw new Error('METHOD_IN_USE');
        }
        const idx = s.depositRequests ? s.depositMethods.findIndex((x) => x.id === id) : -1;
        if (idx === -1) return false;
        s.depositMethods.splice(idx, 1);
        return true;
      });
    }
    const pool = await this.getPool();
    const check = await pool.query('SELECT 1 FROM deposit_requests WHERE method_id = $1 LIMIT 1', [id]);
    if (check.rowCount! > 0) {
      throw new Error('METHOD_IN_USE');
    }
    const res = await pool.query('DELETE FROM deposit_methods WHERE id = $1', [id]);
    return (res.rowCount || 0) > 0;
  }

  private mapPgDepositRequest(r: any, includeProofData = false): DbDepositRequest {
    return {
      id: r.id,
      reference: r.reference,
      userId: r.user_id,
      accountId: r.account_id,
      methodId: r.method_id,
      methodName: r.method_name,
      amountCents: Number(r.amount_cents),
      currency: r.currency as CurrencyCode,
      comment: r.comment || '',
      proofFileName: r.proof_file_name || null,
      proofMimeType: r.proof_mime_type || null,
      proofSizeBytes: Number(r.proof_size_bytes || 0),
      proofBase64Data: includeProofData ? r.proof_base64_data || null : null,
      status: r.status as DepositRequestStatus,
      adminComment: r.admin_comment || '',
      reviewedBy: r.reviewed_by || null,
      reviewedByLabel: r.reviewed_by_label || '',
      reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
      transactionId: r.transaction_id || null,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  async createDepositRequest(input: {
    userId: string;
    accountId: string;
    methodId: string;
    amountCents: number;
    currency: CurrencyCode;
    comment: string;
    proofFileName?: string | null;
    proofMimeType?: string | null;
    proofSizeBytes?: number;
    proofBase64Data?: string | null;
  }): Promise<DbDepositRequest> {
    if (input.amountCents <= 0 || !Number.isInteger(input.amountCents)) {
      throw new Error('INVALID_AMOUNT');
    }
    const now = new Date().toISOString();
    const reference = generateRef('DEP');

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const method = s.depositMethods.find((m) => m.id === input.methodId);
        if (!method || method.status !== 'active') throw new Error('DEPOSIT_METHOD_UNAVAILABLE');
        const account = s.accounts.find((a) => a.id === input.accountId && a.userId === input.userId);
        if (!account) throw new Error('ACCOUNT_NOT_FOUND');
        if (account.status !== 'active') throw new Error('ACCOUNT_UNAVAILABLE');

        const req: DbDepositRequest = {
          id: crypto.randomUUID(),
          reference,
          userId: input.userId,
          accountId: input.accountId,
          methodId: method.id,
          methodName: method.name,
          amountCents: input.amountCents,
          currency: input.currency,
          comment: input.comment || '',
          proofFileName: input.proofFileName || null,
          proofMimeType: input.proofMimeType || null,
          proofSizeBytes: input.proofSizeBytes || 0,
          proofBase64Data: input.proofBase64Data || null,
          status: 'pending_validation',
          adminComment: '',
          reviewedBy: null,
          reviewedByLabel: '',
          reviewedAt: null,
          transactionId: null,
          createdAt: now,
          updatedAt: now,
        };
        s.depositRequests.push(req);
        return { ...req, proofBase64Data: null };
      });
    }

    const pool = await this.getPool();
    const methodRes = await pool.query('SELECT * FROM deposit_methods WHERE id = $1 LIMIT 1', [
      input.methodId,
    ]);
    if (methodRes.rowCount === 0 || methodRes.rows[0].status !== 'active') {
      throw new Error('DEPOSIT_METHOD_UNAVAILABLE');
    }
    const accRes = await pool.query(
      'SELECT id, status FROM accounts WHERE id = $1 AND user_id = $2 LIMIT 1',
      [input.accountId, input.userId]
    );
    if (accRes.rowCount === 0) throw new Error('ACCOUNT_NOT_FOUND');
    if (accRes.rows[0].status !== 'active') throw new Error('ACCOUNT_UNAVAILABLE');

    const res = await pool.query(
      `INSERT INTO deposit_requests (
         reference, user_id, account_id, method_id, method_name, amount_cents, currency,
         comment, proof_file_name, proof_mime_type, proof_size_bytes, proof_base64_data, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending_validation')
       RETURNING *`,
      [
        reference,
        input.userId,
        input.accountId,
        methodRes.rows[0].id,
        methodRes.rows[0].name,
        input.amountCents,
        input.currency,
        input.comment || '',
        input.proofFileName || null,
        input.proofMimeType || null,
        input.proofSizeBytes || 0,
        input.proofBase64Data || null,
      ]
    );
    return this.mapPgDepositRequest(res.rows[0], false);
  }

  async listDepositRequests(filter?: {
    userId?: string;
    status?: DepositRequestStatus;
  }): Promise<DbDepositRequest[]> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) =>
        s.depositRequests
          .filter((r) => (!filter?.userId ? true : r.userId === filter.userId))
          .filter((r) => (!filter?.status ? true : r.status === filter.status))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => ({ ...r, proofBase64Data: null }))
      );
    }
    const pool = await this.getPool();
    const conds: string[] = [];
    const vals: unknown[] = [];
    if (filter?.userId) {
      vals.push(filter.userId);
      conds.push(`user_id = $${vals.length}`);
    }
    if (filter?.status) {
      vals.push(filter.status);
      conds.push(`status = $${vals.length}`);
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const res = await pool.query(
      `SELECT id, reference, user_id, account_id, method_id, method_name, amount_cents, currency,
              comment, proof_file_name, proof_mime_type, proof_size_bytes, status, admin_comment,
              reviewed_by, reviewed_by_label, reviewed_at, transaction_id, created_at, updated_at
       FROM deposit_requests ${where} ORDER BY created_at DESC LIMIT 300`,
      vals
    );
    return res.rows.map((r) => this.mapPgDepositRequest(r, false));
  }

  async getDepositRequestById(id: string, includeProof = true): Promise<DbDepositRequest | null> {
    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const r = s.depositRequests.find((x) => x.id === id);
        return r ? { ...r, proofBase64Data: includeProof ? r.proofBase64Data : null } : null;
      });
    }
    const pool = await this.getPool();
    const res = await pool.query('SELECT * FROM deposit_requests WHERE id = $1 LIMIT 1', [id]);
    return res.rowCount ? this.mapPgDepositRequest(res.rows[0], includeProof) : null;
  }

  async reviewDepositRequest(input: {
    requestId: string;
    adminUserId: string;
    adminLabel: string;
    action: 'approve' | 'reject' | 'request_info';
    comment: string;
  }): Promise<{
    request: DbDepositRequest;
    transaction: DbTransaction | null;
    alreadyProcessed: boolean;
  }> {
    const now = new Date().toISOString();

    if (!isPostgresConfigured) {
      return this.withLocalLock((s) => {
        const req = s.depositRequests.find((r) => r.id === input.requestId);
        if (!req) throw new Error('DEPOSIT_REQUEST_NOT_FOUND');

        if (req.status === 'approved') {
          const existingTx = req.transactionId
            ? s.transactions.find((t) => t.id === req.transactionId) || null
            : null;
          if (input.action === 'approve') {
            return {
              request: { ...req, proofBase64Data: null },
              transaction: existingTx ? { ...existingTx } : null,
              alreadyProcessed: true,
            };
          }
          throw new Error('DEPOSIT_ALREADY_APPROVED');
        }
        if (req.status === 'rejected' && input.action !== 'reject') {
          throw new Error('DEPOSIT_ALREADY_REJECTED');
        }

        if (input.action === 'reject') {
          req.status = 'rejected';
          req.adminComment = input.comment;
          req.reviewedBy = input.adminUserId;
          req.reviewedByLabel = input.adminLabel;
          req.reviewedAt = now;
          req.updatedAt = now;
          return {
            request: { ...req, proofBase64Data: null },
            transaction: null,
            alreadyProcessed: false,
          };
        }

        if (input.action === 'request_info') {
          req.status = 'info_requested';
          req.adminComment = input.comment;
          req.reviewedBy = input.adminUserId;
          req.reviewedByLabel = input.adminLabel;
          req.reviewedAt = now;
          req.updatedAt = now;
          return {
            request: { ...req, proofBase64Data: null },
            transaction: null,
            alreadyProcessed: false,
          };
        }

        // Approve — strictly atomic credit ONCE
        const acc = s.accounts.find((a) => a.id === req.accountId);
        if (!acc) throw new Error('ACCOUNT_NOT_FOUND');
        if (acc.status === 'closed' || acc.status === 'rejected') {
          throw new Error('TARGET_ACCOUNT_UNAVAILABLE');
        }

        const { rate, convertedCents } = convertCents(req.amountCents, req.currency, acc.currency);
        acc.availableBalanceCents += convertedCents;
        acc.ledgerBalanceCents += convertedCents;
        acc.updatedAt = now;

        const tx: DbTransaction = {
          id: crypto.randomUUID(),
          reference: generateRef('DVAL'),
          userId: req.userId,
          fromAccountId: null,
          toAccountId: acc.id,
          beneficiaryId: null,
          cardId: null,
          operationType: 'deposit',
          amountCents: req.amountCents,
          currency: req.currency,
          exchangeRate: rate,
          convertedAmountCents: convertedCents,
          targetCurrency: acc.currency,
          description: `Dépôt validé (${req.methodName}) — Réf. ${req.reference}`,
          status: 'completed',
          idempotencyKey: `deposit_req:${req.id}`,
          progressStage: 'completed',
          reviewedBy: input.adminUserId,
          reviewNote: input.comment || 'Dépôt validé par l’administration',
          reversedByTxId: null,
          createdAt: now,
          updatedAt: now,
        };
        s.transactions.push(tx);

        req.status = 'approved';
        req.transactionId = tx.id;
        req.adminComment = input.comment || 'Demande validée et créditée sur le compte.';
        req.reviewedBy = input.adminUserId;
        req.reviewedByLabel = input.adminLabel;
        req.reviewedAt = now;
        req.updatedAt = now;

        return {
          request: { ...req, proofBase64Data: null },
          transaction: { ...tx },
          alreadyProcessed: false,
        };
      });
    }

    return this.withPgTx(async (client) => {
      const reqRes = await client.query('SELECT * FROM deposit_requests WHERE id = $1 FOR UPDATE', [
        input.requestId,
      ]);
      if (reqRes.rowCount === 0) throw new Error('DEPOSIT_REQUEST_NOT_FOUND');
      const r = reqRes.rows[0];

      if (r.status === 'approved') {
        if (input.action === 'approve') {
          const txR = r.transaction_id
            ? await client.query('SELECT * FROM transactions WHERE id = $1 LIMIT 1', [r.transaction_id])
            : { rows: [] };
          return {
            request: this.mapPgDepositRequest(r, false),
            transaction: txR.rows[0] ? this.mapPgTx(txR.rows[0]) : null,
            alreadyProcessed: true,
          };
        }
        throw new Error('DEPOSIT_ALREADY_APPROVED');
      }
      if (r.status === 'rejected' && input.action !== 'reject') {
        throw new Error('DEPOSIT_ALREADY_REJECTED');
      }

      if (input.action === 'reject' || input.action === 'request_info') {
        const nextStatus = input.action === 'reject' ? 'rejected' : 'info_requested';
        const upd = await client.query(
          `UPDATE deposit_requests
           SET status = $1, admin_comment = $2, reviewed_by = $3, reviewed_by_label = $4, reviewed_at = NOW(), updated_at = NOW()
           WHERE id = $5 RETURNING *`,
          [nextStatus, input.comment, input.adminUserId, input.adminLabel, input.requestId]
        );
        return {
          request: this.mapPgDepositRequest(upd.rows[0], false),
          transaction: null,
          alreadyProcessed: false,
        };
      }

      // Approve — lock account balance and credit strictly once
      const accRes = await client.query(
        `SELECT a.*, b.available_balance_cents, b.ledger_balance_cents
         FROM accounts a JOIN account_balances b ON b.account_id = a.id
         WHERE a.id = $1 FOR UPDATE`,
        [r.account_id]
      );
      if (accRes.rowCount === 0) throw new Error('ACCOUNT_NOT_FOUND');
      const accRow = accRes.rows[0];
      if (accRow.status === 'closed' || accRow.status === 'rejected') {
        throw new Error('TARGET_ACCOUNT_UNAVAILABLE');
      }

      const { rate, convertedCents } = convertCents(
        Number(r.amount_cents),
        r.currency as CurrencyCode,
        accRow.currency as CurrencyCode
      );

      await client.query(
        `UPDATE account_balances
         SET available_balance_cents = available_balance_cents + $1,
             ledger_balance_cents = ledger_balance_cents + $1,
             updated_at = NOW()
         WHERE account_id = $2`,
        [convertedCents, r.account_id]
      );

      const insTx = await client.query(
        `INSERT INTO transactions (
           reference, user_id, to_account_id, operation_type, amount_cents, currency,
           exchange_rate, converted_amount_cents, target_currency, description, status,
           idempotency_key, progress_stage, reviewed_by, review_note
         ) VALUES ($1,$2,$3,'deposit',$4,$5,$6,$7,$8,$9,'completed',$10,'completed',$11,$12)
         RETURNING *`,
        [
          generateRef('DVAL'),
          r.user_id,
          r.account_id,
          Number(r.amount_cents),
          r.currency,
          rate,
          convertedCents,
          accRow.currency,
          `Dépôt validé (${r.method_name}) — Réf. ${r.reference}`,
          `deposit_req:${r.id}`,
          input.adminUserId,
          input.comment || 'Dépôt validé par l’administration',
        ]
      );

      const updReq = await client.query(
        `UPDATE deposit_requests
         SET status = 'approved', transaction_id = $1, admin_comment = $2,
             reviewed_by = $3, reviewed_by_label = $4, reviewed_at = NOW(), updated_at = NOW()
         WHERE id = $5 AND status <> 'approved' RETURNING *`,
        [
          insTx.rows[0].id,
          input.comment || 'Demande validée et créditée sur le compte.',
          input.adminUserId,
          input.adminLabel,
          input.requestId,
        ]
      );

      return {
        request: this.mapPgDepositRequest(updReq.rows[0], false),
        transaction: this.mapPgTx(insTx.rows[0]),
        alreadyProcessed: false,
      };
    });
  }

  async exportBackupSnapshot() {
    const [
      users,
      accounts,
      cards,
      cardTransactions,
      depositMethods,
      depositRequests,
      beneficiaries,
      transactions,
      financingRequests,
      publicLoanRequests,
      notifications,
      documents,
      supportTickets,
      auditLogs,
      adminActions,
      settings,
    ] = await Promise.all([
      this.listUsers(),
      this.listAllAccounts(),
      this.listAllCards(),
      isPostgresConfigured
        ? this.getPool().then((p) =>
            p.query('SELECT * FROM card_transactions ORDER BY created_at DESC LIMIT 500').then((r) =>
              r.rows.map((row) => this.mapPgCardTx(row))
            )
          )
        : this.withLocalLock((s) => s.cardTransactions.map((ct) => ({ ...ct }))),
      this.listDepositMethods(false),
      this.listDepositRequests(),
      isPostgresConfigured
        ? this.getPool().then((p) =>
            p.query('SELECT * FROM beneficiaries ORDER BY created_at DESC').then((r) =>
              r.rows.map((row) => this.mapPgBeneficiary(row))
            )
          )
        : this.withLocalLock((s) => s.beneficiaries.map((b) => ({ ...b }))),
      this.listAllTransactions(),
      this.listAllFinancing(),
      this.listPublicLoanRequests(),
      isPostgresConfigured
        ? this.getPool().then((p) =>
            p.query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 500').then((r) =>
              r.rows.map((row) => ({
                id: row.id,
                userId: row.user_id,
                category: row.category,
                title: row.title,
                message: row.message,
                isRead: row.is_read,
                emailSent: row.email_sent,
                createdAt: new Date(row.created_at).toISOString(),
              }))
            )
          )
        : this.withLocalLock((s) => s.notifications.map((n) => ({ ...n }))),
      isPostgresConfigured
        ? this.getPool().then((p) =>
            p.query('SELECT * FROM documents ORDER BY created_at DESC LIMIT 500').then((r) =>
              r.rows.map((row) => ({
                id: row.id,
                userId: row.user_id,
                docType: row.doc_type,
                title: row.title,
                reference: row.reference,
                metadataJson: row.metadata_json,
                createdAt: new Date(row.created_at).toISOString(),
              }))
            )
          )
        : this.withLocalLock((s) => s.documents.map((d) => ({ ...d }))),
      isPostgresConfigured
        ? this.getPool().then((p) =>
            p.query('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 500').then((r) =>
              r.rows.map((row) => ({
                id: row.id,
                reference: row.reference,
                userId: row.user_id,
                subject: row.subject,
                category: row.category,
                message: row.message,
                zohoForwarded: row.zoho_forwarded,
                status: row.status,
                createdAt: new Date(row.created_at).toISOString(),
              }))
            )
          )
        : this.withLocalLock((s) => s.supportTickets.map((t) => ({ ...t }))),
      this.listAuditLogs(),
      this.listAdminActions(),
      this.getSystemSettings(),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      platform: 'ADOCREDIT BANK — Banque numérique',
      backendMode: this.getBackendMode(),
      users: users.map(({ passwordHash: _ph, pinHash: _pinh, ...safe }) => safe),
      accounts,
      cards,
      cardTransactions,
      depositMethods,
      depositRequests,
      beneficiaries,
      transactions,
      financingRequests,
      publicLoanRequests,
      notifications,
      documents,
      supportTickets,
      auditLogs,
      adminActions,
      settings,
    };
  }
}

export const bankStore = new BankStore();

