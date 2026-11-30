import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock, Moon, Shield, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { UserProfile } from '../types/api.ts';
import { LanguageSelector } from '../components/LanguageSelector.tsx';

export function AdminAuthPage({ onReturnPublic }: { onReturnPublic: () => void }) {
  const { user, isAuthenticated, setSession, logout, darkMode, toggleDarkMode } = useAuth();
  const [loading, setLoading] = useState(false);
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [requiresEnvPasscode, setRequiresEnvPasscode] = useState(false);
  const [error, setError] = useState('');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');

  // Bootstrap state (shown only if no Super Admin configured yet)
  const [clientCode, setClientCode] = useState('ADM-PRINCIPAL');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('support@adocreditbank.online');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapPin, setBootstrapPin] = useState('');
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');

  useEffect(() => {
    apiRequest<{ needsBootstrap: boolean; requiresEnvPasscode: boolean }>('/api/admin/bootstrap-status')
      .then((res) => {
        setNeedsBootstrap(res.needsBootstrap);
        setRequiresEnvPasscode(res.requiresEnvPasscode);
      })
      .catch(() => {})
      .finally(() => setStatusLoaded(true));
  }, []);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(pin)) {
      setError('Veuillez saisir votre code PIN administrateur à 6 chiffres.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; csrfToken: string; user: UserProfile }>(
        '/api/admin/login',
        {
          method: 'POST',
          body: { identifier, password, pin },
        }
      );
      setSession(res.token, res.csrfToken, res.user);
    } catch (err: any) {
      setError(err.message || 'Authentification administrateur refusée.');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(bootstrapPin)) {
      setError('Le code PIN administrateur doit contenir exactement 6 chiffres.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; csrfToken: string; user: UserProfile }>(
        '/api/admin/bootstrap',
        {
          method: 'POST',
          body: {
            clientCode,
            firstName,
            lastName,
            email,
            password: bootstrapPassword,
            pin: bootstrapPin,
            bootstrapPasscode: bootstrapPasscode || undefined,
          },
        }
      );
      setSession(res.token, res.csrfToken, res.user);
    } catch (err: any) {
      setError(err.message || 'Impossible d’initialiser le Super Administrateur.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-white text-[#0B1F3A] dark:bg-[#060F1D] dark:text-slate-100">
      <header className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 sm:gap-6 sm:px-6 sm:py-4 dark:border-slate-800 dark:bg-[#0B1F3A]">
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <Shield className="h-5 w-5 shrink-0 text-[#0B1F3A] dark:text-white" />
          <span className="truncate font-display text-sm font-bold tracking-tight sm:text-base">
            ADOCREDIT BANK — Administration
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <LanguageSelector compact />
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label="Changer le thème"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 hover:bg-[#F4F6F9] dark:border-slate-700 dark:hover:bg-[#142D4E]"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onReturnPublic}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] sm:px-3.5 dark:border-slate-700 dark:text-white dark:hover:bg-[#142D4E]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Retour au site</span>
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center bg-[#F4F6F9] px-4 py-8 sm:px-6 sm:py-12 dark:bg-[#060F1D]">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-[#0B1F3A]">
          {isAuthenticated && user && !user.isAdminStaff ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A] dark:text-white">
                <Lock className="h-4 w-4" />
                <span>Session client active</span>
              </div>
              <p className="text-sm text-[#64748B] dark:text-slate-300">
                Vous êtes actuellement connecté en tant que client ({user.email}). Déconnectez-vous
                pour ouvrir la session du Super Administrateur unique.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={logout}
                  className="flex-1 rounded-lg bg-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
                >
                  Fermer la session client
                </button>
                <button
                  type="button"
                  onClick={onReturnPublic}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-xs font-semibold dark:border-slate-700"
                >
                  Espace client
                </button>
              </div>
            </div>
          ) : !statusLoaded ? (
            <div className="py-10 text-center text-sm text-[#64748B]">
              Vérification du statut d’administration...
            </div>
          ) : needsBootstrap ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="flex items-center gap-2.5 text-[#0B1F3A] dark:text-white">
                <KeyRound className="h-5 w-5" />
                <h1 className="font-display text-xl font-bold">
                  Initialisation du Super Administrateur
                </h1>
              </div>
              <p className="text-xs leading-relaxed text-[#64748B] dark:text-slate-300">
                Architecture à administrateur unique : configurez le seul compte Super Administrateur
                principal de la plateforme. Ce formulaire se verrouillera définitivement après
                validation.
              </p>

              {error && (
                <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-3.5 py-2.5 text-xs font-medium text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold">Identifiant administrateur</label>
                <input
                  type="text"
                  required
                  value={clientCode}
                  onChange={(e) => setClientCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-[#060F1D]"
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
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#060F1D]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Nom</label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#060F1D]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">E-mail administrateur</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#060F1D]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">
                  Mot de passe (10 caractères min.)
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={bootstrapPassword}
                  onChange={(e) => setBootstrapPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#060F1D]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">
                  Code PIN administrateur (6 chiffres)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  placeholder="••••••"
                  value={bootstrapPin}
                  onChange={(e) => setBootstrapPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm tracking-[0.35em] dark:border-slate-700 dark:bg-[#060F1D]"
                />
              </div>

              {requiresEnvPasscode && (
                <div>
                  <label className="mb-1 block text-xs font-semibold">
                    Code serveur ADMIN_INITIAL_PASSWORD
                  </label>
                  <input
                    type="password"
                    required
                    value={bootstrapPasscode}
                    onChange={(e) => setBootstrapPasscode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#060F1D]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {loading ? 'Initialisation...' : 'Créer le Super Administrateur'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleAdminLogin} className="space-y-5">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-[#64748B] uppercase dark:text-slate-300">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Accès restreint</span>
                </div>
                <h1 className="mt-2 font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
                  Console Super Administrateur
                </h1>
                <p className="mt-1 text-xs text-[#64748B] dark:text-slate-300">
                  Authentification réservée au compte Super Administrateur unique d’ADOCREDIT BANK.
                </p>
              </div>

              {error && (
                <div className="rounded-lg border border-slate-300 bg-[#F4F6F9] px-3.5 py-2.5 text-xs font-medium text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold">
                  Identifiant ou adresse e-mail
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ADM-PRINCIPAL ou support@adocreditbank.online"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#060F1D] dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold">Mot de passe</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#060F1D] dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold">
                  Code PIN administrateur (6 chiffres)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-tabular text-sm tracking-[0.35em] text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#060F1D] dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                {loading ? 'Vérification...' : 'Ouvrir la session administrateur'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
