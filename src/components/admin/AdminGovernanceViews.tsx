import React, { useEffect, useState } from 'react';
import { Download, Shield, UserPlus } from 'lucide-react';
import { ROLE_LABELS, RoleCode } from '../../shared/banking.ts';
import { apiRequest, downloadAuthenticatedFile } from '../../services/apiClient.ts';
import type { AdminActionEntry, AuditLogEntry, UserProfile } from '../../types/api.ts';
import { StatusText } from '../StatusText.tsx';

import { KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

export function AdminStaffView() {
  const { user, refreshUser } = useAuth();
  const [clientCode, setClientCode] = useState(user?.clientCode || '');
  const [email, setEmail] = useState(user?.email || '');
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pinAuthPassword, setPinAuthPassword] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [loadingPass, setLoadingPass] = useState(false);
  const [loadingPin, setLoadingPin] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (user) {
      setClientCode(user.clientCode);
      setEmail(user.email);
      setFirstName(user.firstName);
      setLastName(user.lastName);
    }
  }, [user]);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingProfile(true);
    setFeedback('');
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/profile', {
        method: 'PATCH',
        body: { clientCode, email, firstName, lastName },
      });
      await refreshUser();
      setFeedback(res.message || 'Profil Super Administrateur mis à jour.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de mettre à jour le profil.');
    } finally {
      setLoadingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    if (newPassword !== confirmPassword) {
      setFeedback('Les nouveaux mots de passe ne correspondent pas.');
      return;
    }
    setLoadingPass(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback(res.message || 'Mot de passe administrateur mis à jour.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier le mot de passe.');
    } finally {
      setLoadingPass(false);
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    if (!/^\d{6}$/.test(newPin)) {
      setFeedback('Le nouveau code PIN administrateur doit contenir exactement 6 chiffres.');
      return;
    }
    if (newPin !== confirmNewPin) {
      setFeedback('Les nouveaux codes PIN ne correspondent pas.');
      return;
    }
    setLoadingPin(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/change-pin', {
        method: 'POST',
        body: { currentPassword: pinAuthPassword, currentPin, newPin },
      });
      setPinAuthPassword('');
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      setFeedback(res.message || 'Code PIN administrateur mis à jour.');
    } catch (err: any) {
      setFeedback(err.message || 'Impossible de modifier le code PIN.');
    } finally {
      setLoadingPin(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Profil &amp; Sécurité du Super Administrateur
        </h2>
        <p className="text-sm text-[#64748B]">
          Architecture à administrateur unique : seul ce compte principal dispose des droits de
          gouvernance sur ADOCREDIT BANK.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleUpdateProfile}
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div className="flex items-center gap-2 text-base font-bold text-[#0B1F3A] dark:text-white">
            <ShieldCheck className="h-4 w-4" />
            <span>Identifiant &amp; coordonnées administrateur</span>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">
              Identifiant de connexion (alphanumérique, - et _)
            </label>
            <input
              type="text"
              required
              value={clientCode}
              onChange={(e) => setClientCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Adresse e-mail administrateur</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Prénom</label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Nom</label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loadingProfile}
            className="rounded-lg bg-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#142D4E] disabled:opacity-60 dark:bg-white dark:text-[#0B1F3A]"
          >
            {loadingProfile ? 'Enregistrement...' : 'Mettre à jour mon identifiant et e-mail'}
          </button>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div className="flex items-center gap-2 text-base font-bold text-[#0B1F3A] dark:text-white">
            <KeyRound className="h-4 w-4" />
            <span>Modifier le mot de passe administrateur</span>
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
            <label className="mb-1 block text-xs font-semibold">
              Nouveau mot de passe (10 caractères min.)
            </label>
            <input
              type="password"
              required
              minLength={10}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">
              Confirmer le nouveau mot de passe
            </label>
            <input
              type="password"
              required
              minLength={10}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>

          <button
            type="submit"
            disabled={loadingPass}
            className="rounded-lg bg-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#142D4E] disabled:opacity-60 dark:bg-white dark:text-[#0B1F3A]"
          >
            {loadingPass ? 'Mise à jour...' : 'Changer le mot de passe'}
          </button>
        </form>
      </div>

      <form
        onSubmit={handleChangePin}
        className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
      >
        <div className="flex items-center gap-2 text-base font-bold text-[#0B1F3A] dark:text-white">
          <KeyRound className="h-4 w-4" />
          <span>Modifier le code PIN administrateur (6 chiffres)</span>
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
          disabled={loadingPin}
          className="rounded-lg bg-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#142D4E] disabled:opacity-60 dark:bg-white dark:text-[#0B1F3A]"
        >
          {loadingPin ? 'Mise à jour...' : 'Changer le code PIN'}
        </button>
      </form>
    </div>
  );
}

