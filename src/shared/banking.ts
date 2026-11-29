// ==============================================================================
// ADOCREDIT BANK — Constantes, Devises, Pays et Types partagés
// ==============================================================================

export type CurrencyCode = 'MUR' | 'EUR' | 'USD' | 'GBP' | 'CHF';

export interface CurrencyInfo {
  code: CurrencyCode;
  name: string;
  symbol: string;
  rateToEur: number; // Taux de change indicatif
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  MUR: { code: 'MUR', name: 'Roupie mauricienne', symbol: 'Rs', rateToEur: 0.02 },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', rateToEur: 1.0 },
  USD: { code: 'USD', name: 'Dollar américain', symbol: '$', rateToEur: 0.92 },
  GBP: { code: 'GBP', name: 'Livre sterling', symbol: '£', rateToEur: 1.18 },
  CHF: { code: 'CHF', name: 'Franc suisse', symbol: 'CHF', rateToEur: 1.06 },
};

export const CURRENCY_LIST: CurrencyInfo[] = [
  CURRENCIES.MUR, // Devise prioritaire (Roupie mauricienne)
  CURRENCIES.EUR,
  CURRENCIES.USD,
  CURRENCIES.GBP,
  CURRENCIES.CHF,
];

// Liste des pays : Île Maurice OBLIGATOIREMENT en première position, puis ordre alphabétique
export const COUNTRIES: string[] = [
  'Île Maurice',
  'Afrique du Sud',
  'Allemagne',
  'Australie',
  'Belgique',
  'Brésil',
  'Canada',
  'Chine',
  'Côte d’Ivoire',
  'Émirats arabes unis',
  'Espagne',
  'États-Unis',
  'France',
  'Inde',
  'Italie',
  'Japon',
  'Luxembourg',
  'Madagascar',
  'Maroc',
  'Pays-Bas',
  'Portugal',
  'Royaume-Uni',
  'Sénégal',
  'Seychelles',
  'Singapour',
  'Suisse',
  'Tunisie',
];

export type RoleCode =
  | 'client'
  | 'super_admin'
  | 'admin'
  | 'account_manager'
  | 'card_manager'
  | 'tx_manager'
  | 'financing_manager'
  | 'auditor';

export type PermissionCode =
  | 'admin:dashboard'
  | 'clients:read'
  | 'clients:write'
  | 'accounts:read'
  | 'accounts:write'
  | 'cards:read'
  | 'cards:write'
  | 'transactions:read'
  | 'transactions:write'
  | 'financing:read'
  | 'financing:write'
  | 'audit:read'
  | 'admins:manage'
  | 'system:backup';

export const ROLE_LABELS: Record<RoleCode, string> = {
  client: 'Client',
  super_admin: 'Super Administrateur',
  admin: 'Administrateur',
  account_manager: 'Gestionnaire de Comptes',
  card_manager: 'Gestionnaire de Cartes',
  tx_manager: 'Gestionnaire des Transactions',
  financing_manager: 'Gestionnaire des Financements',
  auditor: 'Auditeur Lecture Seule',
};

export const ROLE_DEFAULT_PERMISSIONS: Record<RoleCode, PermissionCode[]> = {
  client: [],
  super_admin: [
    'admin:dashboard',
    'clients:read',
    'clients:write',
    'accounts:read',
    'accounts:write',
    'cards:read',
    'cards:write',
    'transactions:read',
    'transactions:write',
    'financing:read',
    'financing:write',
    'audit:read',
    'admins:manage',
    'system:backup',
  ],
  admin: [
    'admin:dashboard',
    'clients:read',
    'clients:write',
    'accounts:read',
    'accounts:write',
    'cards:read',
    'cards:write',
    'transactions:read',
    'transactions:write',
    'financing:read',
    'financing:write',
    'audit:read',
  ],
  account_manager: ['admin:dashboard', 'clients:read', 'clients:write', 'accounts:read', 'accounts:write'],
  card_manager: ['admin:dashboard', 'clients:read', 'cards:read', 'cards:write'],
  tx_manager: ['admin:dashboard', 'clients:read', 'transactions:read', 'transactions:write'],
  financing_manager: ['admin:dashboard', 'clients:read', 'financing:read', 'financing:write'],
  auditor: [
    'admin:dashboard',
    'clients:read',
    'accounts:read',
    'cards:read',
    'transactions:read',
    'financing:read',
    'audit:read',
  ],
};

