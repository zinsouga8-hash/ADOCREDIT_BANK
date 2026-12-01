import React, { useMemo, useState } from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import {
  FINANCING_STATUS_LABELS,
  PUBLIC_LOAN_STATUS_LABELS,
  TX_STATUS_LABELS,
  TX_TYPE_LABELS,
  formatMoney,
} from '../../shared/banking.ts';
import { apiRequest } from '../../services/apiClient.ts';
import type {
  BankCard,
  BankTransaction,
  FinancingRequest,
  PublicLoanRequest,
} from '../../types/api.ts';
import { StatusText } from '../StatusText.tsx';

export function AdminCardsView({
  cards,
  canWrite,
  onRefresh,
}: {
  cards: BankCard[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [feedback, setFeedback] = useState('');
  const [loadingActionId, setLoadingActionId] = useState<string | null>(null);
  const [editingLimitsId, setEditingLimitsId] = useState<string | null>(null);
  const [dailyLimit, setDailyLimit] = useState('200000');
  const [monthlyLimit, setMonthlyLimit] = useState('800000');

  const handleDecision = async (
    id: string,
    action: 'approve' | 'reject' | 'activate' | 'deactivate' | 'block' | 'unblock' | 'replace'
  ) => {
    setFeedback('');
    setLoadingActionId(`${id}:${action}`);
    try {
      await apiRequest(`/api/admin/cards/${id}/decision`, {
        method: 'POST',
        body: { action, reason: `Décision administrative : ${action}` },
      });
      await onRefresh();
      setFeedback(`Action « ${action} » appliquée à la carte et synchronisée.`);
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de mettre à jour la carte.');
    } finally {
      setLoadingActionId(null);
    }
  };

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLimitsId) return;
    setFeedback('');
    setLoadingActionId(`${editingLimitsId}:limits`);
    try {
      await apiRequest(`/api/admin/cards/${editingLimitsId}/limits`, {
        method: 'PATCH',
        body: { dailyLimit: Number(dailyLimit), monthlyLimit: Number(monthlyLimit) },
      });
      setEditingLimitsId(null);
      await onRefresh();
      setFeedback('Plafonds de carte mis à jour.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier les plafonds.');
    } finally {
      setLoadingActionId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Gestion des cartes bancaires ({cards.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Approuvez, activez, bloquez, débloquez ou modifiez les plafonds autorisés.
        </p>
      </div>

      {feedback && (
        <div className="sticky top-2 z-30 flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-xs font-medium text-[#0B1F3A] shadow-sm sm:text-sm dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            aria-label="Fermer la notification"
            className="shrink-0 rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {editingLimitsId && (
        <form
          onSubmit={handleSaveLimits}
          className="grid grid-cols-1 gap-3 rounded-lg border border-[#0B1F3A] bg-[#F4F6F9] p-4 sm:grid-cols-4 dark:bg-[#142D4E]"
        >
          <input
            type="number"
            min="100"
            required
            value={dailyLimit}
            onChange={(e) => setDailyLimit(e.target.value)}
            placeholder="Plafond jour"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <input
            type="number"
            min="100"
            required
            value={monthlyLimit}
            onChange={(e) => setMonthlyLimit(e.target.value)}
            placeholder="Plafond mois"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Enregistrer plafonds
          </button>
          <button
            type="button"
            onClick={() => setEditingLimitsId(null)}
            className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
          >
            Annuler
          </button>
        </form>
      )}

      {/* Mobile stacked cards for Cards */}
      <div className="space-y-3 md:hidden">
        {cards.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucune carte bancaire enregistrée.
          </div>
        ) : (
          cards.map((c) => {
            const isBusy = loadingActionId?.startsWith(`${c.id}:`);
            return (
              <div
                key={c.id}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[#64748B]">{c.ownerLabel}</div>
                    <div className="font-mono-tabular text-xs font-bold text-[#0B1F3A] dark:text-white">
                      {c.maskedPanSim}
                    </div>
                    <div className="text-xs text-[#64748B]">{c.tierLabel}</div>
                  </div>
                  <StatusText status={c.status} />
                </div>

                <div className="border-y border-slate-100 py-2 font-mono-tabular text-xs text-[#64748B] dark:border-slate-800">
                  Plafonds (J / M) : {(c.dailyLimitCents / 100).toLocaleString('fr-FR')} /{' '}
                  {(c.monthlyLimitCents / 100).toLocaleString('fr-FR')}
                </div>

                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    {c.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(c.id, 'approve')}
                          className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          Approuver
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(c.id, 'reject')}
                          className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          Refuser
                        </button>
                      </>
                    )}
                    {c.status === 'active' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(c.id, 'block')}
                          className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          Bloquer
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(c.id, 'deactivate')}
                          className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          Inactiver
                        </button>
                      </>
                    )}
                    {c.status === 'blocked' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(c.id, 'unblock')}
                        className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Débloquer
                      </button>
                    )}
                    {c.status === 'deactivated' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(c.id, 'activate')}
                        className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Activer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLimitsId(c.id);
                        setDailyLimit(String(c.dailyLimitCents / 100));
                        setMonthlyLimit(String(c.monthlyLimitCents / 100));
                      }}
                      className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                    >
                      Plafonds
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop table for Cards */}
      <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full min-w-[700px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
            <tr>
              <th className="px-4 py-3 font-medium">Titulaire</th>
              <th className="px-4 py-3 font-medium">Carte</th>
              <th className="px-4 py-3 font-medium">Plafonds (J / M)</th>
              <th className="px-4 py-3 font-medium">Statut</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {cards.map((c) => {
              const isBusy = loadingActionId?.startsWith(`${c.id}:`);
              return (
                <tr key={c.id}>
                  <td className="px-4 py-3 text-xs font-medium">{c.ownerLabel}</td>
                  <td className="px-4 py-3">
                    <div className="font-mono-tabular text-xs font-bold">{c.maskedPanSim}</div>
                    <div className="text-xs text-[#64748B]">{c.tierLabel}</div>
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs">
                    {(c.dailyLimitCents / 100).toLocaleString('fr-FR')} /{' '}
                    {(c.monthlyLimitCents / 100).toLocaleString('fr-FR')}
                  </td>
                  <td className="px-4 py-3">
                    <StatusText status={c.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canWrite && (
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {c.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(c.id, 'approve')}
                              className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              Approuver
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(c.id, 'reject')}
                              className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              Refuser
                            </button>
                          </>
                        )}
                        {c.status === 'active' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(c.id, 'block')}
                              className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              Bloquer
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(c.id, 'deactivate')}
                              className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              Inactiver
                            </button>
                          </>
                        )}
                        {c.status === 'blocked' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDecision(c.id, 'unblock')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            Débloquer
                          </button>
                        )}
                        {c.status === 'deactivated' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDecision(c.id, 'activate')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            Activer
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLimitsId(c.id);
                            setDailyLimit(String(c.dailyLimitCents / 100));
                            setMonthlyLimit(String(c.monthlyLimitCents / 100));
                          }}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                        >
                          Plafonds
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminTransactionsView({
  transactions,
  canWrite,
  onRefresh,
}: {
  transactions: BankTransaction[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [feedback, setFeedback] = useState('');
  const [loadingTxId, setLoadingTxId] = useState<string | null>(null);

  const clientOptions = useMemo(() => {
    const labels = new Set<string>();
    transactions.forEach((t) => {
      if (t.ownerLabel) labels.add(t.ownerLabel);
    });
    return Array.from(labels).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [transactions]);

  const filtered = transactions.filter((t) => {
    const q = query.trim().toLowerCase();
    const matchText =
      !q ||
      t.reference.toLowerCase().includes(q) ||
      (t.ownerLabel || '').toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      (t.beneficiaryFullName || '').toLowerCase().includes(q) ||
      (t.iban || '').toLowerCase().includes(q);
    const matchStatus = statusFilter === 'all' || t.status === statusFilter;
    const matchClient = clientFilter === 'all' || (t.ownerLabel || '') === clientFilter;

    const txDay = t.createdAt.slice(0, 10);
    const matchDateFrom = !dateFrom || txDay >= dateFrom;
    const matchDateTo = !dateTo || txDay <= dateTo;

    const amountMajor = t.amountCents / 100;
    const parsedMin = minAmount.trim() !== '' ? Number(minAmount) : null;
    const parsedMax = maxAmount.trim() !== '' ? Number(maxAmount) : null;
    const matchMin = parsedMin === null || (!Number.isNaN(parsedMin) && amountMajor >= parsedMin);
    const matchMax = parsedMax === null || (!Number.isNaN(parsedMax) && amountMajor <= parsedMax);

    return matchText && matchStatus && matchClient && matchDateFrom && matchDateTo && matchMin && matchMax;
  });

  const resetFilters = () => {
    setQuery('');
    setStatusFilter('all');
    setClientFilter('all');
    setDateFrom('');
    setDateTo('');
    setMinAmount('');
    setMaxAmount('');
  };

  const handleDecision = async (id: string, decision: 'approve' | 'reject' | 'cancel') => {
    setFeedback('');
    setLoadingTxId(id);
    try {
      const noteMap = {
        approve: 'Opération approuvée par l’administration',
        reject: 'Opération refusée par l’administration',
        cancel: 'Opération annulée par l’administration',
      };
      await apiRequest(`/api/admin/transactions/${id}/decision`, {
        method: 'POST',
        body: { decision, note: noteMap[decision] },
      });
      await onRefresh();
      setFeedback(`Décision « ${decision} » appliquée à la transaction et synchronisée.`);
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de traiter la transaction.');
    } finally {
      setLoadingTxId(null);
    }
  };

  const handleRegularize = async (id: string) => {
    setFeedback('');
    setLoadingTxId(id);
    try {
      await apiRequest(`/api/admin/transactions/${id}/regularize`, {
        method: 'POST',
        body: { reason: 'Écriture de régularisation administrative' },
      });
      await onRefresh();
      setFeedback('Nouvelle écriture de régularisation émise (opération originale conservée).');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de régulariser la transaction.');
    } finally {
      setLoadingTxId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Supervision des transactions ({filtered.length} / {transactions.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Filtrez par statut, client, date ou montant ; approuvez, refusez, annulez ou régularisez les opérations.
        </p>
      </div>

      {feedback && (
        <div className="sticky top-2 z-30 flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-xs font-medium text-[#0B1F3A] shadow-sm sm:text-sm dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            aria-label="Fermer la notification"
            className="shrink-0 rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Référence, bénéficiaire, IBAN, libellé..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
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
          </select>
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            <option value="all">Tous les clients</option>
            {clientOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Date min.</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Date max.</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Montant min.</label>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Montant max.</label>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Illimité"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Réinitialiser</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile stacked cards for Transactions */}
      <div className="space-y-3 md:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucune transaction ne correspond aux critères sélectionnés.
          </div>
        ) : (
          filtered.map((t) => {
            const isBusy = loadingTxId === t.id;
            return (
              <div
                key={t.id}
                className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono-tabular text-xs font-bold text-[#0B1F3A] dark:text-white">
                      {t.reference}
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      {new Date(t.createdAt).toLocaleString('fr-FR')}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono-tabular text-sm font-bold text-[#0B1F3A] dark:text-white">
                      {formatMoney(t.amountCents, t.currency)}
                    </div>
                    <StatusText status={t.status} />
                  </div>
                </div>

                <div className="border-y border-slate-100 py-2 text-xs dark:border-slate-800">
                  <div className="font-semibold text-[#0B1F3A] dark:text-white">
                    {t.ownerLabel} · {TX_TYPE_LABELS[t.operationType]}
                  </div>
                  <div className="text-[#64748B]">{t.description}</div>
                  {(t.beneficiaryFullName || t.iban) && (
                    <div className="mt-1 break-all text-[11px] text-[#64748B] dark:text-slate-300">
                      {t.beneficiaryFullName ? `${t.beneficiaryFullName} ` : ''}
                      {t.iban ? `· ${t.iban}` : ''}
                    </div>
                  )}
                  {t.verificationState && t.status !== 'completed' && (
                    <div className="mt-1 font-mono-tabular text-[11px] font-semibold">
                      Progression : {t.verificationState.progressPercent} %
                    </div>
                  )}
                </div>

                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    {(t.status === 'pending' || t.status === 'processing') && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(t.id, 'approve')}
                          className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          Approuver
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(t.id, 'reject')}
                          className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          Refuser
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(t.id, 'cancel')}
                          className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          Annuler
                        </button>
                      </>
                    )}
                    {t.status === 'completed' &&
                      !t.reversedByTxId &&
                      t.operationType !== 'regularization' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRegularize(t.id)}
                          className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          Régulariser
                        </button>
                      )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop table for Transactions */}
      <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full min-w-[780px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
            <tr>
              <th className="px-4 py-3 font-medium">Référence</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Opération &amp; Détails</th>
              <th className="px-4 py-3 font-medium">Statut</th>
              <th className="px-4 py-3 text-right font-medium">Montant</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#64748B]">
                  Aucune transaction ne correspond aux critères sélectionnés.
                </td>
              </tr>
            ) : (
              filtered.map((t) => {
                const isBusy = loadingTxId === t.id;
                return (
                  <tr key={t.id}>
                    <td className="px-4 py-3">
                      <div className="font-mono-tabular text-xs font-semibold">{t.reference}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {new Date(t.createdAt).toLocaleString('fr-FR')}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">{t.ownerLabel}</td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-semibold">{TX_TYPE_LABELS[t.operationType]}</div>
                      <div className="text-xs text-[#64748B]">{t.description}</div>
                      {(t.beneficiaryFullName || t.bankName || t.iban || t.bicSwift) && (
                        <div className="mt-1 space-y-0.5 text-[11px] text-[#64748B] dark:text-slate-300">
                          {t.beneficiaryFullName && (
                            <div>
                              {t.beneficiaryFullName}
                              {t.bankName ? ` · ${t.bankName}` : ''}
                              {t.bankCountry ? ` (${t.bankCountry})` : ''}
                            </div>
                          )}
                          {(t.iban || t.bicSwift) && (
                            <div className="font-mono-tabular">
                              {t.iban ? `IBAN ${t.iban}` : ''}
                              {t.iban && t.bicSwift ? ' · ' : ''}
                              {t.bicSwift ? `BIC ${t.bicSwift}` : ''}
                            </div>
                          )}
                        </div>
                      )}
                      {t.reviewNote && (
                        <div className="mt-1 text-[11px] text-[#64748B]">Note : {t.reviewNote}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={t.status} />
                      {t.verificationState && t.status !== 'completed' && (
                        <div className="mt-1 font-mono-tabular text-[11px] font-semibold text-[#0B1F3A] dark:text-slate-200">
                          Progression : {t.verificationState.progressPercent} %
                        </div>
                      )}
                      {t.pendingReason && (
                        <div className="mt-0.5 text-[11px] text-[#64748B]">{t.pendingReason}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-tabular font-semibold">
                      {formatMoney(t.amountCents, t.currency)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canWrite && (
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {(t.status === 'pending' || t.status === 'processing') && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDecision(t.id, 'approve')}
                                className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                Approuver
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDecision(t.id, 'reject')}
                                className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                              >
                                Refuser
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDecision(t.id, 'cancel')}
                                className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                              >
                                Annuler
                              </button>
                            </>
                          )}
                          {t.status === 'completed' &&
                            !t.reversedByTxId &&
                            t.operationType !== 'regularization' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRegularize(t.id)}
                                className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                              >
                                Régulariser
                              </button>
                            )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminFinancingView({
  financing,
  publicLoans,
  canWrite,
  onRefresh,
}: {
  financing: FinancingRequest[];
  publicLoans: PublicLoanRequest[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [comments, setComments] = useState<Record<string, string>>({});
  const [publicComments, setPublicComments] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const handleDecision = async (
    id: string,
    status: 'under_review' | 'approved' | 'rejected' | 'completed',
    disburseToAccount = false
  ) => {
    setFeedback('');
    setLoadingId(id);
    try {
      const res = await apiRequest<{
        creditedAmountCents?: number | null;
        creditedCurrency?: string | null;
      }>(`/api/admin/financing/${id}/decision`, {
        method: 'POST',
        body: {
          status,
          adminComment: comments[id] || `Statut mis à jour : ${FINANCING_STATUS_LABELS[status]}`,
          disburseToAccount,
        },
      });
      await onRefresh();
      if (disburseToAccount && res.creditedAmountCents && res.creditedCurrency) {
        setFeedback(
          `Financement approuvé et crédité immédiatement sur le compte du client (${formatMoney(
            res.creditedAmountCents,
            res.creditedCurrency
          )}).`
        );
      } else {
        setFeedback('Dossier de financement mis à jour.');
      }
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de mettre à jour le financement.');
    } finally {
      setLoadingId(null);
    }
  };

  const handlePublicLoanDecision = async (
    id: string,
    status: 'contacted' | 'approved' | 'rejected'
  ) => {
    setFeedback('');
    setLoadingId(`pub:${id}`);
    try {
      const res = await apiRequest<{ message?: string }>(`/api/admin/public-loans/${id}/decision`, {
        method: 'POST',
        body: {
          status,
          adminComment:
            publicComments[id]?.trim() ||
            `Statut visiteur mis à jour : ${PUBLIC_LOAN_STATUS_LABELS[status]}`,
        },
      });
      await onRefresh();
      setFeedback(res.message || 'Demande visiteur mise à jour.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de mettre à jour la demande visiteur.');
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Gestion des demandes de financement ({financing.length + publicLoans.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Examinez les demandes publiques des visiteurs sans compte ainsi que les dossiers de financement des clients.
        </p>
      </div>

      {feedback && (
        <div className="sticky top-2 z-30 flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-xs font-medium text-[#0B1F3A] shadow-sm sm:text-sm dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            aria-label="Fermer la notification"
            className="shrink-0 rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Demandes publiques visiteurs (sans compte client) */}
      <section className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
            Demandes de prêt visiteurs — sans compte client ({publicLoans.length})
          </h3>
          <p className="text-xs text-[#64748B]">
            Demandes transmises directement depuis le simulateur de la page d’accueil avec e-mail et téléphone de rappel.
          </p>
        </div>

        {publicLoans.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucune demande visiteur enregistrée pour le moment.
          </div>
        ) : (
          <div className="space-y-4">
            {publicLoans.map((p) => {
              const isBusy = loadingId === `pub:${p.id}`;
              const whatsappDigits = p.phone.replace(/\D/g, '');
              return (
                <div
                  key={p.id}
                  className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono-tabular text-xs text-[#64748B]">
                        {p.reference} · {p.offerTitle} · {new Date(p.createdAt).toLocaleString('fr-FR')}
                      </div>
                      <div className="mt-0.5 font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                        {p.fullName} — {formatMoney(p.amountCents, p.currency)} sur {p.durationMonths} mois
                      </div>
                      <div className="mt-1 font-mono-tabular text-xs text-[#64748B]">
                        Mensualité estimée : {formatMoney(p.estimatedMonthlyCents, p.currency)} / mois (taux d’intérêt {p.annualRatePercent.toFixed(2).replace('.', ',')} %) · Revenu mensuel déclaré : {formatMoney(p.monthlyIncomeCents ?? 0, p.currency)} / mois
                      </div>
                    </div>
                    <StatusText status={p.status} customLabel={PUBLIC_LOAN_STATUS_LABELS[p.status]} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-[#F4F6F9]/80 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-[#060F1D]/60">
                    <span className="font-semibold text-[#0B1F3A] dark:text-white">Coordonnées :</span>
                    <a
                      href={`mailto:${p.email}`}
                      className="break-all font-mono-tabular font-medium text-[#0B1F3A] underline hover:opacity-80 dark:text-slate-200"
                    >
                      {p.email}
                    </a>
                    <span aria-hidden="true">·</span>
                    <a
                      href={`tel:${p.phone}`}
                      className="font-mono-tabular font-medium text-[#0B1F3A] underline hover:opacity-80 dark:text-slate-200"
                    >
                      {p.phone}
                    </a>
                    {whatsappDigits.length >= 8 && (
                      <a
                        href={`https://wa.me/${whatsappDigits}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                      >
                        Contacter WhatsApp
                      </a>
                    )}
                  </div>

                  {p.message && (
                    <div className="text-xs text-[#0B1F3A] dark:text-slate-200">
                      <span className="font-semibold">Précisions du visiteur :</span> {p.message}
                    </div>
                  )}

                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        placeholder="Note de suivi administratif..."
                        value={publicComments[p.id] ?? p.adminComment}
                        onChange={(e) =>
                          setPublicComments((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        className="w-full min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:min-w-[200px] dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handlePublicLoanDecision(p.id, 'contacted')}
                        className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] disabled:opacity-60 dark:border-slate-700"
                      >
                        Client contacté
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handlePublicLoanDecision(p.id, 'approved')}
                        className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Pré-valider
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handlePublicLoanDecision(p.id, 'rejected')}
                        className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        Refuser
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div>
          <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
            Dossiers de financement clients ({financing.length})
          </h3>
          <p className="text-xs text-[#64748B]">
            Examinez les dossiers déposés depuis les espaces clients et décaissez vers le compte associé.
          </p>
        </div>

        <div className="space-y-4">
          {financing.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
              Aucune demande de financement client soumise.
            </div>
          ) : (
            financing.map((f) => {
            const isBusy = loadingId === f.id;
            return (
              <div
                key={f.id}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono-tabular text-xs text-[#64748B]">
                      {f.reference} · {f.ownerLabel}
                    </div>
                    <div className="font-display text-lg font-bold">
                      {formatMoney(f.amountCents, f.currency)} sur {f.durationMonths} mois
                    </div>
                  </div>
                  <StatusText status={f.status} customLabel={FINANCING_STATUS_LABELS[f.status]} />
                </div>
                <div className="text-sm text-[#0B1F3A] dark:text-slate-200">
                  <span className="font-semibold">Motif :</span> {f.purpose} ·{' '}
                  <span className="font-semibold">Profession :</span> {f.employmentInfo} (Revenu mensuel déclaré :{' '}
                  {formatMoney(f.monthlyIncomeCents, f.currency)}/mois)
                </div>

                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    {f.status === 'approved' || f.status === 'completed' || f.status === 'rejected' ? (
                      <span className="text-xs font-semibold text-[#64748B] dark:text-slate-300">
                        Décision définitive enregistrée ({FINANCING_STATUS_LABELS[f.status]}).
                      </span>
                    ) : (
                      <>
                        <input
                          type="text"
                          placeholder="Commentaire administratif..."
                          value={comments[f.id] ?? f.adminComment}
                          onChange={(e) => setComments((prev) => ({ ...prev, [f.id]: e.target.value }))}
                          className="w-full min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:min-w-[200px] dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                        {f.status !== 'under_review' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDecision(f.id, 'under_review')}
                            className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] disabled:opacity-60 dark:border-slate-700"
                          >
                            Mettre à l’examen
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(f.id, 'approved', true)}
                          className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {isBusy ? 'Traitement...' : 'Approuver & Verser'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDecision(f.id, 'rejected')}
                          className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          Refuser
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
        </div>
      </section>
    </div>
  );
}
