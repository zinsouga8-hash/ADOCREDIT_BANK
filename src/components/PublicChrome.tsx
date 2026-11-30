import React, { useEffect, useState } from 'react';
import { Lock, Mail, MessageCircle, Moon, ShieldCheck, Sun, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import {
  SUPPORT_EMAIL,
  SUPPORT_WHATSAPP_DISPLAY,
  SUPPORT_WHATSAPP_URL,
} from '../shared/banking.ts';
import { LanguageSelector } from './LanguageSelector.tsx';

export type PublicRouteView = 'home' | 'login' | 'register';

interface PublicTopBarProps {
  currentView: PublicRouteView;
  onNavigate: (view: PublicRouteView, sectionId?: string) => void;
}

export function PublicTopBar({ currentView, onNavigate }: PublicTopBarProps) {
  const { darkMode, toggleDarkMode } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-[#0B1F3A]/95">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-6 sm:px-6 sm:py-4">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex min-w-0 items-center gap-2 text-left sm:gap-2.5"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-white sm:h-9 sm:w-9 dark:bg-white dark:text-[#0B1F3A]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M3 20H21M5 17V10M9.5 17V10M14.5 17V10M19 17V10M12 4L3 8.5H21L12 4Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="min-w-0">
            <span className="block truncate font-display text-xs font-bold tracking-tight text-[#0B1F3A] sm:text-base dark:text-white">
              ADOCREDIT BANK
            </span>
            <span className="hidden text-[10px] font-medium tracking-wider text-[#64748B] uppercase sm:block dark:text-slate-300">
              Banque numérique
            </span>
          </span>
        </button>

        <nav className="hidden items-center gap-6 text-sm font-medium text-[#64748B] lg:flex dark:text-slate-300">
          <button
            type="button"
            onClick={() => onNavigate('home', 'services')}
            className="whitespace-nowrap hover:text-[#0B1F3A] dark:hover:text-white"
          >
            Services
          </button>
          <button
            type="button"
            onClick={() => onNavigate('home', 'financements')}
            className="whitespace-nowrap hover:text-[#0B1F3A] dark:hover:text-white"
          >
            Financements
          </button>
          <button
            type="button"
            onClick={() => onNavigate('home', 'avantages')}
            className="whitespace-nowrap hover:text-[#0B1F3A] dark:hover:text-white"
          >
            Avantages
          </button>
          <button
            type="button"
            onClick={() => onNavigate('home', 'securite')}
            className="whitespace-nowrap hover:text-[#0B1F3A] dark:hover:text-white"
          >
            Sécurité
          </button>
          <button
            type="button"
            onClick={() => onNavigate('home', 'cadre-institutionnel')}
            className="whitespace-nowrap hover:text-[#0B1F3A] dark:hover:text-white"
          >
            Cadre légal
          </button>
          <button
            type="button"
            onClick={() => onNavigate('home', 'contact')}
            className="whitespace-nowrap hover:text-[#0B1F3A] dark:hover:text-white"
          >
            Assistance
          </button>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          <LanguageSelector />
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label={darkMode ? 'Activer le thème clair' : 'Activer le thème sombre'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#0B1F3A] hover:bg-[#F4F6F9] sm:h-10 sm:w-10 dark:border-slate-700 dark:bg-[#142D4E] dark:text-white"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {currentView !== 'login' && (
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="hidden rounded-lg border border-[#0B1F3A] bg-white px-4 py-2.5 text-xs font-semibold text-[#0B1F3A] transition-colors hover:bg-[#F4F6F9] sm:inline-flex whitespace-nowrap dark:border-slate-400 dark:bg-transparent dark:text-white dark:hover:bg-[#142D4E]"
            >
              Se connecter
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate(currentView === 'register' ? 'login' : 'register')}
            className="rounded-lg bg-emerald-600 px-2.5 py-2 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-700 sm:px-4 sm:py-2.5 sm:text-xs whitespace-nowrap"
          >
            {currentView === 'register' ? 'Se connecter' : 'Ouvrir un compte'}
          </button>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter({
  onNavigate,
}: {
  onNavigate: (view: PublicRouteView, sectionId?: string) => void;
}) {
  const [supportEmail, setSupportEmail] = useState<string>(SUPPORT_EMAIL);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);

  useEffect(() => {
    apiRequest<{ supportEmail?: string }>('/api/public/config')
      .then((res) => {
        if (res.supportEmail) setSupportEmail(res.supportEmail);
      })
      .catch(() => {});
  }, []);

  const currentYear = new Date().getFullYear();

  return (
    <>
      <footer className="border-t border-slate-200 bg-[#F4F6F9] text-[#0B1F3A] dark:border-slate-800 dark:bg-[#0B1F3A] dark:text-slate-200">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-4">
            {/* Column 1: Institutional overview */}
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-white dark:bg-white dark:text-[#0B1F3A]">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M3 20H21M5 17V10M9.5 17V10M14.5 17V10M19 17V10M12 4L3 8.5H21L12 4Z"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <div>
                  <div className="font-display text-base font-bold tracking-tight text-[#0B1F3A] dark:text-white">
                    ADOCREDIT BANK
                  </div>
                  <div className="text-[10px] font-medium tracking-wider text-[#64748B] uppercase dark:text-slate-300">
                    Banque numérique
                  </div>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-[#64748B] dark:text-slate-300">
                Banque numérique internationale offrant une gestion centralisée des comptes
                multidevises, cartes bancaires, virements et financements.
              </p>
              <div className="inline-flex items-center gap-2 text-[11px] font-medium text-[#142D4E] dark:text-slate-300">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Paris, France · Accès sécurisé OTP &amp; PIN</span>
              </div>
            </div>

            {/* Column 2: Services */}
            <div>
              <h3 className="font-display text-xs font-bold tracking-wider text-[#0B1F3A] uppercase dark:text-white">
                Services bancaires
              </h3>
              <ul className="mt-4 space-y-2.5 text-xs text-[#64748B] dark:text-slate-300">
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('home', 'services')}
                    className="hover:text-[#0B1F3A] dark:hover:text-white"
                  >
                    Comptes courants &amp; multidevises
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('home', 'services')}
                    className="hover:text-[#0B1F3A] dark:hover:text-white"
                  >
                    Cartes virtuelles &amp; de débit
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('home', 'services')}
                    className="hover:text-[#0B1F3A] dark:hover:text-white"
                  >
                    Virements &amp; transferts internationaux
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('home', 'services')}
                    className="hover:text-[#0B1F3A] dark:hover:text-white"
                  >
                    Épargne &amp; demandes de financement
                  </button>
                </li>
              </ul>
            </div>

            {/* Column 3: Assistance & Contact */}
            <div>
              <h3 className="font-display text-xs font-bold tracking-wider text-[#0B1F3A] uppercase dark:text-white">
                Assistance &amp; Contact
              </h3>
              <ul className="mt-4 space-y-2.5 text-xs text-[#64748B] dark:text-slate-300">
                <li>Siège : 24 Avenue de l’Opéra, 75001 Paris, France</li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('login')}
                    className="hover:text-[#0B1F3A] dark:hover:text-white"
                  >
                    Accéder à l’espace client
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('register')}
                    className="hover:text-[#0B1F3A] dark:hover:text-white"
                  >
                    Ouvrir un compte en ligne
                  </button>
                </li>
                {supportEmail && (
                  <li className="flex items-center gap-1.5 font-medium text-[#0B1F3A] dark:text-white">
                    <Mail className="h-3.5 w-3.5 shrink-0" />
                    <a
                      href={`mailto:${supportEmail}`}
                      data-no-translate="true"
                      className="font-mono-tabular hover:underline"
                    >
                      {supportEmail}
                    </a>
                  </li>
                )}
                <li className="flex items-center gap-1.5 font-medium text-[#0B1F3A] dark:text-white">
                  <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                  <a
                    href={SUPPORT_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline"
                  >
                    WhatsApp :{' '}
                    <span data-no-translate="true" className="font-mono-tabular">
                      {SUPPORT_WHATSAPP_DISPLAY}
                    </span>
                  </a>
                </li>
              </ul>
            </div>

            {/* Column 4: Legal & Compliance */}
            <div>
              <h3 className="font-display text-xs font-bold tracking-wider text-[#0B1F3A] uppercase dark:text-white">
                Mentions &amp; Confidentialité
              </h3>
              <ul className="mt-4 space-y-2.5 text-xs text-[#64748B] dark:text-slate-300">
                <li>
                  <button
                    type="button"
                    onClick={() => setLegalModal('terms')}
                    className="hover:text-[#0B1F3A] hover:underline dark:hover:text-white"
                  >
                    Conditions générales d’utilisation
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setLegalModal('privacy')}
                    className="hover:text-[#0B1F3A] hover:underline dark:hover:text-white"
                  >
                    Politique de confidentialité &amp; OTP
                  </button>
                </li>
                <li className="flex items-start gap-1.5 pt-1 text-[11px] leading-relaxed">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0B1F3A] dark:text-slate-300" />
                  <span>
                    ADOCREDIT BANK est une plateforme de banque numérique technique et ne constitue
                    pas un établissement de crédit agréé.
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-slate-200 pt-6 text-xs text-[#64748B] sm:flex-row sm:items-center dark:border-slate-700 dark:text-slate-300">
            <span>
              © {currentYear} ADOCREDIT BANK (adocreditbank.online). Banque numérique — Tous droits réservés.
            </span>
            <span>Devises prises en charge : MUR – Roupie mauricienne, EUR, USD, GBP, CHF</span>
          </div>
        </div>
      </footer>

      {legalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 text-[#0B1F3A] shadow-lg dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-700">
              <h2 className="font-display text-lg font-bold">
                {legalModal === 'terms'
                  ? 'Conditions générales d’utilisation — ADOCREDIT BANK'
                  : 'Politique de confidentialité et protection des données'}
              </h2>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Fermer"
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-[#F4F6F9] dark:border-slate-700 dark:hover:bg-[#142D4E]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {legalModal === 'terms' ? (
              <div className="mt-4 space-y-3 text-sm leading-relaxed text-[#334155] dark:text-slate-300">
                <p>
                  <strong>1. Nature du service :</strong> ADOCREDIT BANK est une plateforme de
                  banque numérique basée à Paris, France. Elle est exploitée comme service applicatif
                  technique et ne constitue pas un établissement de crédit agréé ni un prestataire de
                  services de paiement réglementé.
                </p>
                <p>
                  <strong>2. Devises et opérations :</strong> Les comptes peuvent être ouverts en
                  roupie mauricienne (MUR – Roupie mauricienne), euro (EUR), dollar américain (USD),
                  livre sterling (GBP) et franc suisse (CHF), avec suivi des soldes, cartes et
                  virements au sein de la plateforme.
                </p>
                <p>
                  <strong>3. Accès et sécurité :</strong> L’ouverture d’un espace client nécessite
                  la validation préalable de votre adresse e-mail par code à usage unique (OTP), la
                  définition d’un mot de passe et d’un code PIN personnel à 6 chiffres.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-sm leading-relaxed text-[#334155] dark:text-slate-300">
                <p>
                  <strong>1. Données collectées :</strong> Les informations saisies lors de
                  l’ouverture de compte (nom, prénom, adresse e-mail vérifiée par OTP, téléphone,
                  pays de résidence, devise du compte) servent exclusivement au fonctionnement de
                  votre espace client ADOCREDIT BANK.
                </p>
                <p>
                  <strong>2. Sécurité des accès :</strong> Les mots de passe et codes PIN sont
                  chiffrés par hachage cryptographique salé (scrypt) et ne sont jamais conservés en
                  clair. Les jetons de session sont protégés par vérification CSRF.
                </p>
                <p>
                  <strong>3. Contact :</strong> Pour toute question relative à vos données
                  personnelles, utilisez le module Assistance de votre espace client
                  {supportEmail ? ` ou écrivez à ${supportEmail}` : ''}.
                </p>
              </div>
            )}

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
