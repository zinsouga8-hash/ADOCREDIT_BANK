import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  MinusCircle,
  Package,
  PlusCircle,
  RotateCcw,
  Search,
  Settings,
  X,
} from 'lucide-react';
import {
  CARD_DELIVERY_STEPS,
  CARD_TX_TYPE_LABELS,
  CURRENCY_LIST,
  CurrencyCode,
  FINANCING_STATUS_LABELS,
  PUBLIC_LOAN_STATUS_LABELS,
  TX_STATUS_LABELS,
  TX_TYPE_LABELS,
  convertCents,
  formatMoney,
} from '../../shared/banking.ts';
import { apiRequest } from '../../services/apiClient.ts';
import type {
  BankAccount,
  BankCard,
  BankTransaction,
  CardDeliveryRequest,
  CardTransaction,
  FinancingRequest,
  PublicLoanRequest,
  UserProfile,
} from '../../types/api.ts';
import { BankCardVisual } from '../BankCardVisual.tsx';
import { StatusText } from '../StatusText.tsx';

interface CardDetailPayload {
  card: BankCard;
  owner: UserProfile | null;
  account: BankAccount | null;
  cardTransactions: CardTransaction[];
  deliveryRequest: CardDeliveryRequest | null;
}

export function AdminCardsView({
  cards,
  canWrite,
  onRefresh,
}: {
  cards: BankCard[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState(false);
  const [loadingActionId, setLoadingActionId] = useState<string | null>(null);
  const [editingLimitsId, setEditingLimitsId] = useState<string | null>(null);
  const [dailyLimit, setDailyLimit] = useState('200000');
  const [monthlyLimit, setMonthlyLimit] = useState('800000');

  // Detailed card management state
  const [managingCardId, setManagingCardId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<CardDetailPayload | null>(null);

  // Credit / Debit card balance state
  const [balanceMode, setBalanceMode] = useState<'credit' | 'debit' | null>(null);
  const [balanceStep, setBalanceStep] = useState<'form' | 'confirm'>('form');
  const [opAmount, setOpAmount] = useState('100');
  const [opCurrency, setOpCurrency] = useState<CurrencyCode>('EUR');
  const [opReason, setOpReason] = useState('');
  const [opSubmitting, setOpSubmitting] = useState(false);

  // Delivery progression note
  const [deliveryNote, setDeliveryNote] = useState('');
  const [deliveryBusy, setDeliveryBusy] = useState(false);

  const loadCardDetails = async (cardId: string) => {
    setDetailLoading(true);
    try {
      const data = await apiRequest<CardDetailPayload>(`/api/admin/cards/${cardId}/details`);
      setDetailData(data);
      setOpCurrency(data.card.accountCurrency || data.account?.currency || 'EUR');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de charger les détails de la carte.');
      setFeedbackError(true);
    } finally {
      setDetailLoading(false);
    }
  };

  const openManageCard = (cardId: string) => {
    setManagingCardId(cardId);
    setBalanceMode(null);
    setBalanceStep('form');
    setOpAmount('100');
    setOpReason('');
    setDeliveryNote('');
    setFeedback('');
    setFeedbackError(false);
    void loadCardDetails(cardId);
  };

  const handleDecision = async (
    id: string,
    action: 'approve' | 'reject' | 'activate' | 'deactivate' | 'block' | 'unblock' | 'replace'
  ) => {
    setFeedback('');
    setFeedbackError(false);
    setLoadingActionId(`${id}:${action}`);
    try {
      await apiRequest(`/api/admin/cards/${id}/decision`, {
        method: 'POST',
        body: { action, reason: `Décision administrative : ${action}` },
      });
      await onRefresh();
      if (managingCardId === id) {
        await loadCardDetails(id);
      }
      setFeedback(`Action « ${action} » appliquée à la carte et synchronisée.`);
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de mettre à jour la carte.');
      setFeedbackError(true);
    } finally {
      setLoadingActionId(null);
    }
  };

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLimitsId) return;
    setFeedback('');
    setFeedbackError(false);
    setLoadingActionId(`${editingLimitsId}:limits`);
    try {
      await apiRequest(`/api/admin/cards/${editingLimitsId}/limits`, {
        method: 'PATCH',
        body: { dailyLimit: Number(dailyLimit), monthlyLimit: Number(monthlyLimit) },
      });
      setEditingLimitsId(null);
      await onRefresh();
      if (managingCardId === editingLimitsId) {
        await loadCardDetails(editingLimitsId);
      }
      setFeedback('Plafonds de carte mis à jour.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier les plafonds.');
      setFeedbackError(true);
    } finally {
      setLoadingActionId(null);
    }
  };

  const handleConfirmBalanceOp = async () => {
    if (!detailData || !balanceMode || opSubmitting) return;
    const parsedAmt = Number(opAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setFeedback('Veuillez saisir un montant strictement positif.');
      setFeedbackError(true);
      return;
    }
    if (opReason.trim().length < 2) {
      setFeedback('Veuillez saisir un motif ou commentaire.');
      setFeedbackError(true);
      return;
    }

    setOpSubmitting(true);
    setFeedback('');
    setFeedbackError(false);
    try {
      await apiRequest(`/api/admin/cards/${detailData.card.id}/balance`, {
        method: 'POST',
        body: {
          direction: balanceMode,
          amount: parsedAmt,
          currency: opCurrency,
          reason: opReason.trim(),
        },
      });
      setBalanceMode(null);
      setBalanceStep('form');
      setOpReason('');
      await Promise.all([loadCardDetails(detailData.card.id), onRefresh()]);
      setFeedback(
        balanceMode === 'credit'
          ? 'Carte créditée avec succès et synchronisée en temps réel.'
          : 'Carte débitée avec succès et synchronisée en temps réel.'
      );
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de mettre à jour le solde de la carte.');
      setFeedbackError(true);
    } finally {
      setOpSubmitting(false);
    }
  };

  const handleAdvanceDelivery = async (stepNumber: number) => {
    if (!detailData || deliveryBusy) return;
    setDeliveryBusy(true);
    setFeedback('');
    setFeedbackError(false);
    try {
      await apiRequest(`/api/admin/cards/${detailData.card.id}/delivery/advance`, {
        method: 'POST',
        body: {
          stepNumber,
          trackingNote: deliveryNote.trim() || undefined,
        },
      });
      setDeliveryNote('');
      await Promise.all([loadCardDetails(detailData.card.id), onRefresh()]);
      setFeedback(`Suivi de livraison mis à jour à l’étape ${stepNumber}/6.`);
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de mettre à jour le suivi de livraison.');
      setFeedbackError(true);
    } finally {
      setDeliveryBusy(false);
    }
  };

  const filteredCards = useMemo(() => {
    return cards.filter((c) => {
      const q = query.trim().toLowerCase();
      const matchText =
        !q ||
        (c.ownerName || '').toLowerCase().includes(q) ||
        (c.ownerEmail || '').toLowerCase().includes(q) ||
        (c.ownerLabel || '').toLowerCase().includes(q) ||
        (c.accountNumber || '').toLowerCase().includes(q) ||
        (c.ibanSim || '').toLowerCase().includes(q) ||
        c.maskedPanSim.toLowerCase().includes(q) ||
        c.tierLabel.toLowerCase().includes(q);
      const matchStatus = statusFilter === 'all' || c.status === statusFilter;
      return matchText && matchStatus;
    });
  }, [cards, query, statusFilter]);

  // ---------------------------------------------------------------------------
  // DETAILED CARD MANAGEMENT VIEW ("Gérer")
  // ---------------------------------------------------------------------------
  if (managingCardId) {
    const managedCard = detailData?.card || cards.find((c) => c.id === managingCardId) || null;
    const cardCurrency = managedCard?.accountCurrency || detailData?.account?.currency || 'EUR';
    const cardTransactions = detailData?.cardTransactions || [];
    const delivery = detailData?.deliveryRequest || managedCard?.deliveryRequest || null;

    const rawOpCents = Math.round((Number(opAmount) || 0) * 100);
    const convertedOpCents =
      rawOpCents > 0
        ? convertCents(rawOpCents, opCurrency, cardCurrency).convertedCents
        : 0;
    const insufficientForDebit =
      balanceMode === 'debit' &&
      managedCard !== null &&
      convertedOpCents > (managedCard.balanceCents || 0);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setManagingCardId(null);
              setDetailData(null);
              setBalanceMode(null);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Retour à la liste des cartes</span>
          </button>

          {managedCard && (
            <div className="flex items-center gap-2">
              <StatusText status={managedCard.status} />
              <span className="font-mono-tabular text-xs font-semibold text-[#64748B]">
                {managedCard.cardUid}
              </span>
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium sm:text-sm ${
              feedbackError
                ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
                : 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
            }`}
          >
            <span>{feedback}</span>
            <button type="button" onClick={() => setFeedback('')} aria-label="Fermer">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {detailLoading && !detailData ? (
          <div className="h-48 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        ) : managedCard ? (
          <>
            {/* Top summary: Card Visual + Requester & Account Info */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-5">
                <BankCardVisual card={managedCard} currency={cardCurrency} />
                <div className="rounded-xl border border-slate-200 bg-[#F4F6F9] p-4 dark:border-slate-800 dark:bg-[#142D4E]/60">
                  <div className="text-xs font-medium text-[#64748B] dark:text-slate-300">
                    Solde disponible de la carte
                  </div>
                  <div className="mt-1 font-mono-tabular text-2xl font-bold text-[#0B1F3A] dark:text-white">
                    {formatMoney(managedCard.balanceCents || 0, cardCurrency)}
                  </div>
                  <div className="mt-1 font-mono-tabular text-[11px] text-[#64748B] dark:text-slate-300">
                    Plafonds (J / M) : {(managedCard.dailyLimitCents / 100).toLocaleString('fr-FR')} /{' '}
                    {(managedCard.monthlyLimitCents / 100).toLocaleString('fr-FR')} {cardCurrency}
                  </div>
                </div>
              </div>

              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                  Informations du demandeur et du compte rattaché
                </h3>

                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <div className="text-[#64748B]">Nom et prénom</div>
                    <div className="mt-0.5 font-semibold text-[#0B1F3A] dark:text-white">
                      {managedCard.ownerName || managedCard.holderName}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Adresse e-mail</div>
                    <div className="mt-0.5 break-all font-medium text-[#0B1F3A] dark:text-white">
                      {managedCard.ownerEmail || detailData?.owner?.email || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Code client / Compte</div>
                    <div className="mt-0.5 font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                      {detailData?.owner?.clientCode || '—'} · {managedCard.accountNumber || detailData?.account?.accountNumber || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Identifiant personnalisé</div>
                    <div className="mt-0.5 break-all font-mono-tabular text-[#0B1F3A] dark:text-white">
                      {managedCard.ibanSim || detailData?.account?.ibanSim || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Type de carte</div>
                    <div className="mt-0.5 font-semibold">{managedCard.tierLabel}</div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Date de demande</div>
                    <div className="mt-0.5 font-mono-tabular">
                      {new Date(managedCard.createdAt).toLocaleString('fr-FR')}
                    </div>
                  </div>
                </div>

                {canWrite && (
                  <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="text-xs font-semibold tracking-wide text-[#64748B] uppercase">
                      Gestion du solde de la carte & statut
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBalanceMode('credit');
                          setBalanceStep('form');
                          setFeedback('');
                          setFeedbackError(false);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <PlusCircle className="h-4 w-4" />
                        <span>CRÉDITER LA CARTE</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBalanceMode('debit');
                          setBalanceStep('form');
                          setFeedback('');
                          setFeedbackError(false);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        <MinusCircle className="h-4 w-4" />
                        <span>DÉBITER LA CARTE</span>
                      </button>

                      {managedCard.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={loadingActionId !== null}
                            onClick={() => void handleDecision(managedCard.id, 'approve')}
                            className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            Approuver la demande
                          </button>
                          <button
                            type="button"
                            disabled={loadingActionId !== null}
                            onClick={() => void handleDecision(managedCard.id, 'reject')}
                            className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            Refuser
                          </button>
                        </>
                      )}
                      {managedCard.status === 'active' && (
                        <>
                          <button
                            type="button"
                            disabled={loadingActionId !== null}
                            onClick={() => void handleDecision(managedCard.id, 'deactivate')}
                            className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            Désactiver la carte
                          </button>
                          <button
                            type="button"
                            disabled={loadingActionId !== null}
                            onClick={() => void handleDecision(managedCard.id, 'block')}
                            className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            Bloquer la carte
                          </button>
                        </>
                      )}
                      {managedCard.status === 'blocked' && (
                        <button
                          type="button"
                          disabled={loadingActionId !== null}
                          onClick={() => void handleDecision(managedCard.id, 'unblock')}
                          className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Débloquer la carte
                        </button>
                      )}
                      {managedCard.status === 'deactivated' && (
                        <button
                          type="button"
                          disabled={loadingActionId !== null}
                          onClick={() => void handleDecision(managedCard.id, 'activate')}
                          className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Activer la carte
                        </button>
                      )}
                      {managedCard.status !== 'replaced' && managedCard.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={loadingActionId !== null}
                          onClick={() => void handleDecision(managedCard.id, 'replace')}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-[#F4F6F9] dark:border-slate-700"
                        >
                          Remplacer
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Credit / Debit Card Balance Interactive Form */}
            {balanceMode && canWrite && (
              <div
                className={`space-y-4 rounded-xl border p-5 ${
                  balanceMode === 'credit'
                    ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                    : 'border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                    {balanceMode === 'credit'
                      ? `CRÉDITER LA CARTE ${managedCard.maskedPanSim}`
                      : `DÉBITER LA CARTE ${managedCard.maskedPanSim}`}
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setBalanceMode(null);
                      setBalanceStep('form');
                    }}
                    className="rounded px-2.5 py-1 text-xs font-semibold text-[#64748B] hover:bg-black/5"
                  >
                    Fermer
                  </button>
                </div>

                <div className="text-xs text-[#334155] dark:text-slate-200">
                  Solde actuel de la carte :{' '}
                  <span className="font-mono-tabular font-bold">
                    {formatMoney(managedCard.balanceCents || 0, cardCurrency)}
                  </span>
                </div>

                {balanceStep === 'form' ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Montant</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={opAmount}
                          onChange={(e) => setOpAmount(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Devise</label>
                        <select
                          value={opCurrency}
                          onChange={(e) => setOpCurrency(e.target.value as CurrencyCode)}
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
                        <label className="mb-1 block text-xs font-semibold">Motif / commentaire</label>
                        <input
                          type="text"
                          value={opReason}
                          onChange={(e) => setOpReason(e.target.value)}
                          placeholder={
                            balanceMode === 'credit'
                              ? 'Ex. : Dotation carte de démonstration'
                              : 'Ex. : Régularisation débit carte'
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                    </div>

                    {insufficientForDebit && (
                      <div className="rounded-lg border border-red-400 bg-red-100 px-3.5 py-2 text-xs font-semibold text-red-900">
                        Solde disponible insuffisant sur la carte : le montant équivaut à{' '}
                        {formatMoney(convertedOpCents, cardCurrency)} alors que le solde disponible est de{' '}
                        {formatMoney(managedCard.balanceCents || 0, cardCurrency)}.
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          insufficientForDebit ||
                          !(Number(opAmount) > 0) ||
                          opReason.trim().length < 2
                        }
                        onClick={() => setBalanceStep('confirm')}
                        className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                          balanceMode === 'credit'
                            ? 'bg-emerald-600 hover:bg-emerald-700'
                            : 'bg-red-600 hover:bg-red-700'
                        }`}
                      >
                        Voir le récapitulatif →
                      </button>
                      <button
                        type="button"
                        onClick={() => setBalanceMode(null)}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium dark:border-slate-700 dark:bg-[#0B1F3A]"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 rounded-lg bg-white p-4 text-xs sm:grid-cols-4 dark:bg-[#0B1F3A]">
                      <div>
                        <div className="text-[#64748B]">Opération</div>
                        <div className="mt-0.5 font-bold">
                          {balanceMode === 'credit' ? 'Crédit carte' : 'Débit carte'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#64748B]">Montant saisi</div>
                        <div className="mt-0.5 font-mono-tabular font-bold">
                          {formatMoney(rawOpCents, opCurrency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#64748B]">Nouveau solde estimé ({cardCurrency})</div>
                        <div className="mt-0.5 font-mono-tabular font-bold">
                          {formatMoney(
                            balanceMode === 'credit'
                              ? (managedCard.balanceCents || 0) + convertedOpCents
                              : Math.max(0, (managedCard.balanceCents || 0) - convertedOpCents),
                            cardCurrency
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#64748B]">Motif</div>
                        <div className="mt-0.5 font-medium">{opReason}</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={opSubmitting || insufficientForDebit}
                        onClick={() => void handleConfirmBalanceOp()}
                        className={`rounded-lg px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${
                          balanceMode === 'credit'
                            ? 'bg-emerald-600 hover:bg-emerald-700'
                            : 'bg-red-600 hover:bg-red-700'
                        }`}
                      >
                        {opSubmitting
                          ? 'Validation...'
                          : balanceMode === 'credit'
                            ? 'Confirmer le crédit'
                            : 'Confirmer le débit'}
                      </button>
                      <button
                        type="button"
                        disabled={opSubmitting}
                        onClick={() => setBalanceStep('form')}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium dark:border-slate-700 dark:bg-[#0B1F3A]"
                      >
                        Modifier
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 6-step Card Delivery Management */}
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-[#2563EB]" />
                  <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                    Suivi d’émission et de livraison de la carte (6 étapes)
                  </h3>
                </div>
                {delivery && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono-tabular font-semibold text-[#64748B]">
                      {delivery.reference} · Étape {delivery.currentStep}/6
                    </span>
                    <StatusText status={delivery.status} />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(delivery?.steps || []).map((st) => {
                  const isDone = st.status === 'completed';
                  const isCurrent = st.status === 'in_progress';
                  return (
                    <div
                      key={st.id}
                      className={`rounded-lg border p-3 text-xs ${
                        isDone
                          ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                          : isCurrent
                            ? 'border-blue-300 bg-blue-50/70 dark:border-blue-800 dark:bg-blue-950/30'
                            : 'border-slate-200 bg-[#F4F6F9]/50 dark:border-slate-800 dark:bg-[#0B1F3A]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-semibold">
                        <span>
                          {st.stepNumber}. {st.title}
                        </span>
                        {isDone && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                      </div>
                      <p className="mt-1 text-[11px] text-[#64748B] dark:text-slate-300">
                        {st.description}
                      </p>
                      {canWrite && (
                        <button
                          type="button"
                          disabled={deliveryBusy}
                          onClick={() => void handleAdvanceDelivery(st.stepNumber)}
                          className="mt-2 rounded bg-[#2563EB] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                        >
                          Définir étape {st.stepNumber}
                        </button>
                      )}
                    </div>
                  );
                })}
                {(!delivery || delivery.steps.length === 0) &&
                  CARD_DELIVERY_STEPS.map((st) => (
                    <div
                      key={st.key}
                      className="rounded-lg border border-slate-200 bg-[#F4F6F9]/50 p-3 text-xs dark:border-slate-800 dark:bg-[#0B1F3A]"
                    >
                      <div className="font-semibold">
                        {st.stepNumber}. {st.label}
                      </div>
                      <p className="mt-1 text-[11px] text-[#64748B]">{st.description}</p>
                      {canWrite && (
                        <button
                          type="button"
                          disabled={deliveryBusy}
                          onClick={() => void handleAdvanceDelivery(st.stepNumber)}
                          className="mt-2 rounded bg-[#2563EB] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                        >
                          Définir étape {st.stepNumber}
                        </button>
                      )}
                    </div>
                  ))}
              </div>

              {canWrite && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                    placeholder="Note de suivi facultative avant mise à jour d’étape..."
                    className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                  />
                  {delivery && delivery.currentStep < 6 && (
                    <button
                      type="button"
                      disabled={deliveryBusy}
                      onClick={() => void handleAdvanceDelivery(delivery.currentStep + 1)}
                      className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      Passer à l’étape {delivery.currentStep + 1}/6
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Card Operations History */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
              <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                Opérations sur la carte ({cardTransactions.length})
              </h3>
              {cardTransactions.length === 0 ? (
                <div className="py-4 text-xs text-[#64748B]">
                  Aucune opération enregistrée sur cette carte.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-[#F4F6F9] text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Référence</th>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Type & Motif</th>
                        <th className="px-3 py-2 font-medium">Statut</th>
                        <th className="px-3 py-2 text-right font-medium">Montant</th>
                        <th className="px-3 py-2 text-right font-medium">Solde après</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {cardTransactions.map((ct) => (
                        <tr key={ct.id}>
                          <td className="px-3 py-2.5 font-mono-tabular font-semibold">{ct.reference}</td>
                          <td className="px-3 py-2.5 font-mono-tabular text-[#64748B]">
                            {new Date(ct.createdAt).toLocaleString('fr-FR')}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-[#0B1F3A] dark:text-white">
                              {CARD_TX_TYPE_LABELS[ct.operationType]}
                            </div>
                            <div className="text-[#64748B]">
                              {ct.description}
                              {ct.reason ? ` — ${ct.reason}` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusText status={ct.status} />
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono-tabular font-bold ${
                              ct.direction === 'credit'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {ct.direction === 'credit' ? '+' : '-'}
                            {formatMoney(ct.amountCents, ct.currency)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tabular">
                            {formatMoney(ct.balanceAfterCents, ct.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-slate-200 p-6 text-center text-sm text-[#64748B]">
            Carte introuvable.
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // MAIN CARDS & CARD REQUESTS LIST VIEW
  // ---------------------------------------------------------------------------
  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Cartes bancaires & demandes ({filteredCards.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Identifiez le demandeur, consultez les soldes, approuvez, activez, désactivez, bloquez ou gérez les crédits/débits et livraisons.
        </p>
      </div>

      {feedback && (
        <div
          className={`sticky top-2 z-30 flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium shadow-sm sm:text-sm ${
            feedbackError
              ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
              : 'border-slate-300 bg-[#F4F6F9] text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white'
          }`}
        >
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher par client, e-mail, compte, IBAN ou carte..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
        >
          <option value="all">Tous les statuts</option>
          <option value="pending">En attente</option>
          <option value="active">Active</option>
          <option value="deactivated">Inactive / Désactivée</option>
          <option value="blocked">Bloquée</option>
          <option value="rejected">Refusée</option>
          <option value="replaced">Remplacée</option>
        </select>
      </div>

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
        {filteredCards.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucune carte bancaire enregistrée.
          </div>
        ) : (
          filteredCards.map((c) => {
            const isBusy = loadingActionId?.startsWith(`${c.id}:`);
            const cardCurrency = c.accountCurrency || 'EUR';
            return (
              <div
                key={c.id}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-[#0B1F3A] dark:text-white">
                      {c.ownerName || c.ownerLabel}
                    </div>
                    <div className="truncate text-[11px] text-[#64748B]">{c.ownerEmail}</div>
                    <div className="mt-0.5 font-mono-tabular text-[11px] text-[#64748B]">
                      Compte {c.accountNumber || '—'} · {new Date(c.createdAt).toLocaleDateString('fr-FR')}
                    </div>
                  </div>
                  <StatusText status={c.status} />
                </div>

                <div className="flex items-center justify-between gap-2 border-y border-slate-100 py-2 text-xs dark:border-slate-800">
                  <div>
                    <div className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                      {c.maskedPanSim}
                    </div>
                    <div className="text-[11px] text-[#64748B]">{c.tierLabel}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-[#64748B]">Solde carte</div>
                    <div className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                      {formatMoney(c.balanceCents || 0, cardCurrency)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openManageCard(c.id)}
                    className="inline-flex items-center gap-1 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    <span>Gérer / Détails</span>
                  </button>

                  {canWrite && (
                    <>
                      {c.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDecision(c.id, 'approve')}
                            className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            Approuver
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDecision(c.id, 'reject')}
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
                            onClick={() => void handleDecision(c.id, 'deactivate')}
                            className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            Désactiver
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDecision(c.id, 'block')}
                            className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            Bloquer
                          </button>
                        </>
                      )}
                      {c.status === 'blocked' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDecision(c.id, 'unblock')}
                          className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          Débloquer
                        </button>
                      )}
                      {c.status === 'deactivated' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDecision(c.id, 'activate')}
                          className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          Activer
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop table for Cards */}
      <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full min-w-[960px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
            <tr>
              <th className="px-4 py-3 font-medium">Client & E-mail</th>
              <th className="px-4 py-3 font-medium">Identifiant compte</th>
              <th className="px-4 py-3 font-medium">Demande & Date</th>
              <th className="px-4 py-3 font-medium">Type & Carte</th>
              <th className="px-4 py-3 font-medium">Statut</th>
              <th className="px-4 py-3 text-right font-medium">Solde carte</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredCards.map((c) => {
              const isBusy = loadingActionId?.startsWith(`${c.id}:`);
              const cardCurrency = c.accountCurrency || 'EUR';
              return (
                <tr key={c.id} className="hover:bg-[#F4F6F9]/50 dark:hover:bg-[#142D4E]/30">
                  <td className="px-4 py-3 text-xs">
                    <div className="font-semibold text-[#0B1F3A] dark:text-white">
                      {c.ownerName || c.ownerLabel}
                    </div>
                    <div className="text-[#64748B]">{c.ownerEmail || '—'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-mono-tabular font-semibold">
                      {c.accountNumber || '—'}
                    </div>
                    {c.ibanSim && (
                      <div className="max-w-[170px] truncate font-mono-tabular text-[11px] text-[#64748B]">
                        {c.ibanSim}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-[#64748B]">
                    <div>{new Date(c.createdAt).toLocaleDateString('fr-FR')}</div>
                    <div className="text-[11px]">{new Date(c.createdAt).toLocaleTimeString('fr-FR')}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-xs font-semibold text-[#0B1F3A] dark:text-white">
                      {c.tierLabel}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-[#64748B]">
                      {c.maskedPanSim}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusText status={c.status} />
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs font-bold text-[#0B1F3A] dark:text-white">
                    {formatMoney(c.balanceCents || 0, cardCurrency)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openManageCard(c.id)}
                        className="inline-flex items-center gap-1 rounded bg-[#2563EB] px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <CreditCard className="h-3 w-3" />
                        <span>Gérer</span>
                      </button>

                      {canWrite && (
                        <>
                          {c.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDecision(c.id, 'approve')}
                                className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                Approuver
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDecision(c.id, 'reject')}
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
                                onClick={() => void handleDecision(c.id, 'deactivate')}
                                className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                              >
                                Désactiver
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDecision(c.id, 'block')}
                                className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                              >
                                Bloquer
                              </button>
                            </>
                          )}
                          {c.status === 'blocked' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDecision(c.id, 'unblock')}
                              className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              Débloquer
                            </button>
                          )}
                          {c.status === 'deactivated' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDecision(c.id, 'activate')}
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
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredCards.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-xs text-[#64748B]">
                  Aucune carte bancaire ne correspond aux critères.
                </td>
              </tr>
            )}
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
