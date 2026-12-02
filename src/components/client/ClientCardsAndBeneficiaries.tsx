import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Package,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import {
  CARD_DELIVERY_STEPS,
  CARD_TX_TYPE_LABELS,
  CARD_TYPE_LABELS,
  COUNTRIES,
  CURRENCY_LIST,
  CardType,
  CurrencyCode,
  convertCents,
  formatMoney,
} from '../../shared/banking.ts';
import { apiRequest } from '../../services/apiClient.ts';
import type {
  BankAccount,
  BankCard,
  BankTransaction,
  Beneficiary,
  CardTransaction,
  DepositMethod,
} from '../../types/api.ts';
import { BankCardVisual } from '../BankCardVisual.tsx';
import { StatusText } from '../StatusText.tsx';
import { UsdtDemoBanner } from '../UsdtDemoBanner.tsx';

export function CardsView({
  cards,
  accounts,
  transactions,
  cardTransactions = [],
  depositMethods = [],
  onRefresh,
  onOpenDepositsWithMethod,
}: {
  cards: BankCard[];
  accounts: BankAccount[];
  transactions: BankTransaction[];
  cardTransactions?: CardTransaction[];
  depositMethods?: DepositMethod[];
  onRefresh: () => Promise<void>;
  onOpenDepositsWithMethod?: (methodId: string) => void;
}) {
  const selectableAccounts = accounts.filter(
    (a) => a.status !== 'closed' && a.status !== 'rejected' && a.status !== 'suspended'
  );
  const activeAccounts = accounts.filter((a) => a.status === 'active');

  const [showNew, setShowNew] = useState(false);
  const [accountId, setAccountId] = useState(selectableAccounts[0]?.id || '');
  const [cardType, setCardType] = useState<CardType>('virtual');
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [revealedCvvMap, setRevealedCvvMap] = useState<Record<string, boolean>>({});
  const [expandedDeliveryCardId, setExpandedDeliveryCardId] = useState<string | null>(null);

  // RECHARGER MA CARTE state
  const [topupCardId, setTopupCardId] = useState<string | null>(null);
  const [topupOption, setTopupOption] = useState<'account' | 'deposit'>('account');
  const [topupAccountId, setTopupAccountId] = useState<string>('');
  const [topupAmount, setTopupAmount] = useState('100');
  const [topupCurrency, setTopupCurrency] = useState<CurrencyCode>('EUR');
  const [topupStep, setTopupStep] = useState<'form' | 'confirm'>('form');
  const [topupPin, setTopupPin] = useState('');
  const [topupIdemKey, setTopupIdemKey] = useState('');
  const [topupError, setTopupError] = useState('');
  const [topupLoading, setTopupLoading] = useState(false);

  // Merchant Payment form
  const activeCards = cards.filter((c) => c.status === 'active');
  const [payCardId, setPayCardId] = useState(activeCards[0]?.id || '');
  const [merchantName, setMerchantName] = useState('Boutique Champs-Élysées');
  const [payAmount, setPayAmount] = useState('450');

  const topupCard = useMemo(
    () => cards.find((c) => c.id === topupCardId) || null,
    [cards, topupCardId]
  );

  const openTopupFlow = (card: BankCard) => {
    const linkedAcc = activeAccounts.find((a) => a.id === card.accountId) || activeAccounts[0];
    setTopupCardId(card.id);
    setTopupOption('account');
    setTopupAccountId(linkedAcc?.id || '');
    setTopupCurrency((linkedAcc?.currency || card.accountCurrency || 'EUR') as CurrencyCode);
    setTopupAmount('100');
    setTopupStep('form');
    setTopupPin('');
    setTopupError('');
    setTopupIdemKey(
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `topup-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
  };

  const selectedSourceAccount = useMemo(
    () => activeAccounts.find((a) => a.id === topupAccountId) || activeAccounts[0] || null,
    [activeAccounts, topupAccountId]
  );

  const handleTopupContinue = (e: React.FormEvent) => {
    e.preventDefault();
    setTopupError('');
    const num = Number(topupAmount);
    if (!Number.isFinite(num) || num <= 0) {
      setTopupError('Veuillez saisir un montant strictement positif.');
      return;
    }
    if (!selectedSourceAccount) {
      setTopupError('Aucun compte principal actif disponible pour effectuer un rechargement.');
      return;
    }
    const inputCents = Math.round(num * 100);
    const { convertedCents: debitCents } = convertCents(
      inputCents,
      topupCurrency,
      selectedSourceAccount.currency
    );
    if (debitCents > selectedSourceAccount.availableBalanceCents) {
      setTopupError(
        `Solde disponible insuffisant sur ${selectedSourceAccount.label} (${formatMoney(
          selectedSourceAccount.availableBalanceCents,
          selectedSourceAccount.currency
        )}).`
      );
      return;
    }
    setTopupStep('confirm');
  };

  const handleConfirmTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topupCard || !selectedSourceAccount) return;
    if (!/^\d{6}$/.test(topupPin.trim())) {
      setTopupError('Veuillez saisir votre code PIN de sécurité à 6 chiffres.');
      return;
    }
    setTopupLoading(true);
    setTopupError('');
    try {
      const res = await apiRequest<{
        card: BankCard;
        cardTx: CardTransaction;
        alreadyProcessed?: boolean;
      }>(`/api/client/cards/${topupCard.id}/topup`, {
        method: 'POST',
        body: {
          accountId: selectedSourceAccount.id,
          amount: Number(topupAmount),
          currency: topupCurrency,
          pin: topupPin.trim(),
          idempotencyKey: topupIdemKey,
        },
      });
      await onRefresh();
      setTopupCardId(null);
      setFeedback(
        `Rechargement confirmé (${res.cardTx.reference}) : +${formatMoney(
          res.cardTx.amountCents,
          res.cardTx.currency
        )} crédités sur la carte ${topupCard.maskedPanSim}.`
      );
    } catch (err: any) {
      setTopupError(err.message || 'Impossible de valider le rechargement de la carte.');
    } finally {
      setTopupLoading(false);
    }
  };

  const handleRequestCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingId('new');
    setFeedback('');
    try {
      await apiRequest('/api/client/cards', {
        method: 'POST',
        body: { accountId: accountId || selectableAccounts[0]?.id, cardType },
      });
      await onRefresh();
      setShowNew(false);
      setFeedback('Carte bancaire créée / demandée avec succès.');
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoadingId(null);
    }
  };

  const handleCardAction = async (id: string, action: 'toggle-block' | 'toggle-active' | 'replace') => {
    setLoadingId(id);
    setFeedback('');
    try {
      await apiRequest(`/api/client/cards/${id}/${action}`, { method: 'POST' });
      await onRefresh();
      setFeedback('Statut de la carte mis à jour.');
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoadingId(null);
    }
  };

  const handleMerchantPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingId('merchant');
    setFeedback('');
    try {
      const cardToUse = payCardId || activeCards[0]?.id;
      const res = await apiRequest<{ transaction: BankTransaction }>(
        '/api/client/transactions/merchant-payment',
        {
          method: 'POST',
          body: { cardId: cardToUse, merchantName, amount: Number(payAmount) },
        }
      );
      await onRefresh();
      setFeedback(`Paiement par carte validé (${res.transaction.reference}).`);
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoadingId(null);
    }
  };

  const activeDepositMethods = depositMethods.filter((m) => m.status === 'active');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Cartes bancaires
          </h2>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Consultez le solde de vos cartes, rechargez-les, suivez leur livraison en 6 étapes et pilotez leur sécurité.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Demander une carte</span>
        </button>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showNew && (
        <form
          onSubmit={handleRequestCard}
          className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-3 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold">Type de carte</label>
            <select
              value={cardType}
              onChange={(e) => setCardType(e.target.value as CardType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            >
              {Object.entries(CARD_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Compte rattaché</label>
            <select
              value={accountId || selectableAccounts[0]?.id || ''}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            >
              {selectableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({a.currency})
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={loadingId === 'new'}
              className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {loadingId === 'new' ? 'Création...' : 'Émettre la carte'}
            </button>
          </div>
        </form>
      )}

      {/* RECHARGER MA CARTE PANEL / MODAL */}
      {topupCard && (
        <div className="space-y-4 rounded-xl border-2 border-blue-600 bg-white p-5 shadow-sm sm:p-6 dark:border-blue-500 dark:bg-[#0B1F3A]/90">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <div className="text-xs font-semibold text-blue-700 uppercase dark:text-blue-400">
                Rechargement de carte (Démonstration)
              </div>
              <h3 className="mt-0.5 font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                {topupCard.tierLabel} · {topupCard.maskedPanSim}
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-300">
                Solde actuel de la carte :{' '}
                <span className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                  {formatMoney(topupCard.balanceCents ?? 0, topupCard.accountCurrency || 'EUR')}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTopupCardId(null)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
              <span>Fermer</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setTopupOption('account');
                setTopupError('');
              }}
              className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold transition-colors ${
                topupOption === 'account'
                  ? 'border-blue-700 bg-blue-700 text-white'
                  : 'border-slate-300 bg-[#F4F6F9] text-[#0B1F3A] hover:bg-slate-200 dark:border-slate-700 dark:bg-[#142D4E] dark:text-white'
              }`}
            >
              <Wallet className="h-4 w-4 shrink-0" />
              <span>Option A — Transfert depuis le compte principal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTopupOption('deposit');
                setTopupError('');
              }}
              className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold transition-colors ${
                topupOption === 'deposit'
                  ? 'border-blue-700 bg-blue-700 text-white'
                  : 'border-slate-300 bg-[#F4F6F9] text-[#0B1F3A] hover:bg-slate-200 dark:border-slate-700 dark:bg-[#142D4E] dark:text-white'
              }`}
            >
              <ArrowDownLeft className="h-4 w-4 shrink-0" />
              <span>Option B — Rechargement par moyen de dépôt</span>
            </button>
          </div>

          {topupError && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
              {topupError}
            </div>
          )}

          {topupOption === 'account' ? (
            topupStep === 'form' ? (
              <form onSubmit={handleTopupContinue} className="space-y-4">
                {activeAccounts.length === 0 ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    Aucun compte principal actif n’est disponible pour transférer des fonds vers cette carte.
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-3.5 dark:border-slate-700 dark:bg-[#142D4E]/50">
                        <div className="text-[11px] text-[#64748B]">Solde du compte sélectionné</div>
                        <div className="mt-1 font-mono-tabular text-base font-bold text-[#0B1F3A] dark:text-white">
                          {selectedSourceAccount
                            ? formatMoney(
                                selectedSourceAccount.availableBalanceCents,
                                selectedSourceAccount.currency
                              )
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-3.5 dark:border-slate-700 dark:bg-[#142D4E]/50">
                        <div className="text-[11px] text-[#64748B]">Solde actuel de la carte</div>
                        <div className="mt-1 font-mono-tabular text-base font-bold text-emerald-700 dark:text-emerald-400">
                          {formatMoney(topupCard.balanceCents ?? 0, topupCard.accountCurrency || 'EUR')}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Compte source</label>
                        <select
                          value={selectedSourceAccount?.id || ''}
                          onChange={(e) => setTopupAccountId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                        >
                          {activeAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label} ({formatMoney(a.availableBalanceCents, a.currency)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Montant à transférer</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={topupAmount}
                          onChange={(e) => setTopupAmount(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Devise</label>
                        <select
                          value={topupCurrency}
                          onChange={(e) => setTopupCurrency(e.target.value as CurrencyCode)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                        >
                          {CURRENCY_LIST.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code} ({c.symbol})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setTopupCardId(null)}
                        className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Annuler
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-blue-700 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                      >
                        Continuer
                      </button>
                    </div>
                  </>
                )}
              </form>
            ) : (
              <form onSubmit={handleConfirmTopup} className="space-y-4">
                {selectedSourceAccount && (() => {
                  const inputCents = Math.round(Number(topupAmount) * 100);
                  const { convertedCents: debitCents } = convertCents(
                    inputCents,
                    topupCurrency,
                    selectedSourceAccount.currency
                  );
                  const cardCur = (topupCard.accountCurrency || selectedSourceAccount.currency) as CurrencyCode;
                  const { convertedCents: creditCents } = convertCents(inputCents, topupCurrency, cardCur);
                  const estAccountAfter = Math.max(
                    0,
                    selectedSourceAccount.availableBalanceCents - debitCents
                  );
                  const estCardAfter = (topupCard.balanceCents ?? 0) + creditCents;

                  return (
                    <div className="space-y-3 rounded-lg border border-slate-200 bg-[#F4F6F9] p-4 text-xs dark:border-slate-700 dark:bg-[#142D4E]/60">
                      <div className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
                        Récapitulatif du rechargement
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <span className="text-[#64748B]">Compte débité :</span>{' '}
                          <span className="font-semibold text-[#0B1F3A] dark:text-white">
                            {selectedSourceAccount.label} ({selectedSourceAccount.accountNumber})
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B]">Carte créditée :</span>{' '}
                          <span className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                            {topupCard.maskedPanSim}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B]">Montant du rechargement :</span>{' '}
                          <span className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400">
                            {formatMoney(creditCents, cardCur)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B]">Frais appliqués :</span>{' '}
                          <span className="font-mono-tabular font-semibold">
                            0,00 € (Aucun frais configuré)
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B]">Solde estimé du compte après :</span>{' '}
                          <span className="font-mono-tabular font-semibold">
                            {formatMoney(estAccountAfter, selectedSourceAccount.currency)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B]">Solde estimé de la carte après :</span>{' '}
                          <span className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400">
                            {formatMoney(estCardAfter, cardCur)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold">
                    <KeyRound className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                    <span>Confirmation par code PIN de sécurité (6 chiffres)</span>
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={topupPin}
                    onChange={(e) => setTopupPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-tabular text-base tracking-[0.35em] dark:border-slate-700 dark:bg-[#0B1F3A]"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={topupLoading}
                    onClick={() => {
                      setTopupStep('form');
                      setTopupError('');
                    }}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:text-white"
                  >
                    Retour
                  </button>
                  <button
                    type="submit"
                    disabled={topupLoading}
                    className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {topupLoading ? 'Validation en cours...' : 'Confirmer le rechargement'}
                  </button>
                </div>
              </form>
            )
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-[#64748B] dark:text-slate-300">
                Consultez ci-dessous les moyens de dépôt actuellement activés par l’administration, puis soumettez une demande de dépôt (validation administrative requise avant tout crédit).
              </p>

              {activeDepositMethods.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-4 text-xs text-[#64748B] dark:border-slate-700 dark:bg-[#142D4E]/40">
                  Aucun moyen de dépôt actif n’est configuré pour le moment.
                </div>
              ) : (
                <div className="space-y-3">
                  {activeDepositMethods.map((m) => (
                    <div
                      key={m.id}
                      className="space-y-3 rounded-lg border border-slate-200 bg-[#F4F6F9]/70 p-4 text-xs dark:border-slate-700 dark:bg-[#142D4E]/40"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
                            {m.name}
                          </div>
                          <div className="text-[#64748B] dark:text-slate-300">{m.shortDescription}</div>
                        </div>
                        <StatusText status={m.status} customLabel="Disponible" />
                      </div>

                      {m.isUsdtDemo && <UsdtDemoBanner method={m} />}

                      <div className="rounded border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#0B1F3A]/60">
                        <div className="font-semibold text-[#0B1F3A] dark:text-white">Instructions :</div>
                        <p className="mt-1 whitespace-pre-line text-[#334155] dark:text-slate-300">
                          {m.instructions}
                        </p>
                        {m.displayInfo && (
                          <div className="mt-2 font-mono-tabular text-[11px] font-medium text-blue-800 dark:text-blue-300">
                            {m.displayInfo}
                          </div>
                        )}
                      </div>

                      {onOpenDepositsWithMethod && (
                        <button
                          type="button"
                          onClick={() => {
                            setTopupCardId(null);
                            onOpenDepositsWithMethod(m.id);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                        >
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                          <span>Soumettre une demande avec ce moyen</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {cards.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <CreditCard className="mx-auto h-8 w-8 text-[#64748B]" />
          <p className="mt-3 text-sm font-medium text-[#0B1F3A] dark:text-white">
            Aucune carte bancaire associée à votre espace.
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Commandez une carte virtuelle instantanée ou une carte physique.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {cards.map((card) => {
            const linkedAccount = accounts.find((a) => a.id === card.accountId);
            const cur = linkedAccount?.currency || card.accountCurrency || 'EUR';
            const specificCardTxs = cardTransactions.filter((ct) => ct.cardId === card.id);
            const legacyMerchantTxs = transactions.filter(
              (t) => t.cardId === card.id && t.operationType === 'merchant_payment'
            );
            const showCvv = Boolean(revealedCvvMap[card.id]);
            const delivery = card.deliveryRequest;
            const deliveryExpanded = expandedDeliveryCardId === card.id;

            return (
              <div
                key={card.id}
                className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <BankCardVisual card={card} currency={cur} />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <StatusText status={card.status} />
                  <span className="font-mono-tabular text-[#64748B]">
                    Créée le {new Date(card.createdAt).toLocaleDateString('fr-FR')} · {card.cardUid}
                  </span>
                </div>

                {/* Solde de la carte, CVV masqué & plafonds */}
                <div className="grid grid-cols-2 gap-3 border-y border-slate-100 py-3 text-xs sm:grid-cols-4 dark:border-slate-800">
                  <div>
                    <div className="text-[#64748B]">Solde carte</div>
                    <div className="mt-0.5 font-mono-tabular text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(card.balanceCents ?? 0, cur)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Code CVV</div>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedCvvMap((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                      }
                      className="mt-0.5 inline-flex items-center gap-1 font-mono-tabular font-semibold text-[#0B1F3A] hover:underline dark:text-white"
                    >
                      <span>{showCvv && card.cvvSim ? card.cvvSim : '•••'}</span>
                      {showCvv ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    </button>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Plafond jour</div>
                    <div className="mt-0.5 font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                      {formatMoney(card.dailyLimitCents, cur)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Plafond mois</div>
                    <div className="mt-0.5 font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                      {formatMoney(card.monthlyLimitCents, cur)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {card.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => openTopupFlow(card)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      <span>RECHARGER MA CARTE</span>
                    </button>
                  )}

                  {(card.status === 'active' || card.status === 'blocked') && (
                    <button
                      type="button"
                      disabled={loadingId === card.id}
                      onClick={() => handleCardAction(card.id, 'toggle-block')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
                        card.status === 'active'
                          ? 'bg-red-600 hover:bg-red-700'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      {card.status === 'active' ? (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          <span>Bloquer</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          <span>Débloquer</span>
                        </>
                      )}
                    </button>
                  )}

                  {(card.status === 'active' || card.status === 'deactivated') && (
                    <button
                      type="button"
                      disabled={loadingId === card.id}
                      onClick={() => handleCardAction(card.id, 'toggle-active')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
                        card.status === 'active'
                          ? 'bg-red-600 hover:bg-red-700'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      {card.status === 'active' ? 'Désactiver' : 'Réactiver'}
                    </button>
                  )}

                  {card.status !== 'replaced' && card.status !== 'rejected' && (
                    <button
                      type="button"
                      disabled={loadingId === card.id}
                      onClick={() => handleCardAction(card.id, 'replace')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:text-slate-200 dark:hover:bg-[#142D4E]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Remplacer</span>
                    </button>
                  )}

                  {delivery && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDeliveryCardId(deliveryExpanded ? null : card.id)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40"
                    >
                      <Package className="h-3.5 w-3.5" />
                      <span>Livraison ({delivery.currentStep}/6)</span>
                    </button>
                  )}
                </div>

                {/* Suivi de livraison en 6 étapes */}
                {delivery && deliveryExpanded && (
                  <div className="space-y-2.5 rounded-lg border border-slate-200 bg-[#F4F6F9] p-3.5 text-xs dark:border-slate-700 dark:bg-[#142D4E]/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1F3A] dark:text-white">
                        Suivi d’acheminement · {delivery.reference}
                      </span>
                      <StatusText status={delivery.status} />
                    </div>
                    {delivery.trackingNote && (
                      <div className="text-[11px] text-[#64748B] dark:text-slate-300">
                        Note logistique : {delivery.trackingNote}
                      </div>
                    )}
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {(delivery.steps?.length ? delivery.steps : CARD_DELIVERY_STEPS.map((s) => ({
                        id: String(s.stepNumber),
                        deliveryRequestId: delivery.id,
                        stepNumber: s.stepNumber,
                        stepKey: s.key,
                        title: s.label,
                        description: s.description,
                        status:
                          s.stepNumber < delivery.currentStep
                            ? ('completed' as const)
                            : s.stepNumber === delivery.currentStep
                            ? ('in_progress' as const)
                            : ('pending' as const),
                        completedAt: null,
                        updatedAt: delivery.updatedAt,
                      }))).map((st) => (
                        <div
                          key={st.stepNumber}
                          className="flex items-start gap-2 rounded border border-slate-200 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-[#0B1F3A]/60"
                        >
                          {st.status === 'completed' ? (
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : st.status === 'in_progress' ? (
                            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                          ) : (
                            <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-slate-300 text-[9px] text-[#64748B]">
                              {st.stepNumber}
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[#0B1F3A] dark:text-white">
                              {st.stepNumber}. {st.title}
                            </div>
                            <div className="text-[10px] text-[#64748B]">{st.description}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Mouvements récents de la carte */}
                {(specificCardTxs.length > 0 || legacyMerchantTxs.length > 0) && (
                  <div className="pt-2 text-xs">
                    <div className="mb-1.5 font-semibold text-[#64748B]">
                      Mouvements récents de la carte
                    </div>
                    <div className="space-y-1.5">
                      {specificCardTxs.slice(0, 4).map((ct) => (
                        <div key={ct.id} className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[#0B1F3A] dark:text-slate-200">
                              {CARD_TX_TYPE_LABELS[ct.operationType]} · {ct.reason || ct.description}
                            </div>
                            <div className="font-mono-tabular text-[10px] text-[#64748B]">
                              {ct.reference} · {new Date(ct.createdAt).toLocaleString('fr-FR')}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 font-mono-tabular font-semibold ${
                              ct.direction === 'credit'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {ct.direction === 'credit' ? '+' : '-'}
                            {formatMoney(ct.amountCents, ct.currency)}
                          </span>
                        </div>
                      ))}
                      {legacyMerchantTxs.slice(0, 2).map((t) => (
                        <div key={t.id} className="flex items-center justify-between gap-2">
                          <span className="truncate text-[#0B1F3A] dark:text-slate-200">
                            {t.description}
                          </span>
                          <span className="shrink-0 font-mono-tabular font-semibold text-red-700 dark:text-red-400">
                            -{formatMoney(t.amountCents, t.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {activeCards.length > 0 && (
        <form
          onSubmit={handleMerchantPayment}
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-[#0B1F3A] dark:text-white" />
            <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
              Effectuer un paiement par carte
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <select
              value={payCardId || activeCards[0]?.id || ''}
              onChange={(e) => setPayCardId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            >
              {activeCards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.maskedPanSim}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={merchantName}
              onChange={(e) => setMerchantName(e.target.value)}
              placeholder="Nom du commerçant"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
            <input
              type="number"
              step="0.01"
              min="1"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
            <button
              type="submit"
              disabled={loadingId === 'merchant'}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              Valider le paiement
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function BeneficiariesView({
  beneficiaries,
  onRefresh,
  onStartTransfer,
}: {
  beneficiaries: Beneficiary[];
  onRefresh: () => Promise<void>;
  onStartTransfer: (beneficiaryId: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [bankName, setBankName] = useState('');
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [accountRefSim, setAccountRefSim] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setBankName('');
    setCountry(COUNTRIES[0]);
    setAccountRefSim('');
    setCurrency('EUR');
    setNotes('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback('');
    try {
      if (editingId) {
        await apiRequest(`/api/client/beneficiaries/${editingId}`, {
          method: 'PATCH',
          body: { name, bankName, country, accountRefSim, currency, notes },
        });
        setFeedback('Bénéficiaire mis à jour.');
      } else {
        await apiRequest('/api/client/beneficiaries', {
          method: 'POST',
          body: { name, bankName, country, accountRefSim, currency, notes },
        });
        setFeedback('Nouveau bénéficiaire ajouté.');
      }
      resetForm();
      await onRefresh();
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    setFeedback('');
    try {
      await apiRequest(`/api/client/beneficiaries/${id}`, { method: 'DELETE' });
      await onRefresh();
      setFeedback('Bénéficiaire supprimé.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de supprimer ce bénéficiaire.');
    }
  };

  const startEdit = (b: Beneficiary) => {
    setEditingId(b.id);
    setName(b.name);
    setBankName(b.bankName);
    setCountry(b.country);
    setAccountRefSim(b.accountRefSim);
    setCurrency(b.currency);
    setNotes(b.notes);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Bénéficiaires
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Gérez vos destinataires enregistrés pour vos virements bancaires.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
      >
        <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
          {editingId ? 'Modifier le bénéficiaire' : 'Ajouter un bénéficiaire'}
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">Nom / Raison sociale</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Établissement bancaire</label>
            <input
              type="text"
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Ex: BNP Paribas"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Pays</label>
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            >
              {COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">IBAN / Référence du compte</label>
            <input
              type="text"
              required
              value={accountRefSim}
              onChange={(e) => setAccountRefSim(e.target.value)}
              placeholder="FR76 1234 5678 9012 3456 7"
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
          <div>
            <label className="mb-1 block text-xs font-semibold">Note</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {editingId ? 'Enregistrer les modifications' : 'Ajouter le bénéficiaire'}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              Annuler
            </button>
          )}
        </div>
      </form>

      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        {beneficiaries.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            Aucun bénéficiaire enregistré.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {beneficiaries.map((b) => (
              <div
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4 hover:bg-[#F4F6F9]/60 dark:hover:bg-[#142D4E]/40"
              >
                <div>
                  <div className="font-semibold text-[#0B1F3A] dark:text-white">{b.name}</div>
                  <div className="text-xs text-[#64748B]">
                    {b.bankName} · {b.country} · <span className="font-mono-tabular">{b.accountRefSim}</span> ({b.currency})
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onStartTransfer(b.id)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Virer
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(b)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
                  >
                    Modifier
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(b.id)}
                    aria-label="Supprimer le bénéficiaire"
                    className="rounded-lg bg-red-600 p-1.5 text-white hover:bg-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
