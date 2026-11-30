import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  KeyRound,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  AccountType,
  COUNTRIES,
  CURRENCY_LIST,
  CurrencyCode,
  INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE,
  TRANSFER_VERIFICATION_STEP_CONFIG,
  TX_TYPE_LABELS,
  convertCents,
  formatMoney,
  normalizeBicSwift,
  normalizeIban,
  validateBicSwift,
  validateIban,
} from '../../shared/banking.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiRequest, downloadAuthenticatedFile } from '../../services/apiClient.ts';
import type { BankAccount, BankTransaction, Beneficiary } from '../../types/api.ts';
import { StatusText } from '../StatusText.tsx';
import { SupportContactCard } from '../SupportContactCard.tsx';

export function AccountsView({
  accounts,
  transactions,
  defaultCurrency,
  onRefresh,
  onSelectOperation,
}: {
  accounts: BankAccount[];
  transactions: BankTransaction[];
  defaultCurrency: CurrencyCode;
  onRefresh: () => Promise<void>;
  onSelectOperation: (tab: 'transfers' | 'deposits') => void;
}) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>(accounts[0]?.id || '');
  const [showCreate, setShowCreate] = useState(false);
  const [accountType, setAccountType] = useState<AccountType>('savings');
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency || 'MUR');
  const [label, setLabel] = useState('Compte Épargne');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [copiedAccId, setCopiedAccId] = useState<string | null>(null);

  const handleCopyAccountId = async (accId: string, identifier: string) => {
    try {
      await navigator.clipboard.writeText(identifier);
      setCopiedAccId(accId);
      window.setTimeout(() => setCopiedAccId(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || accounts[0];
  const accountTxs = selectedAccount
    ? transactions.filter(
        (t) => t.fromAccountId === selectedAccount.id || t.toAccountId === selectedAccount.id
      )
    : [];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback('');
    try {
      const res = await apiRequest<{ account: BankAccount }>('/api/client/accounts', {
        method: 'POST',
        body: { accountType, currency, label },
      });
      await onRefresh();
      setSelectedAccountId(res.account.id);
      setShowCreate(false);
      setFeedback('Nouveau compte ouvert avec succès.');
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Mes comptes bancaires
          </h2>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Consultez vos soldes, identifiants de compte et relevés depuis votre espace client.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Ouvrir un compte</span>
        </button>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold">Type de compte</label>
            <select
              value={accountType}
              onChange={(e) => setAccountType(e.target.value as AccountType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            >
              {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Devise</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            >
              {CURRENCY_LIST.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} – {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Intitulé du compte</label>
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {loading ? 'Création...' : 'Confirmer l’ouverture'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {accounts.map((acc) => {
          const isSelected = selectedAccount?.id === acc.id;
          return (
            <button
              key={acc.id}
              type="button"
              onClick={() => setSelectedAccountId(acc.id)}
              className={`rounded-lg border p-5 text-left transition-colors ${
                isSelected
                  ? 'border-[#0B1F3A] bg-[#F4F6F9] dark:border-white dark:bg-[#142D4E]'
                  : 'border-slate-200 bg-white hover:bg-[#F4F6F9]/60 dark:border-slate-800 dark:bg-[#0B1F3A]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#64748B] dark:text-slate-300">
                  {ACCOUNT_TYPE_LABELS[acc.accountType]} · {acc.currency}
                </span>
                <StatusText status={acc.status} />
              </div>
              <div className="mt-2 font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                {acc.label}
              </div>
              <div className="mt-3 font-mono-tabular text-2xl font-bold text-[#0B1F3A] dark:text-white">
                {formatMoney(acc.availableBalanceCents, acc.currency)}
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
                <span>Solde comptable</span>
                <span className="font-mono-tabular">
                  {formatMoney(acc.ledgerBalanceCents, acc.currency)}
                </span>
              </div>
              <div className="mt-3 border-t border-slate-200 pt-2.5 font-mono-tabular text-[11px] text-[#64748B] dark:border-slate-700 dark:text-slate-400">
                <div className="truncate">{acc.accountNumber}</div>
                <div className="mt-0.5 truncate text-[#0B1F3A] dark:text-slate-200">{acc.ibanSim}</div>
              </div>
            </button>
          );
        })}
      </div>

      {selectedAccount && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="text-xs text-[#64748B] dark:text-slate-400">
                Détails du compte · Créé le {new Date(selectedAccount.createdAt).toLocaleDateString('fr-FR')}
              </div>
              <h3 className="font-display text-xl font-bold text-[#0B1F3A] dark:text-white">
                {selectedAccount.label}
              </h3>
              <div className="font-mono-tabular text-xs text-[#64748B] dark:text-slate-300">
                N° de compte : {selectedAccount.accountNumber}
              </div>
              <div className="rounded-lg border border-slate-200 bg-[#F4F6F9]/80 p-3 dark:border-slate-700 dark:bg-[#060F1D]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-[#64748B] uppercase dark:text-slate-400">
                      Identifiant de compte
                    </div>
                    <div
                      data-no-translate="true"
                      className="mt-0.5 break-all font-mono-tabular text-xs font-bold text-[#0B1F3A] sm:text-sm dark:text-white"
                    >
                      {selectedAccount.ibanSim}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyAccountId(selectedAccount.id, selectedAccount.ibanSim)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1F3A] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:bg-[#0B1F3A] dark:text-white"
                  >
                    {copiedAccId === selectedAccount.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedAccId === selectedAccount.id ? 'Copié !' : 'Copier'}</span>
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#64748B] dark:text-slate-400">
                  Identifiant fictif personnalisé ADOCREDIT BANK. Ne constitue pas un IBAN français officiel et ne permet pas de recevoir ou d’envoyer de véritables virements bancaires.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onSelectOperation('deposits')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1F3A] px-3 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:text-white dark:hover:bg-[#142D4E]"
              >
                <ArrowDownLeft className="h-3.5 w-3.5" />
                <span>Dépôt</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectOperation('transfers')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1F3A] px-3 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:text-white dark:hover:bg-[#142D4E]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Virement</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/api/client/documents/statement/${selectedAccount.id}/pdf`,
                    `Releve-${selectedAccount.accountNumber}.pdf`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Relevé PDF</span>
              </button>
            </div>
          </div>

          <h4 className="mt-5 mb-3 text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Dernières opérations du compte
          </h4>
          {accountTxs.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#64748B]">
              Aucune opération enregistrée sur ce compte pour le moment.
            </p>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                {accountTxs.slice(0, 15).map((tx) => {
                  const isCredit = tx.toAccountId === selectedAccount.id;
                  const displayCents = isCredit ? tx.convertedAmountCents : tx.amountCents;
                  return (
                    <div key={tx.id} className="space-y-1.5 py-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-tabular font-semibold text-[#64748B]">
                          {tx.reference} · {new Date(tx.createdAt).toLocaleDateString('fr-FR')}
                        </span>
                        <span className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                          {isCredit ? '+' : '-'} {formatMoney(displayCents, selectedAccount.currency)}
                        </span>
                      </div>
                      <div className="font-medium text-[#0B1F3A] dark:text-white">
                        {TX_TYPE_LABELS[tx.operationType]}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[#64748B]">{tx.description}</span>
                        <StatusText status={tx.status} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-[#64748B] dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Référence</th>
                      <th className="py-2.5 pr-4 font-medium">Date</th>
                      <th className="py-2.5 pr-4 font-medium">Opération</th>
                      <th className="py-2.5 pr-4 font-medium">Statut</th>
                      <th className="py-2.5 text-right font-medium">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {accountTxs.slice(0, 15).map((tx) => {
                      const isCredit = tx.toAccountId === selectedAccount.id;
                      const displayCents = isCredit ? tx.convertedAmountCents : tx.amountCents;
                      return (
                        <tr key={tx.id} className="hover:bg-[#F4F6F9]/60 dark:hover:bg-[#142D4E]/40">
                          <td className="py-3 pr-4 font-mono-tabular text-xs text-[#64748B]">
                            {tx.reference}
                          </td>
                          <td className="py-3 pr-4 font-mono-tabular text-xs text-[#64748B]">
                            {new Date(tx.createdAt).toLocaleDateString('fr-FR')}
                          </td>
                          <td className="py-3 pr-4">
                            <div className="font-medium text-[#0B1F3A] dark:text-white">
                              {TX_TYPE_LABELS[tx.operationType]}
                            </div>
                            <div className="text-xs text-[#64748B]">{tx.description}</div>
                          </td>
                          <td className="py-3 pr-4">
                            <StatusText status={tx.status} />
                          </td>
                          <td className="py-3 text-right font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                            {isCredit ? '+' : '-'} {formatMoney(displayCents, selectedAccount.currency)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

type TransferWizardStep = 'form' | 'summary' | 'auth' | 'tracking';

export function TransfersView({
  accounts,
  transactions = [],
  beneficiaries,
  initialBeneficiaryId,
  initialResumeTx,
  onClearResumeTx,
  isClientInactive = false,
  clientStatus,
  onRefresh,
  onNavigateSupport,
}: {
  accounts: BankAccount[];
  transactions?: BankTransaction[];
  beneficiaries: Beneficiary[];
  initialBeneficiaryId?: string;
  initialResumeTx?: BankTransaction | null;
  onClearResumeTx?: () => void;
  isClientInactive?: boolean;
  clientStatus?: string;
  onRefresh: () => Promise<void>;
  onNavigateSupport?: () => void;
}) {
  const { user } = useAuth();
  const usableAccounts = accounts.filter((a) => a.status !== 'closed' && a.status !== 'rejected');

  const [step, setStep] = useState<TransferWizardStep>('form');
  const [mode, setMode] = useState<'internal' | 'beneficiary' | 'international'>(
    initialBeneficiaryId ? 'beneficiary' : usableAccounts.length > 1 ? 'internal' : 'international'
  );
  const [fromAccountId, setFromAccountId] = useState(usableAccounts[0]?.id || '');
  const [toAccountId, setToAccountId] = useState(usableAccounts[1]?.id || '');
  const [beneficiaryId, setBeneficiaryId] = useState(
    initialBeneficiaryId || beneficiaries[0]?.id || ''
  );

  // Structured transfer fields
  const [beneficiaryFullName, setBeneficiaryFullName] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankCountry, setBankCountry] = useState(COUNTRIES[0]);
  const [iban, setIban] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bicSwift, setBicSwift] = useState('');
  const [bankAddress, setBankAddress] = useState('');
  const [amount, setAmount] = useState('1500');
  const [currency, setCurrency] = useState<CurrencyCode>(usableAccounts[0]?.currency || 'MUR');
  const [description, setDescription] = useState('Virement bancaire');
  const [optionalReference, setOptionalReference] = useState('');

  // Strong auth & idempotency
  const [pin, setPin] = useState('');
  const [showEmailOtp, setShowEmailOtp] = useState(false);
  const [emailOtp, setEmailOtp] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpNotice, setOtpNotice] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [inactiveBlocked, setInactiveBlocked] = useState(false);
  const [completedTx, setCompletedTx] = useState<BankTransaction | null>(null);
  const [animatedPercent, setAnimatedPercent] = useState(1);
  const [verificationCodeInput, setVerificationCodeInput] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [resendingCode, setResendingCode] = useState(false);
  const [resendMessage, setResendMessage] = useState('');
  const animatedPercentRef = useRef(1);
  animatedPercentRef.current = animatedPercent;

  const fromAcc = usableAccounts.find((a) => a.id === fromAccountId) || usableAccounts[0];
  const toAcc = usableAccounts.find((a) => a.id === toAccountId);

  // Apply beneficiary prefill when selecting a beneficiary
  const applyBeneficiaryPrefill = (benId: string) => {
    const found = beneficiaries.find((b) => b.id === benId);
    if (!found) return;
    setBeneficiaryFullName(found.name);
    setBankName(found.bankName);
    setBankCountry(found.country || COUNTRIES[0]);
    setIban(found.accountRefSim);
    setCurrency(found.currency || fromAcc?.currency || 'MUR');
  };

  useEffect(() => {
    if (!fromAccountId && usableAccounts[0]?.id) {
      setFromAccountId(usableAccounts[0].id);
    }
  }, [fromAccountId, usableAccounts]);

  useEffect(() => {
    if (initialBeneficiaryId) {
      setMode('beneficiary');
      setBeneficiaryId(initialBeneficiaryId);
      applyBeneficiaryPrefill(initialBeneficiaryId);
    }
  }, [initialBeneficiaryId]);

  useEffect(() => {
    if (mode === 'beneficiary' && beneficiaryId && !beneficiaryFullName) {
      applyBeneficiaryPrefill(beneficiaryId);
    }
  }, [mode, beneficiaryId]);

  useEffect(() => {
    if (initialResumeTx) {
      handleResumePendingTransfer(initialResumeTx);
      onClearResumeTx?.();
    }
  }, [initialResumeTx?.id]);

  const rawTransferCents = Math.round((Number(amount) || 0) * 100);
  const debitFromAccountPreview =
    fromAcc && rawTransferCents > 0
      ? currency === fromAcc.currency
        ? { rate: 1, convertedCents: rawTransferCents }
        : convertCents(rawTransferCents, currency, fromAcc.currency)
      : null;

  const internalCreditPreview =
    mode === 'internal' && fromAcc && toAcc && debitFromAccountPreview
      ? fromAcc.currency === toAcc.currency
        ? { rate: 1, convertedCents: debitFromAccountPreview.convertedCents }
        : convertCents(debitFromAccountPreview.convertedCents, fromAcc.currency, toAcc.currency)
      : null;

  const generateIdempotencyKey = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  };

  const handleModeChange = (nextMode: 'internal' | 'beneficiary' | 'international') => {
    setMode(nextMode);
    setError('');
    setInactiveBlocked(false);
    if (nextMode === 'beneficiary' && beneficiaryId) {
      applyBeneficiaryPrefill(beneficiaryId);
    } else if (nextMode === 'international') {
      setBeneficiaryFullName('');
      setBankName('');
      setIban('');
      setAccountNumber('');
      setBicSwift('');
      setBankAddress('');
    }
  };

  const handlePrepareSummary = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInactiveBlocked(false);

    if (!fromAcc) {
      setError('Aucun compte émetteur sélectionné.');
      return;
    }
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      setError('Veuillez saisir un montant de virement valide supérieur à zéro.');
      return;
    }
    if (description.trim().length < 2) {
      setError('Veuillez indiquer le motif du virement.');
      return;
    }

    if (mode === 'internal') {
      if (!toAccountId || toAccountId === fromAcc.id) {
        setError('Veuillez sélectionner un compte destinataire distinct du compte émetteur.');
        return;
      }
    } else {
      if (beneficiaryFullName.trim().length < 2) {
        setError('Le nom et prénom du bénéficiaire sont obligatoires.');
        return;
      }
      if (bankName.trim().length < 2) {
        setError('Le nom de la banque bénéficiaire est obligatoire.');
        return;
      }
      if (bankCountry.trim().length < 2) {
        setError('Le pays de la banque bénéficiaire est obligatoire.');
        return;
      }
      if (!validateIban(iban)) {
        setError('Le format de l’IBAN est invalide (ex. MU00ADOC... ou FR76...).');
        return;
      }
      if (!validateBicSwift(bicSwift)) {
        setError('Le code BIC / SWIFT est invalide (8 ou 11 caractères alphanumériques).');
        return;
      }
    }

    setIdempotencyKey(generateIdempotencyKey());
    setStep('summary');
  };

  const handleProceedToTransfer = () => {
    setError('');
    setInactiveBlocked(false);
    setPin('');
    setEmailOtp('');
    setOtpNotice('');
    setStep('auth');
  };

  const handleRequestEmailOtp = async () => {
    setOtpLoading(true);
    setError('');
    setOtpNotice('');
    try {
      const res = await apiRequest<{ message: string }>('/api/client/transactions/transfer/request-otp', {
        method: 'POST',
        body: { fromAccountId: fromAcc?.id },
      });
      setOtpNotice(res.message);
    } catch (err: any) {
      setError(err.message || "Impossible d'envoyer le code OTP par e-mail.");
    } finally {
      setOtpLoading(false);
    }
  };

  const handleConfirmTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInactiveBlocked(false);

    if (!/^\d{6}$/.test(pin)) {
      setError('Veuillez saisir votre code PIN personnel à 6 chiffres.');
      return;
    }

    setLoading(true);
    try {
      const cleanIban =
        mode === 'internal' ? toAcc?.ibanSim || '' : normalizeIban(iban);
      const cleanBic =
        mode === 'internal' ? 'ADCRFRPPXXX' : normalizeBicSwift(bicSwift);

      const res = await apiRequest<{ transaction: BankTransaction }>(
        '/api/client/transactions/transfer',
        {
          method: 'POST',
          body: {
            mode,
            fromAccountId: fromAcc?.id,
            toAccountId: mode === 'internal' ? toAccountId : undefined,
            beneficiaryId: mode === 'beneficiary' && beneficiaryId ? beneficiaryId : undefined,
            beneficiaryFullName:
              mode === 'internal'
                ? `${user?.firstName || ''} ${user?.lastName || ''}`.trim()
                : beneficiaryFullName.trim(),
            bankName: mode === 'internal' ? 'ADOCREDIT BANK' : bankName.trim(),
            bankCountry: mode === 'internal' ? user?.country || 'Île Maurice' : bankCountry.trim(),
            iban: cleanIban,
            accountNumber: mode === 'internal' ? toAcc?.accountNumber || '' : accountNumber.trim(),
            bicSwift: cleanBic,
            bankAddress: bankAddress.trim(),
            amount: Number(amount),
            currency,
            description: description.trim(),
            optionalReference: optionalReference.trim(),
            pin,
            ...(showEmailOtp && emailOtp.trim().length === 6 ? { emailOtp: emailOtp.trim() } : {}),
            idempotencyKey,
          },
        }
      );
      setCompletedTx(res.transaction);
      setVerificationCodeInput('');
      setResendMessage('');
      setAnimatedPercent(1);
      setStep('tracking');
      void onRefresh();
    } catch (err: any) {
      if (err?.data?.accountInactive || fromAcc?.status === 'inactive' || isClientInactive) {
        setInactiveBlocked(true);
        setError(INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE);
      } else {
        setError(err.message || 'Impossible de valider le virement.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Smooth progress animation toward backend verificationState.progressPercent
  useEffect(() => {
    if (step !== 'tracking' || !completedTx) return;
    const target =
      completedTx.status === 'completed'
        ? 100
        : completedTx.verificationState?.progressPercent ?? 100;

    if (animatedPercentRef.current >= target) {
      setAnimatedPercent(target);
      return;
    }

    const start = Math.max(1, animatedPercentRef.current);
    const distance = target - start;
    const stepSize = Math.max(1, Math.ceil(distance / 22));
    const timer = window.setInterval(() => {
      setAnimatedPercent((prev) => {
        if (prev >= target) {
          window.clearInterval(timer);
          return target;
        }
        const next = Math.min(target, prev + stepSize);
        if (next >= target) {
          window.clearInterval(timer);
        }
        return next;
      });
    }, 45);

    return () => window.clearInterval(timer);
  }, [step, completedTx?.id, completedTx?.status, completedTx?.verificationState?.progressPercent]);

  const handleResumePendingTransfer = (tx: BankTransaction) => {
    setError('');
    setInactiveBlocked(false);
    setVerificationCodeInput('');
    setResendMessage('');
    const currentTarget = tx.verificationState?.progressPercent ?? 70;
    setAnimatedPercent(Math.max(1, currentTarget - 10));
    setCompletedTx(tx);
    setStep('tracking');
  };

  const handleVerifyTransferCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completedTx || !verificationCodeInput.trim()) return;
    setError('');
    setResendMessage('');
    setVerifyingCode(true);
    try {
      const res = await apiRequest<{
        transaction: BankTransaction;
        completed: boolean;
        unlockedPercent: number;
      }>(`/api/client/transactions/${completedTx.id}/verify-step`, {
        method: 'POST',
        body: { code: verificationCodeInput.trim() },
      });
      setVerificationCodeInput('');
      setCompletedTx(res.transaction);
      await onRefresh();
    } catch (err: any) {
      setError(err.message || 'Code de vérification invalide.');
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleResendSecurityCode = async () => {
    if (!completedTx) return;
    setError('');
    setResendMessage('');
    setResendingCode(true);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/client/transactions/${completedTx.id}/resend-code`,
        { method: 'POST' }
      );
      setResendMessage(res.message);
      void onRefresh();
    } catch (err: any) {
      setError(err.message || 'Impossible de renvoyer la demande de code.');
    } finally {
      setResendingCode(false);
    }
  };

  const resetWizard = () => {
    setStep('form');
    setCompletedTx(null);
    setAnimatedPercent(1);
    setVerificationCodeInput('');
    setResendMessage('');
    setPin('');
    setEmailOtp('');
    setShowEmailOtp(false);
    setOtpNotice('');
    setError('');
    setInactiveBlocked(false);
    setIdempotencyKey('');
  };

  const pendingTransfers = transactions.filter(
    (t) =>
      (t.operationType === 'internal_transfer' ||
        t.operationType === 'beneficiary_transfer' ||
        t.operationType === 'international_transfer') &&
      (t.status === 'pending' || t.status === 'processing') &&
      t.verificationState &&
      t.verificationState.step !== 'completed'
  );

  const summaryRecipientName =
    mode === 'internal'
      ? `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || toAcc?.label || 'Compte interne'
      : beneficiaryFullName;
  const summaryBankName = mode === 'internal' ? 'ADOCREDIT BANK' : bankName;
  const summaryBankCountry = mode === 'internal' ? user?.country || 'Île Maurice' : bankCountry;
  const summaryIban = mode === 'internal' ? toAcc?.ibanSim || '' : normalizeIban(iban);
  const summaryBic = mode === 'internal' ? 'ADCRFRPPXXX' : normalizeBicSwift(bicSwift);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Virements et transferts
          </h2>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Préparez, vérifiez et authentifiez vos virements internes ou internationaux.
          </p>
        </div>

        {/* 4-step workflow indicator */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#64748B] sm:gap-2 sm:text-xs">
          {[
            { id: 'form', label: '1. Saisie' },
            { id: 'summary', label: '2. Récapitulatif' },
            { id: 'auth', label: '3. Authentification' },
            { id: 'tracking', label: '4. Suivi' },
          ].map((item) => (
            <span
              key={item.id}
              className={`rounded-md px-2.5 py-1 ${
                step === item.id
                  ? 'bg-[#0B1F3A] text-white dark:bg-white dark:text-[#0B1F3A]'
                  : 'bg-[#F4F6F9] text-[#64748B] dark:bg-[#0B1F3A]/50 dark:text-slate-400'
              }`}
            >
              {item.label}
            </span>
          ))}
        </div>
      </div>

      {error && (
        <div
          className={`space-y-3 rounded-xl border p-4 text-sm ${
            inactiveBlocked
              ? 'border-red-400 bg-red-50 text-red-900 dark:border-red-700 dark:bg-red-950/50 dark:text-red-100'
              : 'border-red-300 bg-red-50/70 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400" />
            <div className="space-y-1">
              {inactiveBlocked && (
                <div className="font-display text-base font-bold text-red-800 dark:text-red-300">
                  Opération impossible
                </div>
              )}
              <div className="font-medium">{error}</div>
            </div>
          </div>
          {inactiveBlocked && (
            <div className="space-y-2.5">
              <SupportContactCard compact title="Service clientèle ADOCREDIT BANK" />
              {onNavigateSupport && (
                <button
                  type="button"
                  onClick={onNavigateSupport}
                  className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Ouvrir un ticket d’assistance
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {step !== 'tracking' && pendingTransfers.length > 0 && (
        <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50/60 p-4 sm:p-5 dark:border-amber-800/60 dark:bg-amber-950/20">
          <div>
            <h3 className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
              Virements enregistrés en attente de finalisation ({pendingTransfers.length})
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-slate-300">
              Cliquez sur « Poursuivre le transfert » pour saisir votre code de vérification et débloquer l’étape suivante.
            </p>
          </div>
          <div className="space-y-2">
            {pendingTransfers.map((tx) => (
              <div
                key={tx.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-[#060F1D]"
              >
                <div className="space-y-0.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span data-no-translate="true" className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                      {tx.reference}
                    </span>
                    <span className="font-semibold text-[#0B1F3A] dark:text-slate-200">
                      · {tx.beneficiaryFullName || tx.description}
                    </span>
                    <StatusText status={tx.status} />
                  </div>
                  <div className="text-[#64748B] dark:text-slate-300">
                    Montant débité :{' '}
                    <span className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                      {formatMoney(tx.amountCents, tx.currency)}
                    </span>{' '}
                    · Progression :{' '}
                    <span className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                      {tx.verificationState?.progressPercent ?? 70} %
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleResumePendingTransfer(tx)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Poursuivre le transfert</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* STEP 1: FORM */}
      {step === 'form' && (
        <>
          <div className="grid grid-cols-1 gap-1 rounded-lg bg-[#F4F6F9] p-1 sm:grid-cols-3 dark:bg-[#0B1F3A]">
            {(
              [
                ['internal', 'Entre mes comptes'],
                ['beneficiary', 'Vers un bénéficiaire'],
                ['international', 'Virement externe / international'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => handleModeChange(key)}
                className={`rounded-md px-3 py-2 text-xs font-semibold ${
                  mode === key
                    ? 'bg-[#0B1F3A] text-white dark:bg-white dark:text-[#0B1F3A]'
                    : 'text-[#64748B] hover:text-[#0B1F3A] dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handlePrepareSummary}
            className="space-y-5 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
          >
            <div>
              <label className="mb-1.5 block text-xs font-semibold">Compte émetteur</label>
              <select
                value={fromAcc?.id || ''}
                onChange={(e) => setFromAccountId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              >
                {usableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} ({a.currency}) — Dispo : {formatMoney(a.availableBalanceCents, a.currency)}
                  </option>
                ))}
              </select>
            </div>

            {mode === 'internal' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold">Compte destinataire</label>
                {usableAccounts.length < 2 ? (
                  <p className="text-xs text-[#64748B]">
                    Ouvrez un deuxième compte dans « Mes comptes » pour effectuer des virements internes.
                  </p>
                ) : (
                  <select
                    value={toAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                  >
                    <option value="">Sélectionner un compte...</option>
                    {usableAccounts
                      .filter((a) => a.id !== fromAcc?.id)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label} ({a.currency}) — {a.accountNumber}
                        </option>
                      ))}
                  </select>
                )}
              </div>
            )}

            {mode === 'beneficiary' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold">
                  Pré-remplir depuis un bénéficiaire enregistré
                </label>
                {beneficiaries.length === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    Aucun bénéficiaire enregistré. Saisissez les coordonnées ci-dessous ou ajoutez-en un depuis l’onglet Bénéficiaires.
                  </p>
                ) : (
                  <select
                    value={beneficiaryId}
                    onChange={(e) => {
                      setBeneficiaryId(e.target.value);
                      applyBeneficiaryPrefill(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                  >
                    <option value="">Sélectionner un bénéficiaire...</option>
                    {beneficiaries.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} — {b.bankName} ({b.country} · {b.accountRefSim})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {mode !== 'internal' && (
              <div className="space-y-4 rounded-lg border border-slate-200 bg-[#F4F6F9]/50 p-4 dark:border-slate-700 dark:bg-[#0B1F3A]/30">
                <div className="text-xs font-bold tracking-wide text-[#0B1F3A] uppercase dark:text-slate-200">
                  Coordonnées complètes du bénéficiaire et de sa banque
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Nom et prénom du bénéficiaire *
                    </label>
                    <input
                      type="text"
                      required
                      value={beneficiaryFullName}
                      onChange={(e) => setBeneficiaryFullName(e.target.value)}
                      placeholder="Ex : Jean-Luc Moreau"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Nom de la banque bénéficiaire *
                    </label>
                    <input
                      type="text"
                      required
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="Ex : MCB / BNP Paribas"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Pays de la banque *</label>
                    <select
                      value={bankCountry}
                      onChange={(e) => setBankCountry(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                    >
                      {COUNTRIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Code BIC / SWIFT de la banque *
                    </label>
                    <input
                      type="text"
                      required
                      value={bicSwift}
                      onChange={(e) => setBicSwift(e.target.value.toUpperCase())}
                      placeholder="Ex : MCBLMUMUXXX ou BNPAFRPP"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm uppercase dark:border-slate-700 dark:bg-[#0B1F3A]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">IBAN *</label>
                    <input
                      type="text"
                      required
                      value={iban}
                      onChange={(e) => setIban(e.target.value.toUpperCase())}
                      placeholder="Ex : MU17BOMM0101101030300200000MUR"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm uppercase dark:border-slate-700 dark:bg-[#0B1F3A]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Numéro de compte (si nécessaire)
                    </label>
                    <input
                      type="text"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder="Numéro de compte local"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">
                    Adresse de la banque (si nécessaire)
                  </label>
                  <input
                    type="text"
                    value={bankAddress}
                    onChange={(e) => setBankAddress(e.target.value)}
                    placeholder="Rue, code postal, ville de l’agence bénéficiaire"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold">Montant du virement *</label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold">Devise *</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                >
                  {CURRENCY_LIST.map((cur) => (
                    <option key={cur.code} value={cur.code}>
                      {cur.code} – {cur.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold">Motif du virement *</label>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold">Référence facultative</label>
                <input
                  type="text"
                  value={optionalReference}
                  onChange={(e) => setOptionalReference(e.target.value)}
                  placeholder="N° de facture ou référence client"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                />
              </div>
            </div>

            {fromAcc && debitFromAccountPreview && currency !== fromAcc.currency && (
              <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-3.5 text-xs text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-slate-100">
                Montant estimé débité sur votre compte ({fromAcc.currency}, taux {debitFromAccountPreview.rate}) :{' '}
                <span className="font-mono-tabular font-bold">
                  {formatMoney(debitFromAccountPreview.convertedCents, fromAcc.currency)}
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={!fromAcc}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span>Continuer vers le récapitulatif</span>
            </button>
          </form>
        </>
      )}

      {/* STEP 2: SUMMARY */}
      {step === 'summary' && fromAcc && (
        <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <div className="border-b border-slate-200 pb-4 dark:border-slate-700">
            <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
              Récapitulatif détaillé du virement
            </h3>
            <p className="mt-1 text-xs text-[#64748B]">
              Vérifiez attentivement l’ensemble des coordonnées bancaires avant de confirmer.
            </p>
          </div>

          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-[#F4F6F9]/50 text-sm dark:divide-slate-800 dark:border-slate-700 dark:bg-[#0B1F3A]/50">
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:justify-between sm:gap-4">
              <span className="text-xs text-[#64748B]">Compte émetteur</span>
              <span className="font-semibold sm:text-right">
                {fromAcc.label} ({fromAcc.accountNumber})
              </span>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:justify-between sm:gap-4">
              <span className="text-xs text-[#64748B]">Bénéficiaire</span>
              <span className="font-semibold sm:text-right">{summaryRecipientName}</span>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:justify-between sm:gap-4">
              <span className="text-xs text-[#64748B]">Banque bénéficiaire</span>
              <span className="sm:text-right">
                {summaryBankName} ({summaryBankCountry})
              </span>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:justify-between sm:gap-4">
              <span className="text-xs text-[#64748B]">IBAN</span>
              <span className="break-all font-mono-tabular font-semibold sm:text-right">{summaryIban}</span>
            </div>
            {accountNumber.trim() && (
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-xs text-[#64748B]">Numéro de compte</span>
                <span className="text-right font-mono-tabular">{accountNumber.trim()}</span>
              </div>
            )}
            <div className="flex justify-between gap-4 px-4 py-3">
              <span className="text-xs text-[#64748B]">Code BIC / SWIFT</span>
              <span className="text-right font-mono-tabular font-semibold">{summaryBic}</span>
            </div>
            {bankAddress.trim() && (
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-xs text-[#64748B]">Adresse de la banque</span>
                <span className="text-right">{bankAddress.trim()}</span>
              </div>
            )}
            <div className="flex justify-between gap-4 px-4 py-3">
              <span className="text-xs text-[#64748B]">Montant saisi</span>
              <span className="text-right font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                {formatMoney(rawTransferCents, currency)}
              </span>
            </div>
            {debitFromAccountPreview && (
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-xs text-[#64748B]">Montant débité ({fromAcc.currency})</span>
                <span className="text-right font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                  {formatMoney(debitFromAccountPreview.convertedCents, fromAcc.currency)}
                </span>
              </div>
            )}
            {internalCreditPreview && toAcc && (
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-xs text-[#64748B]">Crédit estimé ({toAcc.label})</span>
                <span className="text-right font-mono-tabular font-semibold">
                  {formatMoney(internalCreditPreview.convertedCents, toAcc.currency)}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-4 px-4 py-3">
              <span className="text-xs text-[#64748B]">Motif</span>
              <span className="text-right">{description}</span>
            </div>
            {optionalReference.trim() && (
              <div className="flex justify-between gap-4 px-4 py-3">
                <span className="text-xs text-[#64748B]">Référence facultative</span>
                <span className="text-right">{optionalReference.trim()}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setError('');
                setInactiveBlocked(false);
                setStep('form');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-3 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Modifier</span>
            </button>
            <button
              type="button"
              onClick={handleProceedToTransfer}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Poursuivre vers la validation PIN</span>
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: STRONG AUTHENTICATION (PERSONAL 6-DIGIT PIN + OPTIONAL EMAIL OTP) */}
      {step === 'auth' && fromAcc && (
        <form
          onSubmit={handleConfirmTransfer}
          className="space-y-5 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div className="flex items-start gap-3 border-b border-slate-200 pb-4 dark:border-slate-700">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#0B1F3A] dark:text-white" />
            <div>
              <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                Authentification forte du virement
              </h3>
              <p className="mt-1 text-xs text-[#64748B]">
                Confirmez l’ordre de virement de{' '}
                <span className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                  {formatMoney(rawTransferCents, currency)}
                </span>{' '}
                en faveur de <span className="font-semibold">{summaryRecipientName}</span> avec votre code PIN personnel.
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold">
              Code PIN personnel (6 chiffres) *
            </label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              pattern="\d{6}"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-center font-mono-tabular text-xl font-bold tracking-[0.4em] text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
            />
          </div>

          <div className="rounded-lg border border-slate-200 bg-[#F4F6F9]/70 p-4 dark:border-slate-700 dark:bg-[#0B1F3A]/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#0B1F3A] dark:text-slate-200">
                Double vérification facultative par e-mail
              </span>
              <button
                type="button"
                onClick={() => setShowEmailOtp((v) => !v)}
                className="text-xs font-semibold text-[#142D4E] hover:underline dark:text-sky-300"
              >
                {showEmailOtp ? 'Masquer' : 'Ajouter un code OTP par e-mail'}
              </button>
            </div>

            {showEmailOtp && (
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={otpLoading}
                    onClick={handleRequestEmailOtp}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1F3A] bg-white px-3 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:bg-[#0B1F3A] dark:text-white"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>{otpLoading ? 'Envoi...' : 'Recevoir le code OTP par e-mail'}</span>
                  </button>
                  {otpNotice && (
                    <span className="text-xs font-medium text-[#0B1F3A] dark:text-slate-200">
                      {otpNotice}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={emailOtp}
                  onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Code OTP e-mail (6 chiffres)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-tabular text-sm tracking-[0.3em] dark:border-slate-700 dark:bg-[#0B1F3A]"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('summary');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-3 text-xs font-semibold dark:border-slate-700"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Retour au récapitulatif</span>
            </button>
            <button
              type="submit"
              disabled={loading || pin.length !== 6}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{loading ? 'Initialisation du transfert...' : 'Procéder au virement'}</span>
            </button>
          </div>
        </form>
      )}

      {/* STEP 4: MULTI-STAGE VERIFICATION TRACKER */}
      {step === 'tracking' && completedTx && (
        <div className="space-y-6 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-700">
            <div>
              <div data-no-translate="true" className="font-mono-tabular text-xs font-semibold text-[#64748B]">
                Référence : {completedTx.reference}
              </div>
              <h3 className="mt-1 font-display text-xl font-bold text-[#0B1F3A] dark:text-white">
                Suivi et sécurisation du virement
              </h3>
            </div>
            <StatusText status={completedTx.status} />
          </div>

          {(() => {
            const targetPercent =
              completedTx.status === 'completed'
                ? 100
                : completedTx.verificationState?.progressPercent ?? 100;
            const currentVerificationStep = completedTx.verificationState?.step;
            const isAwaitingVerificationCode =
              (completedTx.status === 'pending' || completedTx.status === 'processing') &&
              currentVerificationStep &&
              currentVerificationStep !== 'completed' &&
              animatedPercent >= targetPercent;
            const stepConfig =
              currentVerificationStep && currentVerificationStep !== 'completed'
                ? TRANSFER_VERIFICATION_STEP_CONFIG[currentVerificationStep]
                : null;
            const isCompleted = completedTx.status === 'completed' && animatedPercent >= 100;
            const reachedPct = stepConfig?.percent ?? targetPercent;
            const remainingPct = Math.max(0, 100 - reachedPct);

            return (
              <div className="space-y-5">
                {/* Barre de progression seule (commence à 1 %, sans paliers ni noms de codes en dessous) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-[#0B1F3A] dark:text-white">
                      {isCompleted
                        ? 'Transfert exécuté avec succès'
                        : animatedPercent < targetPercent
                        ? 'Traitement sécurisé du transfert en cours...'
                        : 'Contrôle de sécurité en attente'}
                    </span>
                    <span className="font-mono-tabular text-sm font-bold text-[#0B1F3A] dark:text-white">
                      {animatedPercent} %
                    </span>
                  </div>
                  <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        isCompleted ? 'bg-emerald-600' : 'bg-[#0B1F3A] dark:bg-white'
                      }`}
                      style={{ width: `${Math.max(1, animatedPercent)}%` }}
                    />
                  </div>
                </div>

                {/* Encadré ROUGE de vérification de sécurité requise */}
                {isAwaitingVerificationCode && stepConfig && (
                  <form
                    onSubmit={handleVerifyTransferCode}
                    className="space-y-4 rounded-xl border-2 border-red-400 bg-red-50 p-4 sm:p-5 dark:border-red-700 dark:bg-red-950/40"
                  >
                    <div className="flex items-start gap-3">
                      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400" />
                      <div className="space-y-1.5">
                        <div className="font-display text-base font-bold text-red-800 dark:text-red-300">
                          Vérification de sécurité requise
                        </div>
                        <p className="text-xs leading-relaxed text-red-900 dark:text-red-100">
                          {stepConfig.promptMessage}
                        </p>
                        <div className="flex flex-wrap gap-4 pt-1 font-mono-tabular text-xs font-semibold text-red-800 dark:text-red-200">
                          <span>Progression atteinte : {reachedPct} %</span>
                          <span>Pourcentage restant : {remainingPct} %</span>
                        </div>
                      </div>
                    </div>

                    {resendMessage && (
                      <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200">
                        {resendMessage}
                      </div>
                    )}

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-red-900 dark:text-red-100">
                        Code de vérification de sécurité *
                      </label>
                      <div className="flex flex-col gap-2.5 sm:flex-row">
                        <input
                          type="text"
                          required
                          data-no-translate="true"
                          value={verificationCodeInput}
                          onChange={(e) => setVerificationCodeInput(e.target.value.toUpperCase())}
                          placeholder="Saisissez votre code de sécurité..."
                          className="flex-1 rounded-lg border border-red-300 bg-white px-3.5 py-2.5 font-mono-tabular text-sm font-bold tracking-wider text-[#0B1F3A] uppercase focus:border-emerald-600 focus:outline-none dark:border-red-700 dark:bg-[#060F1D] dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={verifyingCode || !verificationCodeInput.trim()}
                          className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          <span>{verifyingCode ? 'Validation...' : 'Valider le code'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={resendingCode}
                        onClick={handleResendSecurityCode}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-400 bg-white px-3.5 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60 dark:border-red-700 dark:bg-[#060F1D] dark:text-red-200 dark:hover:bg-red-950/60"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${resendingCode ? 'animate-spin' : ''}`} />
                        <span>{resendingCode ? 'Envoi en cours...' : 'Renvoyer le code'}</span>
                      </button>
                    </div>

                    <SupportContactCard compact title="Contacter le service clientèle ADOCREDIT BANK" />
                  </form>
                )}

                {isCompleted && (
                  <div className="flex items-start gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                    <div>
                      <div className="font-display font-bold">Virement complété à 100 %</div>
                      <p className="mt-0.5 text-xs text-emerald-800 dark:text-emerald-200">
                        Toutes les vérifications de sécurité ont été validées. Le transfert est désormais exécuté.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-[#F4F6F9]/50 p-4 text-xs sm:grid-cols-2 dark:border-slate-700 dark:bg-[#0B1F3A]/40">
            <div>
              <div className="text-[#64748B]">Bénéficiaire</div>
              <div className="mt-0.5 font-semibold text-[#0B1F3A] dark:text-white">
                {completedTx.beneficiaryFullName || summaryRecipientName}
              </div>
            </div>
            <div>
              <div className="text-[#64748B]">Montant débité immédiatement</div>
              <div className="mt-0.5 font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                {formatMoney(completedTx.amountCents, completedTx.currency)}
              </div>
            </div>
            {(completedTx.bankName || completedTx.iban) && (
              <div>
                <div className="text-[#64748B]">Banque / IBAN</div>
                <div className="mt-0.5 break-all font-mono-tabular">
                  {completedTx.bankName} · {completedTx.iban}
                </div>
              </div>
            )}
            {completedTx.bicSwift && (
              <div>
                <div className="text-[#64748B]">Code BIC / SWIFT</div>
                <div className="mt-0.5 font-mono-tabular">{completedTx.bicSwift}</div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile(
                  `/api/client/documents/receipt/${completedTx.id}/pdf`,
                  `Justificatif-${completedTx.reference}.pdf`
                )
              }
              className="inline-flex items-center gap-2 rounded-lg border border-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:text-white"
            >
              <FileText className="h-4 w-4" />
              <span>Télécharger le justificatif PDF</span>
            </button>
            <button
              type="button"
              onClick={resetWizard}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span>Retour aux virements</span>
            </button>
          </div>
        </div>
      )}

      {/* Message sur le statut du compte déplacé en BAS de la page Virements et transferts */}
      {isClientInactive && (
        <div className="space-y-3 rounded-xl border border-red-300 bg-red-50/70 px-4 py-4 sm:px-5 dark:border-red-800/60 dark:bg-red-950/30">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400" />
              <div className="space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-display font-bold text-[#0B1F3A] dark:text-white">
                    {clientStatus === 'pending_approval'
                      ? 'Dossier en attente d’approbation administrative'
                      : "Votre demande d'ouverture de compte a bien été approuvée par ADOCREDIT BANK."}
                  </span>
                  <StatusText status={clientStatus === 'pending_approval' ? 'pending_approval' : 'inactive'} />
                </div>
                <p className="text-xs leading-relaxed text-[#334155] dark:text-slate-300">
                  {clientStatus === 'pending_approval'
                    ? 'Votre demande d’ouverture de compte est en cours d’examen par notre administration. Vos virements seront accessibles après approbation et activation.'
                    : "Votre compte demeure actuellement inactif jusqu'à son activation finale par notre administration. Toute tentative de virement affichera un message d'opération impossible."}
                </p>
              </div>
            </div>
            {onNavigateSupport && (
              <button
                type="button"
                onClick={onNavigateSupport}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
              >
                Ouvrir un ticket support
              </button>
            )}
          </div>
          <SupportContactCard compact title="Service clientèle ADOCREDIT BANK" />
        </div>
      )}
    </div>
  );
}

export function DepositView({
  accounts,
  onRefresh,
  onNavigateSupport,
}: {
  accounts: BankAccount[];
  onRefresh: () => Promise<void>;
  onNavigateSupport?: () => void;
}) {
  const usableAccounts = accounts.filter((a) => a.status !== 'closed' && a.status !== 'rejected');
  const [accountId, setAccountId] = useState(usableAccounts[0]?.id || '');
  const [amount, setAmount] = useState('5000');
  const [description, setDescription] = useState('Dépôt de fonds');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [inactiveBlocked, setInactiveBlocked] = useState(false);

  const selected = usableAccounts.find((a) => a.id === accountId) || usableAccounts[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback('');
    setInactiveBlocked(false);
    try {
      const res = await apiRequest<{ transaction: BankTransaction }>('/api/client/transactions/deposit', {
        method: 'POST',
        body: {
          accountId: selected?.id,
          amount: Number(amount),
          description,
        },
      });
      await onRefresh();
      setFeedback(`Dépôt enregistré avec succès (${res.transaction.reference}).`);
    } catch (err: any) {
      if (err?.data?.accountInactive) {
        setInactiveBlocked(true);
        setFeedback(INACTIVE_ACCOUNT_IMPOSSIBLE_MESSAGE);
      } else {
        setFeedback(err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Dépôts de fonds
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Créditez l’un de vos comptes bancaires actifs.
        </p>
      </div>

      {feedback && (
        <div
          className={`space-y-3 rounded-lg border px-4 py-3 text-sm ${
            inactiveBlocked
              ? 'border-red-400 bg-red-50 text-red-900 dark:border-red-700 dark:bg-red-950/50 dark:text-red-100'
              : 'border-slate-300 bg-[#F4F6F9] text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white'
          }`}
        >
          {inactiveBlocked && (
            <div className="font-display text-base font-bold text-red-800 dark:text-red-300">
              Opération impossible
            </div>
          )}
          <div>{feedback}</div>
          {inactiveBlocked && (
            <div className="space-y-2">
              <SupportContactCard compact title="Service clientèle ADOCREDIT BANK" />
              {onNavigateSupport && (
                <button
                  type="button"
                  onClick={onNavigateSupport}
                  className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Ouvrir un ticket d’assistance
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
      >
        <div>
          <label className="mb-1.5 block text-xs font-semibold">Compte concerné</label>
          <select
            value={selected?.id || ''}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            {usableAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} ({a.currency}) — Solde : {formatMoney(a.availableBalanceCents, a.currency)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold">
            Montant ({selected?.currency || 'MUR'})
          </label>
          <input
            type="number"
            step="0.01"
            min="1"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold">Libellé de l’opération</label>
          <input
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !selected}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          <ArrowDownLeft className="h-4 w-4" />
          <span>{loading ? 'Traitement...' : 'Créditer le compte'}</span>
        </button>
      </form>
    </div>
  );
}
