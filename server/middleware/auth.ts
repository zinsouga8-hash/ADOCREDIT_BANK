import { NextFunction, Request, Response } from 'express';
import {
  PermissionCode,
  ROLE_DEFAULT_PERMISSIONS,
  RoleCode,
} from '../../src/shared/banking.ts';
import { bankStore } from '../db/store.ts';
import type { DbSession, DbUser } from '../db/types.ts';
import { hashToken } from '../utils/crypto.ts';
import { SESSION_COOKIE_NAME, parseCookies } from '../utils/sessionCookie.ts';

export interface AuthRequest extends Request {
  user?: DbUser;
  session?: DbSession;
  permissions?: Set<PermissionCode>;
}

export function sanitizeUser(user: DbUser) {
  const { passwordHash: _ph, pinHash: _pinh, kycData, ...safe } = user;
  const perms = computePermissions(user.roles);
  const kycSummary = kycData
    ? {
        idDocumentType: kycData.idDocumentType || null,
        hasIdDocument: Boolean(kycData.idDocument?.base64Data),
        idDocumentName: kycData.idDocument?.fileName,
        idDocumentMime: kycData.idDocument?.mimeType,
        idDocumentSizeBytes: kycData.idDocument?.sizeBytes,
        hasProofOfAddress: Boolean(kycData.proofOfAddress?.base64Data),
        proofOfAddressName: kycData.proofOfAddress?.fileName,
        proofOfAddressMime: kycData.proofOfAddress?.mimeType,
        proofOfAddressSizeBytes: kycData.proofOfAddress?.sizeBytes,
      }
    : {
        idDocumentType: null,
        hasIdDocument: false,
        hasProofOfAddress: false,
      };
  return {
    ...safe,
    kycSummary,
    hasPin: Boolean(_pinh),
    permissions: Array.from(perms),
    isAdminStaff: user.roles.some((r) => r !== 'client'),
  };
}

export function computePermissions(roles: RoleCode[]): Set<PermissionCode> {
  const perms = new Set<PermissionCode>();
  for (const role of roles) {
    const defaults = ROLE_DEFAULT_PERMISSIONS[role] || [];
    for (const p of defaults) {
      perms.add(p);
    }
  }
  return perms;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const cookies = parseCookies(req);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    const headerToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
    const rawToken = headerToken || cookieToken || '';
    if (!rawToken) {
      return res.status(401).json({ error: 'Authentification requise.' });
    }
    const tokenHash = hashToken(rawToken);
    const session = await bankStore.getSessionByTokenHash(tokenHash);
    if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
      return res.status(401).json({ error: 'Session expirée ou révoquée.' });
    }

    // Verify CSRF token on state-changing requests
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      if (csrfHeader !== session.csrfToken) {
        return res.status(403).json({ error: 'Jeton CSRF invalide.' });
      }
    }

    const user = await bankStore.getUserById(session.userId);
    if (!user) {
      return res.status(401).json({ error: 'Compte utilisateur introuvable.' });
    }
    if (user.status === 'suspended' || user.status === 'disabled' || user.status === 'rejected') {
      return res.status(403).json({
        error: 'Votre accès est actuellement suspendu, désactivé ou refusé par l’administration.',
      });
    }
    if (!user.emailVerified) {
      return res.status(403).json({ error: 'Adresse e-mail non vérifiée.' });
    }

    req.user = user;
    req.session = session;
    req.permissions = computePermissions(user.roles);
    next();
  } catch (err) {
    console.error('[AUTH-MIDDLEWARE-ERROR]', err);
    return res.status(500).json({ error: 'Erreur de vérification de session.' });
  }
}

export function requireAdminAccess(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.user || !req.permissions) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const hasStaffRole = req.user.roles.some((r) => r !== 'client');
  if (!hasStaffRole || !req.permissions.has('admin:dashboard')) {
    return res.status(403).json({ error: 'Accès réservé au personnel administratif autorisé.' });
  }
  next();
}

export function requirePermission(permission: PermissionCode) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.permissions || !req.permissions.has(permission)) {
      return res.status(403).json({
        error: `Permission administrative requise (${permission}).`,
      });
    }
    next();
  };
}