export function AdminAuditAndSystemView({ canBackup }: { canBackup: boolean }) {
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [adminActions, setAdminActions] = useState<AdminActionEntry[]>([]);
  const [thresholdEur, setThresholdEur] = useState('25000');
  const [allowReg, setAllowReg] = useState(true);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    apiRequest<{ auditLogs: AuditLogEntry[]; adminActions: AdminActionEntry[] }>('/api/admin/audit')
      .then((res) => {
        setAuditLogs(res.auditLogs);
        setAdminActions(res.adminActions);
      })
      .catch(() => {});

    apiRequest<{
      settings: { pendingTxThresholdEur: number; allowNewRegistrations: boolean };
    }>('/api/admin/settings')
      .then((res) => {
        setThresholdEur(String(res.settings.pendingTxThresholdEur));
        setAllowReg(res.settings.allowNewRegistrations);
      })
      .catch(() => {});
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: {
          pendingTxThresholdEur: Number(thresholdEur),
          allowNewRegistrations: allowReg,
        },
      });
      setFeedback('Paramètres globaux mis à jour.');
    } catch (err: any) {
      setFeedback(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Journalisation, audit et sauvegardes
          </h2>
          <p className="text-sm text-[#64748B]">
            Historique immuable des connexions, actions sensibles et paramètres de simulation.
          </p>
        </div>
        {canBackup && (
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile('/api/admin/backup', 'adocredit-backup.json')
            }
            className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
          >
            <Download className="h-4 w-4" />
            <span>Exporter sauvegarde complète</span>
          </button>
        )}
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
          {feedback}
        </div>
      )}

      {canBackup && (
        <form
          onSubmit={handleSaveSettings}
          className="flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold">
              Seuil de mise en attente manuelle (équiv. EUR)
            </label>
            <input
              type="number"
              min="100"
              value={thresholdEur}
              onChange={(e) => setThresholdEur(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
            />
          </div>
          <label className="flex items-center gap-2 pb-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={allowReg}
              onChange={(e) => setAllowReg(e.target.checked)}
            />
            <span>Autoriser les nouvelles inscriptions clients</span>
          </label>
          <button
            type="submit"
            className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-[#0B1F3A]"
          >
            Sauvegarder
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <div className="mb-3 flex items-center gap-2 font-display text-sm font-bold">
            <Shield className="h-4 w-4" />
            <span>Journal d’audit sécurité ({auditLogs.length})</span>
          </div>
          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-xs dark:divide-slate-800">
            {auditLogs.map((l) => (
              <div key={l.id} className="py-2.5">
                <div className="flex items-center justify-between font-medium">
                  <span className="font-mono-tabular">{l.action}</span>
                  <span className="text-[#64748B]">
                    {new Date(l.createdAt).toLocaleString('fr-FR')}
                  </span>
                </div>
                <div className="mt-0.5 text-[#64748B]">
                  {l.actorEmail || 'Anonyme'} · {l.outcome} · IP {l.ipAddress}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
          <div className="mb-3 font-display text-sm font-bold">
            Journal des décisions administratives ({adminActions.length})
          </div>
          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-xs dark:divide-slate-800">
            {adminActions.map((a) => (
              <div key={a.id} className="py-2.5">
                <div className="flex items-center justify-between font-medium">
                  <span className="font-mono-tabular">{a.actionType}</span>
                  <span className="text-[#64748B]">
                    {new Date(a.createdAt).toLocaleString('fr-FR')}
                  </span>
                </div>
                <div className="mt-0.5 text-[#64748B]">{a.reason}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
