// ==============================================================================
// ADOCREDIT BANK — Constantes, Devises, Pays et Types partagés
// ==============================================================================

export type CurrencyCode = 'EUR' | 'USD' | 'GBP' | 'CHF' | 'MUR';

export interface CurrencyInfo {
  code: CurrencyCode;
  name: string;
  symbol: string;
  rateToEur: number; // Taux de change indicatif
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', rateToEur: 1.0 },
  USD: { code: 'USD', name: 'Dollar américain', symbol: '$', rateToEur: 0.92 },
  GBP: { code: 'GBP', name: 'Livre sterling', symbol: '£', rateToEur: 1.18 },
  CHF: { code: 'CHF', name: 'Franc suisse', symbol: 'CHF', rateToEur: 1.06 },
  MUR: { code: 'MUR', name: 'Roupie mauricienne', symbol: 'Rs', rateToEur: 0.02 },
};

export const CURRENCY_LIST: CurrencyInfo[] = [
  CURRENCIES.EUR, // Devise principale européenne
  CURRENCIES.USD,
  CURRENCIES.GBP,
  CURRENCIES.CHF,
  CURRENCIES.MUR,
];

// Liste des pays : France et Europe en tête, puis international, et Île Maurice en fin de liste
export const COUNTRIES: string[] = [
  'France',
  'Allemagne',
  'Belgique',
  'Espagne',
  'Italie',
  'Luxembourg',
  'Pays-Bas',
  'Portugal',
  'Royaume-Uni',
  'Suisse',
  'Afrique du Sud',
  'Australie',
  'Brésil',
  'Canada',
  'Chine',
  'Côte d’Ivoire',
  'Émirats arabes unis',
  'États-Unis',
  'Inde',
  'Japon',
  'Madagascar',
  'Maroc',
  'Sénégal',
  'Seychelles',
  'Singapour',
  'Tunisie',
  'Île Maurice',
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
  | 'regularization'
  | 'card_topup'
  | 'card_admin_credit'
  | 'card_admin_debit';

export type TransactionStatus = 'pending' | 'processing' | 'completed' | 'rejected' | 'cancelled';

export type CardTransactionType =
  | 'admin_credit'
  | 'admin_debit'
  | 'account_topup'
  | 'deposit_topup'
  | 'merchant_payment';

export const CARD_TX_TYPE_LABELS: Record<CardTransactionType, string> = {
  admin_credit: 'Crédit administratif',
  admin_debit: 'Débit administratif',
  account_topup: 'Rechargement depuis compte',
  deposit_topup: 'Rechargement par dépôt',
  merchant_payment: 'Paiement par carte',
};

export type DepositMethodStatus = 'active' | 'inactive';
export type DepositRequestStatus =
  | 'pending_validation'
  | 'approved'
  | 'rejected'
  | 'info_requested';

export const DEPOSIT_REQUEST_STATUS_LABELS: Record<DepositRequestStatus, string> = {
  pending_validation: 'En attente de validation',
  approved: 'Validé',
  rejected: 'Rejeté',
  info_requested: 'Informations demandées',
};

export type CardDeliveryStepKey =
  | 'request_recorded'
  | 'personalization'
  | 'manufacturing'
  | 'quality_check'
  | 'shipped'
  | 'delivered';

export const CARD_DELIVERY_STEPS: Array<{
  stepNumber: number;
  key: CardDeliveryStepKey;
  label: string;
  description: string;
}> = [
  {
    stepNumber: 1,
    key: 'request_recorded',
    label: 'Demande enregistrée',
    description: 'Dossier de demande de carte enregistré et vérifié.',
  },
  {
    stepNumber: 2,
    key: 'personalization',
    label: 'Personnalisation & sécurité',
    description: 'Initialisation du profil de sécurité et paramètres de carte.',
  },
  {
    stepNumber: 3,
    key: 'manufacturing',
    label: 'Fabrication de la carte',
    description: 'Édition du support physique ou virtuel sécurisé.',
  },
  {
    stepNumber: 4,
    key: 'quality_check',
    label: 'Contrôle qualité',
    description: 'Vérification technique et conformité avant expédition.',
  },
  {
    stepNumber: 5,
    key: 'shipped',
    label: 'Expédition sécurisée',
    description: 'Pli sécurisé confié au service d’acheminement.',
  },
  {
    stepNumber: 6,
    key: 'delivered',
    label: 'Carte livrée',
    description: 'Carte réceptionnée et prête à être utilisée.',
  },
];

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
    codeLabel: 'Code CAT',
    shortName: 'CAT',
    percent: 70,
    nextPercent: 80,
    promptTitle: 'Code CAT requis',
    promptMessage:
      "Veuillez saisir le code CAT. Si vous ne l'avez pas encore, veuillez vous rapprocher du service client pour l'obtenir.",
  },
  cot: {
    codeLabel: 'Code COT',
    shortName: 'COT',
    percent: 80,
    nextPercent: 90,
    promptTitle: 'Code COT requis',
    promptMessage:
      "Veuillez saisir le code COT. Si vous ne l'avez pas encore, veuillez vous rapprocher du service client pour l'obtenir.",
  },
  tax: {
    codeLabel: 'Code CCF',
    shortName: 'CCF',
    percent: 90,
    nextPercent: 98,
    promptTitle: 'Code CCF requis',
    promptMessage:
      "Veuillez saisir le code CCF. Si vous ne l'avez pas encore, veuillez vous rapprocher du service client pour l'obtenir.",
  },
  cft: {
    codeLabel: 'Code CFT',
    shortName: 'CFT',
    percent: 98,
    nextPercent: 100,
    promptTitle: 'Code CFT requis',
    promptMessage:
      "Veuillez saisir le code CFT. Si vous ne l'avez pas encore, veuillez vous rapprocher du service client pour l'obtenir.",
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
  deposit: 'Dépôt validé',
  withdrawal: 'Retrait',
  internal_transfer: 'Virement interne',
  beneficiary_transfer: 'Virement bénéficiaire',
  international_transfer: 'Transfert international',
  merchant_payment: 'Paiement par carte',
  financing_disbursement: 'Versement de financement',
  admin_adjustment: 'Régularisation administrative',
  regularization: 'Écriture de régularisation',
  card_topup: 'Rechargement carte',
  card_admin_credit: 'Crédit carte (Admin)',
  card_admin_debit: 'Débit carte (Admin)',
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

export const INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE =
  "Votre compte est actuellement inactif. Veuillez contacter notre service clientèle pour demander son activation avant d'effectuer cette opération.";

export const INACTIVE_ACCOUNT_OPERATION_ERROR = INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE;

export const CUSTOM_ACCOUNT_ID_REGEX = /^FR76\d{17}$/;

export type PublicLoanRequestStatus = 'new' | 'contacted' | 'approved' | 'rejected';

export const PUBLIC_LOAN_STATUS_LABELS: Record<PublicLoanRequestStatus, string> = {
  new: 'Nouvelle demande',
  contacted: 'Client contacté',
  approved: 'Pré-validée',
  rejected: 'Non retenue',
};

export const FIXED_LOAN_ANNUAL_RATE_PERCENT = 2;

export const FINANCING_OFFER_RATES: Record<
  string,
  { annualRatePercent: number; minAmountEur: number; maxAmountEur: number; minMonths: number; maxMonths: number; defaultAmountEur: number; defaultMonths: number }
> = {
  personal: { annualRatePercent: FIXED_LOAN_ANNUAL_RATE_PERCENT, minAmountEur: 1000, maxAmountEur: 75000, minMonths: 12, maxMonths: 84, defaultAmountEur: 15000, defaultMonths: 48 },
  auto: { annualRatePercent: FIXED_LOAN_ANNUAL_RATE_PERCENT, minAmountEur: 3000, maxAmountEur: 100000, minMonths: 12, maxMonths: 72, defaultAmountEur: 22000, defaultMonths: 48 },
  mortgage: { annualRatePercent: FIXED_LOAN_ANNUAL_RATE_PERCENT, minAmountEur: 30000, maxAmountEur: 1500000, minMonths: 60, maxMonths: 300, defaultAmountEur: 250000, defaultMonths: 240 },
  student: { annualRatePercent: FIXED_LOAN_ANNUAL_RATE_PERCENT, minAmountEur: 1500, maxAmountEur: 60000, minMonths: 12, maxMonths: 96, defaultAmountEur: 12000, defaultMonths: 48 },
  business: { annualRatePercent: FIXED_LOAN_ANNUAL_RATE_PERCENT, minAmountEur: 5000, maxAmountEur: 500000, minMonths: 12, maxMonths: 120, defaultAmountEur: 50000, defaultMonths: 60 },
};

export function computeMonthlyLoanPaymentCents(
  amountCents: number,
  annualRatePercent: number,
  durationMonths: number
): number {
  const safeAmount = Math.max(0, amountCents);
  const safeMonths = Math.max(1, Math.round(durationMonths));
  const monthlyRate = Math.max(0, annualRatePercent) / 100 / 12;
  if (monthlyRate === 0) {
    return Math.round(safeAmount / safeMonths);
  }
  const factor = Math.pow(1 + monthlyRate, safeMonths);
  return Math.round((safeAmount * monthlyRate * factor) / (factor - 1));
}

export function normalizeCustomAccountIdentifier(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

export function formatCustomAccountIdentifier(raw: string): string {
  const normalized = normalizeCustomAccountIdentifier(raw);
  if (!normalized) return '';
  return normalized.replace(/(.{4})/g, '$1 ').trim();
}

export function isValidCustomAccountIdentifier(raw: string): boolean {
  return CUSTOM_ACCOUNT_ID_REGEX.test(normalizeCustomAccountIdentifier(raw));
}

export interface FinancingOfferInfo {
  id: string;
  title: string;
  subtitle: string;
  amountRange: string;
  durationRange: string;
  indicativeRate: string;
  summary: string;
  conditions: string[];
  disclaimer: string;
}

export const FINANCING_OFFERS: FinancingOfferInfo[] = [
  {
    id: 'personal',
    title: 'Prêt personnel',
    subtitle: 'Projets personnels et trésorerie',
    amountRange: '1 000 € à 75 000 €',
    durationRange: '12 à 84 mois',
    indicativeRate: 'Taux d’intérêt de 2,00 %',
    summary:
      'Financement flexible adapté à vos besoins courants, équipements, voyages ou regroupement de dépenses sans justificatif complexe.',
    conditions: [
      'Montant indicatif entre 1 000 € et 75 000 € (ou équivalent USD, GBP, CHF, MUR)',
      'Durée de remboursement modulable de 12 à 84 mois',
      'Étude personnalisée et versement sur votre compte ADOCREDIT BANK après approbation',
    ],
    disclaimer: 'Simulation indicative sans engagement contractuel ni offre préalable réglementée.',
  },
  {
    id: 'auto',
    title: 'Prêt automobile',
    subtitle: 'Véhicules neufs, hybrides ou d’occasion',
    amountRange: '3 000 € à 100 000 €',
    durationRange: '12 à 72 mois',
    indicativeRate: 'Taux d’intérêt de 2,00 %',
    summary:
      'Solution dédiée à l’acquisition d’un véhicule particulier ou utilitaire, électrique, hybride ou thermique, avec mensualités fixes.',
    conditions: [
      'Montant indicatif de 3 000 € à 100 000 € selon la valeur du véhicule',
      'Durée souple de 12 à 72 mois avec simulation d’échéance immédiate',
      'Possibilité de financement intégral sans apport obligatoire',
    ],
    disclaimer: 'Simulation indicative sans engagement contractuel ni offre préalable réglementée.',
  },
  {
    id: 'mortgage',
    title: 'Prêt immobilier',
    subtitle: 'Acquisition, résidence ou investissement',
    amountRange: '30 000 € à 1 500 000 €',
    durationRange: '60 à 300 mois',
    indicativeRate: 'Taux d’intérêt de 2,00 %',
    summary:
      'Accompagnement financier structuré pour vos projets d’achat immobilier, travaux de rénovation ou investissement locatif.',
    conditions: [
      'Enveloppe indicative de 30 000 € à 1 500 000 € multidevises',
      'Planification longue durée jusqu’à 25 ans (300 mois)',
      'Suivi administratif dédié et édition du dossier PDF complet',
    ],
    disclaimer: 'Simulation indicative sans engagement contractuel ni offre préalable réglementée.',
  },
  {
    id: 'student',
    title: 'Prêt étudiant',
    subtitle: 'Études supérieures et mobilité internationale',
    amountRange: '1 500 € à 60 000 €',
    durationRange: '12 à 96 mois',
    indicativeRate: 'Taux d’intérêt de 2,00 %',
    summary:
      'Financement préférentiel conçu pour couvrir les frais de scolarité, le logement étudiant et les séjours académiques à l’étranger.',
    conditions: [
      'Taux d’intérêt fixe de 2,00 % pour les cursus supérieurs',
      'Enveloppe modulable entre 1 500 € et 60 000 €',
      'Souplesse de durée entre 12 et 96 mois',
    ],
    disclaimer: 'Simulation indicative sans engagement contractuel ni offre préalable réglementée.',
  },
  {
    id: 'business',
    title: 'Financement professionnel',
    subtitle: 'Entreprises, indépendants et croissance',
    amountRange: '5 000 € à 500 000 €',
    durationRange: '12 à 120 mois',
    indicativeRate: 'Taux d’intérêt de 2,00 %',
    summary:
      'Ligne d’investissement et de trésorerie destinée aux entrepreneurs, PME et professions libérales pour soutenir le développement d’activité.',
    conditions: [
      'Capacité indicative de 5 000 € à 500 000 € en EUR, USD, GBP, CHF ou MUR',
      'Durée d’amortissement de 12 à 120 mois adaptée aux cycles d’exploitation',
      'Décaissement direct sur le compte désigné après validation administrative',
    ],
    disclaimer: 'Simulation indicative sans engagement contractuel ni offre préalable réglementée.',
  },
];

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

export function formatMoney(cents: number, currency: string = 'EUR'): string {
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
