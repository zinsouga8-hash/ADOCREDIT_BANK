import React, { useState } from 'react';
import { Search } from 'lucide-react';
import {
  FINANCING_STATUS_LABELS,
  TRANSFER_VERIFICATION_STEP_CONFIG,
  TX_STATUS_LABELS,
  TX_TYPE_LABELS,
  formatMoney,
} from '../../shared/banking.ts';
import { apiRequest } from '../../services/apiClient.ts';
import type { BankCard, BankTransaction, FinancingRequest } from '../../types/api.ts';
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
  const [editingLimitsId, setEditingLimitsId] = useState<string | null>(null);
  const [dailyLimit, setDailyLimit] = useState('200000');
  const [monthlyLimit, setMonthlyLimit] = useState('800000');

  const handleDecision = async (
    id: string,
    action: 'approve' | 'reject' | 'activate' | 'deactivate' | 'block' | 'unblock' | 'replace'
  ) => {
    setFeedback('');
    try {
      await apiRequest(`/api/admin/cards/${id}/decision`, {
        method: 'POST',
        body: { action, reason: `Décision administrative : ${action}` },
      });
      await onRefresh();
      setFeedback(`Action « ${action} » appliquée à la carte.`);
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLimitsId) return;
    await apiRequest(`/api/admin/cards/${editingLimitsId}/limits`, {
      method: 'PATCH',
      body: { dailyLimit: Number(dailyLimit), monthlyLimit: Number(monthlyLimit) },
    });
    setEditingLimitsId(null);
    await onRefresh();
    setFeedback('Plafonds de carte mis à jour.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Gestion des cartes bancaires ({cards.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Approuvez les demandes, bloquez ou modifiez les plafonds autorisés.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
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
            className="rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
          >
            Enregistrer plafonds
          </button>
          <button
            type="button"
            onClick={() => setEditingLimitsId(null)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600"
          >
            Annuler
          </button>
        </form>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full text-left text-sm">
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
            {cards.map((c) => (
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
                            onClick={() => handleDecision(c.id, 'approve')}
                            className="rounded bg-[#0B1F3A] px-2.5 py-1 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
                          >
                            Approuver
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(c.id, 'reject')}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700"
                          >
                            Refuser
                          </button>
                        </>
                      )}
                      {c.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleDecision(c.id, 'block')}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700"
                        >
                          Bloquer
                        </button>
                      )}
                      {c.status === 'blocked' && (
                        <button
                          type="button"
                          onClick={() => handleDecision(c.id, 'unblock')}
                          className="rounded bg-[#0B1F3A] px-2.5 py-1 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
                        >
                          Débloquer
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLimitsId(c.id);
                          setDailyLimit(String(c.dailyLimitCents / 100));
                          setMonthlyLimit(String(c.monthlyLimitCents / 100));
                        }}
                        className="rounded border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700"
                      >
                        Plafonds
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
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
  const [feedback, setFeedback] = useState('');

  const filtered = transactions.filter((t) => {
    const q = query.toLowerCase();
    const matchText =
      !q ||
      t.reference.toLowerCase().includes(q) ||
      (t.ownerLabel || '').toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q);
    const matchStatus = statusFilter === 'all' || t.status === statusFilter;
    return matchText && matchStatus;
  });

  const handleDecision = async (id: string, decision: 'approve' | 'reject') => {
    setFeedback('');
    try {
      await apiRequest(`/api/admin/transactions/${id}/decision`, {
        method: 'POST',
        body: { decision, note: `Décision ${decision} par l’administration` },
      });
      await onRefresh();
      setFeedback('Décision sur la transaction appliquée.');
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleRegularize = async (id: string) => {
    setFeedback('');
    try {
      await apiRequest(`/api/admin/transactions/${id}/regularize`, {
        method: 'POST',
        body: { reason: 'Écriture de régularisation administrative' },
      });
      await onRefresh();
      setFeedback('Nouvelle écriture de régularisation émise (opération originale conservée).');
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Supervision des transactions ({transactions.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Validez les opérations en attente ou émettez des écritures de régularisation traçables.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Référence, client ou libellé..."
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
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
            <tr>
              <th className="px-4 py-3 font-medium">Référence</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Opération</th>
              <th className="px-4 py-3 font-medium">Statut</th>
              <th className="px-4 py-3 text-right font-medium">Montant</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((t) => (
              <tr key={t.id}>
                <td className="px-4 py-3 font-mono-tabular text-xs font-semibold">{t.reference}</td>
                <td className="px-4 py-3 text-xs">{t.ownerLabel}</td>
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
                  {t.verificationCodes && (
                    <div className="mt-2 rounded border border-slate-200 bg-[#F4F6F9] p-2 text-[11px] dark:border-slate-700 dark:bg-[#142D4E]">
                      <div className="font-semibold text-[#0B1F3A] dark:text-white">
                        Codes de vérification transfert ({t.verificationState?.progressPercent ?? 70} %) :
                      </div>
                      <div
                        data-no-translate="true"
                        className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono-tabular text-[#0B1F3A] dark:text-slate-100"
                      >
                        <span>CAT : {t.verificationCodes.catCode}</span>
                        <span>COT : {t.verificationCodes.cotCode}</span>
                        <span>IMPÔT : {t.verificationCodes.taxCode}</span>
                        <span>CFT : {t.verificationCodes.cftCode}</span>
                      </div>
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  <StatusText status={t.status} />
                  {t.verificationState && t.status !== 'completed' && (
                    <div className="mt-0.5 font-mono-tabular text-[11px] font-semibold text-[#0B1F3A] dark:text-slate-200">
                      Progression : {t.verificationState.progressPercent} % ·{' '}
                      {t.verificationState.step !== 'completed'
                        ? `Attente ${TRANSFER_VERIFICATION_STEP_CONFIG[t.verificationState.step].shortName}`
                        : 'Finalisé'}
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
                    <div className="inline-flex gap-1.5">
                      {(t.status === 'pending' || t.status === 'processing') && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecision(t.id, 'approve')}
                            className="rounded bg-[#0B1F3A] px-2.5 py-1 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
                          >
                            Approuver
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(t.id, 'reject')}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700"
                          >
                            Refuser
                          </button>
                        </>
                      )}
                      {t.status === 'completed' && !t.reversedByTxId && t.operationType !== 'regularization' && (
                        <button
                          type="button"
                          onClick={() => handleRegularize(t.id)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700"
                        >
                          Régulariser
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminFinancingView({
  financing,
  canWrite,
  onRefresh,
}: {
  financing: FinancingRequest[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [comments, setComments] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');

  const handleDecision = async (
    id: string,
    status: 'under_review' | 'approved' | 'rejected' | 'completed',
    disburseToAccount = false
  ) => {
    setFeedback('');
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
      setFeedback(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Gestion des demandes de financement ({financing.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Examinez les dossiers de financement, commentez et validez ou refusez les demandes.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      <div className="space-y-4">
        {financing.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucune demande de financement soumise.
          </div>
        ) : (
          financing.map((f) => (
            <div
              key={f.id}
              className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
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
                        className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                      {f.status !== 'under_review' && (
                        <button
                          type="button"
                          onClick={() => handleDecision(f.id, 'under_review')}
                          className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
                        >
                          Mettre à l’examen
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDecision(f.id, 'approved', true)}
                        className="rounded bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
                      >
                        Approuver & Verser
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(f.id, 'rejected')}
                        className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
                      >
                        Refuser
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
