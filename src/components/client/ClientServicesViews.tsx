import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Check, Download, FileText, KeyRound, Mail, Paperclip, Search, Send, Shield } from 'lucide-react';
import {
  CARD_TX_TYPE_LABELS,
  CURRENCY_LIST,
  CurrencyCode,
  DEPOSIT_REQUEST_STATUS_LABELS,
  FINANCING_STATUS_LABELS,
  FIXED_LOAN_ANNUAL_RATE_PERCENT,
  SUPPORT_EMAIL,
  TX_STATUS_LABELS,
  TX_TYPE_LABELS,
  computeMonthlyLoanPaymentCents,
  formatMoney,
} from '../../shared/banking.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiRequest, downloadAuthenticatedFile } from '../../services/apiClient.ts';
import type {
  BankAccount,
  BankDocument,
  BankNotification,
  BankTransaction,
  CardTransaction,
  DepositRequest,
  FinancingRequest,
  SupportTicket,
} from '../../types/api.ts';
import { StatusText } from '../StatusText.tsx';
import { SupportContactCard } from '../SupportContactCard.tsx';

type UnifiedOperationItem =
  | {
      kind: 'transaction';
      id: string;
      reference: string;
      createdAt: string;
      typeLabel: string;
      description: string;
      status: string;
      amountCents: number;
      currency: CurrencyCode;
      isCredit: boolean;
      tx: BankTransaction;
    }
  | {
      kind: 'deposit_request';
      id: string;
      reference: string;
      createdAt: string;
      typeLabel: string;
      description: string;
      status: string;
      amountCents: number;
      currency: CurrencyCode;
      isCredit: boolean;
      deposit: DepositRequest;
    }
  | {
      kind: 'card_tx';
      id: string;
      reference: string;
      createdAt: string;
      typeLabel: string;
      description: string;
      status: string;
      amountCents: number;
      currency: CurrencyCode;
      isCredit: boolean;
      cardTx: CardTransaction;
    };

