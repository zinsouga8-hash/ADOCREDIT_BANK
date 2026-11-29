import React, { useState } from 'react';
import { Eye, Plus, Search, X } from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  AccountStatus,
  AccountType,
  COUNTRIES,
  CURRENCY_LIST,
  CurrencyCode,
  formatMoney,
} from '../../shared/banking.ts';
import { apiRequest } from '../../services/apiClient.ts';
import type {
  BankAccount,
  BankCard,
  BankTransaction,
  FinancingRequest,
  UserProfile,
} from '../../types/api.ts';
import { StatusText } from '../StatusText.tsx';

export function AdminClientsView({
  clients,
  canWrite,
  onRefresh,
}: {
  clients: UserProfile[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showCreate, setShowCreate] = useState(false);
  const [selectedDossier, setSelectedDossier] = useState<{
    client: UserProfile;
    accounts: BankAccount[];
    cards: BankCard[];
    transactions: BankTransaction[];
    financing: FinancingRequest[];
  } | null>(null);
  const [feedback, setFeedback] = useState('');

  // Create client form
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+230 5000 0000');
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [address, setAddress] = useState('Port-Louis, Île Maurice');
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode>('MUR');
  const [password, setPassword] = useState('');
  const [clientPin, setClientPin] = useState('');
  const [initialBalance, setInitialBalance] = useState('25000');

  const [initialEndowments, setInitialEndowments] = useState<Record<string, string>>({});
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [decisionLoadingId, setDecisionLoadingId] = useState<string | null>(null);

  const pendingRegistrations = clients.filter((c) => c.status === 'pending_approval');

  const filtered = clients.filter((c) => {
    const q = query.toLowerCase();
    const matchText =
      !q ||
      `${c.firstName} ${c.lastName}`.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.clientCode.toLowerCase().includes(q);
    const matchStatus = statusFilter === 'all' || c.status === statusFilter;
    return matchText && matchStatus;
  });

  const openDossier = async (id: string) => {
    const res = await apiRequest<NonNullable<typeof selectedDossier>>(`/api/admin/clients/${id}`);
    setSelectedDossier(res);
  };

  const handleRegistrationDecision = async (id: string, decision: 'approve' | 'reject') => {
    setFeedback('');
    setDecisionLoadingId(id);
    try {
      const rawAmount = Number(initialEndowments[id] || 0);
      const initialBalance = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 0;
      await apiRequest(`/api/admin/registrations/${id}/decision`, {
        method: 'POST',
        body: {
          decision,
          initialBalance,
          reason:
            decisionNotes[id]?.trim() ||
            (decision === 'approve'
              ? "Dossier d'inscription approuvé par le Super Administrateur"
              : "Demande d'inscription refusée par le service administratif"),
        },
      });
      await onRefresh();
      setFeedback(
        decision === 'approve'
          ? 'Inscription approuvée : le client et ses comptes sont désormais actifs.'
          : 'Demande d’inscription refusée.'
      );
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setDecisionLoadingId(null);
    }
  };

  const handleStatusChange = async (
    id: string,
    status: 'active' | 'inactive' | 'suspended' | 'disabled' | 'rejected'
  ) => {
    setFeedback('');
    try {
      await apiRequest(`/api/admin/clients/${id}`, {
        method: 'PATCH',
        body: { status, reason: `Statut modifié vers ${status} par l’administration` },
      });
      await onRefresh();
      if (selectedDossier?.client.id === id) {
        await openDossier(id);
      }
      setFeedback('Statut du client mis à jour.');
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    if (!/^\d{6}$/.test(clientPin)) {
      setFeedback('Le code PIN du client doit contenir exactement 6 chiffres.');
      return;
    }
    try {
      await apiRequest('/api/admin/clients', {
        method: 'POST',
        body: {
          firstName,
          lastName,
          email,
          phone,
          birthDate: '1992-01-01',
          country,
          address,
          password,
          pin: clientPin,
          preferredCurrency,
          initialBalance: Number(initialBalance),
        },
      });
      setShowCreate(false);
      setFirstName('');
      setLastName('');
      setEmail('');
      setPassword('');
      setClientPin('');
      await onRefresh();
      setFeedback('Compte client créé et activé.');
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Gestion des clients ({clients.length})
          </h2>
          <p className="text-sm text-[#64748B]">
            Consultez les dossiers complets, créez des comptes clients ou gérez les statuts d’accès.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
          >
            <Plus className="h-4 w-4" />
            <span>Créer un client</span>
          </button>
        )}
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateClient}
          className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <input
            type="text"
            required
            placeholder="Prénom"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <input
            type="text"
            required
            placeholder="Nom"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <input
            type="email"
            required
            placeholder="E-mail"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <select
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={preferredCurrency}
            onChange={(e) => setPreferredCurrency(e.target.value as CurrencyCode)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            {CURRENCY_LIST.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} – {c.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="0"
            placeholder="Dotation initiale"
            value={initialBalance}
            onChange={(e) => setInitialBalance(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Mot de passe initial (8+ car.)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <input
            type="password"
            inputMode="numeric"
            required
            maxLength={6}
            pattern="\d{6}"
            placeholder="Code PIN (6 chiffres)"
            value={clientPin}
            onChange={(e) => setClientPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono-tabular text-sm tracking-[0.25em] dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] sm:col-span-4 dark:bg-white dark:text-[#0B1F3A]"
          >
            Créer le client
          </button>
        </form>
      )}

      {pendingRegistrations.length > 0 && (
        <section className="space-y-3 rounded-xl border border-[#0B1F3A]/25 bg-[#F4F6F9] p-5 dark:border-slate-700 dark:bg-[#0B1F3A]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                Demandes d’inscription en attente d’approbation ({pendingRegistrations.length})
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-300">
                Chaque nouveau dossier est créé avec un solde initial à 0 jusqu’à validation.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {pendingRegistrations.map((c) => (
              <div
                key={c.id}
                className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#060F1D]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#0B1F3A] dark:text-white">
                        {c.firstName} {c.lastName}
                      </span>
                      <span className="font-mono-tabular text-xs text-[#64748B]">
                        {c.clientCode}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[#64748B]">
                      {c.email} · {c.phone} · {c.country} ({c.preferredCurrency}) · Inscrit le{' '}
                      {new Date(c.createdAt).toLocaleDateString('fr-FR')}
                    </div>
                  </div>
                  <StatusText status={c.status} />
                </div>

                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      <label className="text-[11px] font-semibold text-[#64748B]">
                        Dotation ({c.preferredCurrency}) :
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={initialEndowments[c.id] ?? '0'}
                        onChange={(e) =>
                          setInitialEndowments((prev) => ({ ...prev, [c.id]: e.target.value }))
                        }
                        className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Note ou motif administratif (optionnel)..."
                      value={decisionNotes[c.id] ?? ''}
                      onChange={(e) =>
                        setDecisionNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                    />
                    <button
                      type="button"
                      disabled={decisionLoadingId === c.id}
                      onClick={() => handleRegistrationDecision(c.id, 'approve')}
                      className="rounded-lg bg-[#0B1F3A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#142D4E] disabled:opacity-60 dark:bg-white dark:text-[#0B1F3A]"
                    >
                      Approuver & activer
                    </button>
                    <button
                      type="button"
                      disabled={decisionLoadingId === c.id}
                      onClick={() => handleRegistrationDecision(c.id, 'reject')}
                      className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] disabled:opacity-60 dark:border-slate-700"
                    >
                      Refuser
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher par nom, e-mail ou code client..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
        >
          <option value="all">Tous les statuts</option>
          <option value="pending_approval">En attente d’approbation</option>
          <option value="inactive">Inactifs</option>
          <option value="active">Actifs</option>
          <option value="pending_verification">En attente OTP</option>
          <option value="rejected">Refusés</option>
          <option value="suspended">Suspendus</option>
          <option value="disabled">Désactivés</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
            <tr>
              <th className="px-4 py-3 font-medium">Code Client</th>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Pays / Devise</th>
              <th className="px-4 py-3 font-medium">Comptes / Cartes</th>
              <th className="px-4 py-3 font-medium">Statut</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((c) => (
              <tr key={c.id} className="hover:bg-[#F4F6F9]/50 dark:hover:bg-[#142D4E]/30">
                <td className="px-4 py-3 font-mono-tabular text-xs font-semibold text-[#64748B]">
                  {c.clientCode}
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#0B1F3A] dark:text-white">
                    {c.firstName} {c.lastName}
                  </div>
                  <div className="text-xs text-[#64748B]">{c.email}</div>
                </td>
                <td className="px-4 py-3 text-xs">
                  {c.country} · <span className="font-semibold">{c.preferredCurrency}</span>
                </td>
                <td className="px-4 py-3 font-mono-tabular text-xs">
                  {c.accountsCount ?? 0} compte(s) · {c.cardsCount ?? 0} carte(s)
                </td>
                <td className="px-4 py-3">
                  <StatusText status={c.status} />
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openDossier(c.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Fiche</span>
                    </button>
                    {canWrite && c.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(c.id, 'inactive')}
                        className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                      >
                        Inactiver
                      </button>
                    )}
                    {canWrite && c.status !== 'suspended' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(c.id, 'suspended')}
                        className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                      >
                        Suspendre
                      </button>
                    )}
                    {canWrite && c.status !== 'active' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(c.id, 'active')}
                        className="rounded bg-[#0B1F3A] px-2.5 py-1 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
                      >
                        Activer
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Detailed Client Dossier Modal */}
      {selectedDossier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-[#0B1F3A]">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4 dark:border-slate-700">
              <div>
                <div className="font-mono-tabular text-xs text-[#64748B]">
                  {selectedDossier.client.clientCode}
                </div>
                <h3 className="font-display text-xl font-bold">
                  {selectedDossier.client.firstName} {selectedDossier.client.lastName}
                </h3>
                <div className="mt-1 text-xs text-[#64748B]">
                  {selectedDossier.client.email} · {selectedDossier.client.phone} ·{' '}
                  {selectedDossier.client.address}, {selectedDossier.client.country}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDossier(null)}
                className="rounded-lg border border-slate-200 p-2 dark:border-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
              <div>
                <h4 className="mb-2 text-sm font-bold">
                  Comptes ({selectedDossier.accounts.length})
                </h4>
                <div className="space-y-2 text-xs">
                  {selectedDossier.accounts.map((a) => (
                    <div
                      key={a.id}
                      className="flex justify-between rounded border border-slate-200 p-2.5 dark:border-slate-700"
                    >
                      <div>
                        <div className="font-semibold">{a.label}</div>
                        <div className="font-mono-tabular text-[#64748B]">{a.accountNumber}</div>
                      </div>
                      <div className="text-right font-mono-tabular font-bold">
                        {formatMoney(a.availableBalanceCents, a.currency)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-sm font-bold">
                  Cartes bancaires ({selectedDossier.cards.length})
                </h4>
                <div className="space-y-2 text-xs">
                  {selectedDossier.cards.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded border border-slate-200 p-2.5 dark:border-slate-700"
                    >
                      <div>
                        <div className="font-mono-tabular font-semibold">{c.maskedPanSim}</div>
                        <div className="text-[#64748B]">{c.tierLabel}</div>
                      </div>
                      <StatusText status={c.status} />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6">
              <h4 className="mb-2 text-sm font-bold">
                Dernières opérations ({selectedDossier.transactions.length})
              </h4>
              <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {selectedDossier.transactions.slice(0, 8).map((t) => (
                  <div key={t.id} className="flex items-center justify-between py-2">
                    <span>
                      <span className="font-mono-tabular font-semibold">{t.reference}</span> —{' '}
                      {t.description}
                    </span>
                    <span className="font-mono-tabular font-semibold">
                      {formatMoney(t.amountCents, t.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminAccountsView({
  accounts,
  clients,
  canWrite,
  onRefresh,
}: {
  accounts: BankAccount[];
  clients: UserProfile[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [userId, setUserId] = useState(clients[0]?.id || '');
  const [accountType, setAccountType] = useState<AccountType>('checking');
  const [currency, setCurrency] = useState<CurrencyCode>('MUR');
  const [label, setLabel] = useState('Compte secondaire administré');

  const [adjustAccId, setAdjustAccId] = useState<string | null>(null);
  const [adjustDir, setAdjustDir] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState('1000');
  const [adjustReason, setAdjustReason] = useState('');
  const [feedback, setFeedback] = useState('');

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiRequest('/api/admin/accounts', {
        method: 'POST',
        body: { userId: userId || clients[0]?.id, accountType, currency, label },
      });
      await onRefresh();
      setFeedback('Compte créé pour le client.');
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  const handleStatusChange = async (id: string, status: AccountStatus) => {
    await apiRequest(`/api/admin/accounts/${id}`, {
      method: 'PATCH',
      body: { status, reason: `Statut compte modifié en ${status}` },
    });
    await onRefresh();
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustAccId) return;
    setFeedback('');
    try {
      await apiRequest(`/api/admin/accounts/${adjustAccId}/adjust-balance`, {
        method: 'POST',
        body: { direction: adjustDir, amount: Number(adjustAmount), reason: adjustReason },
      });
      setAdjustAccId(null);
      setAdjustReason('');
      await onRefresh();
      setFeedback('Régularisation administrative du solde enregistrée et journalisée.');
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Gestion des comptes bancaires
        </h2>
        <p className="text-sm text-[#64748B]">
          Ouverture, suspension et régularisation comptable justifiée des comptes bancaires.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      {canWrite && clients.length > 0 && (
        <form
          onSubmit={handleCreateAccount}
          className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <select
            value={userId || clients[0]?.id}
            onChange={(e) => setUserId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.firstName} {c.lastName} ({c.clientCode})
              </option>
            ))}
          </select>
          <select
            value={accountType}
            onChange={(e) => setAccountType(e.target.value as AccountType)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            {CURRENCY_LIST.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} – {c.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
          >
            Ouvrir le compte
          </button>
        </form>
      )}

      {adjustAccId && (
        <form
          onSubmit={handleAdjust}
          className="grid grid-cols-1 gap-3 rounded-lg border border-[#0B1F3A] bg-[#F4F6F9] p-5 sm:grid-cols-5 dark:border-slate-500 dark:bg-[#142D4E]"
        >
          <select
            value={adjustDir}
            onChange={(e) => setAdjustDir(e.target.value as 'credit' | 'debit')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          >
            <option value="credit">Crédit administratif (+)</option>
            <option value="debit">Débit administratif (-)</option>
          </select>
          <input
            type="number"
            step="0.01"
            min="1"
            required
            value={adjustAmount}
            onChange={(e) => setAdjustAmount(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <input
            type="text"
            required
            minLength={4}
            placeholder="Motif obligatoire de régularisation..."
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
            className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
            >
              Appliquer
            </button>
            <button
              type="button"
              onClick={() => setAdjustAccId(null)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600"
            >
              Annuler
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
            <tr>
              <th className="px-4 py-3 font-medium">Titulaire</th>
              <th className="px-4 py-3 font-medium">Compte / IBAN</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 text-right font-medium">Disponible</th>
              <th className="px-4 py-3 font-medium">Statut</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {accounts.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3 text-xs font-medium">{a.ownerLabel}</td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#0B1F3A] dark:text-white">{a.label}</div>
                  <div className="font-mono-tabular text-xs text-[#64748B]">{a.accountNumber}</div>
                </td>
                <td className="px-4 py-3 text-xs">{ACCOUNT_TYPE_LABELS[a.accountType]}</td>
                <td className="px-4 py-3 text-right font-mono-tabular font-semibold">
                  {formatMoney(a.availableBalanceCents, a.currency)}
                </td>
                <td className="px-4 py-3">
                  <StatusText status={a.status} />
                </td>
                <td className="px-4 py-3 text-right">
                  {canWrite && (
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAdjustAccId(a.id)}
                        className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                      >
                        Ajuster solde
                      </button>
                      {a.status === 'active' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(a.id, 'inactive')}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                          >
                            Inactiver
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(a.id, 'suspended')}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                          >
                            Suspendre
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(a.id, 'active')}
                          className="rounded bg-[#0B1F3A] px-2.5 py-1 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
                        >
                          Activer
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
