import React, { useState } from 'react';
import { CreditCard, Lock, Plus, RefreshCw, ShoppingBag, Trash2, Unlock } from 'lucide-react';
import {
  CARD_TYPE_LABELS,
  COUNTRIES,
  CURRENCY_LIST,
  CardType,
  CurrencyCode,
  formatMoney,
} from '../../shared/banking.ts';
import { apiRequest } from '../../services/apiClient.ts';
import type { BankAccount, BankCard, BankTransaction, Beneficiary } from '../../types/api.ts';
import { BankCardVisual } from '../BankCardVisual.tsx';
import { StatusText } from '../StatusText.tsx';

export function CardsView({
  cards,
  accounts,
  transactions,
  onRefresh,
}: {
  cards: BankCard[];
  accounts: BankAccount[];
  transactions: BankTransaction[];
  onRefresh: () => Promise<void>;
}) {
  const selectableAccounts = accounts.filter(
    (a) => a.status !== 'closed' && a.status !== 'rejected' && a.status !== 'suspended'
  );
  const [showNew, setShowNew] = useState(false);
  const [accountId, setAccountId] = useState(selectableAccounts[0]?.id || '');
  const [cardType, setCardType] = useState<CardType>('virtual');
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  // Merchant Payment form
  const activeCards = cards.filter((c) => c.status === 'active');
  const [payCardId, setPayCardId] = useState(activeCards[0]?.id || '');
  const [merchantName, setMerchantName] = useState('Boutique Port-Louis');
  const [payAmount, setPayAmount] = useState('450');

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Cartes bancaires
          </h2>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Commandez et pilotez vos cartes bancaires (plafonds, blocage et remplacement).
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
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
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
            const cur = linkedAccount?.currency || 'MUR';
            const cardTxs = transactions.filter((t) => t.cardId === card.id);
            return (
              <div
                key={card.id}
                className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <BankCardVisual card={card} />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <StatusText status={card.status} />
                  <span className="font-mono-tabular text-[#64748B]">
                    Créée le {new Date(card.createdAt).toLocaleDateString('fr-FR')} · {card.cardUid}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 border-y border-slate-100 py-3 text-xs dark:border-slate-800">
                  <div>
                    <div className="text-[#64748B]">Plafond journalier</div>
                    <div className="mt-0.5 font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                      {formatMoney(card.dailyLimitCents, cur)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Plafond mensuel</div>
                    <div className="mt-0.5 font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                      {formatMoney(card.monthlyLimitCents, cur)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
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
                </div>

                {cardTxs.length > 0 && (
                  <div className="pt-2 text-xs">
                    <div className="mb-1.5 font-semibold text-[#64748B]">
                      Opérations récentes par carte
                    </div>
                    <div className="space-y-1">
                      {cardTxs.slice(0, 3).map((t) => (
                        <div key={t.id} className="flex justify-between">
                          <span className="truncate text-[#0B1F3A] dark:text-slate-200">
                            {t.description}
                          </span>
                          <span className="font-mono-tabular font-semibold">
                            - {formatMoney(t.amountCents, t.currency)}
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
  const [currency, setCurrency] = useState<CurrencyCode>('MUR');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setBankName('');
    setCountry(COUNTRIES[0]);
    setAccountRefSim('');
    setCurrency('MUR');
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
              placeholder="Ex: Banque Internationale Maurice"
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
              placeholder="MU00ADOC123456789"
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
