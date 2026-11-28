import React, { useState } from 'react';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, FileText, Plus } from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  AccountType,
  CURRENCY_LIST,
  CurrencyCode,
  TX_TYPE_LABELS,
  convertCents,
  formatMoney,
} from '../../shared/banking.ts';
import { apiRequest, downloadAuthenticatedFile } from '../../services/apiClient.ts';
import type { BankAccount, BankTransaction, Beneficiary } from '../../types/api.ts';
import { StatusText } from '../StatusText.tsx';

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
  onSelectOperation: (tab: 'transfers' | 'deposits' | 'withdrawals') => void;
}) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>(accounts[0]?.id || '');
  const [showCreate, setShowCreate] = useState(false);
  const [accountType, setAccountType] = useState<AccountType>('savings');
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency || 'MUR');
  const [label, setLabel] = useState('Compte Épargne');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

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
            Consultez vos soldes, RIB et relevés dans un environnement de démonstration.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#142D4E] whitespace-nowrap dark:bg-white dark:text-[#0B1F3A]"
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
                  {c.code} — {c.name}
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
              className="w-full rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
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
                {acc.accountNumber}
              </div>
            </button>
          );
        })}
      </div>

      {selectedAccount && (
        <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
            <div>
              <div className="text-xs text-[#64748B] dark:text-slate-400">
                Détails du compte · Créé le {new Date(selectedAccount.createdAt).toLocaleDateString('fr-FR')}
              </div>
              <h3 className="mt-1 font-display text-xl font-bold text-[#0B1F3A] dark:text-white">
                {selectedAccount.label}
              </h3>
              <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 font-mono-tabular text-xs text-[#64748B] dark:text-slate-300">
                <span>N° de compte : {selectedAccount.accountNumber}</span>
                <span>IBAN : {selectedAccount.ibanSim}</span>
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
            <div className="overflow-x-auto">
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
          )}
        </div>
      )}
    </div>
  );
}

