import type {
  AccountStatus,
  AccountType,
  CardDeliveryStepKey,
  CardStatus,
  CardTransactionType,
  CardType,
  CurrencyCode,
  DepositMethodStatus,
  DepositRequestStatus,
  FinancingStatus,
  KycIdDocumentType,
  PermissionCode,
  PublicLoanRequestStatus,
  RoleCode,
  TransactionOperationType,
  TransactionStatus,
  TransferStage,
  TransferVerificationStep,
  UserStatus,
} from '../shared/banking.ts';

export interface KycSummary {
  idDocumentType: KycIdDocumentType | null;
  hasIdDocument: boolean;
  idDocumentName?: string;
  idDocumentMime?: string;
  idDocumentSizeBytes?: number;
  hasProofOfAddress: boolean;
  proofOfAddressName?: string;
  proofOfAddressMime?: string;
  proofOfAddressSizeBytes?: number;
}

export interface UserProfile {
  id: string;
  clientCode: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  birthDate: string;
  country: string;
  address: string;
  preferredCurrency: CurrencyCode;
  emailVerified: boolean;
  hasPin?: boolean;
  status: UserStatus;
  kycSummary?: KycSummary;
  roles: RoleCode[];
  permissions: PermissionCode[];
  isAdminStaff: boolean;
  createdAt: string;
  updatedAt: string;
  accountsCount?: number;
  cardsCount?: number;
}

export interface AccountSecurityCodes {
  catCode: string;
  cotCode: string;
  taxCode: string;
  cftCode: string;
  updatedAt?: string;
}

export interface BankAccount {
  id: string;
  userId: string;
  accountNumber: string;
  ibanSim: string;
  accountType: AccountType;
  currency: CurrencyCode;
  label: string;
  status: AccountStatus;
  availableBalanceCents: number;
  ledgerBalanceCents: number;
  securityCodes?: AccountSecurityCodes;
  createdAt: string;
  updatedAt: string;
  ownerLabel?: string;
}

export interface CardDeliveryStep {
  id: string;
  deliveryRequestId: string;
  stepNumber: number;
  stepKey: CardDeliveryStepKey;
  title: string;
  description: string;
  status: 'pending' | 'in_progress' | 'completed';
  completedAt: string | null;
  updatedAt: string;
}

export interface CardDeliveryRequest {
  id: string;
  reference: string;
  cardId: string;
  userId: string;
  recipientName: string;
  shippingAddress: string;
  currentStep: number;
  status: 'pending' | 'in_progress' | 'shipped' | 'delivered';
  trackingNote: string;
  steps: CardDeliveryStep[];
  createdAt: string;
  updatedAt: string;
}

export interface BankCard {
  id: string;
  userId: string;
  accountId: string;
  cardUid: string;
  maskedPanSim: string;
  cardType: CardType;
  tierLabel: string;
  holderName: string;
  expirySim: string;
  cvvSim?: string;
  balanceCents: number;
  dailyLimitCents: number;
  monthlyLimitCents: number;
  status: CardStatus;
  replacedFromCardId: string | null;
  createdAt: string;
  updatedAt: string;
  ownerLabel?: string;
  ownerName?: string;
  ownerEmail?: string;
  accountNumber?: string;
  ibanSim?: string;
  accountCurrency?: CurrencyCode;
  deliveryRequest?: CardDeliveryRequest | null;
}

export interface Beneficiary {
  id: string;
  userId: string;
  name: string;
  bankName: string;
  country: string;
  accountRefSim: string;
  currency: CurrencyCode;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankTransaction {
  id: string;
  reference: string;
  userId: string;
  fromAccountId: string | null;
  toAccountId: string | null;
  beneficiaryId: string | null;
  cardId: string | null;
  operationType: TransactionOperationType;
  amountCents: number;
  currency: CurrencyCode;
  exchangeRate: number;
  convertedAmountCents: number;
  targetCurrency: CurrencyCode;
  description: string;
  status: TransactionStatus;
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
  verificationState?: {
    step: TransferVerificationStep;
    progressPercent: number;
  } | null;
  reviewedBy: string | null;
  reviewNote: string;
  reversedByTxId: string | null;
  createdAt: string;
  updatedAt: string;
  ownerLabel?: string;
}

export interface FinancingRequest {
  id: string;
  reference: string;
  userId: string;
  accountId: string | null;
  amountCents: number;
  currency: CurrencyCode;
  durationMonths: number;
  purpose: string;
  employmentInfo: string;
  monthlyIncomeCents: number;
  status: FinancingStatus;
  adminComment: string;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
  ownerLabel?: string;
}

export interface PublicLoanRequest {
  id: string;
  reference: string;
  fullName: string;
  email: string;
  phone: string;
  offerId: string;
  offerTitle: string;
  amountCents: number;
  currency: CurrencyCode;
  durationMonths: number;
  annualRatePercent: number;
  estimatedMonthlyCents: number;
  monthlyIncomeCents: number;
  message: string;
  status: PublicLoanRequestStatus;
  adminComment: string;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BankNotification {
  id: string;
  userId: string;
  category: string;
  title: string;
  message: string;
  isRead: boolean;
  emailSent: boolean;
  createdAt: string;
}

export interface BankDocument {
  id: string;
  userId: string;
  docType: string;
  title: string;
  reference: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  reference: string;
  userId: string;
  subject: string;
  category: string;
  message: string;
  zohoForwarded: boolean;
  status: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  action: string;
  operationType: string;
  outcome: 'success' | 'denied' | 'error';
  ipAddress: string;
  userAgent: string;
  detailsJson: Record<string, unknown>;
  createdAt: string;
}

export interface AdminActionEntry {
  id: string;
  adminUserId: string;
  targetUserId: string | null;
  actionType: string;
  reason: string;
  payloadJson: Record<string, unknown>;
  createdAt: string;
  adminLabel?: string;
  targetLabel?: string;
}

export interface AccountIdentifierHistoryEntry {
  id: string;
  accountId: string;
  accountNumber: string;
  userId: string;
  clientCode: string;
  clientName: string;
  previousIdentifier: string;
  newIdentifier: string;
  adminUserId: string;
  reason: string;
  createdAt: string;
}

export interface CardTransaction {
  id: string;
  reference: string;
  cardId: string;
  userId: string;
  accountId: string | null;
  operationType: CardTransactionType;
  direction: 'credit' | 'debit';
  amountCents: number;
  currency: CurrencyCode;
  balanceAfterCents: number;
  description: string;
  reason: string;
  status: 'completed' | 'rejected';
  adminUserId: string | null;
  linkedTransactionId: string | null;
  createdAt: string;
  cardMaskedPan?: string;
}

export interface DepositMethod {
  id: string;
  name: string;
  shortDescription: string;
  instructions: string;
  displayInfo: string;
  currency: CurrencyCode;
  status: DepositMethodStatus;
  isUsdtDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DepositRequest {
  id: string;
  reference: string;
  userId: string;
  accountId: string;
  methodId: string;
  methodName: string;
  amountCents: number;
  currency: CurrencyCode;
  comment: string;
  hasProof: boolean;
  proofFileName: string | null;
  proofMimeType: string | null;
  proofSizeBytes: number;
  status: DepositRequestStatus;
  adminComment: string;
  reviewedBy: string | null;
  reviewedByLabel: string;
  reviewedAt: string | null;
  transactionId: string | null;
  createdAt: string;
  updatedAt: string;
  ownerName?: string;
  ownerEmail?: string;
  accountNumber?: string;
  ibanSim?: string;
}

