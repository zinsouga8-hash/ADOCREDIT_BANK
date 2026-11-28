import { env } from '../config/env.ts';
import { bankStore } from '../db/store.ts';
import { hashPassword } from '../utils/crypto.ts';

let initPromise: Promise<void> | null = null;

// Pre-seeded Super Administrator identity and salted scrypt digests
// (no plaintext password or PIN stored in source code; env vars take precedence when provided)
const DEFAULT_ADMIN_EMAIL = 'support@adocreditban.com';
const DEFAULT_ADMIN_CODE = 'ADM-PRINCIPAL';
const DEFAULT_ADMIN_PASSWORD_HASH =
  'scrypt:10ad3bd5593f13379800e98b363f2099:985d7987f3c138dca5798545a9443c645f04e95cadfc800c94d0f685cc86ffd7f57e3559e1d642e2da3d80090715c53e9079d11f3d5a5e5c4726a9c72235b2bb';
const DEFAULT_ADMIN_PIN_HASH =
  'scrypt:e024ad682189611cebc41095726b2b61:a3fd0fd41fc90578c49b5cc75bf683431ab13202121efe73430d81a289d4e7f025212238f4426c5ff6fc471f05f1c00bbdedc92e9b4bf26c198f29f4b4c1404e';

/**
 * Ensures the single Super Administrator account is provisioned on startup.
 * Environment variables (ADMIN_INITIAL_EMAIL, ADMIN_INITIAL_PASSWORD, ADMIN_INITIAL_PIN)
 * override the built-in default hashes when configured.
 */
export async function ensureEnvSuperAdmin(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const targetEmail = env.adminInitialEmail || DEFAULT_ADMIN_EMAIL;
        const targetCode = env.adminInitialUsername || DEFAULT_ADMIN_CODE;
        const pinHash = env.adminInitialPin
          ? await hashPassword(env.adminInitialPin)
          : DEFAULT_ADMIN_PIN_HASH;

        const existingSuper = await bankStore.getSingleSuperAdmin();
        if (existingSuper) {
          // Backfill 6-digit PIN hash if upgrading an older database record without pinHash
          if (!existingSuper.pinHash) {
            await bankStore.updateUser(existingSuper.id, { pinHash });
          }
          return;
        }

        const existingEmailUser = await bankStore.getUserByEmail(targetEmail);
        if (existingEmailUser) return;

        const passwordHash = env.adminInitialPassword
          ? await hashPassword(env.adminInitialPassword)
          : DEFAULT_ADMIN_PASSWORD_HASH;

        const created = await bankStore.createUser({
          clientCode: targetCode,
          firstName: 'Administrateur',
          lastName: 'Principal',
          email: targetEmail,
          phone: '+33 1 00 00 00 00',
          birthDate: '1990-01-01',
          country: 'France',
          address: 'Siège institutionnel fictif ADOCREDIT BANK, Paris',
          passwordHash,
          pinHash,
          preferredCurrency: 'EUR',
          emailVerified: true,
          status: 'active',
          roles: ['super_admin'],
        });

        await bankStore.recordAuditLog({
          actorUserId: created.id,
          actorEmail: created.email,
          action: 'admin.auto_init',
          operationType: 'admin',
          outcome: 'success',
          ipAddress: '127.0.0.1',
          userAgent: 'server-startup',
          detailsJson: { clientCode: created.clientCode },
        });
      } catch (err) {
        console.error('[ADMIN-INIT-ERROR]', err);
      } finally {
        initPromise = null;
      }
    })();
  }
  await initPromise;
}
