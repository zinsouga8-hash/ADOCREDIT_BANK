import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  ACCOUNT_TYPE_LABELS,
  AccountStatus,
  AccountType,
  COUNTRIES,
  CURRENCY_LIST,
  CurrencyCode,
  KYC_ID_DOCUMENT_LABELS,
  formatCustomAccountIdentifier,
  formatMoney,
  isValidCustomAccountIdentifier,
  normalizeCustomAccountIdentifier,
} from '../../shared/banking.ts';
import {
  apiRequest,
  downloadAuthenticatedFile,
  fetchAuthenticatedBlob,
} from '../../services/apiClient.ts';
import type {
  AdminActionEntry,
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
    identifierHistory?: AdminActionEntry[];
  } | null>(null);
  const [feedback, setFeedback] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  // Create client form (solde initial toujours à 0,00)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+33 6 00 00 00 00');
  const [birthDate, setBirthDate] = useState('1992-01-01');
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [address, setAddress] = useState('24 Avenue de l’Opéra, Paris, France');
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode>('EUR');
  const [password, setPassword] = useState('');
  const [clientPin, setClientPin] = useState('');

  // Edit client dossier form
  const [editingProfile, setEditingProfile] = useState(false);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCountry, setEditCountry] = useState(COUNTRIES[0]);
  const [editAddress, setEditAddress] = useState('');
  const [editCurrency, setEditCurrency] = useState<CurrencyCode>('EUR');
  const [editReason, setEditReason] = useState('Mise à jour administrative du dossier client');
  const [savingProfile, setSavingProfile] = useState(false);

  // Security code regeneration confirmation state
  const [confirmRegenAccountId, setConfirmRegenAccountId] = useState<string | null>(null);
  const [regenLoadingId, setRegenLoadingId] = useState<string | null>(null);

  // Account identifier editing inside dossier
  const [editIdAccId, setEditIdAccId] = useState<string | null>(null);
  const [newIdentifierInput, setNewIdentifierInput] = useState('');
  const [identifierReason, setIdentifierReason] = useState('Attribution administrative d’identifiant');
  const [confirmIdentifierAcc, setConfirmIdentifierAcc] = useState<{
    accountId: string;
    previousIdentifier: string;
    newIdentifier: string;
    reason: string;
  } | null>(null);
  const [savingIdentifier, setSavingIdentifier] = useState(false);

  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [decisionLoadingId, setDecisionLoadingId] = useState<string | null>(null);
  const [dossierLoadingId, setDossierLoadingId] = useState<string | null>(null);
  const [statusLoadingId, setStatusLoadingId] = useState<string | null>(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [kycPreview, setKycPreview] = useState<{
    title: string;
    url: string;
    mimeType: string;
    fileName: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (kycPreview?.url) {
        URL.revokeObjectURL(kycPreview.url);
      }
    };
  }, [kycPreview]);

  const pendingRegistrations = clients.filter((c) => c.status === 'pending_approval');
  const approvedInactiveClients = clients.filter((c) => c.status === 'inactive');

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

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    } catch {
      setFeedback('Impossible de copier dans le presse-papiers.');
    }
  };

  const syncEditFormFromClient = (client: UserProfile) => {
    setEditFirstName(client.firstName);
    setEditLastName(client.lastName);
    setEditEmail(client.email);
    setEditPhone(client.phone);
    setEditCountry(client.country);
    setEditAddress(client.address);
    setEditCurrency(client.preferredCurrency);
    setEditReason('Mise à jour administrative du dossier client');
  };

  const openDossier = async (id: string) => {
    setFeedback('');
    setDossierLoadingId(id);
    try {
      const res = await apiRequest<NonNullable<typeof selectedDossier>>(`/api/admin/clients/${id}`);
      setSelectedDossier(res);
      syncEditFormFromClient(res.client);
      setEditingProfile(false);
      setConfirmRegenAccountId(null);
      setEditIdAccId(null);
      setConfirmIdentifierAcc(null);
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de charger le dossier du client.');
    } finally {
      setDossierLoadingId(null);
    }
  };

  const openKycPreview = async (clientId: string, kind: 'id' | 'address', title: string) => {
    setFeedback('');
    try {
      const { blob, contentType, filename } = await fetchAuthenticatedBlob(
        `/api/admin/clients/${clientId}/kyc/${kind}`
      );
      if (kycPreview?.url) URL.revokeObjectURL(kycPreview.url);
      const url = URL.createObjectURL(blob);
      setKycPreview({ title, url, mimeType: contentType, fileName: filename });
    } catch (err: any) {
      setFeedback(err.message || 'Impossible d’ouvrir le document.');
    }
  };

  const downloadKycDocument = async (
    clientId: string,
    kind: 'id' | 'address',
    fallbackName: string
  ) => {
    setFeedback('');
    try {
      await downloadAuthenticatedFile(
        `/api/admin/clients/${clientId}/kyc/${kind}?download=1`,
        fallbackName
      );
    } catch (err: any) {
      setFeedback(err.message || 'Téléchargement du document impossible.');
    }
  };

  const handleRegistrationDecision = async (id: string, decision: 'approve' | 'reject') => {
    setFeedback('');
    setDecisionLoadingId(id);
    try {
      const res = await apiRequest<{ message?: string }>(`/api/admin/registrations/${id}/decision`, {
        method: 'POST',
        body: {
          decision,
          reason:
            decisionNotes[id]?.trim() ||
            (decision === 'approve'
              ? "Dossier d'inscription approuvé (en attente d'activation manuelle)"
              : "Demande d'inscription refusée par le service administratif"),
        },
      });
      await onRefresh();
      if (selectedDossier?.client.id === id) {
        await openDossier(id);
      }
      setFeedback(
        res.message ||
          (decision === 'approve'
            ? 'Demande approuvée : le compte est approuvé mais demeure inactif jusqu’à son activation.'
            : 'Demande d’inscription refusée.')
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
    setStatusLoadingId(`${id}:${status}`);
    try {
      await apiRequest(`/api/admin/clients/${id}`, {
        method: 'PATCH',
        body: { status, reason: `Statut modifié vers ${status} par l’administration` },
      });
      await onRefresh();
      if (selectedDossier?.client.id === id) {
        await openDossier(id);
      }
      setFeedback(
        status === 'active'
          ? 'Compte client activé avec succès.'
          : status === 'inactive'
          ? 'Compte client passé en statut inactif avec succès.'
          : status === 'suspended'
          ? 'Compte client suspendu avec succès.'
          : 'Statut du client mis à jour.'
      );
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier le statut du client.');
    } finally {
      setStatusLoadingId(null);
    }
  };

  const handleSaveClientProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDossier) return;
    setFeedback('');
    setSavingProfile(true);
    try {
      await apiRequest(`/api/admin/clients/${selectedDossier.client.id}`, {
        method: 'PATCH',
        body: {
          firstName: editFirstName,
          lastName: editLastName,
          email: editEmail,
          phone: editPhone,
          country: editCountry,
          address: editAddress,
          preferredCurrency: editCurrency,
          reason: editReason.trim() || 'Mise à jour administrative du dossier client',
        },
      });
      await onRefresh();
      await openDossier(selectedDossier.client.id);
      setEditingProfile(false);
      setFeedback('Informations du client enregistrées et synchronisées avec succès.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible d’enregistrer les modifications du client.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRegenerateCodes = async (accountId: string) => {
    if (!selectedDossier) return;
    setFeedback('');
    setRegenLoadingId(accountId);
    try {
      const res = await apiRequest<{ message?: string }>(
        `/api/admin/accounts/${accountId}/regenerate-codes`,
        { method: 'POST', body: {} }
      );
      setConfirmRegenAccountId(null);
      await openDossier(selectedDossier.client.id);
      setFeedback(res.message || 'Nouveaux codes de sécurité générés.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de régénérer les codes.');
    } finally {
      setRegenLoadingId(null);
    }
  };

  const handlePrepareIdentifierUpdate = (acc: BankAccount) => {
    setFeedback('');
    const normalized = normalizeCustomAccountIdentifier(newIdentifierInput);
    if (!isValidCustomAccountIdentifier(normalized)) {
      setFeedback('Format invalide : saisissez exactement FR76 suivi de 17 chiffres (21 caractères au total).');
      return;
    }
    if (normalized === acc.ibanSim) {
      setFeedback('Le nouvel identifiant saisi est identique à l’identifiant actuel.');
      return;
    }
    setConfirmIdentifierAcc({
      accountId: acc.id,
      previousIdentifier: acc.ibanSim,
      newIdentifier: normalized,
      reason: identifierReason.trim() || 'Modification administrative de l’identifiant de compte',
    });
  };

  const handleConfirmIdentifierUpdate = async () => {
    if (!confirmIdentifierAcc || !selectedDossier) return;
    setFeedback('');
    setSavingIdentifier(true);
    try {
      const res = await apiRequest<{ message?: string }>(
        `/api/admin/accounts/${confirmIdentifierAcc.accountId}/identifier`,
        {
          method: 'POST',
          body: {
            identifier: confirmIdentifierAcc.newIdentifier,
            reason: confirmIdentifierAcc.reason,
          },
        }
      );
      setConfirmIdentifierAcc(null);
      setEditIdAccId(null);
      setNewIdentifierInput('');
      await onRefresh();
      await openDossier(selectedDossier.client.id);
      setFeedback(res.message || 'Identifiant de compte mis à jour et synchronisé.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier l’identifiant du compte.');
    } finally {
      setSavingIdentifier(false);
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    if (!/^\d{6}$/.test(clientPin)) {
      setFeedback('Le code PIN du client doit contenir exactement 6 chiffres.');
      return;
    }
    setCreateLoading(true);
    try {
      await apiRequest('/api/admin/clients', {
        method: 'POST',
        body: {
          firstName,
          lastName,
          email,
          phone,
          birthDate,
          country,
          address,
          password,
          pin: clientPin,
          preferredCurrency,
        },
      });
      setShowCreate(false);
      setFirstName('');
      setLastName('');
      setEmail('');
      setPassword('');
      setClientPin('');
      await onRefresh();
      setFeedback('Compte client créé avec un solde initial de 0,00 (statut Approuvé · Inactif jusqu’à activation).');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de créer le client.');
    } finally {
      setCreateLoading(false);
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
            Consultez et modifiez les dossiers complets, codes de sécurité admin, identifiants et statuts d’accès.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            <span>Créer un client</span>
          </button>
        )}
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
          <input
            type="tel"
            required
            placeholder="Téléphone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <input
            type="date"
            required
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
          <input
            type="text"
            required
            placeholder="Adresse complète"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2 dark:border-slate-700 dark:bg-[#0B1F3A]"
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
          <div className="flex items-center rounded-lg border border-slate-200 bg-[#F4F6F9] px-3 py-2 font-mono-tabular text-xs font-semibold text-[#0B1F3A] dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-slate-200">
            Solde à l’ouverture : 0,00 {preferredCurrency}
          </div>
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
            disabled={createLoading}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 sm:col-span-4"
          >
            {createLoading ? 'Création en cours...' : 'Créer le client (solde 0,00 — statut Inactif)'}
          </button>
        </form>
      )}

      {pendingRegistrations.length > 0 && (
        <section className="space-y-3 rounded-xl border border-[#0B1F3A]/25 bg-[#F4F6F9] p-4 sm:p-5 dark:border-slate-700 dark:bg-[#0B1F3A]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                Étape 1 — Demandes d’inscription en attente d’approbation ({pendingRegistrations.length})
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-300">
                Vérifiez toutes les informations saisies et les justificatifs KYC. Chaque compte est créé à 0,00 ; l’approbation passe le compte en statut « Approuvé · Inactif » sans l’activer immédiatement.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            {pendingRegistrations.map((c) => {
              const idTypeLabel = c.kycSummary?.idDocumentType
                ? KYC_ID_DOCUMENT_LABELS[c.kycSummary.idDocumentType]
                : 'Non précisé';
              return (
                <div
                  key={c.id}
                  className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#060F1D]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0B1F3A] dark:text-white">
                          {c.firstName} {c.lastName}
                        </span>
                        <span className="font-mono-tabular text-xs text-[#64748B]">
                          {c.clientCode}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-[#64748B]">
                        Inscrit le {new Date(c.createdAt).toLocaleString('fr-FR')} · Solde initial : 0,00 {c.preferredCurrency}
                      </div>
                    </div>
                    <StatusText status={c.status} />
                  </div>

                  {/* Toutes les informations saisies à l'inscription */}
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-[#F4F6F9]/70 p-3 text-xs sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-[#0B1F3A]/50">
                    <div>
                      <span className="text-[#64748B]">E-mail :</span>{' '}
                      <span className="font-medium text-[#0B1F3A] dark:text-white">{c.email}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Téléphone :</span>{' '}
                      <span className="font-medium text-[#0B1F3A] dark:text-white">{c.phone}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Date de naissance :</span>{' '}
                      <span className="font-mono-tabular font-medium text-[#0B1F3A] dark:text-white">
                        {c.birthDate}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Pays / Devise :</span>{' '}
                      <span className="font-medium text-[#0B1F3A] dark:text-white">
                        {c.country} ({c.preferredCurrency})
                      </span>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4">
                      <span className="text-[#64748B]">Adresse complète :</span>{' '}
                      <span className="font-medium text-[#0B1F3A] dark:text-white">{c.address}</span>
                    </div>
                  </div>

                  {/* Documents KYC */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-xs dark:border-slate-800">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0B1F3A] dark:text-white">
                          Pièce d’identité : {idTypeLabel}
                        </div>
                        <div className="truncate text-[#64748B]">
                          {c.kycSummary?.hasIdDocument
                            ? `${c.kycSummary.idDocumentName} (${Math.round((c.kycSummary.idDocumentSizeBytes || 0) / 1024)} Ko)`
                            : 'Aucun document transmis'}
                        </div>
                      </div>
                      {c.kycSummary?.hasIdDocument && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              openKycPreview(
                                c.id,
                                'id',
                                `${idTypeLabel} — ${c.firstName} ${c.lastName}`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Voir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadKycDocument(
                                c.id,
                                'id',
                                c.kycSummary?.idDocumentName || 'piece-identite'
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                          >
                            <Download className="h-3 w-3" />
                            <span>Télécharger</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-xs dark:border-slate-800">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0B1F3A] dark:text-white">
                          Justificatif de domicile (optionnel)
                        </div>
                        <div className="truncate text-[#64748B]">
                          {c.kycSummary?.hasProofOfAddress
                            ? `${c.kycSummary.proofOfAddressName} (${Math.round((c.kycSummary.proofOfAddressSizeBytes || 0) / 1024)} Ko)`
                            : 'Non fourni (optionnel)'}
                        </div>
                      </div>
                      {c.kycSummary?.hasProofOfAddress && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              openKycPreview(
                                c.id,
                                'address',
                                `Justificatif de domicile — ${c.firstName} ${c.lastName}`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Voir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadKycDocument(
                                c.id,
                                'address',
                                c.kycSummary?.proofOfAddressName || 'justificatif-domicile'
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                          >
                            <Download className="h-3 w-3" />
                            <span>Télécharger</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        placeholder="Note ou motif administratif (optionnel)..."
                        value={decisionNotes[c.id] ?? ''}
                        onChange={(e) =>
                          setDecisionNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                        }
                        className="w-full min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:min-w-[200px] dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                      <button
                        type="button"
                        disabled={decisionLoadingId === c.id}
                        onClick={() => handleRegistrationDecision(c.id, 'approve')}
                        className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Approuver (statut Inactif)
                      </button>
                      <button
                        type="button"
                        disabled={decisionLoadingId === c.id}
                        onClick={() => handleRegistrationDecision(c.id, 'reject')}
                        className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        Refuser
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {approvedInactiveClients.length > 0 && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <div>
            <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
              Étape 2 — Comptes approuvés en attente d’activation ({approvedInactiveClients.length})
            </h3>
            <p className="text-xs text-[#64748B] dark:text-slate-300">
              Ces dossiers ont déjà été approuvés mais restent inactifs jusqu’à leur activation manuelle.
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {approvedInactiveClients.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-[#0B1F3A] dark:text-white">
                    {c.firstName} {c.lastName}
                  </span>{' '}
                  <span className="font-mono-tabular text-[#64748B]">({c.clientCode})</span> ·{' '}
                  <span className="break-all text-[#64748B]">{c.email}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openDossier(c.id)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Voir dossier</span>
                  </button>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(c.id, 'active')}
                      className="rounded bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
                    >
                      Activer le compte
                    </button>
                  )}
                </div>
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
          <option value="inactive">Compte inactif</option>
          <option value="active">Actifs</option>
          <option value="pending_verification">En attente OTP</option>
          <option value="rejected">Refusés</option>
          <option value="suspended">Suspendus</option>
          <option value="disabled">Désactivés</option>
        </select>
      </div>

      {/* Mobile stacked cards for Clients */}
      <div className="space-y-3 md:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucun client trouvé.
          </div>
        ) : (
          filtered.map((c) => {
            const isDossierLoading = dossierLoadingId === c.id;
            const isStatusBusy = statusLoadingId?.startsWith(`${c.id}:`) || decisionLoadingId === c.id;
            return (
              <div
                key={c.id}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#0B1F3A] dark:text-white">
                      {c.firstName} {c.lastName}
                    </div>
                    <div className="truncate text-xs text-[#64748B]">{c.email}</div>
                    <div className="mt-1 font-mono-tabular text-[11px] font-semibold text-[#64748B]">
                      {c.clientCode}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <StatusText status={c.status} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-2 text-xs dark:border-slate-800">
                  <span>
                    {c.country} · <span className="font-semibold">{c.preferredCurrency}</span>
                  </span>
                  <span className="font-mono-tabular text-[#64748B]">
                    {c.accountsCount ?? 0} compte(s) · {c.cardsCount ?? 0} carte(s)
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isDossierLoading}
                    onClick={() => openDossier(c.id)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] disabled:opacity-60 dark:border-slate-700"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>{isDossierLoading ? 'Ouverture...' : 'Dossier'}</span>
                  </button>
                  {canWrite && c.status === 'pending_approval' && (
                    <>
                      <button
                        type="button"
                        disabled={isStatusBusy}
                        onClick={() => handleRegistrationDecision(c.id, 'approve')}
                        className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Approuver
                      </button>
                      <button
                        type="button"
                        disabled={isStatusBusy}
                        onClick={() => handleRegistrationDecision(c.id, 'reject')}
                        className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        Refuser
                      </button>
                    </>
                  )}
                  {canWrite && c.status === 'active' && (
                    <button
                      type="button"
                      disabled={isStatusBusy}
                      onClick={() => handleStatusChange(c.id, 'inactive')}
                      className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {statusLoadingId === `${c.id}:inactive` ? 'Traitement...' : 'Inactiver'}
                    </button>
                  )}
                  {canWrite && c.status !== 'suspended' && c.status !== 'rejected' && (
                    <button
                      type="button"
                      disabled={isStatusBusy}
                      onClick={() => handleStatusChange(c.id, 'suspended')}
                      className="rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {statusLoadingId === `${c.id}:suspended` ? 'Traitement...' : 'Suspendre'}
                    </button>
                  )}
                  {canWrite &&
                    (c.status === 'inactive' || c.status === 'suspended' || c.status === 'disabled') && (
                      <button
                        type="button"
                        disabled={isStatusBusy}
                        onClick={() => handleStatusChange(c.id, 'active')}
                        className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {statusLoadingId === `${c.id}:active` ? 'Activation...' : 'Activer'}
                      </button>
                    )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop table for Clients */}
      <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full min-w-[680px] text-left text-sm">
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
            {filtered.map((c) => {
              const isDossierLoading = dossierLoadingId === c.id;
              const isStatusBusy = statusLoadingId?.startsWith(`${c.id}:`) || decisionLoadingId === c.id;
              return (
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
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={isDossierLoading}
                        onClick={() => openDossier(c.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] disabled:opacity-60 dark:border-slate-700"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>{isDossierLoading ? '...' : 'Dossier'}</span>
                      </button>
                      {canWrite && c.status === 'pending_approval' && (
                        <>
                          <button
                            type="button"
                            disabled={isStatusBusy}
                            onClick={() => handleRegistrationDecision(c.id, 'approve')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            Approuver
                          </button>
                          <button
                            type="button"
                            disabled={isStatusBusy}
                            onClick={() => handleRegistrationDecision(c.id, 'reject')}
                            className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            Refuser
                          </button>
                        </>
                      )}
                      {canWrite && c.status === 'active' && (
                        <button
                          type="button"
                          disabled={isStatusBusy}
                          onClick={() => handleStatusChange(c.id, 'inactive')}
                          className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          {statusLoadingId === `${c.id}:inactive` ? '...' : 'Inactiver'}
                        </button>
                      )}
                      {canWrite && c.status !== 'suspended' && c.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={isStatusBusy}
                          onClick={() => handleStatusChange(c.id, 'suspended')}
                          className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          {statusLoadingId === `${c.id}:suspended` ? '...' : 'Suspendre'}
                        </button>
                      )}
                      {canWrite &&
                        (c.status === 'inactive' || c.status === 'suspended' || c.status === 'disabled') && (
                          <button
                            type="button"
                            disabled={isStatusBusy}
                            onClick={() => handleStatusChange(c.id, 'active')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {statusLoadingId === `${c.id}:active` ? '...' : 'Activer'}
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

      {/* Detailed Client Dossier Modal */}
      {selectedDossier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-700 dark:bg-[#0B1F3A]">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-700">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono-tabular text-xs text-[#64748B]">
                    {selectedDossier.client.clientCode}
                  </span>
                  <StatusText status={selectedDossier.client.status} />
                </div>
                <h3 className="mt-1 font-display text-xl font-bold">
                  {selectedDossier.client.firstName} {selectedDossier.client.lastName}
                </h3>
                <div className="mt-1 text-xs text-[#64748B]">
                  Inscrit le {new Date(selectedDossier.client.createdAt).toLocaleString('fr-FR')}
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

            {feedback && (
              <div className="mt-4 rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-2.5 text-xs font-medium text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
                {feedback}
              </div>
            )}

            {/* Informations complètes + modification du client */}
            <div className="mt-5 rounded-lg border border-slate-200 bg-[#F4F6F9]/70 p-4 dark:border-slate-800 dark:bg-[#060F1D]/60">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#0B1F3A] dark:text-white">
                  Informations d’inscription et profil du client
                </h4>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      syncEditFormFromClient(selectedDossier.client);
                      setEditingProfile((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{editingProfile ? 'Fermer l’édition' : 'Modifier les informations'}</span>
                  </button>
                )}
              </div>

              {editingProfile ? (
                <form onSubmit={handleSaveClientProfile} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <label className="mb-1 block font-semibold">Prénom</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={editFirstName}
                        onChange={(e) => setEditFirstName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold">Nom</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={editLastName}
                        onChange={(e) => setEditLastName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold">Adresse e-mail</label>
                      <input
                        type="email"
                        required
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold">Téléphone</label>
                      <input
                        type="tel"
                        required
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold">Pays</label>
                      <select
                        value={editCountry}
                        onChange={(e) => setEditCountry(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      >
                        {COUNTRIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold">Devise principale</label>
                      <select
                        value={editCurrency}
                        onChange={(e) => setEditCurrency(e.target.value as CurrencyCode)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      >
                        {CURRENCY_LIST.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} – {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold">Adresse complète</label>
                      <input
                        type="text"
                        required
                        minLength={4}
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold">Motif administratif</label>
                      <input
                        type="text"
                        value={editReason}
                        onChange={(e) => setEditReason(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {savingProfile ? 'Enregistrement...' : 'Enregistrer les modifications'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingProfile(false)}
                      className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      Annuler
                    </button>
                  </div>
                </form>
              ) : (
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <div className="text-[#64748B]">Nom &amp; Prénom</div>
                    <div className="font-semibold text-[#0B1F3A] dark:text-white">
                      {selectedDossier.client.firstName} {selectedDossier.client.lastName}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Adresse e-mail</div>
                    <div className="font-semibold text-[#0B1F3A] dark:text-white">
                      {selectedDossier.client.email}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Téléphone</div>
                    <div className="font-semibold text-[#0B1F3A] dark:text-white">
                      {selectedDossier.client.phone}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Date de naissance</div>
                    <div className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                      {selectedDossier.client.birthDate}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Pays &amp; Devise</div>
                    <div className="font-semibold text-[#0B1F3A] dark:text-white">
                      {selectedDossier.client.country} ({selectedDossier.client.preferredCurrency})
                    </div>
                  </div>
                  <div>
                    <div className="text-[#64748B]">Adresse complète</div>
                    <div className="font-semibold text-[#0B1F3A] dark:text-white">
                      {selectedDossier.client.address}
                    </div>
                  </div>
                </div>
              )}

              {canWrite && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  {selectedDossier.client.status === 'pending_approval' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          handleRegistrationDecision(selectedDossier.client.id, 'approve')
                        }
                        className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        Approuver la demande (statut Inactif)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleRegistrationDecision(selectedDossier.client.id, 'reject')
                        }
                        className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Refuser
                      </button>
                    </>
                  )}
                  {(selectedDossier.client.status === 'inactive' ||
                    selectedDossier.client.status === 'suspended' ||
                    selectedDossier.client.status === 'disabled') && (
                    <button
                      type="button"
                      disabled={statusLoadingId !== null}
                      onClick={() => handleStatusChange(selectedDossier.client.id, 'active')}
                      className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      Activer le compte
                    </button>
                  )}
                  {selectedDossier.client.status === 'active' && (
                    <button
                      type="button"
                      disabled={statusLoadingId !== null}
                      onClick={() => handleStatusChange(selectedDossier.client.id, 'inactive')}
                      className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      Inactiver le compte
                    </button>
                  )}
                  {selectedDossier.client.status !== 'suspended' &&
                    selectedDossier.client.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={statusLoadingId !== null}
                        onClick={() => handleStatusChange(selectedDossier.client.id, 'suspended')}
                        className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        Suspendre
                      </button>
                    )}
                </div>
              )}
            </div>

            {/* Codes de sécurité admin uniquement + Identifiants personnalisés des comptes */}
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A] dark:text-white">
                  <KeyRound className="h-4 w-4" />
                  <span>Comptes, identifiants personnalisés et codes de sécurité (Admin uniquement)</span>
                </h4>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                Les codes CAT, COT, CCF et CFT ne sont jamais visibles par le client. L’identifiant personnalisé (<span className="font-mono-tabular font-semibold">FR76</span> + 17 chiffres) est un identifiant fictif interne et non un IBAN officiel.
              </div>

              <div className="space-y-4">
                {selectedDossier.accounts.map((acc) => {
                  const codes = acc.securityCodes;
                  const codeItems = codes
                    ? [
                        { key: 'cat', label: 'Code CAT', value: codes.catCode },
                        { key: 'cot', label: 'Code COT', value: codes.cotCode },
                        { key: 'tax', label: 'Code CCF', value: codes.taxCode },
                        { key: 'cft', label: 'Code CFT', value: codes.cftCode },
                      ]
                    : [];
                  const isEditingThisId = editIdAccId === acc.id;

                  return (
                    <div
                      key={acc.id}
                      className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-xs dark:border-slate-700 dark:bg-[#060F1D]/60"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#0B1F3A] dark:text-white">
                              {acc.label}
                            </span>
                            <span className="font-mono-tabular text-[#64748B]">
                              ({acc.accountNumber})
                            </span>
                            <StatusText status={acc.status} />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span className="text-[#64748B]">Identifiant de compte :</span>
                            <span
                              data-no-translate="true"
                              className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white"
                            >
                              {formatCustomAccountIdentifier(acc.ibanSim)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(acc.ibanSim, `id-${acc.id}`)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                            >
                              {copiedKey === `id-${acc.id}` ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>{copiedKey === `id-${acc.id}` ? 'Copié !' : 'Copier'}</span>
                            </button>
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditIdAccId(isEditingThisId ? null : acc.id);
                                  setNewIdentifierInput(acc.ibanSim);
                                  setConfirmIdentifierAcc(null);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                              >
                                <Edit3 className="h-3 w-3" />
                                <span>Modifier l’identifiant</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="text-right font-mono-tabular text-sm font-bold text-[#0B1F3A] dark:text-white">
                          {formatMoney(acc.availableBalanceCents, acc.currency)}
                        </div>
                      </div>

                      {isEditingThisId && canWrite && (
                        <div className="space-y-3 rounded-lg border border-slate-300 bg-[#F4F6F9] p-3 dark:border-slate-700 dark:bg-[#0B1F3A]">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] font-semibold">
                                Nouvel identifiant (FR76 + 17 chiffres)
                              </label>
                              <input
                                type="text"
                                data-no-translate="true"
                                value={newIdentifierInput}
                                onChange={(e) =>
                                  setNewIdentifierInput(normalizeCustomAccountIdentifier(e.target.value))
                                }
                                placeholder="FR76 0000 0000 0000 0000 0"
                                maxLength={28}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-[#060F1D]"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold">Motif</label>
                              <input
                                type="text"
                                value={identifierReason}
                                onChange={(e) => setIdentifierReason(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-[#060F1D]"
                              />
                            </div>
                          </div>

                          {confirmIdentifierAcc && confirmIdentifierAcc.accountId === acc.id ? (
                            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/40">
                              <div className="font-bold text-amber-900 dark:text-amber-200">
                                Confirmer la modification de l’identifiant
                              </div>
                              <div className="mt-1 font-mono-tabular">
                                {confirmIdentifierAcc.previousIdentifier} →{' '}
                                <span className="font-bold">{confirmIdentifierAcc.newIdentifier}</span>
                              </div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={savingIdentifier}
                                  onClick={handleConfirmIdentifierUpdate}
                                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                >
                                  {savingIdentifier ? 'Enregistrement...' : 'Confirmer la modification'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmIdentifierAcc(null)}
                                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                                >
                                  Annuler
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => handlePrepareIdentifierUpdate(acc)}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                Valider le format et préparer
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditIdAccId(null)}
                                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                              >
                                Annuler
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Codes de sécurité générés automatiquement */}
                      <div className="rounded-lg border border-slate-200 bg-[#F4F6F9]/80 p-3 dark:border-slate-800 dark:bg-[#0B1F3A]">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#0B1F3A] dark:text-white">
                            Codes de transfert (CAT · COT · CCF · CFT)
                          </span>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmRegenAccountId(
                                  confirmRegenAccountId === acc.id ? null : acc.id
                                )
                              }
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-[#F4F6F9] dark:border-slate-700 dark:bg-[#060F1D]"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Régénérer les codes</span>
                            </button>
                          )}
                        </div>

                        {confirmRegenAccountId === acc.id && (
                          <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] dark:border-amber-800 dark:bg-amber-950/40">
                            <div className="font-semibold text-amber-900 dark:text-amber-200">
                              Confirmer la régénération des 4 codes pour ce compte ? Les virements en cours seront automatiquement synchronisés avec les nouveaux codes.
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={regenLoadingId === acc.id}
                                onClick={() => handleRegenerateCodes(acc.id)}
                                className="rounded bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                {regenLoadingId === acc.id ? 'Génération...' : 'Confirmer'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRegenAccountId(null)}
                                className="rounded bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700"
                              >
                                Annuler
                              </button>
                            </div>
                          </div>
                        )}

                        <div
                          data-no-translate="true"
                          className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
                        >
                          {codeItems.map((item) => {
                            const k = `${acc.id}-${item.key}`;
                            return (
                              <div
                                key={k}
                                className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-[#060F1D]"
                              >
                                <div className="min-w-0">
                                  <div className="text-[10px] font-semibold uppercase text-[#64748B]">
                                    {item.label}
                                  </div>
                                  <div className="truncate font-mono-tabular text-xs font-bold text-[#0B1F3A] dark:text-white">
                                    {item.value}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(item.value, k)}
                                  className="shrink-0 rounded border border-slate-300 px-2 py-1 text-[10px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                                >
                                  {copiedKey === k ? 'Copié !' : 'Copier'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Historique des modifications d'identifiant du client */}
            {selectedDossier.identifierHistory && selectedDossier.identifierHistory.length > 0 && (
              <div className="mt-5 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#060F1D]/60">
                <h4 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B1F3A] dark:text-white">
                  <History className="h-4 w-4" />
                  <span>Historique des modifications d’identifiant ({selectedDossier.identifierHistory.length})</span>
                </h4>
                <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  {selectedDossier.identifierHistory.map((h) => (
                    <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-mono-tabular font-semibold">
                          {String(h.payloadJson?.previousIdentifier || '—')} →{' '}
                          {String(h.payloadJson?.newIdentifier || '—')}
                        </span>
                        <div className="text-[11px] text-[#64748B]">{h.reason}</div>
                      </div>
                      <span className="text-[11px] text-[#64748B]">
                        {new Date(h.createdAt).toLocaleString('fr-FR')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Pièces justificatives KYC */}
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-4 text-xs dark:border-slate-700">
                <div className="flex items-center gap-2 font-bold text-[#0B1F3A] dark:text-white">
                  <FileText className="h-4 w-4" />
                  <span>
                    Pièce d’identité :{' '}
                    {selectedDossier.client.kycSummary?.idDocumentType
                      ? KYC_ID_DOCUMENT_LABELS[selectedDossier.client.kycSummary.idDocumentType]
                      : 'Non précisée'}
                  </span>
                </div>
                <div className="mt-1 text-[#64748B]">
                  {selectedDossier.client.kycSummary?.hasIdDocument
                    ? `${selectedDossier.client.kycSummary.idDocumentName} (${Math.round((selectedDossier.client.kycSummary.idDocumentSizeBytes || 0) / 1024)} Ko)`
                    : 'Aucun document fourni'}
                </div>
                {selectedDossier.client.kycSummary?.hasIdDocument && (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openKycPreview(
                          selectedDossier.client.id,
                          'id',
                          `Pièce d’identité — ${selectedDossier.client.firstName} ${selectedDossier.client.lastName}`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 font-medium hover:bg-[#F4F6F9] dark:border-slate-600"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Visualiser</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadKycDocument(
                          selectedDossier.client.id,
                          'id',
                          selectedDossier.client.kycSummary?.idDocumentName || 'piece-identite'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 font-medium hover:bg-[#F4F6F9] dark:border-slate-600"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Télécharger</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-4 text-xs dark:border-slate-700">
                <div className="flex items-center gap-2 font-bold text-[#0B1F3A] dark:text-white">
                  <FileText className="h-4 w-4" />
                  <span>Justificatif de domicile (optionnel)</span>
                </div>
                <div className="mt-1 text-[#64748B]">
                  {selectedDossier.client.kycSummary?.hasProofOfAddress
                    ? `${selectedDossier.client.kycSummary.proofOfAddressName} (${Math.round((selectedDossier.client.kycSummary.proofOfAddressSizeBytes || 0) / 1024)} Ko)`
                    : 'Non fourni par le client (document optionnel)'}
                </div>
                {selectedDossier.client.kycSummary?.hasProofOfAddress && (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openKycPreview(
                          selectedDossier.client.id,
                          'address',
                          `Justificatif de domicile — ${selectedDossier.client.firstName} ${selectedDossier.client.lastName}`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 font-medium hover:bg-[#F4F6F9] dark:border-slate-600"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Visualiser</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadKycDocument(
                          selectedDossier.client.id,
                          'address',
                          selectedDossier.client.kycSummary?.proofOfAddressName || 'justificatif-domicile'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 font-medium hover:bg-[#F4F6F9] dark:border-slate-600"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Télécharger</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
              <div>
                <h4 className="mb-2 text-sm font-bold">
                  Cartes bancaires ({selectedDossier.cards.length})
                </h4>
                <div className="space-y-2 text-xs">
                  {selectedDossier.cards.length === 0 ? (
                    <div className="text-[#64748B]">Aucune carte émise.</div>
                  ) : (
                    selectedDossier.cards.map((c) => (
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
                    ))
                  )}
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-sm font-bold">
                  Dernières opérations ({selectedDossier.transactions.length})
                </h4>
                <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  {selectedDossier.transactions.length === 0 ? (
                    <div className="py-2 text-[#64748B]">Aucune opération enregistrée.</div>
                  ) : (
                    selectedDossier.transactions.slice(0, 6).map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-2 py-2">
                        <span className="min-w-0 truncate">
                          <span className="font-mono-tabular font-semibold">{t.reference}</span> —{' '}
                          {t.description}
                        </span>
                        <span className="shrink-0 font-mono-tabular font-semibold">
                          {formatMoney(t.amountCents, t.currency)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KYC Document Preview Modal */}
      {kycPreview && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#0B1F3A]">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-700">
              <div className="min-w-0">
                <h3 className="truncate font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
                  {kycPreview.title}
                </h3>
                <div className="truncate text-xs text-[#64748B]">{kycPreview.fileName}</div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={kycPreview.url}
                  download={kycPreview.fileName}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-600"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Télécharger</span>
                </a>
                <button
                  type="button"
                  onClick={() => setKycPreview(null)}
                  className="rounded-lg border border-slate-200 p-1.5 dark:border-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#F4F6F9] p-4 dark:bg-[#060F1D]">
              {kycPreview.mimeType === 'application/pdf' ? (
                <iframe
                  src={kycPreview.url}
                  title={kycPreview.title}
                  className="h-[72vh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-700"
                />
              ) : (
                <div className="flex justify-center">
                  <img
                    src={kycPreview.url}
                    alt={kycPreview.title}
                    className="max-h-[72vh] rounded-lg border border-slate-200 object-contain dark:border-slate-700"
                  />
                </div>
              )}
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
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [label, setLabel] = useState('Compte secondaire administré');
  const [searchQuery, setSearchQuery] = useState('');

  const [adjustAccId, setAdjustAccId] = useState<string | null>(null);
  const [adjustDir, setAdjustDir] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState('1000');
  const [adjustReason, setAdjustReason] = useState('');

  // Identifier modification modal/panel state
  const [editingIdentifierAccount, setEditingIdentifierAccount] = useState<BankAccount | null>(null);
  const [newIdentifier, setNewIdentifier] = useState('');
  const [identifierReason, setIdentifierReason] = useState('Modification administrative de l’identifiant');
  const [confirmIdentifierChange, setConfirmIdentifierChange] = useState(false);
  const [savingIdentifier, setSavingIdentifier] = useState(false);

  const [identifierHistory, setIdentifierHistory] = useState<AdminActionEntry[]>([]);
  const [copiedId, setCopiedId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [statusLoadingId, setStatusLoadingId] = useState<string | null>(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [adjustLoading, setAdjustLoading] = useState(false);

  const loadIdentifierHistory = () => {
    apiRequest<{ history: AdminActionEntry[] }>('/api/admin/accounts/identifier-history')
      .then((res) => setIdentifierHistory(res.history))
      .catch(() => {});
  };

  useEffect(() => {
    loadIdentifierHistory();
  }, [accounts.length]);

  const filteredAccounts = accounts.filter((a) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (a.ownerLabel || '').toLowerCase().includes(q) ||
      a.label.toLowerCase().includes(q) ||
      a.accountNumber.toLowerCase().includes(q) ||
      a.ibanSim.toLowerCase().includes(q)
    );
  });

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? '' : prev)), 2000);
    } catch {
      setFeedback('Copie impossible.');
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    setCreateLoading(true);
    try {
      await apiRequest('/api/admin/accounts', {
        method: 'POST',
        body: { userId: userId || clients[0]?.id, accountType, currency, label },
      });
      await onRefresh();
      setFeedback('Compte créé pour le client avec identifiant personnalisé FR76 automatique.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de créer le compte.');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleStatusChange = async (id: string, status: AccountStatus) => {
    setFeedback('');
    setStatusLoadingId(`${id}:${status}`);
    try {
      await apiRequest(`/api/admin/accounts/${id}`, {
        method: 'PATCH',
        body: { status, reason: `Statut compte modifié en ${status}` },
      });
      await onRefresh();
      setFeedback(
        status === 'active'
          ? 'Compte activé avec succès.'
          : status === 'inactive'
          ? 'Compte passé en statut inactif avec succès.'
          : status === 'suspended'
          ? 'Compte suspendu avec succès.'
          : 'Statut du compte mis à jour.'
      );
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier le statut du compte.');
    } finally {
      setStatusLoadingId(null);
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustAccId) return;
    setFeedback('');
    setAdjustLoading(true);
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
      setFeedback(err.message || 'Impossible d’ajuster le solde.');
    } finally {
      setAdjustLoading(false);
    }
  };

  const openIdentifierEditor = (acc: BankAccount) => {
    setFeedback('');
    setEditingIdentifierAccount(acc);
    setNewIdentifier(acc.ibanSim);
    setIdentifierReason('Modification administrative de l’identifiant de compte');
    setConfirmIdentifierChange(false);
  };

  const handlePrepareIdentifierConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIdentifierAccount) return;
    setFeedback('');
    const normalized = normalizeCustomAccountIdentifier(newIdentifier);
    if (!isValidCustomAccountIdentifier(normalized)) {
      setFeedback('Format invalide : l’identifiant doit commencer par FR76 suivi exactement de 17 chiffres.');
      return;
    }
    if (normalized === editingIdentifierAccount.ibanSim) {
      setFeedback('Veuillez saisir un identifiant différent de l’identifiant actuel.');
      return;
    }
    setNewIdentifier(normalized);
    setConfirmIdentifierChange(true);
  };

  const handleConfirmIdentifierSubmit = async () => {
    if (!editingIdentifierAccount) return;
    setFeedback('');
    setSavingIdentifier(true);
    try {
      const res = await apiRequest<{ message?: string }>(
        `/api/admin/accounts/${editingIdentifierAccount.id}/identifier`,
        {
          method: 'POST',
          body: {
            identifier: normalizeCustomAccountIdentifier(newIdentifier),
            reason: identifierReason.trim() || 'Modification administrative de l’identifiant de compte',
          },
        }
      );
      setEditingIdentifierAccount(null);
      setConfirmIdentifierChange(false);
      await onRefresh();
      loadIdentifierHistory();
      setFeedback(res.message || 'Identifiant mis à jour et synchronisé avec l’espace client.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier l’identifiant.');
      setConfirmIdentifierChange(false);
    } finally {
      setSavingIdentifier(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Gestion des comptes &amp; identifiants ({accounts.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Ouverture, activation, modification contrôlée des identifiants FR76 et régularisation comptable.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Information importante : l’identifiant personnalisé (<span className="font-mono-tabular font-semibold">FR76</span> suivi de 17 chiffres) est un identifiant fictif propre à la plateforme ADOCREDIT BANK. Il ne s’agit pas d’un IBAN français officiel utilisable pour recevoir ou envoyer de véritables virements bancaires interbancaires.
        </span>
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
            disabled={createLoading}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {createLoading ? 'Création...' : 'Ouvrir le compte'}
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
              disabled={adjustLoading}
              className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {adjustLoading ? 'Application...' : 'Appliquer'}
            </button>
            <button
              type="button"
              onClick={() => setAdjustAccId(null)}
              className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              Annuler
            </button>
          </div>
        </form>
      )}

      {editingIdentifierAccount && (
        <div className="space-y-4 rounded-xl border border-slate-300 bg-[#F4F6F9] p-5 dark:border-slate-600 dark:bg-[#142D4E]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                Modifier l’identifiant du compte — {editingIdentifierAccount.ownerLabel}
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-300">
                Compte {editingIdentifierAccount.label} ({editingIdentifierAccount.accountNumber}) · Identifiant actuel :{' '}
                <span data-no-translate="true" className="font-mono-tabular font-semibold">
                  {formatCustomAccountIdentifier(editingIdentifierAccount.ibanSim)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingIdentifierAccount(null)}
              className="rounded-lg border border-slate-300 p-1.5 dark:border-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!confirmIdentifierChange ? (
            <form onSubmit={handlePrepareIdentifierConfirmation} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  Nouvel identifiant (FR76 + 17 chiffres)
                </label>
                <input
                  type="text"
                  required
                  maxLength={28}
                  data-no-translate="true"
                  value={newIdentifier}
                  onChange={(e) => setNewIdentifier(normalizeCustomAccountIdentifier(e.target.value))}
                  placeholder="FR76 0000 0000 0000 0000 0"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Motif de la modification</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={identifierReason}
                  onChange={(e) => setIdentifierReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                />
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="submit"
                  className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Vérifier &amp; Préparer
                </button>
                <button
                  type="button"
                  onClick={() => setEditingIdentifierAccount(null)}
                  className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  Annuler
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs dark:border-amber-800 dark:bg-amber-950/40">
              <div className="font-bold text-amber-900 dark:text-amber-200">
                Confirmation administrative requise avant enregistrement
              </div>
              <div className="space-y-1">
                <div>
                  Ancien identifiant :{' '}
                  <span data-no-translate="true" className="font-mono-tabular font-semibold">
                    {formatCustomAccountIdentifier(editingIdentifierAccount.ibanSim)}
                  </span>
                </div>
                <div>
                  Nouvel identifiant :{' '}
                  <span data-no-translate="true" className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                    {formatCustomAccountIdentifier(newIdentifier)}
                  </span>
                </div>
                <div>Motif : {identifierReason}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={savingIdentifier}
                  onClick={handleConfirmIdentifierSubmit}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingIdentifier ? 'Synchronisation...' : 'Confirmer la modification'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmIdentifierChange(false)}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  Annuler
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Rechercher un client, numéro de compte ou identifiant FR76..."
          className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
        />
      </div>

      {/* Mobile stacked cards for Accounts */}
      <div className="space-y-3 md:hidden">
        {filteredAccounts.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucun compte trouvé.
          </div>
        ) : (
          filteredAccounts.map((a) => {
            const isBusy = statusLoadingId?.startsWith(`${a.id}:`);
            return (
              <div
                key={a.id}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[#64748B]">{a.ownerLabel}</div>
                    <div className="font-semibold text-[#0B1F3A] dark:text-white">{a.label}</div>
                    <div className="font-mono-tabular text-[11px] text-[#64748B]">{a.accountNumber}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusText status={a.status} />
                    <div className="mt-1 font-mono-tabular text-sm font-bold text-[#0B1F3A] dark:text-white">
                      {formatMoney(a.availableBalanceCents, a.currency)}
                    </div>
                  </div>
                </div>

                <div className="rounded border border-slate-100 bg-[#F4F6F9]/70 p-2.5 text-xs dark:border-slate-800 dark:bg-[#060F1D]/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      data-no-translate="true"
                      className="break-all font-mono-tabular text-[11px] font-semibold text-[#0B1F3A] dark:text-slate-200"
                    >
                      {formatCustomAccountIdentifier(a.ibanSim)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(a.ibanSim, a.id)}
                      className="shrink-0 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700 dark:bg-[#0B1F3A]"
                    >
                      {copiedId === a.id ? 'Copié !' : 'Copier'}
                    </button>
                  </div>
                  <div className="mt-1 text-[11px] text-[#64748B]">
                    Type : {ACCOUNT_TYPE_LABELS[a.accountType]}
                  </div>
                </div>

                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openIdentifierEditor(a)}
                      className="rounded border border-slate-300 px-2.5 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                    >
                      Modifier identifiant
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustAccId(a.id)}
                      className="rounded border border-slate-300 px-2.5 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                    >
                      Ajuster solde
                    </button>
                    {a.status === 'active' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(a.id, 'inactive')}
                          className="rounded bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          {statusLoadingId === `${a.id}:inactive` ? '...' : 'Inactiver'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(a.id, 'suspended')}
                          className="rounded bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          {statusLoadingId === `${a.id}:suspended` ? '...' : 'Suspendre'}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusChange(a.id, 'active')}
                        className="rounded bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {statusLoadingId === `${a.id}:active` ? '...' : 'Activer'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop table for Accounts */}
      <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full min-w-[800px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
            <tr>
              <th className="px-4 py-3 font-medium">Titulaire</th>
              <th className="px-4 py-3 font-medium">Compte &amp; Identifiant personnalisé</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 text-right font-medium">Disponible</th>
              <th className="px-4 py-3 font-medium">Statut</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredAccounts.map((a) => {
              const isBusy = statusLoadingId?.startsWith(`${a.id}:`);
              return (
                <tr key={a.id}>
                  <td className="px-4 py-3 text-xs font-medium">{a.ownerLabel}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#0B1F3A] dark:text-white">{a.label}</div>
                    <div className="font-mono-tabular text-xs text-[#64748B]">{a.accountNumber}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        data-no-translate="true"
                        className="font-mono-tabular text-xs font-semibold text-[#0B1F3A] dark:text-slate-200"
                      >
                        {formatCustomAccountIdentifier(a.ibanSim)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(a.ibanSim, a.id)}
                        className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                      >
                        {copiedId === a.id ? 'Copié !' : 'Copier'}
                      </button>
                    </div>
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
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openIdentifierEditor(a)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
                        >
                          Modifier identifiant
                        </button>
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
                              disabled={isBusy}
                              onClick={() => handleStatusChange(a.id, 'inactive')}
                              className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              {statusLoadingId === `${a.id}:inactive` ? '...' : 'Inactiver'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleStatusChange(a.id, 'suspended')}
                              className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              {statusLoadingId === `${a.id}:suspended` ? '...' : 'Suspendre'}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(a.id, 'active')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {statusLoadingId === `${a.id}:active` ? '...' : 'Activer'}
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Historique global des modifications d'identifiant */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <div className="mb-3 flex items-center gap-2 font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
          <History className="h-4 w-4" />
          <span>Historique des modifications d’identifiant ({identifierHistory.length})</span>
        </div>
        {identifierHistory.length === 0 ? (
          <p className="text-xs text-[#64748B]">Aucune modification manuelle enregistrée pour le moment.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {identifierHistory.slice(0, 20).map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <div className="font-semibold text-[#0B1F3A] dark:text-white">
                    {h.targetLabel || 'Client'} · Compte {String(h.payloadJson?.accountNumber || '')}
                  </div>
                  <div className="font-mono-tabular text-[11px] text-[#64748B] dark:text-slate-300">
                    {String(h.payloadJson?.previousIdentifier || '—')} →{' '}
                    <span className="font-semibold text-[#0B1F3A] dark:text-white">
                      {String(h.payloadJson?.newIdentifier || '—')}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Motif : {h.reason} · Par {h.adminLabel || 'Administrateur'}
                  </div>
                </div>
                <span className="text-[11px] text-[#64748B]">
                  {new Date(h.createdAt).toLocaleString('fr-FR')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
