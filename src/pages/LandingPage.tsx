import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  CreditCard,
  Globe2,
  HelpCircle,
  Landmark,
  Lock,
  Mail,
  MessageCircle,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient.ts';
import {
  CurrencyCode,
  CURRENCY_LIST,
  FINANCING_OFFERS,
  FINANCING_OFFER_RATES,
  FinancingOfferInfo,
  SUPPORT_EMAIL,
  SUPPORT_WHATSAPP_DISPLAY,
  SUPPORT_WHATSAPP_URL,
  computeMonthlyLoanPaymentCents,
  formatMoney,
} from '../shared/banking.ts';
import { PublicFooter, PublicRouteView, PublicTopBar } from '../components/PublicChrome.tsx';

export function LandingPage({
  onNavigate,
}: {
  onNavigate: (view: PublicRouteView, sectionId?: string) => void;
}) {
  const [heroImgError, setHeroImgError] = useState(false);
  const [secImgError, setSecImgError] = useState(false);
  const [supportEmail, setSupportEmail] = useState(SUPPORT_EMAIL);
  const [selectedOffer, setSelectedOffer] = useState<FinancingOfferInfo | null>(null);

  // Simulateur de prêt public (accessible sans compte client)
  const [simOfferId, setSimOfferId] = useState<string>('personal');
  const [simCurrency, setSimCurrency] = useState<CurrencyCode>('EUR');
  const [simAmount, setSimAmount] = useState<string>('15000');
  const [simDuration, setSimDuration] = useState<string>('48');
  const [loanFullName, setLoanFullName] = useState('');
  const [loanEmail, setLoanEmail] = useState('');
  const [loanPhone, setLoanPhone] = useState('');
  const [loanMonthlyIncome, setLoanMonthlyIncome] = useState('');
  const [loanMessage, setLoanMessage] = useState('');
  const [loanSubmitting, setLoanSubmitting] = useState(false);
  const [loanError, setLoanError] = useState('');
  const [loanSubmittedRef, setLoanSubmittedRef] = useState<{
    reference: string;
    message: string;
    offerTitle: string;
    amountCents: number;
    monthlyIncomeCents: number;
    currency: CurrencyCode;
    durationMonths: number;
    estimatedMonthlyCents: number;
  } | null>(null);

  useEffect(() => {
    apiRequest<{ supportEmail?: string }>('/api/public/config')
      .then((res) => {
        if (res.supportEmail) setSupportEmail(res.supportEmail);
      })
      .catch(() => {});
  }, []);

  const activeRateCfg = FINANCING_OFFER_RATES[simOfferId] || FINANCING_OFFER_RATES.personal;
  const activeOffer = FINANCING_OFFERS.find((o) => o.id === simOfferId) || FINANCING_OFFERS[0];
  const parsedAmount = Math.max(0, Number(simAmount) || 0);
  const parsedDuration = Math.max(3, Math.min(360, Math.round(Number(simDuration) || activeRateCfg.defaultMonths)));
  const simAmountCents = Math.round(parsedAmount * 100);
  const simMonthlyCents = computeMonthlyLoanPaymentCents(
    simAmountCents,
    activeRateCfg.annualRatePercent,
    parsedDuration
  );
  const simTotalRepaidCents = simMonthlyCents * parsedDuration;
  const simTotalInterestCents = Math.max(0, simTotalRepaidCents - simAmountCents);

  const selectOfferForSimulator = (offerId: string) => {
    const cfg = FINANCING_OFFER_RATES[offerId] || FINANCING_OFFER_RATES.personal;
    setSimOfferId(offerId);
    setSimAmount(String(cfg.defaultAmountEur));
    setSimDuration(String(cfg.defaultMonths));
    setLoanSubmittedRef(null);
    setLoanError('');
    setTimeout(() => {
      const el = document.getElementById('simulateur-pret');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handlePublicLoanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoanError('');
    if (parsedAmount <= 0) {
      setLoanError('Veuillez saisir un montant valide pour votre simulation de prêt.');
      return;
    }
    const parsedMonthlyIncome = Number(loanMonthlyIncome);
    if (!Number.isFinite(parsedMonthlyIncome) || parsedMonthlyIncome <= 0) {
      setLoanError('Veuillez renseigner le montant de votre revenu mensuel.');
      return;
    }
    setLoanSubmitting(true);
    try {
      const res = await apiRequest<{
        message: string;
        loanRequest: {
          reference: string;
          offerTitle: string;
          amountCents: number;
          monthlyIncomeCents: number;
          currency: CurrencyCode;
          durationMonths: number;
          estimatedMonthlyCents: number;
        };
      }>('/api/public/loan-requests', {
        method: 'POST',
        body: {
          fullName: loanFullName.trim(),
          email: loanEmail.trim(),
          phone: loanPhone.trim(),
          offerId: simOfferId,
          amount: parsedAmount,
          monthlyIncome: parsedMonthlyIncome,
          currency: simCurrency,
          durationMonths: parsedDuration,
          message: loanMessage.trim(),
        },
      });
      setLoanSubmittedRef({
        reference: res.loanRequest.reference,
        message: res.message,
        offerTitle: res.loanRequest.offerTitle,
        amountCents: res.loanRequest.amountCents,
        monthlyIncomeCents: res.loanRequest.monthlyIncomeCents ?? Math.round(parsedMonthlyIncome * 100),
        currency: res.loanRequest.currency,
        durationMonths: res.loanRequest.durationMonths,
        estimatedMonthlyCents: res.loanRequest.estimatedMonthlyCents,
      });
      setLoanMessage('');
    } catch (err: any) {
      setLoanError(err.message || 'Impossible d’envoyer votre demande de prêt pour le moment.');
    } finally {
      setLoanSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-white text-[#0B1F3A] dark:bg-[#060F1D] dark:text-slate-100">
      <PublicTopBar currentView="home" onNavigate={onNavigate} />

      {/* 1. HERO SECTION */}
      <section className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-[#060F1D]">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 py-10 sm:gap-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:py-24">
          <div className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
              <Building2 className="h-4 w-4 shrink-0" />
              <span>Banque numérique · Paris, France</span>
            </div>

            <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-[#0B1F3A] sm:text-5xl dark:text-white">
              Une banque numérique institutionnelle, claire et sécurisée.
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-[#64748B] sm:text-base dark:text-slate-300">
              ADOCREDIT BANK propose une expérience bancaire européenne en ligne complète et
              rigoureuse : comptes courants et d’épargne multidevises (EUR – Euro, USD, GBP, CHF
              et MUR – Roupie mauricienne), cartes bancaires, virements, gestion des bénéficiaires
              et demandes de financement dans une interface sécurisée.
            </p>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3.5 sm:pt-2">
              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 sm:w-auto"
              >
                <span>Ouvrir un compte</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#0B1F3A] bg-white px-6 py-3.5 text-sm font-semibold text-[#0B1F3A] transition-colors hover:bg-[#F4F6F9] sm:w-auto dark:border-slate-500 dark:bg-transparent dark:text-white dark:hover:bg-[#142D4E]"
              >
                <span>Se connecter</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 text-xs sm:grid-cols-3 sm:pt-6 dark:border-slate-800">
              <div>
                <div className="font-mono-tabular text-base font-bold text-[#0B1F3A] sm:text-lg dark:text-white">
                  5 Devises
                </div>
                <div className="mt-0.5 text-[#64748B] dark:text-slate-400">
                  EUR – Euro, USD, GBP, CHF, MUR
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-base font-bold text-[#0B1F3A] sm:text-lg dark:text-white">
                  OTP E-mail
                </div>
                <div className="mt-0.5 text-[#64748B] dark:text-slate-400">
                  Validation préalable à l’inscription
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-base font-bold text-[#0B1F3A] sm:text-lg dark:text-white">
                  PDF &amp; CSV
                </div>
                <div className="mt-0.5 text-[#64748B] dark:text-slate-400">
                  Relevés et justificatifs horodatés
                </div>
              </div>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-[#F4F6F9] shadow-sm dark:border-slate-800 dark:bg-[#0B1F3A]">
              {!heroImgError ? (
                <img
                  src="/src/assets/images/adocredit_hero_banking_1795877416478.jpg"
                  alt="Architecture institutionnelle ADOCREDIT BANK"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgError(true)}
                  className="h-60 w-full object-cover sm:h-[440px]"
                />
              ) : (
                <div className="flex h-60 flex-col items-center justify-center bg-[#0B1F3A] p-8 text-center text-white sm:h-[440px] sm:p-10">
                  <Landmark className="h-12 w-12 text-white/80" />
                  <div className="mt-4 font-display text-2xl font-bold">ADOCREDIT BANK</div>
                  <p className="mt-2 max-w-sm text-sm text-slate-300">
                    Banque numérique internationale — 24 Avenue de l’Opéra, Paris, France.
                  </p>
                </div>
              )}

              <div className="border-t border-slate-200 bg-white px-4 py-3.5 sm:px-6 sm:py-4 dark:border-slate-800 dark:bg-[#0B1F3A]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#0B1F3A] dark:text-white">
                    ADOCREDIT BANK — Banque numérique
                  </span>
                  <span className="text-[#64748B] dark:text-slate-300">
                    Comptes, cartes et opérations multidevises
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. SERVICES BANCAIRES */}
      <section id="services" className="bg-[#F4F6F9] py-12 sm:py-20 dark:bg-[#0B1F3A]/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <div className="text-xs font-bold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
              Services bancaires
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold text-[#0B1F3A] sm:text-3xl dark:text-white">
              L’ensemble des fonctionnalités d’une banque en ligne moderne
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
              Chaque module réunit les opérations essentielles d’une banque numérique structurée,
              avec suivi comptable transparent et contrôle d’accès renforcé.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]">
              <Wallet className="h-6 w-6 text-[#0B1F3A] dark:text-white" />
              <h3 className="mt-4 font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                Comptes multidevises
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
                Ouverture de comptes courants, d’épargne ou secondaires en EUR, USD, GBP, CHF ou MUR
                avec suivi des soldes disponibles et comptables.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]">
              <CreditCard className="h-6 w-6 text-[#0B1F3A] dark:text-white" />
              <h3 className="mt-4 font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                Cartes bancaires
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
                Émission de cartes virtuelles, de débit, prépayées et Premium avec
                blocage instantané, gestion des plafonds et remplacement.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]">
              <Globe2 className="h-6 w-6 text-[#0B1F3A] dark:text-white" />
              <h3 className="mt-4 font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                Virements &amp; transferts
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
                Virements internes avec conversion de devise indicative, carnet de bénéficiaires et
                transferts internationaux avec justificatifs PDF.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0B1F3A]">
              <Landmark className="h-6 w-6 text-[#0B1F3A] dark:text-white" />
              <h3 className="mt-4 font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                Financements &amp; relevés
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
                Dossiers de demande de financement avec calcul d’échéance indicative, suivi de décision
                et téléchargement de relevés PDF et CSV.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2B. OFFRES DE FINANCEMENT */}
      <section id="financements" className="border-t border-slate-200 bg-white py-12 sm:py-20 dark:border-slate-800 dark:bg-[#060F1D]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <div className="text-xs font-bold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
              Offres de financement
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold text-[#0B1F3A] sm:text-3xl dark:text-white">
              Des solutions de financement adaptées à chaque projet
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
              Simulez et préparez votre demande de financement en ligne. Les montants et taux
              affichés sont strictement indicatifs et sans engagement contractuel.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {FINANCING_OFFERS.map((offer) => (
              <div
                key={offer.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-[#F4F6F9]/50 p-6 dark:border-slate-800 dark:bg-[#0B1F3A]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
                      {offer.subtitle}
                    </span>
                    <Landmark className="h-4 w-4 shrink-0 text-[#0B1F3A] dark:text-white" />
                  </div>
                  <h3 className="mt-2 font-display text-xl font-bold text-[#0B1F3A] dark:text-white">
                    {offer.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#64748B] dark:text-slate-300">
                    {offer.summary}
                  </p>

                  <div className="mt-4 space-y-1.5 rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-700 dark:bg-[#060F1D]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Montant indicatif</span>
                      <span className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                        {offer.amountRange}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Durée</span>
                      <span className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                        {offer.durationRange}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#64748B]">Taux indicatif</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {offer.indicativeRate}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2.5 text-[11px] italic text-[#64748B] dark:text-slate-400">
                    {offer.disclaimer}
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedOffer(offer)}
                    className="flex-1 rounded-lg border border-[#0B1F3A] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] whitespace-nowrap dark:border-slate-500 dark:bg-transparent dark:text-white dark:hover:bg-[#142D4E]"
                  >
                    Découvrir cette offre
                  </button>
                  <button
                    type="button"
                    onClick={() => selectOfferForSimulator(offer.id)}
                    className="flex-1 rounded-lg bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                  >
                    Faire une demande
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* SIMULATEUR DE PRÊT & DEMANDE SANS COMPTE CLIENT */}
          <div
            id="simulateur-pret"
            className="mt-14 rounded-xl border border-slate-200 bg-[#F4F6F9]/70 p-5 sm:p-8 dark:border-slate-800 dark:bg-[#0B1F3A]"
          >
            <div className="max-w-2xl">
              <div className="text-xs font-bold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
                Simulateur &amp; demande directe
              </div>
              <h3 className="mt-1.5 font-display text-xl font-bold text-[#0B1F3A] sm:text-2xl dark:text-white">
                Simulez votre prêt et envoyez votre demande sans créer de compte
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#64748B] sm:text-sm dark:text-slate-300">
                Calculez vos mensualités indicatives puis transmettez directement vos coordonnées
                (e-mail et téléphone) afin qu’un conseiller ADOCREDIT BANK étudie votre projet.
              </p>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Colonne gauche : paramètres de simulation et résultat */}
              <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-700 dark:bg-[#060F1D]">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                      Type de financement
                    </label>
                    <select
                      value={simOfferId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        const cfg = FINANCING_OFFER_RATES[nextId] || FINANCING_OFFER_RATES.personal;
                        setSimOfferId(nextId);
                        setSimAmount(String(cfg.defaultAmountEur));
                        setSimDuration(String(cfg.defaultMonths));
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                    >
                      {FINANCING_OFFERS.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                      Devise souhaitée
                    </label>
                    <select
                      value={simCurrency}
                      onChange={(e) => setSimCurrency(e.target.value as CurrencyCode)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                    >
                      {CURRENCY_LIST.map((cur) => (
                        <option key={cur.code} value={cur.code}>
                          {cur.code} – {cur.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                      Montant souhaité ({simCurrency})
                    </label>
                    <input
                      type="number"
                      min="500"
                      step="100"
                      value={simAmount}
                      onChange={(e) => setSimAmount(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono-tabular text-sm font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                      Durée (en mois)
                    </label>
                    <input
                      type="number"
                      min="3"
                      max="360"
                      value={simDuration}
                      onChange={(e) => setSimDuration(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono-tabular text-sm font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                    />
                    <input
                      type="range"
                      min={activeRateCfg.minMonths}
                      max={activeRateCfg.maxMonths}
                      value={Math.min(activeRateCfg.maxMonths, Math.max(activeRateCfg.minMonths, parsedDuration))}
                      onChange={(e) => setSimDuration(e.target.value)}
                      className="mt-2 w-full accent-[#0B1F3A]"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-4 dark:border-slate-700 dark:bg-[#0B1F3A]">
                  <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-300">
                    <span>{activeOffer.title}</span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Taux d’intérêt de {activeRateCfg.annualRatePercent.toFixed(2).replace('.', ',')} %
                    </span>
                  </div>
                  <div className="mt-2 font-mono-tabular text-2xl font-bold text-[#0B1F3A] dark:text-white">
                    {formatMoney(simMonthlyCents, simCurrency)}{' '}
                    <span className="text-xs font-normal text-[#64748B] dark:text-slate-300">/ mois</span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-700">
                    <div>
                      <div className="text-[#64748B] dark:text-slate-400">Intérêts indicatifs</div>
                      <div className="mt-0.5 font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                        {formatMoney(simTotalInterestCents, simCurrency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#64748B] dark:text-slate-400">Coût total estimé</div>
                      <div className="mt-0.5 font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
                        {formatMoney(simTotalRepaidCents, simCurrency)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Colonne droite : formulaire de contact visiteur sans compte */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-700 dark:bg-[#060F1D]">
                {loanSubmittedRef ? (
                  <div className="flex h-full flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-5 w-5 shrink-0" />
                        <span className="font-display text-base font-bold">
                          Demande envoyée avec succès
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#334155] dark:text-slate-200">
                        {loanSubmittedRef.message}
                      </p>
                      <div className="space-y-1.5 rounded-lg border border-slate-200 bg-[#F4F6F9] p-3.5 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]">
                        <div className="flex justify-between">
                          <span className="text-[#64748B] dark:text-slate-400">Référence</span>
                          <span className="font-mono-tabular font-bold">{loanSubmittedRef.reference}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#64748B] dark:text-slate-400">Offre</span>
                          <span className="font-semibold">{loanSubmittedRef.offerTitle}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#64748B] dark:text-slate-400">Montant &amp; durée</span>
                          <span className="font-mono-tabular font-semibold">
                            {formatMoney(loanSubmittedRef.amountCents, loanSubmittedRef.currency)} · {loanSubmittedRef.durationMonths} mois
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#64748B] dark:text-slate-400">Revenu mensuel déclaré</span>
                          <span className="font-mono-tabular font-semibold">
                            {formatMoney(loanSubmittedRef.monthlyIncomeCents, loanSubmittedRef.currency)} / mois
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[#64748B] dark:text-slate-400">Mensualité indicative (2,00 %)</span>
                          <span className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400">
                            {formatMoney(loanSubmittedRef.estimatedMonthlyCents, loanSubmittedRef.currency)}
                          </span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLoanSubmittedRef(null)}
                      className="w-full rounded-lg border border-[#0B1F3A] px-4 py-2.5 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:text-white dark:hover:bg-[#142D4E]"
                    >
                      Effectuer une autre simulation
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handlePublicLoanSubmit} className="space-y-3.5">
                    <div className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                      Transmettre ma demande de prêt (aucun compte requis)
                    </div>
                    {loanError && (
                      <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
                        {loanError}
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                        Nom et prénom *
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={loanFullName}
                        onChange={(e) => setLoanFullName(e.target.value)}
                        placeholder="Ex : Camille Laurent"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                          Adresse e-mail *
                        </label>
                        <input
                          type="email"
                          required
                          value={loanEmail}
                          onChange={(e) => setLoanEmail(e.target.value)}
                          placeholder="nom@exemple.com"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                          Téléphone / WhatsApp *
                        </label>
                        <input
                          type="tel"
                          required
                          minLength={6}
                          value={loanPhone}
                          onChange={(e) => setLoanPhone(e.target.value)}
                          placeholder="+33 6 00 00 00 00"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                        Revenu mensuel ({simCurrency}) *
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={loanMonthlyIncome}
                        onChange={(e) => setLoanMonthlyIncome(e.target.value)}
                        placeholder="Ex : 2500"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm font-semibold text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                        Précisions sur votre projet (optionnel)
                      </label>
                      <textarea
                        rows={2}
                        value={loanMessage}
                        onChange={(e) => setLoanMessage(e.target.value)}
                        placeholder="Objet du prêt, situation professionnelle, disponibilités pour être rappelé..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loanSubmitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <span>{loanSubmitting ? 'Envoi en cours...' : 'Envoyer ma demande de prêt'}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. AVANTAGES DE LA PLATEFORME */}
      <section id="avantages" className="border-t border-slate-200 bg-white py-12 sm:py-20 dark:border-slate-800 dark:bg-[#060F1D]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
            <div className="space-y-4 lg:col-span-5">
              <div className="text-xs font-bold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
                Conception &amp; précision
              </div>
              <h2 className="font-display text-2xl font-bold text-[#0B1F3A] sm:text-3xl dark:text-white">
                L’exigence bancaire au service de votre gestion financière
              </h2>
              <p className="text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
                Conçue selon les standards des institutions financières modernes, ADOCREDIT BANK
                associe rigueur comptable et interface épurée blanc et bleu marine.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('register')}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-5 py-3 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
                >
                  <span>Créer votre accès client</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
              {[
                {
                  title: 'Banque Européenne & Internationale',
                  desc: 'L’euro (EUR) ainsi que le dollar américain (USD), la livre sterling (GBP) et le franc suisse (CHF) sont proposés en tête de liste, avec prise en charge complète de la roupie mauricienne (MUR).',
                },
                {
                  title: 'Écritures comptables atomiques',
                  desc: 'Chaque dépôt, virement ou paiement par carte génère une référence unique et actualise immédiatement vos soldes disponibles et comptables.',
                },
                {
                  title: 'Documents PDF instantanés',
                  desc: 'Éditez à tout moment vos relevés bancaires mensuels, justificatifs d’opérations et synthèses de financement horodatés.',
                },
                {
                  title: 'Interface claire & responsive',
                  desc: 'Navigation structurée sur fond blanc et bleu marine institutionnel, accessible sur ordinateur, tablette et mobile avec mode sombre optionnel.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl border border-slate-200 bg-[#F4F6F9]/60 p-5 dark:border-slate-800 dark:bg-[#0B1F3A]"
                >
                  <div className="flex items-center gap-2 font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{item.title}</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#64748B] dark:text-slate-300">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 4. SÉCURITÉ & PROTECTION DES DONNÉES */}
      <section id="securite" className="border-y border-slate-200 bg-[#F4F6F9] py-12 sm:py-20 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 sm:gap-12 sm:px-6 lg:grid-cols-12">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-5 dark:border-slate-800 dark:bg-[#0B1F3A]">
            {!secImgError ? (
              <img
                src="/src/assets/images/adocredit_private_advisory_1795877416117.jpg"
                alt="Sécurité des accès et confidentialité ADOCREDIT BANK"
                referrerPolicy="no-referrer"
                onError={() => setSecImgError(true)}
                className="h-60 w-full object-cover sm:h-80"
              />
            ) : (
              <div className="flex h-60 flex-col items-center justify-center bg-[#0B1F3A] p-8 text-white sm:h-80">
                <ShieldCheck className="h-10 w-10" />
                <div className="mt-3 font-display text-lg font-bold">Protection des données</div>
              </div>
            )}
          </div>

          <div className="space-y-5 lg:col-span-7">
            <div className="text-xs font-bold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
              Sécurité &amp; confidentialité
            </div>
            <h2 className="font-display text-2xl font-bold text-[#0B1F3A] sm:text-3xl dark:text-white">
              Contrôle d’accès strict et protection cryptographique
            </h2>
            <p className="text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
              L’architecture d’ADOCREDIT BANK applique les meilleures pratiques de sécurité
              applicative à chaque étape du parcours client et de l’administration.
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B1F3A]">
                <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A] dark:text-white">
                  <Mail className="h-4 w-4" />
                  <span>Vérification OTP avant inscription</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#64748B] dark:text-slate-300">
                  L’ouverture d’un compte client exige la validation préalable de votre adresse e-mail
                  par un code à usage unique à 6 chiffres.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B1F3A]">
                <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A] dark:text-white">
                  <Lock className="h-4 w-4" />
                  <span>Chiffrement &amp; jetons protégés</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#64748B] dark:text-slate-300">
                  Mots de passe hachés par scrypt avec sel aléatoire, protection anti-brute-force,
                  sessions révocables en mémoire et en-têtes CSRF.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. CADRE INSTITUTIONNEL & TRANSPRENCE */}
      <section id="cadre-institutionnel" className="bg-white py-12 sm:py-20 dark:bg-[#060F1D]">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-10 dark:border-slate-800 dark:bg-[#0B1F3A]">
            <div className="flex items-center gap-2.5 text-xs font-bold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
              <ShieldCheck className="h-4 w-4" />
              <span>Cadre institutionnel &amp; mentions de transparence</span>
            </div>
            <h2 className="mt-3 font-display text-2xl font-bold text-[#0B1F3A] sm:text-3xl dark:text-white">
              Gouvernance institutionnelle et transparence
            </h2>
            <div className="mt-5 space-y-4 text-sm leading-relaxed text-[#334155] dark:text-slate-300">
              <p>
                <strong>Implantation à Paris :</strong> ADOCREDIT BANK est structurée comme une
                banque numérique internationale dont le siège administratif est situé au 24 Avenue
                de l’Opéra, 75001 Paris, France.
              </p>
              <p>
                <strong>Statut réglementaire :</strong> ADOCREDIT BANK est exploitée en tant que
                plateforme de banque numérique technique et ne constitue pas un établissement de
                crédit agréé ni un prestataire de services de paiement réglementé. Elle n’affiche
                aucune fausse accréditation ni numéro d’enregistrement bancaire officiel.
              </p>
              <p>
                <strong>Traçabilité et confidentialité :</strong> Chaque ouverture de compte,
                opération ou édition de relevé PDF est horodatée, journalisée et soumise à un
                contrôle d’accès par mot de passe chiffré, code PIN à 6 chiffres et vérification OTP.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 6. ASSISTANCE & CONTACT */}
      <section id="contact" className="border-t border-slate-200 bg-[#F4F6F9] py-12 sm:py-16 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 sm:gap-8 sm:px-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
              <HelpCircle className="h-4 w-4" />
              <span>Assistance clientèle</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
              Besoin d’accompagnement dans votre espace client ?
            </h2>
            <p className="text-sm text-[#64748B] dark:text-slate-300">
              Connectez-vous à votre espace client pour ouvrir un ticket d’assistance directement
              acheminé vers notre service support
              {supportEmail ? ` (${supportEmail})` : ''}.
            </p>
          </div>

          <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:gap-3">
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="w-full rounded-lg bg-[#0B1F3A] px-5 py-3 text-center text-xs font-semibold text-white hover:bg-[#142D4E] sm:w-auto dark:bg-white dark:text-[#0B1F3A]"
            >
              Accéder à l’espace client
            </button>
            {supportEmail && (
              <a
                href={`mailto:${supportEmail}`}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#0B1F3A] bg-white px-4 py-3 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] sm:w-auto sm:px-5 dark:border-slate-500 dark:bg-transparent dark:text-white"
              >
                <Mail className="h-4 w-4 shrink-0" />
                <span data-no-translate="true" className="break-all font-mono-tabular">
                  {supportEmail}
                </span>
              </a>
            )}
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#0B1F3A] bg-white px-4 py-3 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] sm:w-auto sm:px-5 dark:border-slate-500 dark:bg-transparent dark:text-white"
            >
              <MessageCircle className="h-4 w-4 shrink-0" />
              <span>WhatsApp</span>
              <span data-no-translate="true" className="font-mono-tabular">
                {SUPPORT_WHATSAPP_DISPLAY}
              </span>
            </a>
          </div>
        </div>
      </section>

      <PublicFooter onNavigate={onNavigate} />

      {selectedOffer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 text-[#0B1F3A] shadow-lg dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-slate-100">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-700">
              <div>
                <div className="text-[11px] font-bold tracking-wider text-[#64748B] uppercase dark:text-slate-300">
                  {selectedOffer.subtitle}
                </div>
                <h3 className="mt-1 font-display text-xl font-bold">{selectedOffer.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOffer(null)}
                aria-label="Fermer"
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-[#F4F6F9] dark:border-slate-700 dark:hover:bg-[#142D4E]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <p className="leading-relaxed text-[#334155] dark:text-slate-200">
                {selectedOffer.summary}
              </p>

              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-[#F4F6F9] p-4 text-xs sm:grid-cols-3 dark:border-slate-700 dark:bg-[#060F1D]">
                <div>
                  <div className="text-[#64748B]">Montant</div>
                  <div className="mt-0.5 font-mono-tabular font-bold">{selectedOffer.amountRange}</div>
                </div>
                <div>
                  <div className="text-[#64748B]">Durée</div>
                  <div className="mt-0.5 font-mono-tabular font-bold">{selectedOffer.durationRange}</div>
                </div>
                <div>
                  <div className="text-[#64748B]">Taux indicatif</div>
                  <div className="mt-0.5 font-bold text-emerald-700 dark:text-emerald-400">
                    {selectedOffer.indicativeRate}
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold tracking-wider text-[#0B1F3A] uppercase dark:text-white">
                  Modalités indicatives
                </h4>
                <ul className="mt-2 space-y-2 text-xs text-[#334155] dark:text-slate-300">
                  {selectedOffer.conditions.map((cond) => (
                    <li key={cond} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{cond}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
                {selectedOffer.disclaimer}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedOffer(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold dark:border-slate-700"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = selectedOffer.id;
                  setSelectedOffer(null);
                  selectOfferForSimulator(targetId);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <span>Simuler et faire une demande</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