export type UserStatus =
  | 'pending_verification'
  | 'pending_approval'
  | 'inactive'
  | 'active'
  | 'rejected'
  | 'suspended'
  | 'disabled';

export type KycIdDocumentType = 'national_id' | 'passport' | 'driver_license';

export const KYC_ID_DOCUMENT_LABELS: Record<KycIdDocumentType, string> = {
  national_id: "Carte nationale d'identité",
  passport: 'Passeport',
  driver_license: 'Permis de conduire',
};

export const KYC_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const KYC_MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 Mo par document

export type AccountType = 'checking' | 'savings' | 'secondary' | 'multicurrency';
export type AccountStatus =
  | 'pending_approval'
  | 'inactive'
  | 'active'
  | 'rejected'
  | 'suspended'
  | 'closed';

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Compte courant',
  savings: 'Compte épargne',
  secondary: 'Compte secondaire',
  multicurrency: 'Compte multidevises',
};

export type CardType = 'virtual' | 'debit' | 'prepaid' | 'premium';
export type CardStatus = 'pending' | 'active' | 'blocked' | 'deactivated' | 'replaced' | 'rejected';

export const CARD_TYPE_LABELS: Record<CardType, string> = {
  virtual: 'Carte virtuelle',
  debit: 'Carte de débit',
  prepaid: 'Carte prépayée',
  premium: 'Carte Premium',
};

export type TransactionOperationType =
  | 'deposit'
  | 'withdrawal'
  | 'internal_transfer'
  | 'beneficiary_transfer'
  | 'international_transfer'
  | 'merchant_payment'
  | 'financing_disbursement'
  | 'admin_adjustment'
  | 'regularization';

export type TransactionStatus = 'pending' | 'processing' | 'completed' | 'rejected' | 'cancelled';

export type TransferStage =
  | 'prepared'
  | 'authenticating'
  | 'verifying'
  | 'pending'
  | 'validated'
  | 'completed';

export const TRANSFER_STAGES_ORDER: TransferStage[] = [
  'prepared',
  'authenticating',
  'verifying',
  'pending',
  'validated',
  'completed',
];

export type TransferVerificationStep = 'cat' | 'cot' | 'tax' | 'cft' | 'completed';

export const TRANSFER_VERIFICATION_STEP_CONFIG: Record<
  Exclude<TransferVerificationStep, 'completed'>,
  {
    codeLabel: string;
    shortName: string;
    percent: number;
    nextPercent: number;
    promptTitle: string;
    promptMessage: string;
  }
> = {
  cat: {
    codeLabel: "Code d'Autorisation de Transfert (CAT)",
    shortName: 'CAT',
    percent: 70,
    nextPercent: 80,
    promptTitle: "Code d'Autorisation de Transfert (CAT) requis",
    promptMessage:
      "Votre transfert est bloqué à 70 % pour vérification sécurisée. Veuillez saisir votre Code d'Autorisation de Transfert (CAT). Si vous ne l'avez pas encore reçu, contactez directement notre service client pour l'obtenir.",
  },
  cot: {
    codeLabel: 'Code COT (Cost of Transfer)',
    shortName: 'COT',
    percent: 80,
    nextPercent: 90,
    promptTitle: 'Code COT requis pour poursuivre',
    promptMessage:
      "La vérification a progressé jusqu'à 80 %. Veuillez saisir votre code COT afin de débloquer l'étape suivante. Si vous ne disposez pas de ce code, contactez directement notre service client pour l'obtenir.",
  },
  tax: {
    codeLabel: "Code d'Impôt sur le Transfert",
    shortName: 'IMPÔT',
    percent: 90,
    nextPercent: 98,
    promptTitle: "Code relatif à l'impôt sur le transfert requis",
    promptMessage:
      "Votre transfert a atteint 90 %. Veuillez saisir le code relatif à l'impôt sur le transfert en cours. Si vous n'avez pas ce code, veuillez contacter notre service client directement pour l'obtenir.",
  },
  cft: {
    codeLabel: 'Code de Finalisation de Transfert (CFT)',
    shortName: 'CFT',
    percent: 98,
    nextPercent: 100,
    promptTitle: 'Code de Finalisation de Transfert (CFT) requis',
    promptMessage:
      'Votre transfert est à 98 % et prêt à être finalisé. Veuillez saisir le dernier code de finalisation de transfert (CFT) fourni par notre service client pour exécuter définitivement le transfert.',
  },
};

