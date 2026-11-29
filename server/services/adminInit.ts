import { env } from '../config/env.ts';
import { bankStore } from '../db/store.ts';
import { hashPassword } from '../utils/crypto.ts';

let initPromise: Promise<void> | null = null;

export const SUPER_ADMIN_EMAIL = 'support@adocreditbank.online';

/**
 * Ensures the single Super Administrator account is provisioned when configured
 * securely via server environment variables (ADMIN_INITIAL_EMAIL, ADMIN_INITIAL_PASSWORD,
 * ADMIN_INITIAL_PIN). No plaintext password or PIN is ever stored in source code.
 * If environment credentials are absent on first startup, /admin displays the locked
 * one-time bootstrap screen for the platform owner.
 */
export async function ensureEnvSuperAdmin(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const targetEmail = env.adminInitialEmail || SUPER_ADMIN_EMAIL;
        const targetCode = env.adminInitialUsername || 'ADM-PRINCIPAL';

        const existingSuper = await bankStore.getSingleSuperAdmin();
        if (existingSuper) {
          // Migrate historical addresses to the official adocreditbank.online domain
          if (
            existingSuper.email === 'support@adocreditban.com' ||
            existingSuper.email === 'support@adocreditbank.com'
          ) {
            await bankStore.updateUser(existingSuper.id, { email: targetEmail });
          }
          if (!existingSuper.pinHash && /^\d{6}$/.test(env.adminInitialPin)) {
            const pinHash = await hashPassword(env.adminInitialPin);
            await bankStore.updateUser(existingSuper.id, { pinHash });
          }
          return;
        }

        if (!env.adminInitialPassword || !/^\d{6}$/.test(env.adminInitialPin)) {
          return;
        }

        const existingEmailUser = await bankStore.getUserByEmail(targetEmail);
        if (existingEmailUser) return;

        const [passwordHash, pinHash] = await Promise.all([
          hashPassword(env.adminInitialPassword),
          hashPassword(env.adminInitialPin),
        ]);

        const created = await bankStore.createUser({
          clientCode: targetCode,
          firstName: 'Administrateur',
          lastName: 'Principal',
          email: targetEmail,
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
