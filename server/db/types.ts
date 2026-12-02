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
  PublicLoanRequestStatus,
  RoleCode,
  TransactionOperationType,
  TransactionStatus,
  TransferStage,
  TransferVerificationStep,
  UserStatus,
} from '../../src/shared/banking.ts';

export interface KycDocumentRecord {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
  uploadedAt: string;
}

export interface UserKycData {
  idDocumentType?: KycIdDocumentType;
  idDocument?: KycDocumentRecord;
  proofOfAddress?: KycDocumentRecord | null;
}

export interface DbUser {
  id: string;
  clientCode: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  birthDate: string;
  country: string;
  address: string;
  passwordHash: string;
  pinHash: string;
  preferredCurrency: CurrencyCode;
  emailVerified: boolean;
  status: UserStatus;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  kycData?: UserKycData;
  roles: RoleCode[];
  createdAt: string;
  updatedAt: string;
}

export type OtpPurpose = 'email_verification' | 'password_reset' | 'transfer_verification';

export interface DbOtpCode {
  id: string;
  userId: string | null;
  email: string;
  purpose: OtpPurpose;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface DbSession {
  id: string;
  userId: string;
  tokenHash: string;
  csrfToken: string;
  ipAddress: string;
  userAgent: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface AccountSecurityCodes {
  catCode: string;
  cotCode: string;
  taxCode: string;
  cftCode: string;
  updatedAt?: string;
}

export interface DbAccount {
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
}

export interface DbCard {
  id: string;
  userId: string;
  accountId: string;
  cardUid: string;
  maskedPanSim: string;
  cardType: CardType;
  tierLabel: string;
  holderName: string;
  expirySim: string;
  cvvSim: string;
  balanceCents: number;
  dailyLimitCents: number;
  monthlyLimitCents: number;
  status: CardStatus;
  replacedFromCardId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbBeneficiary {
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

export interface DbTransaction {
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
  verificationData?: TransferVerificationData | null;
  reviewedBy: string | null;
  reviewNote: string;
  reversedByTxId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransferVerificationData {
  step: TransferVerificationStep;
  progressPercent: number;
  catCode: string;
  cotCode: string;
  taxCode: string;
  cftCode: string;
  failedAttempts?: number;
  completedAt?: string | null;
}

export interface DbFinancingRequest {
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
}

export interface DbPublicLoanRequest {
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

export interface DbNotification {
  id: string;
  userId: string;
  category: string;
  title: string;
  message: string;
  isRead: boolean;
  emailSent: boolean;
  createdAt: string;
}

export interface DbDocument {
  id: string;
  userId: string;
  docType: 'statement' | 'tx_receipt' | 'financing_dossier' | 'monthly_summary';
  title: string;
  reference: string;
  metadataJson: Record<string, unknown>;
  createdAt: string;
}

export interface DbSupportTicket {
  id: string;
  reference: string;
  userId: string;
  subject: string;
  category: string;
  message: string;
  zohoForwarded: boolean;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface DbAdminAction {
  id: string;
  adminUserId: string;
  targetUserId: string | null;
  actionType: string;
  reason: string;
  payloadJson: Record<string, unknown>;
  createdAt: string;
}

export interface DbAuditLog {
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

export interface SystemSettingsMap {
  pendingTxThresholdEur: number;
  allowNewRegistrations: boolean;
  simulationNotice: string;
}

export interface DbCardTransaction {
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
  idempotencyKey: string | null;
  adminUserId: string | null;
  linkedTransactionId: string | null;
  createdAt: string;
}

export interface DbDepositMethod {
  id: string;
  name: string;
  shortDescription: string;
  instructions: string;
  displayInfo: string;
  currency: CurrencyCode;
  status: DepositMethodStatus;
  isUsdtDemo: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbDepositRequest {
  id: string;
  reference: string;
  userId: string;
  accountId: string;
  methodId: string;
  methodName: string;
  amountCents: number;
  currency: CurrencyCode;
  comment: string;
  proofFileName: string | null;
  proofMimeType: string | null;
  proofSizeBytes: number;
  proofBase64Data: string | null;
  status: DepositRequestStatus;
  adminComment: string;
  reviewedBy: string | null;
  reviewedByLabel: string;
  reviewedAt: string | null;
  transactionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbDeliveryStep {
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

export interface DbDeliveryRequest {
  id: string;
  reference: string;
  cardId: string;
  userId: string;
  recipientName: string;
  shippingAddress: string;
  currentStep: number;
  status: 'pending' | 'in_progress' | 'shipped' | 'delivered';
  trackingNote: string;
  createdAt: string;
  updatedAt: string;
}