export const TRANSFER_STAGE_LABELS: Record<TransferStage, string> = {
  prepared: 'Opération préparée',
  authenticating: 'Authentification en cours',
  verifying: 'Vérification des informations',
  pending: 'Opération en attente',
  validated: 'Opération validée',
  completed: 'Opération terminée',
};

export const TX_TYPE_LABELS: Record<TransactionOperationType, string> = {
  deposit: 'Dépôt',
  withdrawal: 'Retrait',
  internal_transfer: 'Virement interne',
  beneficiary_transfer: 'Virement bénéficiaire',
  international_transfer: 'Transfert international',
  merchant_payment: 'Paiement par carte',
  financing_disbursement: 'Versement de financement',
  admin_adjustment: 'Régularisation administrative',
  regularization: 'Écriture de régularisation',
};

export const TX_STATUS_LABELS: Record<TransactionStatus, string> = {
  pending: 'En attente',
  processing: 'En cours',
  completed: 'Terminé',
  rejected: 'Refusé',
  cancelled: 'Annulé',
};

export type FinancingStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'completed';

export const FINANCING_STATUS_LABELS: Record<FinancingStatus, string> = {
  draft: 'Brouillon',
  submitted: 'Soumise',
  under_review: 'En cours d’examen',
  approved: 'Approuvée',
  rejected: 'Refusée',
  completed: 'Terminée',
};

export const SUPPORT_EMAIL = 'support@adocreditbank.online';
export const SUPPORT_WHATSAPP_RAW = '+33748270782';
export const SUPPORT_WHATSAPP_DISPLAY = '+33 7 48 27 07 82';
export const SUPPORT_WHATSAPP_URL = 'https://wa.me/33748270782';
export const SUPPORT_MAILTO_URL = `mailto:${SUPPORT_EMAIL}`;

export const REGISTRATION_RECEIVED_MESSAGE =
  "Votre demande d'inscription a bien été reçue. Elle sera examinée par notre service administratif. Vous serez informé dès que votre compte aura été approuvé.";

export const INACTIVE_ACCOUNT_OPERATION_ERROR =
  "Votre compte est actuellement inactif. Veuillez contacter le service client pour activer votre compte et réessayer.";

export function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

export function validateIban(raw: string): boolean {
  const clean = normalizeIban(raw);
  return /^[A-Z]{2}[0-9A-Z]{10,32}$/.test(clean);
}

export function normalizeBicSwift(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

export function validateBicSwift(raw: string): boolean {
  const clean = normalizeBicSwift(raw);
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(clean);
}

export function formatMoney(cents: number, currency: string = 'MUR'): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  const amount = safeCents / 100;
  const info = CURRENCIES[currency as CurrencyCode];
  const formatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  if (!info) return `${formatted} ${currency}`;
  if (info.code === 'MUR') return `Rs ${formatted}`;
  if (info.code === 'EUR') return `${formatted} €`;
  return `${info.symbol} ${formatted}`;
}

export function getSimulatedRate(from: CurrencyCode, to: CurrencyCode): number {
  if (from === to) return 1;
  const fromEur = CURRENCIES[from]?.rateToEur ?? 1;
  const toEur = CURRENCIES[to]?.rateToEur ?? 1;
  return Number((fromEur / toEur).toFixed(6));
}

export function convertCents(amountCents: number, from: CurrencyCode, to: CurrencyCode): {
  rate: number;
  convertedCents: number;
} {
  const rate = getSimulatedRate(from, to);
  const convertedCents = Math.max(1, Math.round(amountCents * rate));
  return { rate, convertedCents };
}

export const SIMULATION_LEGAL_NOTICE =
  'ADOCREDIT BANK — BANQUE NUMÉRIQUE — DOCUMENT ÉLECTRONIQUE';
