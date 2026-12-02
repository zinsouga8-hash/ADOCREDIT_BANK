import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  CURRENCY_LIST,
  CurrencyCode,
  DEPOSIT_REQUEST_STATUS_LABELS,
  formatMoney,
} from '../../shared/banking.ts';
import {
  apiRequest,
  downloadAuthenticatedFile,
  fetchAuthenticatedBlob,
} from '../../services/apiClient.ts';
import type { DepositMethod, DepositRequest } from '../../types/api.ts';
import { StatusText } from '../StatusText.tsx';
import { UsdtDemoBanner } from '../UsdtDemoBanner.tsx';

export function AdminDepositMethodsView({
  methods,
  canWrite,
  onRefresh,
}: {
  methods: DepositMethod[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [displayInfo, setDisplayInfo] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [isUsdtDemo, setIsUsdtDemo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setShowForm(false);
    setName('');
    setShortDescription('');
    setInstructions('');
    setDisplayInfo('');
    setCurrency('EUR');
    setStatus('active');
    setIsUsdtDemo(false);
  };

  const openEdit = (m: DepositMethod) => {
    setEditingId(m.id);
    setShowForm(true);
    setName(m.name);
    setShortDescription(m.shortDescription);
    setInstructions(m.instructions);
    setDisplayInfo(m.displayInfo);
    setCurrency(m.currency);
    setStatus(m.status);
    setIsUsdtDemo(m.isUsdtDemo);
    setFeedback('');
    setFeedbackError(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    setFeedbackError(false);
    try {
      if (editingId) {
        await apiRequest(`/api/admin/deposit-methods/${editingId}`, {
          method: 'PATCH',
          body: { name, shortDescription, instructions, displayInfo, currency, status, isUsdtDemo },
        });
        setFeedback('Moyen de dépôt modifié et synchronisé.');
      } else {
        await apiRequest('/api/admin/deposit-methods', {
          method: 'POST',
          body: { name, shortDescription, instructions, displayInfo, currency, status, isUsdtDemo },
        });
        setFeedback('Nouveau moyen de dépôt créé et synchronisé.');
      }
      resetForm();
      await onRefresh();
    } catch (err: any) {
      setFeedback(err.message || 'Impossible d’enregistrer le moyen de dépôt.');
      setFeedbackError(true);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (m: DepositMethod) => {
    setBusyId(m.id);
    setFeedback('');
    setFeedbackError(false);
    try {
      const nextStatus = m.status === 'active' ? 'inactive' : 'active';
      await apiRequest(`/api/admin/deposit-methods/${m.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await onRefresh();
      setFeedback(
        nextStatus === 'active'
          ? `Moyen « ${m.name} » activé pour les clients.`
          : `Moyen « ${m.name} » désactivé pour les clients.`
      );
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier le statut.');
      setFeedbackError(true);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (m: DepositMethod) => {
    setBusyId(m.id);
    setFeedback('');
    setFeedbackError(false);
    try {
      await apiRequest(`/api/admin/deposit-methods/${m.id}`, { method: 'DELETE' });
      await onRefresh();
      setFeedback(`Moyen « ${m.name} » supprimé.`);
    } catch (err: any) {
      setFeedback(err.message || 'Suppression impossible.');
      setFeedbackError(true);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Moyens de dépôt configurés ({methods.length})
          </h2>
          <p className="text-sm text-[#64748B]">
            Configurez les méthodes de dépôt proposées dans l’espace client (actives ou désactivées). Toutes les notices restent exclusivement démonstratives.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={() => {
              if (showForm && !editingId) {
                resetForm();
              } else {
                resetForm();
                setShowForm(true);
              }
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Nouveau moyen de dépôt</span>
          </button>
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
          <button
            type="button"
            onClick={() => setFeedback('')}
            aria-label="Fermer"
            className="rounded p-1 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showForm && canWrite && (
        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-xl border border-[#0B1F3A]/30 bg-[#F4F6F9] p-4 sm:p-6 dark:border-slate-700 dark:bg-[#142D4E]/60"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
              {editingId ? 'Modifier le moyen de dépôt' : 'Créer un moyen de dépôt'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              Annuler
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Nom du moyen de dépôt</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={140}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex. : Virement de démonstration SEPA / USDT (Démo)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Devise</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                >
                  {CURRENCY_LIST.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Statut</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                >
                  <option value="active">Actif</option>
                  <option value="inactive">Désactivé</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Description courte</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={400}
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              placeholder="Présentation synthétique affichée sur la carte du moyen..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Instructions affichées au client</label>
            <textarea
              rows={3}
              required
              minLength={2}
              maxLength={2000}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Indiquez la procédure de demande et la mention de validation administrative..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">
              Informations affichées (référence fictive / libellé de démonstration)
            </label>
            <input
              type="text"
              maxLength={500}
              value={displayInfo}
              onChange={(e) => setDisplayInfo(e.target.value)}
              placeholder="Ex. : Mention démonstrative sans collecte de fonds réels"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-[#0B1F3A] dark:text-white">
            <input
              type="checkbox"
              checked={isUsdtDemo}
              onChange={(e) => setIsUsdtDemo(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span>Afficher le visuel pédagogique « USDT (Démonstration) » côté client</span>
          </label>

          {isUsdtDemo && (
            <UsdtDemoBanner
              method={{
                id: editingId || 'preview',
                name: name || 'USDT (Démonstration)',
                shortDescription,
                instructions,
                displayInfo,
                currency,
                status,
                isUsdtDemo: true,
                createdAt: '',
                updatedAt: '',
              }}
            />
          )}

          <div className="flex flex-wrap gap-2.5">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              Annuler
            </button>
          </div>
        </form>
      )}

      {/* List of Deposit Methods */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {methods.map((m) => {
          const isBusy = busyId === m.id;
          return (
            <div
              key={m.id}
              className="flex flex-col justify-between space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                      {m.name}
                    </div>
                    <div className="font-mono-tabular text-xs text-[#64748B]">
                      Devise : {m.currency} {m.isUsdtDemo ? '· Visuel USDT Démo' : ''}
                    </div>
                  </div>
                  <StatusText status={m.status} />
                </div>

                <p className="text-xs font-medium text-[#334155] dark:text-slate-200">
                  {m.shortDescription}
                </p>
                <p className="whitespace-pre-line text-xs text-[#64748B] dark:text-slate-400">
                  {m.instructions}
                </p>
                {m.displayInfo && (
                  <div className="rounded bg-[#F4F6F9] px-3 py-2 font-mono-tabular text-[11px] text-[#0B1F3A] dark:bg-[#142D4E] dark:text-slate-200">
                    {m.displayInfo}
                  </div>
                )}
              </div>

              {canWrite && (
                <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => openEdit(m)}
                    className="inline-flex items-center gap-1 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Modifier</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleStatus(m)}
                    className={`rounded px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${
                      m.status === 'active'
                        ? 'bg-red-600 hover:bg-red-700'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {m.status === 'active' ? 'Désactiver' : 'Activer'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDelete(m)}
                    className="inline-flex items-center gap-1 rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Supprimer</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {methods.length === 0 && (
          <div className="col-span-full rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucun moyen de dépôt enregistré.
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminDepositRequestsView({
  depositRequests,
  canWrite,
  onRefresh,
}: {
  depositRequests: DepositRequest[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState(false);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofPreviewMime, setProofPreviewMime] = useState<string>('');
  const [proofLoading, setProofLoading] = useState(false);

  const selected = depositRequests.find((r) => r.id === selectedId) || null;

  useEffect(() => {
    return () => {
      if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
    };
  }, [proofPreviewUrl]);

  const loadProofPreview = async (reqItem: DepositRequest) => {
    if (!reqItem.hasProof) {
      setProofPreviewUrl(null);
      return;
    }
    setProofLoading(true);
    try {
      const { blob, contentType } = await fetchAuthenticatedBlob(
        `/api/admin/deposit-requests/${reqItem.id}/proof`
      );
      if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
      const url = URL.createObjectURL(blob);
      setProofPreviewUrl(url);
      setProofPreviewMime(contentType);
    } catch {
      setProofPreviewUrl(null);
    } finally {
      setProofLoading(false);
    }
  };

  const openConsult = (reqItem: DepositRequest) => {
    setSelectedId(reqItem.id);
    setComment(reqItem.adminComment || '');
    setFeedback('');
    setFeedbackError(false);
    if (proofPreviewUrl) {
      URL.revokeObjectURL(proofPreviewUrl);
      setProofPreviewUrl(null);
    }
    if (reqItem.hasProof) {
      void loadProofPreview(reqItem);
    }
  };

  const handleDecision = async (action: 'approve' | 'reject' | 'request_info') => {
    if (!selected || submitting) return;
    if ((action === 'reject' || action === 'request_info') && comment.trim().length < 3) {
      setFeedback('Un motif ou commentaire explicatif (3 caractères min.) est obligatoire.');
      setFeedbackError(true);
      return;
    }
    setSubmitting(true);
    setFeedback('');
    setFeedbackError(false);
    try {
      const res = await apiRequest<{
        depositRequest: DepositRequest;
        alreadyProcessed?: boolean;
        message?: string;
      }>(`/api/admin/deposit-requests/${selected.id}/decision`, {
        method: 'POST',
        body: { action, comment: comment.trim() },
      });
      await onRefresh();
      setFeedback(
        res.message ||
          (action === 'approve'
            ? `Demande ${selected.reference} approuvée : solde crédité une seule fois et synchronisé.`
            : action === 'reject'
              ? `Demande ${selected.reference} rejetée (aucun crédit effectué).`
              : `Demande d'informations complémentaires envoyée au client.`)
      );
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de traiter cette demande de dépôt.');
      setFeedbackError(true);
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = depositRequests.filter((dr) => {
    const q = query.trim().toLowerCase();
    const matchText =
      !q ||
      dr.reference.toLowerCase().includes(q) ||
      (dr.ownerName || '').toLowerCase().includes(q) ||
      (dr.ownerEmail || '').toLowerCase().includes(q) ||
      dr.methodName.toLowerCase().includes(q);
    const matchStatus = statusFilter === 'all' || dr.status === statusFilter;
    return matchText && matchStatus;
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Demandes de dépôt clients ({depositRequests.length})
        </h2>
        <p className="text-sm text-[#64748B]">
          Consultez chaque demande et son justificatif avant d’approuver (crédit unique atomique), de demander un complément ou de rejeter.
        </p>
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

      {selected && (
        <div className="space-y-4 rounded-xl border border-[#2563EB]/40 bg-white p-4 sm:p-6 dark:border-blue-800 dark:bg-[#0B1F3A]/60">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <div className="font-mono-tabular text-xs font-semibold text-[#2563EB]">
                DOSSIER DÉPÔT · {selected.reference}
              </div>
              <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                {selected.ownerName || 'Client'} ({selected.ownerEmail || '—'})
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <StatusText status={selected.status} />
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-[#F4F6F9] dark:border-slate-700"
              >
                Fermer
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-lg bg-[#F4F6F9] p-4 text-xs sm:grid-cols-4 dark:bg-[#142D4E]/60">
            <div>
              <div className="text-[#64748B] dark:text-slate-300">Montant déclaré</div>
              <div className="mt-0.5 font-mono-tabular text-base font-bold text-[#0B1F3A] dark:text-white">
                {formatMoney(selected.amountCents, selected.currency)}
              </div>
            </div>
            <div>
              <div className="text-[#64748B] dark:text-slate-300">Moyen de dépôt</div>
              <div className="mt-0.5 font-semibold text-[#0B1F3A] dark:text-white">
                {selected.methodName}
              </div>
            </div>
            <div>
              <div className="text-[#64748B] dark:text-slate-300">Compte cible</div>
              <div className="mt-0.5 font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                {selected.accountNumber || selected.accountId}
              </div>
            </div>
            <div>
              <div className="text-[#64748B] dark:text-slate-300">Date de soumission</div>
              <div className="mt-0.5 font-mono-tabular text-[#0B1F3A] dark:text-white">
                {new Date(selected.createdAt).toLocaleString('fr-FR')}
              </div>
            </div>
          </div>

          {selected.comment && (
            <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
              <span className="font-semibold text-[#0B1F3A] dark:text-white">Note du client : </span>
              <span className="text-[#334155] dark:text-slate-300">{selected.comment}</span>
            </div>
          )}

          <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1F3A] dark:text-white">
                <Paperclip className="h-3.5 w-3.5" />
                <span>Pièce / justificatif joint</span>
              </span>
              {selected.hasProof && (
                <button
                  type="button"
                  onClick={() =>
                    void downloadAuthenticatedFile(
                      `/api/admin/deposit-requests/${selected.id}/proof`,
                      selected.proofFileName || `Justificatif-${selected.reference}`
                    )
                  }
                  className="inline-flex items-center gap-1 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Télécharger ({selected.proofFileName})</span>
                </button>
              )}
            </div>
            {!selected.hasProof && (
              <div className="text-[#64748B]">Aucun justificatif fourni par le client.</div>
            )}
            {proofLoading && <div className="text-[#64748B]">Chargement de l’aperçu...</div>}
            {proofPreviewUrl && proofPreviewMime.startsWith('image/') && (
              <img
                src={proofPreviewUrl}
                alt="Justificatif de dépôt"
                className="max-h-72 rounded-lg border border-slate-200 object-contain dark:border-slate-700"
              />
            )}
          </div>

          {selected.reviewedAt && (
            <div className="text-xs text-[#64748B]">
              Dernière décision par <span className="font-semibold">{selected.reviewedByLabel}</span> le{' '}
              {new Date(selected.reviewedAt).toLocaleString('fr-FR')}
            </div>
          )}

          {canWrite && (selected.status === 'pending_validation' || selected.status === 'info_requested') && (
            <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  Commentaire / motif administratif (obligatoire en cas de rejet ou demande d’infos)
                </label>
                <textarea
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Ex. : Bordereau vérifié et validé / Justificatif illisible, merci de préciser..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                />
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecision('approve')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{submitting ? 'Validation...' : 'Approuver et créditer le solde'}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecision('request_info')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>Demander des informations complémentaires</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecision('reject')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  <XCircle className="h-4 w-4" />
                  <span>Rejeter</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher par client, e-mail, référence ou méthode..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
        >
          <option value="all">Tous les statuts</option>
          {Object.entries(DEPOSIT_REQUEST_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      {/* Mobile stacked cards */}
      <div className="space-y-3 md:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]/40">
            Aucune demande de dépôt correspondante.
          </div>
        ) : (
          filtered.map((dr) => (
            <div
              key={dr.id}
              className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-[#0B1F3A]/40"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-[#0B1F3A] dark:text-white">{dr.ownerName}</div>
                  <div className="truncate text-[#64748B]">{dr.ownerEmail}</div>
                  <div className="font-mono-tabular text-[11px] font-semibold text-[#64748B]">
                    {dr.reference}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono-tabular text-sm font-bold text-[#0B1F3A] dark:text-white">
                    {formatMoney(dr.amountCents, dr.currency)}
                  </div>
                  <StatusText status={dr.status} />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                <span className="text-[#64748B]">
                  {dr.methodName} {dr.hasProof ? '· Preuve jointe' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => openConsult(dr)}
                  className="inline-flex items-center gap-1 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Consulter</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-[#64748B] dark:border-slate-800 dark:bg-[#0B1F3A]">
            <tr>
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-4 py-3 font-medium">Référence</th>
              <th className="px-4 py-3 font-medium">Moyen de dépôt</th>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Statut</th>
              <th className="px-4 py-3 text-right font-medium">Montant</th>
              <th className="px-4 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((dr) => (
              <tr key={dr.id} className="hover:bg-[#F4F6F9]/50 dark:hover:bg-[#142D4E]/30">
                <td className="px-4 py-3 text-xs">
                  <div className="font-semibold text-[#0B1F3A] dark:text-white">{dr.ownerName}</div>
                  <div className="text-[#64748B]">{dr.ownerEmail}</div>
                </td>
                <td className="px-4 py-3 font-mono-tabular text-xs font-semibold">
                  <div>{dr.reference}</div>
                  {dr.hasProof && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#2563EB]">
                      <Paperclip className="h-3 w-3" />
                      <span>Preuve</span>
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs">{dr.methodName}</td>
                <td className="px-4 py-3 font-mono-tabular text-xs text-[#64748B]">
                  {new Date(dr.createdAt).toLocaleString('fr-FR')}
                </td>
                <td className="px-4 py-3">
                  <StatusText status={dr.status} />
                </td>
                <td className="px-4 py-3 text-right font-mono-tabular text-xs font-bold">
                  {formatMoney(dr.amountCents, dr.currency)}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => openConsult(dr)}
                    className="inline-flex items-center gap-1 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Consulter</span>
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-xs text-[#64748B]">
                  Aucune demande de dépôt ne correspond aux critères.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