export function TransfersView({
  accounts,
  beneficiaries,
  initialBeneficiaryId,
  onRefresh,
}: {
  accounts: BankAccount[];
  beneficiaries: Beneficiary[];
  initialBeneficiaryId?: string;
  onRefresh: () => Promise<void>;
}) {
  const activeAccounts = accounts.filter((a) => a.status === 'active');
  const [mode, setMode] = useState<'internal' | 'beneficiary' | 'international'>(
    initialBeneficiaryId ? 'beneficiary' : 'internal'
  );
  const [fromAccountId, setFromAccountId] = useState(activeAccounts[0]?.id || '');
  const [toAccountId, setToAccountId] = useState(activeAccounts[1]?.id || '');
  const [beneficiaryId, setBeneficiaryId] = useState(
    initialBeneficiaryId || beneficiaries[0]?.id || ''
  );
  const [recipientLabel, setRecipientLabel] = useState('');
  const [amount, setAmount] = useState('1500');
  const [description, setDescription] = useState('Virement bancaire');
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fromAcc = activeAccounts.find((a) => a.id === fromAccountId) || activeAccounts[0];
  const toAcc = activeAccounts.find((a) => a.id === toAccountId);
  const parsedCents = Math.round((Number(amount) || 0) * 100);
  const fxPreview =
    mode === 'internal' && fromAcc && toAcc && fromAcc.currency !== toAcc.currency && parsedCents > 0
      ? convertCents(parsedCents, fromAcc.currency, toAcc.currency)
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmed) {
      setFeedback({ type: 'err', text: 'Veuillez cocher la case de confirmation.' });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ transaction: BankTransaction }>('/api/client/transactions/transfer', {
        method: 'POST',
        body: {
          mode,
          fromAccountId: fromAcc?.id,
          toAccountId: mode === 'internal' ? toAccountId : undefined,
          beneficiaryId: mode === 'beneficiary' ? beneficiaryId : undefined,
          recipientLabel: mode === 'international' ? recipientLabel : undefined,
          amount: Number(amount),
          description,
        },
      });
      await onRefresh();
      setConfirmed(false);
      setFeedback({
        type: 'ok',
        text: `Virement exécuté avec succès (${res.transaction.reference}).`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Virements et transferts
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Effectuez des virements internes, vers un bénéficiaire enregistré ou internationaux.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg bg-[#F4F6F9] p-1 dark:bg-[#0B1F3A]">
        {(
          [
            ['internal', 'Entre mes comptes'],
            ['beneficiary', 'Vers un bénéficiaire'],
            ['international', 'Transfert international'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMode(key)}
            className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap ${
              mode === key
                ? 'bg-[#0B1F3A] text-white dark:bg-white dark:text-[#0B1F3A]'
                : 'text-[#64748B] hover:text-[#0B1F3A] dark:text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-[#0B1F3A]/30 bg-[#F4F6F9] text-[#0B1F3A] dark:border-slate-600 dark:bg-[#142D4E] dark:text-white'
              : 'border-slate-400 bg-[#F4F6F9] font-medium text-[#0B1F3A] dark:bg-[#142D4E] dark:text-white'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
      >
        <div>
          <label className="mb-1.5 block text-xs font-semibold">Compte émetteur</label>
          <select
            value={fromAcc?.id || ''}
            onChange={(e) => setFromAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} ({a.currency}) — Dispo : {formatMoney(a.availableBalanceCents, a.currency)}
              </option>
            ))}
          </select>
        </div>

        {mode === 'internal' && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold">Compte destinataire</label>
            {activeAccounts.length < 2 ? (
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
                {activeAccounts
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
            <label className="mb-1.5 block text-xs font-semibold">Bénéficiaire enregistré</label>
            {beneficiaries.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                Aucun bénéficiaire enregistré. Ajoutez-en un depuis l’onglet Bénéficiaires.
              </p>
            ) : (
              <select
                value={beneficiaryId}
                onChange={(e) => setBeneficiaryId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              >
                {beneficiaries.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.bankName} ({b.country} · {b.accountRefSim})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {mode === 'international' && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold">
              Destinataire international (Nom, Banque, IBAN/BIC)
            </label>
            <input
              type="text"
              required
              value={recipientLabel}
              onChange={(e) => setRecipientLabel(e.target.value)}
              placeholder="Ex: Société Horizon — Port-Louis — MU00ADOC..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold">
              Montant ({fromAcc?.currency || 'MUR'})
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
            <label className="mb-1.5 block text-xs font-semibold">Motif du virement</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
        </div>

        {fxPreview && toAcc && (
          <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-3.5 text-xs text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-slate-100">
            Conversion indicative simulée (taux {fxPreview.rate}) : le compte destinataire sera crédité de{' '}
            <span className="font-mono-tabular font-bold">
              {formatMoney(fxPreview.convertedCents, toAcc.currency)}
            </span>
            .
          </div>
        )}

        <label className="flex items-start gap-2.5 text-xs text-[#64748B] dark:text-slate-300">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            Je confirme l’exécution de ce virement dans mon espace ADOCREDIT BANK.
          </span>
        </label>

        <button
          type="submit"
          disabled={loading || !fromAcc}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B1F3A] px-5 py-3 text-sm font-semibold text-white hover:bg-[#142D4E] disabled:opacity-60 dark:bg-white dark:text-[#0B1F3A]"
        >
          <ArrowLeftRight className="h-4 w-4" />
          <span>{loading ? 'Exécution...' : 'Effectuer le virement'}</span>
        </button>
      </form>
    </div>
  );
}

export function DepositWithdrawView({
  mode,
  accounts,
  onRefresh,
}: {
  mode: 'deposit' | 'withdraw';
  accounts: BankAccount[];
  onRefresh: () => Promise<void>;
}) {
  const activeAccounts = accounts.filter((a) => a.status === 'active');
  const [accountId, setAccountId] = useState(activeAccounts[0]?.id || '');
  const [amount, setAmount] = useState('5000');
  const [description, setDescription] = useState(
    mode === 'deposit' ? 'Dépôt de fonds' : 'Retrait de fonds'
  );
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const selected = activeAccounts.find((a) => a.id === accountId) || activeAccounts[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback('');
    try {
      const endpoint =
        mode === 'deposit' ? '/api/client/transactions/deposit' : '/api/client/transactions/withdraw';
      const res = await apiRequest<{ transaction: BankTransaction }>(endpoint, {
        method: 'POST',
        body: {
          accountId: selected?.id,
          amount: Number(amount),
          description,
        },
      });
      await onRefresh();
      setFeedback(
        `${mode === 'deposit' ? 'Dépôt' : 'Retrait'} enregistré avec succès (${res.transaction.reference}).`
      );
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          {mode === 'deposit' ? 'Dépôts de fonds' : 'Retraits de fonds'}
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          {mode === 'deposit'
            ? 'Créditez l’un de vos comptes bancaires actifs.'
            : 'Effectuez un retrait depuis l’un de vos comptes actifs.'}
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
      >
        <div>
          <label className="mb-1.5 block text-xs font-semibold">Compte concerné</label>
          <select
            value={selected?.id || ''}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            {activeAccounts.map((a) => (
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
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B1F3A] px-5 py-3 text-sm font-semibold text-white hover:bg-[#142D4E] disabled:opacity-60 dark:bg-white dark:text-[#0B1F3A]"
        >
          {mode === 'deposit' ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
          <span>
            {loading
              ? 'Traitement...'
              : mode === 'deposit'
              ? 'Créditer le compte'
              : 'Effectuer le retrait'}
          </span>
        </button>
      </form>
    </div>
  );
}