export function TransactionsHistoryView({
  transactions,
  accounts,
  depositRequests = [],
  cardTransactions = [],
  onResumeTransfer,
}: {
  transactions: BankTransaction[];
  accounts: BankAccount[];
  depositRequests?: DepositRequest[];
  cardTransactions?: CardTransaction[];
  onResumeTransfer?: (tx: BankTransaction) => void;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState<'all' | 'transaction' | 'deposit_request' | 'card_tx'>('all');

  const accountIds = useMemo(() => new Set(accounts.map((a) => a.id)), [accounts]);

  const unifiedItems = useMemo<UnifiedOperationItem[]>(() => {
    const items: UnifiedOperationItem[] = [];

    for (const tx of transactions) {
      const isCredit = Boolean(tx.toAccountId && accountIds.has(tx.toAccountId) && !tx.fromAccountId);
      items.push({
        kind: 'transaction',
        id: `tx-${tx.id}`,
        reference: tx.reference,
        createdAt: tx.createdAt,
        typeLabel: TX_TYPE_LABELS[tx.operationType],
        description: tx.description,
        status: tx.status,
        amountCents: tx.amountCents,
        currency: tx.currency,
        isCredit,
        tx,
      });
    }

    for (const dr of depositRequests) {
      items.push({
        kind: 'deposit_request',
        id: `dep-${dr.id}`,
        reference: dr.reference,
        createdAt: dr.createdAt,
        typeLabel: `Demande de dépôt (${dr.methodName})`,
        description: dr.comment || DEPOSIT_REQUEST_STATUS_LABELS[dr.status],
        status: dr.status,
        amountCents: dr.amountCents,
        currency: dr.currency,
        isCredit: true,
        deposit: dr,
      });
    }

    for (const ct of cardTransactions) {
      items.push({
        kind: 'card_tx',
        id: `ctx-${ct.id}`,
        reference: ct.reference,
        createdAt: ct.createdAt,
        typeLabel: `Carte ${ct.cardMaskedPan || ''} · ${CARD_TX_TYPE_LABELS[ct.operationType]}`.trim(),
        description: ct.reason ? `${ct.description} (${ct.reason})` : ct.description,
        status: ct.status,
        amountCents: ct.amountCents,
        currency: ct.currency,
        isCredit: ct.direction === 'credit',
        cardTx: ct,
      });
    }

    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [transactions, depositRequests, cardTransactions, accountIds]);

  const filtered = unifiedItems.filter((item) => {
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      item.reference.toLowerCase().includes(q) ||
      item.typeLabel.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchesKind = kindFilter === 'all' || item.kind === kindFilter;
    const matchesAccount =
      accountFilter === 'all' ||
      (item.kind === 'transaction' &&
        (item.tx.fromAccountId === accountFilter || item.tx.toAccountId === accountFilter)) ||
      (item.kind === 'deposit_request' && item.deposit.accountId === accountFilter) ||
      (item.kind === 'card_tx' && item.cardTx.accountId === accountFilter);
    return matchesQuery && matchesStatus && matchesKind && matchesAccount;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Historique unifié des opérations ({filtered.length})
          </h2>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Consultez vos virements, demandes de dépôt, mouvements de cartes et téléchargez vos justificatifs PDF.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadAuthenticatedFile('/api/client/documents/transactions/csv', 'ADOCREDIT-Historique.csv')
          }
          className="inline-flex items-center gap-2 rounded-lg border border-[#0B1F3A] px-4 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:text-white dark:hover:bg-[#142D4E]"
        >
          <Download className="h-4 w-4" />
          <span>Exporter CSV</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Référence, libellé ou motif..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
        </div>
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
        >
          <option value="all">Toutes les catégories</option>
          <option value="transaction">Virements & compte</option>
          <option value="deposit_request">Demandes de dépôt</option>
          <option value="card_tx">Mouvements de cartes</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
        >
          <option value="all">Tous les statuts</option>
          {Object.entries(TX_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
          <option value="pending_validation">En attente de validation</option>
          <option value="info_requested">Informations demandées</option>
          <option value="approved">Validé</option>
        </select>
        <select
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
        >
          <option value="all">Tous les comptes</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label} ({a.currency})
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            Aucune opération ne correspond à vos critères.
          </div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {filtered.map((item) => {
                const tx = item.kind === 'transaction' ? item.tx : null;
                const dr = item.kind === 'deposit_request' ? item.deposit : null;
                const canResume =
                  Boolean(tx && onResumeTransfer) &&
                  (tx!.operationType === 'internal_transfer' ||
                    tx!.operationType === 'beneficiary_transfer' ||
                    tx!.operationType === 'international_transfer') &&
                  (tx!.status === 'pending' || tx!.status === 'processing') &&
                  tx!.verificationState &&
                  tx!.verificationState.step !== 'completed';
                return (
                  <div key={item.id} className="space-y-2 p-4 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-slate-200">
                          {item.reference}
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {new Date(item.createdAt).toLocaleString('fr-FR')}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div
                          className={`font-mono-tabular text-sm font-bold ${
                            item.isCredit
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[#0B1F3A] dark:text-white'
                          }`}
                        >
                          {item.isCredit ? '+' : '-'}
                          {formatMoney(item.amountCents, item.currency)}
                        </div>
                        <StatusText status={item.status} />
                      </div>
                    </div>
                    <div>
                      <div className="font-medium text-[#0B1F3A] dark:text-white">
                        {item.typeLabel}
                      </div>
                      <div className="text-[#64748B]">{item.description}</div>
                      {tx?.beneficiaryFullName && (
                        <div className="mt-0.5 text-[11px] text-[#64748B]">
                          Bénéficiaire : {tx.beneficiaryFullName}
                          {tx.bankName ? ` · ${tx.bankName}` : ''}
                        </div>
                      )}
                      {tx?.iban && (
                        <div className="break-all font-mono-tabular text-[11px] text-[#64748B]">
                          IBAN {tx.iban}
                        </div>
                      )}
                      {dr?.adminComment && (
                        <div className="mt-1 rounded bg-[#F4F6F9] px-2.5 py-1.5 text-[11px] text-[#0B1F3A] dark:bg-[#142D4E] dark:text-slate-200">
                          Admin : {dr.adminComment}
                        </div>
                      )}
                    </div>
                    {tx?.verificationState && tx.status !== 'completed' && (
                      <div className="font-mono-tabular text-[11px] font-semibold">
                        Progression : {tx.verificationState.progressPercent} %
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {canResume && tx && (
                        <button
                          type="button"
                          onClick={() => onResumeTransfer?.(tx)}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                        >
                          <KeyRound className="h-3 w-3" />
                          <span>Poursuivre</span>
                        </button>
                      )}
                      {tx && (
                        <button
                          type="button"
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/api/client/documents/receipt/${tx.id}/pdf`,
                              `Justificatif-${tx.reference}.pdf`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:text-slate-200"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>PDF</span>
                        </button>
                      )}
                      {dr?.hasProof && (
                        <button
                          type="button"
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/api/client/deposit-requests/${dr.id}/proof`,
                              dr.proofFileName || `Justificatif-${dr.reference}`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:text-slate-200"
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>Preuve</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Référence</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Type & Motif</th>
                    <th className="px-4 py-3 font-medium">Statut</th>
                    <th className="px-4 py-3 text-right font-medium">Montant</th>
                    <th className="px-4 py-3 text-right font-medium">Justificatif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((item) => {
                    const tx = item.kind === 'transaction' ? item.tx : null;
                    const dr = item.kind === 'deposit_request' ? item.deposit : null;
                    const canResume =
                      Boolean(tx && onResumeTransfer) &&
                      (tx!.operationType === 'internal_transfer' ||
                        tx!.operationType === 'beneficiary_transfer' ||
                        tx!.operationType === 'international_transfer') &&
                      (tx!.status === 'pending' || tx!.status === 'processing') &&
                      tx!.verificationState &&
                      tx!.verificationState.step !== 'completed';
                    return (
                      <tr key={item.id} className="hover:bg-[#F4F6F9]/50 dark:hover:bg-[#142D4E]/30">
                        <td className="px-4 py-3 font-mono-tabular text-xs font-medium text-[#0B1F3A] dark:text-slate-200">
                          {item.reference}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-xs text-[#64748B]">
                          {new Date(item.createdAt).toLocaleString('fr-FR')}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#0B1F3A] dark:text-white">
                            {item.typeLabel}
                          </div>
                          <div className="text-xs text-[#64748B]">{item.description}</div>
                          {tx && (tx.beneficiaryFullName || tx.bankName || tx.iban || tx.bicSwift) && (
                            <div className="mt-1 space-y-0.5 text-[11px] text-[#64748B] dark:text-slate-300">
                              {tx.beneficiaryFullName && (
                                <div>
                                  Bénéficiaire : <span className="font-medium text-[#0B1F3A] dark:text-white">{tx.beneficiaryFullName}</span>
                                  {tx.bankName ? ` · ${tx.bankName}` : ''}
                                  {tx.bankCountry ? ` (${tx.bankCountry})` : ''}
                                </div>
                              )}
                              {(tx.iban || tx.bicSwift) && (
                                <div className="font-mono-tabular">
                                  {tx.iban ? `IBAN ${tx.iban}` : ''}
                                  {tx.iban && tx.bicSwift ? ' · ' : ''}
                                  {tx.bicSwift ? `BIC ${tx.bicSwift}` : ''}
                                </div>
                              )}
                              {tx.optionalReference && <div>Réf. client : {tx.optionalReference}</div>}
                            </div>
                          )}
                          {dr?.adminComment && (
                            <div className="mt-1 text-[11px] font-medium text-[#0B1F3A] dark:text-slate-200">
                              Commentaire admin : {dr.adminComment}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText status={item.status} />
                          {tx?.verificationState && tx.status !== 'completed' && (
                            <div className="mt-0.5 font-mono-tabular text-[11px] font-semibold text-[#0B1F3A] dark:text-slate-200">
                              Progression : {tx.verificationState.progressPercent} %
                            </div>
                          )}
                          {tx?.pendingReason && (
                            <div className="mt-0.5 text-[11px] font-medium text-[#64748B] dark:text-slate-300">
                              {tx.pendingReason}
                            </div>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono-tabular font-semibold ${
                            item.isCredit
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[#0B1F3A] dark:text-white'
                          }`}
                        >
                          {item.isCredit ? '+' : '-'}
                          {formatMoney(item.amountCents, item.currency)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {canResume && tx && (
                              <button
                                type="button"
                                onClick={() => onResumeTransfer?.(tx)}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                              >
                                <KeyRound className="h-3 w-3" />
                                <span>Poursuivre</span>
                              </button>
                            )}
                            {tx && (
                              <button
                                type="button"
                                onClick={() =>
                                  downloadAuthenticatedFile(
                                    `/api/client/documents/receipt/${tx.id}/pdf`,
                                    `Justificatif-${tx.reference}.pdf`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:text-slate-200"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                <span>PDF</span>
                              </button>
                            )}
                            {dr?.hasProof && (
                              <button
                                type="button"
                                onClick={() =>
                                  downloadAuthenticatedFile(
                                    `/api/client/deposit-requests/${dr.id}/proof`,
                                    dr.proofFileName || `Justificatif-${dr.reference}`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:text-slate-200"
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                                <span>Preuve</span>
                              </button>
                            )}
                          </div>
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
    </div>
  );
}

export function FinancingView({
  financing,
  accounts,
  defaultCurrency,
  onRefresh,
}: {
  financing: FinancingRequest[];
  accounts: BankAccount[];
  defaultCurrency: CurrencyCode;
  onRefresh: () => Promise<void>;
}) {
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [amount, setAmount] = useState('250000');
  const [currency, setCurrency] = useState<CurrencyCode>(defaultCurrency || 'EUR');
  const [durationMonths, setDurationMonths] = useState('24');
  const [purpose, setPurpose] = useState('Financement équipement professionnel');
  const [employmentInfo, setEmploymentInfo] = useState('Cadre / Entrepreneur');
  const [monthlyIncome, setMonthlyIncome] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const submitRequest = async (saveAsDraft: boolean) => {
    const parsedIncome = Number(monthlyIncome);
    if (!Number.isFinite(parsedIncome) || parsedIncome <= 0) {
      setFeedback('Veuillez renseigner le montant de votre revenu mensuel.');
      return;
    }
    setLoading(true);
    setFeedback('');
    try {
      await apiRequest('/api/client/financing', {
        method: 'POST',
        body: {
          accountId: accountId || null,
          amount: Number(amount),
          currency,
          durationMonths: Number(durationMonths),
          purpose,
          employmentInfo,
          monthlyIncome: parsedIncome,
          saveAsDraft,
        },
      });
      await onRefresh();
      setFeedback(
        saveAsDraft
          ? 'Brouillon de financement sauvegardé.'
          : 'Demande de financement transmise pour examen.'
      );
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitDraft = async (id: string) => {
    setFeedback('');
    try {
      await apiRequest(`/api/client/financing/${id}/submit`, { method: 'POST' });
      await onRefresh();
      setFeedback('Brouillon transmis pour examen administratif.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de transmettre le brouillon.');
    }
  };

  const monthlyIndicative = computeMonthlyLoanPaymentCents(
    Math.max(0, Math.round((Number(amount) || 0) * 100)),
    FIXED_LOAN_ANNUAL_RATE_PERCENT,
    Math.max(1, Number(durationMonths) || 1)
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Demandes de financement
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Déposez un dossier de financement et suivez son traitement administratif.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 lg:col-span-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
            Nouvelle demande de financement
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Montant souhaité</label>
              <input
                type="number"
                min="100"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              />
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
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Durée (mois)</label>
              <input
                type="number"
                min="3"
                max="120"
                value={durationMonths}
                onChange={(e) => setDurationMonths(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Revenu mensuel ({currency}) *</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                placeholder="Ex : 2500"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Compte de versement souhaité</label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({a.currency})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Situation professionnelle</label>
            <input
              type="text"
              value={employmentInfo}
              onChange={(e) => setEmploymentInfo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Motif du projet</label>
            <textarea
              rows={2}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <div className="rounded-lg bg-[#F4F6F9] p-3 text-xs text-[#0B1F3A] dark:bg-[#142D4E] dark:text-slate-200">
            Mensualité estimée (taux d’intérêt de 2,00 %) :{' '}
            <span className="font-mono-tabular font-bold">
              {formatMoney(monthlyIndicative, currency)} / mois
            </span>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => submitRequest(false)}
              className="flex-1 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              Soumettre la demande
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => submitRequest(true)}
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-medium dark:border-slate-700"
            >
              Brouillon
            </button>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
            Suivi de vos dossiers ({financing.length})
          </h3>
          {financing.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
              Aucune demande de financement enregistrée.
            </div>
          ) : (
            financing.map((f) => (
              <div
                key={f.id}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-tabular text-xs font-semibold text-[#64748B]">
                      {f.reference}
                    </span>
                    <div className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                      {formatMoney(f.amountCents, f.currency)} · {f.durationMonths} mois
                    </div>
                  </div>
                  <StatusText
                    status={f.status}
                    customLabel={FINANCING_STATUS_LABELS[f.status]}
                  />
                </div>
                <p className="text-sm text-[#0B1F3A] dark:text-slate-200">{f.purpose}</p>
                {f.adminComment && (
                  <div className="rounded bg-[#F4F6F9] p-3 text-xs text-[#0B1F3A] dark:bg-[#142D4E] dark:text-slate-100">
                    <span className="font-semibold">Décision / Commentaire : </span>
                    {f.adminComment}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-[#64748B]">
                    Créé le {new Date(f.createdAt).toLocaleDateString('fr-FR')}
                  </span>
                  <div className="flex gap-2">
                    {f.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => handleSubmitDraft(f.id)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        Transmettre
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedFile(
                          `/api/client/documents/financing/${f.id}/pdf`,
                          `Financement-${f.reference}.pdf`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Dossier PDF</span>
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function DocumentsView({
  accounts,
  transactions,
  financing,
}: {
  accounts: BankAccount[];
  transactions: BankTransaction[];
  financing: FinancingRequest[];
}) {
  const [docs, setDocs] = useState<BankDocument[]>([]);

  useEffect(() => {
    apiRequest<{ documents: BankDocument[] }>('/api/client/documents')
      .then((res) => setDocs(res.documents))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Documents et relevés bancaires
        </h2>
        <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
          Relevés bancaires, justificatifs d’opérations et synthèses de financement ADOCREDIT BANK.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
            Relevés de comptes (PDF)
          </h3>
          {accounts.map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between border-b border-slate-100 py-2.5 last:border-none dark:border-slate-800"
            >
              <div>
                <div className="text-sm font-medium text-[#0B1F3A] dark:text-white">{a.label}</div>
                <div className="font-mono-tabular text-xs text-[#64748B]">{a.accountNumber}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/api/client/documents/statement/${a.id}/pdf`,
                    `Releve-${a.accountNumber}.pdf`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Télécharger PDF</span>
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
            Exports et justificatifs récents
          </h3>
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile('/api/client/documents/transactions/csv', 'ADOCREDIT-Historique.csv')
            }
            className="flex w-full items-center justify-between rounded-lg border border-slate-200 p-3 text-left text-sm hover:bg-[#F4F6F9] dark:border-slate-700 dark:hover:bg-[#142D4E]"
          >
            <span>Historique complet des transactions (CSV)</span>
            <Download className="h-4 w-4" />
          </button>

          {transactions.slice(0, 4).map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between border-b border-slate-100 py-2 text-xs dark:border-slate-800"
            >
              <span className="font-mono-tabular">
                Justificatif {t.reference} ({formatMoney(t.amountCents, t.currency)})
              </span>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/api/client/documents/receipt/${t.id}/pdf`,
                    `Justificatif-${t.reference}.pdf`
                  )
                }
                className="font-semibold text-[#0B1F3A] hover:underline dark:text-slate-200"
              >
                PDF
              </button>
            </div>
          ))}

          {financing.slice(0, 3).map((f) => (
            <div
              key={f.id}
              className="flex items-center justify-between border-b border-slate-100 py-2 text-xs dark:border-slate-800"
            >
              <span className="font-mono-tabular">Dossier financement {f.reference}</span>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    `/api/client/documents/financing/${f.id}/pdf`,
                    `Financement-${f.reference}.pdf`
                  )
                }
                className="font-semibold text-[#0B1F3A] hover:underline dark:text-slate-200"
              >
                PDF
              </button>
            </div>
          ))}
        </div>
      </div>

      {docs.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <h3 className="mb-3 font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
            Archives des documents générés
          </h3>
          <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {docs.slice(0, 12).map((d) => (
              <div key={d.id} className="flex items-center justify-between py-2">
                <span>
                  <span className="font-mono-tabular font-semibold">{d.reference}</span> — {d.title}
                </span>
                <span className="font-mono-tabular text-[#64748B]">
                  {new Date(d.createdAt).toLocaleString('fr-FR')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function NotificationsView({
  notifications,
  onRefresh,
}: {
  notifications: BankNotification[];
  onRefresh: () => Promise<void>;
}) {
  const handleMarkRead = async (id: string) => {
    await apiRequest(`/api/client/notifications/${id}/read`, { method: 'POST' });
    await onRefresh();
  };

  const handleMarkAll = async () => {
    await apiRequest('/api/client/notifications/read-all', { method: 'POST' });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Centre de notifications
          </h2>
          <p className="text-sm text-[#64748B]">
            Alertes de sécurité, opérations bancaires et décisions administratives.
          </p>
        </div>
        {notifications.some((n) => !n.isRead) && (
          <button
            type="button"
            onClick={handleMarkAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:text-white"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Tout marquer comme lu</span>
          </button>
        )}
      </div>

      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        {notifications.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            <Bell className="mx-auto mb-2 h-6 w-6" />
            Aucune notification pour le moment.
          </div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className={`flex flex-wrap items-start justify-between gap-4 p-4 ${
                n.isRead ? 'opacity-75' : 'bg-[#F4F6F9]/70 dark:bg-[#142D4E]/40'
              }`}
            >
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0B1F3A] dark:text-white">
                  <span>{n.title}</span>
                  {!n.isRead && (
                    <span className="text-[11px] font-semibold text-[#142D4E] dark:text-sky-300">
                      · Non lue
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-[#64748B] dark:text-slate-300">{n.message}</p>
                <div className="mt-1 font-mono-tabular text-[11px] text-[#64748B]">
                  {new Date(n.createdAt).toLocaleString('fr-FR')}
                </div>
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={() => handleMarkRead(n.id)}
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-white dark:border-slate-700"
                >
                  Marquer lu
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function ProfileSettingsView() {
  const { user, refreshUser, darkMode, toggleDarkMode } = useAuth();
  const [phone, setPhone] = useState(user?.phone || '');
  const [address, setAddress] = useState(user?.address || '');
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode>(
    user?.preferredCurrency || 'EUR'
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pinAuthPassword, setPinAuthPassword] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [sessions, setSessions] = useState<
    Array<{ id: string; ipAddress: string; userAgent: string; createdAt: string; isCurrent: boolean }>
  >([]);
  const [feedback, setFeedback] = useState('');

  const loadSessions = () => {
    apiRequest<{ sessions: typeof sessions }>('/api/auth/sessions')
      .then((res) => setSessions(res.sessions))
      .catch(() => {});
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: { phone, address, preferredCurrency },
      });
      await refreshUser();
      setFeedback('Profil mis à jour.');
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setFeedback(res.message);
      loadSessions();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    if (!/^\d{6}$/.test(newPin)) {
      setFeedback('Le nouveau code PIN doit contenir exactement 6 chiffres.');
      return;
    }
    if (newPin !== confirmNewPin) {
      setFeedback('Les nouveaux codes PIN ne correspondent pas.');
      return;
    }
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-pin', {
        method: 'POST',
        body: {
          currentPassword: pinAuthPassword,
          ...(user?.hasPin ? { currentPin } : {}),
          newPin,
        },
      });
      setPinAuthPassword('');
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      await refreshUser();
      setFeedback(res.message);
      loadSessions();
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleRevokeSession = async (id: string) => {
    await apiRequest(`/api/auth/sessions/${id}/revoke`, { method: 'POST' });
    loadSessions();
  };

  if (!user) return null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Profil et paramètres de sécurité
        </h2>
        <p className="text-sm text-[#64748B]">
          Identifiant client : <span className="font-mono-tabular font-semibold">{user.clientCode}</span> · {user.country}
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSaveProfile}
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <h3 className="font-display text-base font-bold">Coordonnées & préférences</h3>
          <div className="grid grid-cols-1 gap-3 text-xs text-[#64748B] sm:grid-cols-2">
            <div>
              <div>Titulaire</div>
              <div className="mt-0.5 text-sm font-semibold text-[#0B1F3A] dark:text-white">
                {user.firstName} {user.lastName}
              </div>
            </div>
            <div className="min-w-0">
              <div>Adresse e-mail vérifiée</div>
              <div className="mt-0.5 break-all text-sm font-semibold text-[#0B1F3A] dark:text-white">
                {user.email}
              </div>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Téléphone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Adresse</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <label className="mb-1 block text-xs font-semibold">Devise principale d’affichage</label>
              <select
                value={preferredCurrency}
                onChange={(e) => setPreferredCurrency(e.target.value as CurrencyCode)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} – {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:pt-5">
              <button
                type="button"
                onClick={toggleDarkMode}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold dark:border-slate-700"
              >
                {darkMode ? 'Passer en mode clair' : 'Passer en mode sombre'}
              </button>
            </div>
          </div>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Enregistrer les modifications
          </button>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#0B1F3A] dark:text-white" />
            <h3 className="font-display text-base font-bold">Sécurité du mot de passe</h3>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Mot de passe actuel</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Nouveau mot de passe (8+ car.)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Mettre à jour le mot de passe
          </button>
        </form>
      </div>

      <form
        onSubmit={handleChangePin}
        className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
      >
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-[#0B1F3A] dark:text-white" />
          <h3 className="font-display text-base font-bold">Code PIN personnel (6 chiffres)</h3>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">Mot de passe actuel</label>
            <input
              type="password"
              required
              value={pinAuthPassword}
              onChange={(e) => setPinAuthPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          {user.hasPin !== false && (
            <div>
              <label className="mb-1 block text-xs font-semibold">Code PIN actuel (6 chiffres)</label>
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={6}
                pattern="\d{6}"
                placeholder="••••••"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm tracking-[0.3em] dark:border-slate-700 dark:bg-[#0B1F3A]"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold">Nouveau code PIN (6 chiffres)</label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              pattern="\d{6}"
              placeholder="••••••"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm tracking-[0.3em] dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Confirmer le nouveau PIN</label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              pattern="\d{6}"
              placeholder="••••••"
              value={confirmNewPin}
              onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm tracking-[0.3em] dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
        </div>
        <button
          type="submit"
          className="rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          Mettre à jour le code PIN
        </button>
      </form>

      <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <h3 className="mb-3 font-display text-base font-bold">Sessions actives</h3>
        <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
          {sessions.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="font-medium text-[#0B1F3A] dark:text-white">
                  {s.isCurrent ? 'Session actuelle' : 'Autre session'} · IP {s.ipAddress}
                </div>
                <div className="truncate max-w-lg text-[#64748B]">{s.userAgent || 'Navigateur'}</div>
              </div>
              {!s.isCurrent && (
                <button
                  type="button"
                  onClick={() => handleRevokeSession(s.id)}
                  className="rounded bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700"
                >
                  Révoquer
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SupportZohoView() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [supportEmail, setSupportEmail] = useState(SUPPORT_EMAIL);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('Comptes & Virements');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadTickets = () => {
    apiRequest<{ tickets: SupportTicket[]; supportEmail: string }>('/api/client/support')
      .then((res) => {
        setTickets(res.tickets);
        setSupportEmail(res.supportEmail || '');
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadTickets();
  }, []);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback('');
    try {
      const res = await apiRequest<{ ticket: SupportTicket; supportEmail: string }>('/api/client/support', {
        method: 'POST',
        body: { subject, category, message },
      });
      setSubject('');
      setMessage('');
      setFeedback(
        res.supportEmail
          ? `Message enregistré (${res.ticket.reference}) et transmis au support (${res.supportEmail}). Un conseiller vous répondra par e-mail.`
          : `Demande d’assistance enregistrée (${res.ticket.reference}).`
      );
      loadTickets();
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Assistance clientèle
        </h2>
        <p className="text-sm text-[#64748B]">
          {supportEmail
            ? <>Vos demandes sont transmises à notre service client ({' '}<span className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">{supportEmail}</span>).</>
            : 'Transmettez une demande directement à l’assistance ADOCREDIT BANK.'}
        </p>
      </div>

      <SupportContactCard title="Coordonnées directes du service clientèle" />

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSend}
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-[#0B1F3A] dark:text-white" />
            <h3 className="font-display text-base font-bold">Contacter le service clientèle</h3>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Catégorie</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            >
              <option>Comptes &amp; Virements</option>
              <option>Cartes bancaires</option>
              <option>Demande de financement</option>
              <option>Sécurité &amp; Accès</option>
              <option>Autre demande</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Objet</label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Objet de votre message..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Message</label>
            <textarea
              rows={5}
              required
              minLength={10}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Décrivez votre demande..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{loading ? 'Envoi...' : 'Envoyer le message'}</span>
          </button>
        </form>

        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <h3 className="font-display text-base font-bold">Historique des échanges</h3>
          {tickets.length === 0 ? (
            <p className="py-6 text-sm text-[#64748B]">Aucune demande envoyée.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {tickets.map((t) => (
                <div key={t.id} className="py-3">
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span className="font-mono-tabular font-semibold">{t.reference}</span>
                    <span>{new Date(t.createdAt).toLocaleDateString('fr-FR')}</span>
                  </div>
                  <div className="mt-1 font-semibold text-[#0B1F3A] dark:text-white">
                    {t.subject}
                  </div>
                  <p className="mt-1 text-xs text-[#64748B] line-clamp-2">{t.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
