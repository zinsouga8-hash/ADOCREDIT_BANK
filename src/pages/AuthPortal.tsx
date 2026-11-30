import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileText,
  Lock,
  Mail,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  COUNTRIES,
  CURRENCY_LIST,
  CurrencyCode,
  KYC_ALLOWED_MIME_TYPES,
  KYC_ID_DOCUMENT_LABELS,
  KYC_MAX_FILE_BYTES,
  KycIdDocumentType,
  REGISTRATION_RECEIVED_MESSAGE,
} from '../shared/banking.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../services/apiClient.ts';
import type { UserProfile } from '../types/api.ts';
import { PublicFooter, PublicRouteView, PublicTopBar } from '../components/PublicChrome.tsx';
import { SupportContactCard } from '../components/SupportContactCard.tsx';

type AuthMode = 'login' | 'register' | 'verify_otp' | 'forgot' | 'reset';
type RegisterStep = 'email_step' | 'otp_step' | 'details_step';

export function AuthPortal({
  initialMode = 'login',
  onNavigatePublic,
}: {
  initialMode?: 'login' | 'register';
  onNavigatePublic: (view: PublicRouteView, sectionId?: string) => void;
}) {
  const { setSession } = useAuth();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [hqImgError, setHqImgError] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [completedRegistration, setCompletedRegistration] = useState<{
    token: string;
    csrfToken: string;
    user: UserProfile;
    message: string;
  } | null>(null);

  // Login form (accepts email or client code + password + 6-digit PIN)
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginPin, setLoginPin] = useState('');

  // Pre-registration 3-step flow
  const [regStep, setRegStep] = useState<RegisterStep>('email_step');
  const [regEmail, setRegEmail] = useState('');
  const [preOtpCode, setPreOtpCode] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Registration Step 3 details (Île Maurice first, MUR default)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [birthDate, setBirthDate] = useState('1995-05-15');
  const [country, setCountry] = useState(COUNTRIES[0]); // Île Maurice
  const [address, setAddress] = useState('');
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode>('MUR');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regPin, setRegPin] = useState('');
  const [regConfirmPin, setRegConfirmPin] = useState('');
  const [idDocumentType, setIdDocumentType] = useState<KycIdDocumentType>('national_id');
  const [idDocumentFile, setIdDocumentFile] = useState<{
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    base64Data: string;
  } | null>(null);
  const [proofOfAddressFile, setProofOfAddressFile] = useState<{
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    base64Data: string;
  } | null>(null);

  // Legacy post-login OTP verification (for older pending accounts)
  const [legacyOtpEmail, setLegacyOtpEmail] = useState('');
  const [legacyOtpCode, setLegacyOtpCode] = useState('');

  // Forgot / Reset Password
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');

  useEffect(() => {
    setMode(initialMode);
    setError('');
    setNotice('');
  }, [initialMode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  const clearFeedback = () => {
    setError('');
    setNotice('');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!/^\d{6}$/.test(loginPin)) {
      setError('Veuillez saisir votre code PIN à 6 chiffres.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; csrfToken: string; user: UserProfile }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: { email: loginIdentifier, password: loginPassword, pin: loginPin },
        }
      );
      setSession(res.token, res.csrfToken, res.user);
    } catch (err: any) {
      if (err?.data?.requiresOtpVerification) {
        setLegacyOtpEmail(err.data.email || loginIdentifier);
        setNotice('Veuillez saisir le code OTP envoyé à votre adresse e-mail pour activer votre espace.');
        setMode('verify_otp');
      } else {
        setError(err.message || 'Connexion impossible.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Step 1: Request OTP before registration form
  const handleRequestPreOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);
    try {
      const res = await apiRequest<{
        message: string;
        email: string;
      }>('/api/auth/register/request-email-otp', {
        method: 'POST',
        body: { email: regEmail },
      });
      setRegEmail(res.email);
      setPreOtpCode('');
      setNotice(res.message);
      setResendCooldown(30);
      setRegStep('otp_step');
    } catch (err: any) {
      setError(err.message || 'Impossible d’envoyer le code de vérification.');
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Verify 6-digit OTP before showing personal details form
  const handleVerifyPreOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);
    try {
      const res = await apiRequest<{
        message: string;
        email: string;
        verificationToken: string;
      }>('/api/auth/register/verify-email-otp', {
        method: 'POST',
        body: { email: regEmail, otp: preOtpCode.trim() },
      });
      setVerificationToken(res.verificationToken);
      setNotice(res.message);
      setRegStep('details_step');
    } catch (err: any) {
      setError(err.message || 'Code de vérification invalide.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectKycFile = async (
    file: File | undefined,
    target: 'id' | 'address'
  ) => {
    setError('');
    if (!file) return;
    if (!(KYC_ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) {
      setError('Format de document non accepté. Utilisez JPG, PNG, WEBP ou PDF.');
      return;
    }
    if (file.size <= 0 || file.size > KYC_MAX_FILE_BYTES) {
      setError('La taille du document ne doit pas dépasser 4 Mo.');
      return;
    }
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
      reader.readAsDataURL(file);
    }).catch(() => '');

    if (!base64Data) {
      setError('Impossible de lire le fichier sélectionné.');
      return;
    }

    const payload = {
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      base64Data,
    };
    if (target === 'id') {
      setIdDocumentFile(payload);
    } else {
      setProofOfAddressFile(payload);
    }
  };

  // Step 3: Complete client account opening
  const handleCompleteRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!idDocumentFile) {
      setError(
        "Veuillez importer votre pièce d'identité (carte nationale d'identité, passeport ou permis de conduire)."
      );
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }
    if (!/^\d{6}$/.test(regPin)) {
      setError('Le code PIN doit contenir exactement 6 chiffres.');
      return;
    }
    if (regPin !== regConfirmPin) {
      setError('Les codes PIN ne correspondent pas.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        message?: string;
        token: string;
        csrfToken: string;
        user: UserProfile;
      }>('/api/auth/register/complete', {
        method: 'POST',
        body: {
          email: regEmail,
          verificationToken,
          firstName,
          lastName,
          phone,
          birthDate,
          country,
          address,
          preferredCurrency,
          password: regPassword,
          pin: regPin,
          idDocumentType,
          idDocument: {
            fileName: idDocumentFile.fileName,
            mimeType: idDocumentFile.mimeType,
            base64Data: idDocumentFile.base64Data,
          },
          proofOfAddress: proofOfAddressFile
            ? {
                fileName: proofOfAddressFile.fileName,
                mimeType: proofOfAddressFile.mimeType,
                base64Data: proofOfAddressFile.base64Data,
              }
            : null,
        },
      });
      setCompletedRegistration({
        token: res.token,
        csrfToken: res.csrfToken,
        user: res.user,
        message: res.message || REGISTRATION_RECEIVED_MESSAGE,
      });
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la création de votre espace client.');
    } finally {
      setLoading(false);
    }
  };

  const handleLegacyVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        csrfToken: string;
        user: UserProfile;
      }>('/api/auth/verify-otp', {
        method: 'POST',
        body: { email: legacyOtpEmail, otp: legacyOtpCode.trim() },
      });
      setSession(res.token, res.csrfToken, res.user);
    } catch (err: any) {
      setError(err.message || 'Code OTP invalide.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: forgotEmail },
      });
      setNotice(res.message);
      setMode('reset');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: { email: forgotEmail, otp: resetOtp.trim(), newPassword: resetNewPass },
      });
      setNotice(res.message);
      setMode('login');
      setLoginIdentifier(forgotEmail);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (next: AuthMode) => {
    clearFeedback();
    setCompletedRegistration(null);
    setMode(next);
    if (next === 'login' || next === 'register') {
      onNavigatePublic(next);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#0B1F3A] dark:bg-[#060F1D] dark:text-slate-100">
      <PublicTopBar
        currentView={mode === 'register' ? 'register' : 'login'}
        onNavigate={(view, sectionId) => {
          if (view === 'login' || view === 'register') {
            setMode(view);
          }
          onNavigatePublic(view, sectionId);
        }}
      />

      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 items-stretch lg:grid-cols-12">
        {/* Left Bright Institutional Column (White & Navy Balance) */}
        <section className="flex flex-col justify-between border-b border-slate-200 bg-[#F4F6F9] p-5 sm:p-8 lg:col-span-5 lg:border-r lg:border-b-0 lg:p-10 dark:border-slate-800 dark:bg-[#0B1F3A]">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-[#142D4E] uppercase dark:text-slate-300">
              <Building2 className="h-4 w-4" />
              <span>ADOCREDIT BANK · Banque numérique</span>
            </div>

            <h1 className="font-display text-2xl font-bold leading-tight text-[#0B1F3A] sm:text-3xl dark:text-white">
              Accédez à vos comptes, cartes et opérations bancaires.
            </h1>

            <p className="text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
              Ouvrez un compte client en quelques instants après confirmation de votre adresse e-mail
              par code OTP, avec la roupie mauricienne (MUR – Roupie mauricienne) ou l’euro (EUR)
              comme devise principale.
            </p>

            {!hqImgError && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700">
                <img
                  src="/src/assets/images/adocredit_paris_hq_1795875847003.jpg"
                  alt="Siège ADOCREDIT BANK à Paris"
                  referrerPolicy="no-referrer"
                  onError={() => setHqImgError(true)}
                  className="h-44 w-full object-cover sm:h-48"
                />
              </div>
            )}
          </div>

          <div className="mt-6 space-y-3 border-t border-slate-200 pt-5 text-xs text-[#64748B] sm:mt-8 sm:pt-6 dark:border-slate-700 dark:text-slate-300">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3A] dark:text-white" />
              <span>
                Siège administratif : 24 Avenue de l’Opéra, 75001 Paris, France.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3A] dark:text-white" />
              <span>
                Vérification e-mail OTP préalable, mot de passe, code PIN à 6 chiffres et sessions sécurisées.
              </span>
            </div>
          </div>
        </section>

        {/* Right Pure White Forms Column */}
        <section className="flex flex-col justify-center bg-white px-4 py-8 sm:px-12 sm:py-10 lg:col-span-7 dark:bg-[#060F1D]">
          <div className="mx-auto w-full max-w-xl">
            {/* Client Mode Switcher (Strictly Client Login & Registration — NO Admin access here) */}
            <div className="mb-8 flex gap-1 rounded-lg bg-[#F4F6F9] p-1 dark:bg-[#0B1F3A]">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`flex-1 rounded-md px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'login' || mode === 'forgot' || mode === 'reset'
                    ? 'bg-[#0B1F3A] text-white dark:bg-white dark:text-[#0B1F3A]'
                    : 'text-[#64748B] hover:text-[#0B1F3A] dark:text-slate-300'
                }`}
              >
                Connexion client
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`flex-1 rounded-md px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-[#0B1F3A] text-white dark:bg-white dark:text-[#0B1F3A]'
                    : 'text-[#64748B] hover:text-[#0B1F3A] dark:text-slate-300'
                }`}
              >
                Ouvrir un compte
              </button>
            </div>

            {error && (
              <div className="mb-5 rounded-lg border border-slate-300 bg-[#F4F6F9] px-4 py-3 text-sm font-medium text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white">
                {error}
              </div>
            )}

            {notice && (
              <div className="mb-5 rounded-lg border border-[#0B1F3A]/20 bg-[#F4F6F9] px-4 py-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-slate-100">
                {notice}
              </div>
            )}

            {/* 1. CLIENT LOGIN */}
            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
                    Connexion à votre espace client
                  </h2>
                  <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">
                    Consultez vos comptes, cartes bancaires et opérations en ligne.
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                    Adresse e-mail ou identifiant client
                  </label>
                  <input
                    type="text"
                    required
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder="prenom.nom@exemple.com"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                      Mot de passe
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        clearFeedback();
                        setMode('forgot');
                      }}
                      className="text-xs font-medium text-[#142D4E] hover:underline dark:text-slate-300"
                    >
                      Mot de passe oublié ?
                    </button>
                  </div>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                    Code PIN personnel (6 chiffres)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    maxLength={6}
                    pattern="\d{6}"
                    value={loginPin}
                    onChange={(e) => setLoginPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-tabular text-sm tracking-[0.35em] text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B1F3A] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#142D4E] disabled:opacity-60 dark:bg-white dark:text-[#0B1F3A]"
                >
                  <span>{loading ? 'Connexion en cours...' : 'Se connecter'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            )}

            {/* 2. PRE-REGISTRATION 3-STEP CLIENT ONBOARDING */}
            {mode === 'register' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
                    Ouvrir un compte client
                  </h2>
                  <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">
                    La validation de votre adresse e-mail par code OTP est requise avant la saisie
                    de vos informations personnelles.
                  </p>
                </div>

                {/* 3-Step Indicator */}
                <div className="grid grid-cols-3 gap-2 border-y border-slate-200 py-3 text-xs dark:border-slate-800">
                  {[
                    { id: 'email_step', num: '1', label: 'Adresse e-mail' },
                    { id: 'otp_step', num: '2', label: 'Validation OTP' },
                    { id: 'details_step', num: '3', label: 'Dossier client' },
                  ].map((s) => {
                    const isCurrent = regStep === s.id;
                    const isDone =
                      (s.id === 'email_step' && regStep !== 'email_step') ||
                      (s.id === 'otp_step' && regStep === 'details_step');
                    return (
                      <div
                        key={s.id}
                        className={`flex items-center gap-2 font-medium ${
                          isCurrent
                            ? 'font-bold text-[#0B1F3A] dark:text-white'
                            : isDone
                            ? 'text-[#142D4E] dark:text-slate-200'
                            : 'text-[#64748B] dark:text-slate-500'
                        }`}
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                            isCurrent || isDone
                              ? 'bg-[#0B1F3A] text-white dark:bg-white dark:text-[#0B1F3A]'
                              : 'border border-slate-300 text-[#64748B] dark:border-slate-700'
                          }`}
                        >
                          {isDone ? '✓' : s.num}
                        </span>
                        <span className="truncate">{s.label}</span>
                      </div>
                    );
                  })}
                </div>

                {/* STEP 1: EMAIL */}
                {regStep === 'email_step' && (
                  <form onSubmit={handleRequestPreOtp} className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#0B1F3A] dark:text-slate-200">
                        Adresse e-mail à vérifier
                      </label>
                      <input
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="prenom.nom@exemple.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B1F3A] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#142D4E] disabled:opacity-60 dark:bg-white dark:text-[#0B1F3A]"
                    >
                      <Mail className="h-4 w-4" />
                      <span>
                        {loading ? 'Envoi du code...' : 'Recevoir mon code de vérification OTP'}
                      </span>
                    </button>
                  </form>
                )}

                {/* STEP 2: OTP VALIDATION */}
                {regStep === 'otp_step' && (
                  <form onSubmit={handleVerifyPreOtp} className="space-y-5">
                    <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-3.5 text-xs text-[#0B1F3A] dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-slate-200">
                      Code envoyé à <span className="font-semibold">{regEmail}</span>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold">
                        Code OTP à 6 chiffres
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        pattern="\d{6}"
                        value={preOtpCode}
                        onChange={(e) => setPreOtpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                        className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-center font-mono-tabular text-2xl font-bold tracking-[0.4em] text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading || preOtpCode.length !== 6}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{loading ? 'Validation...' : 'Confirmer mon adresse e-mail'}</span>
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || loading}
                        onClick={handleRequestPreOtp}
                        className="font-semibold text-[#0B1F3A] hover:underline disabled:opacity-50 dark:text-slate-200"
                      >
                        {resendCooldown > 0
                          ? `Renvoyer un code (${resendCooldown}s)`
                          : 'Renvoyer un nouveau code'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearFeedback();
                          setRegStep('email_step');
                        }}
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Modifier l’adresse e-mail</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* STEP 3: FULL REGISTRATION DETAILS AFTER EMAIL VERIFICATION */}
                {regStep === 'details_step' && completedRegistration && (
                  <div className="space-y-5 rounded-xl border border-[#0B1F3A]/20 bg-[#F4F6F9] p-6 dark:border-slate-700 dark:bg-[#0B1F3A]">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#0B1F3A] dark:text-white" />
                      <div className="space-y-2">
                        <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                          Demande d’ouverture de compte enregistrée
                        </h3>
                        <p className="text-sm leading-relaxed text-[#0B1F3A] dark:text-slate-200">
                          {completedRegistration.message}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs sm:grid-cols-3 dark:border-slate-700 dark:bg-[#060F1D]">
                      <div>
                        <div className="text-[#64748B] dark:text-slate-400">Identifiant client</div>
                        <div className="mt-0.5 font-mono-tabular text-sm font-bold text-[#0B1F3A] dark:text-white">
                          {completedRegistration.user.clientCode}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#64748B] dark:text-slate-400">Solde à l’ouverture</div>
                        <div className="mt-0.5 font-mono-tabular text-sm font-bold text-[#0B1F3A] dark:text-white">
                          0,00 {completedRegistration.user.preferredCurrency}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#64748B] dark:text-slate-400">Statut du dossier</div>
                        <div className="mt-0.5 font-semibold text-[#0B1F3A] dark:text-white">
                          En attente d’approbation
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setSession(
                          completedRegistration.token,
                          completedRegistration.csrfToken,
                          completedRegistration.user
                        )
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B1F3A] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
                    >
                      <span>Accéder à mon espace client</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {regStep === 'details_step' && !completedRegistration && (
                  <form onSubmit={handleCompleteRegister} className="space-y-4">
                    <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-[#F4F6F9] px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-[#0B1F3A]">
                      <span className="flex items-center gap-2 font-medium text-[#0B1F3A] dark:text-white">
                        <CheckCircle2 className="h-4 w-4 text-[#0B1F3A] dark:text-white" />
                        <span>E-mail confirmé : {regEmail}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          clearFeedback();
                          setVerificationToken('');
                          setRegStep('email_step');
                        }}
                        className="font-medium text-[#64748B] hover:underline dark:text-slate-300"
                      >
                        Changer
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Prénom</label>
                        <input
                          type="text"
                          required
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Nom</label>
                        <input
                          type="text"
                          required
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Téléphone</label>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+230 5000 0000"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Date de naissance</label>
                        <input
                          type="date"
                          required
                          value={birthDate}
                          onChange={(e) => setBirthDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Pays de résidence</label>
                        <select
                          value={country}
                          onChange={(e) => setCountry(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        >
                          {COUNTRIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Devise du compte</label>
                        <select
                          value={preferredCurrency}
                          onChange={(e) => setPreferredCurrency(e.target.value as CurrencyCode)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        >
                          {CURRENCY_LIST.map((cur) => (
                            <option key={cur.code} value={cur.code}>
                              {cur.code} – {cur.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold">Adresse</label>
                      <input
                        type="text"
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Rue de l’Intendance, Port-Louis / Paris"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          Mot de passe (8+ caractères)
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Confirmation mot de passe</label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={regConfirmPassword}
                          onChange={(e) => setRegConfirmPassword(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          Code PIN de connexion (6 chiffres)
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          required
                          maxLength={6}
                          pattern="\d{6}"
                          placeholder="••••••"
                          value={regPin}
                          onChange={(e) => setRegPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm tracking-[0.35em] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          Confirmer le code PIN (6 chiffres)
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          required
                          maxLength={6}
                          pattern="\d{6}"
                          placeholder="••••••"
                          value={regConfirmPin}
                          onChange={(e) =>
                            setRegConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-tabular text-sm tracking-[0.35em] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        />
                      </div>
                    </div>

                    {/* Pièces justificatives KYC */}
                    <div className="space-y-4 rounded-xl border border-slate-200 bg-[#F4F6F9] p-4 dark:border-slate-700 dark:bg-[#0B1F3A]/60">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-[#0B1F3A] dark:text-white">
                          Pièces justificatives (KYC)
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-300">
                          Formats acceptés : JPG, PNG, WEBP ou PDF (4 Mo maximum par document). Le solde initial du compte est fixé à 0,00.
                        </p>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold">
                          Type de pièce d’identité <span className="text-[#0B1F3A] dark:text-white">*</span>
                        </label>
                        <select
                          value={idDocumentType}
                          onChange={(e) => setIdDocumentType(e.target.value as KycIdDocumentType)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A]"
                        >
                          {(Object.entries(KYC_ID_DOCUMENT_LABELS) as Array<[KycIdDocumentType, string]>).map(
                            ([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            )
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-semibold">
                          Téléverser votre pièce d’identité ({KYC_ID_DOCUMENT_LABELS[idDocumentType]}){' '}
                          <span className="text-[#0B1F3A] dark:text-white">* Obligatoire</span>
                        </label>
                        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-slate-400 bg-white px-3.5 py-2.5 text-xs hover:border-[#0B1F3A] dark:border-slate-600 dark:bg-[#060F1D]">
                          <span className="flex items-center gap-2 truncate text-[#0B1F3A] dark:text-slate-200">
                            <Upload className="h-4 w-4 shrink-0" />
                            <span className="truncate">
                              {idDocumentFile
                                ? `${idDocumentFile.fileName} (${Math.round(idDocumentFile.sizeBytes / 1024)} Ko)`
                                : 'Choisir un fichier (carte nationale, passeport ou permis)...'}
                            </span>
                          </span>
                          <input
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                            onChange={(e) => {
                              void handleSelectKycFile(e.target.files?.[0], 'id');
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <div>
                        <div className="mb-1.5 flex items-center justify-between">
                          <label className="text-xs font-semibold">
                            Justificatif de domicile (facture d’eau/électricité ou document) —{' '}
                            <span className="font-normal text-[#64748B] dark:text-slate-300">Optionnel</span>
                          </label>
                          {proofOfAddressFile && (
                            <button
                              type="button"
                              onClick={() => setProofOfAddressFile(null)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] hover:text-[#0B1F3A] dark:text-slate-300"
                            >
                              <X className="h-3 w-3" />
                              <span>Retirer</span>
                            </button>
                          )}
                        </div>
                        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-white px-3.5 py-2.5 text-xs hover:border-[#0B1F3A] dark:border-slate-700 dark:bg-[#060F1D]">
                          <span className="flex items-center gap-2 truncate text-[#64748B] dark:text-slate-300">
                            <FileText className="h-4 w-4 shrink-0" />
                            <span className="truncate">
                              {proofOfAddressFile
                                ? `${proofOfAddressFile.fileName} (${Math.round(proofOfAddressFile.sizeBytes / 1024)} Ko)`
                                : 'Facultatif : joindre une facture ou justificatif de domicile...'}
                            </span>
                          </span>
                          <input
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                            onChange={(e) => {
                              void handleSelectKycFile(e.target.files?.[0], 'address');
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <span>
                        {loading ? 'Ouverture du compte...' : 'Finaliser et ouvrir mon compte'}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* 3. LEGACY OTP VERIFICATION FALLBACK */}
            {mode === 'verify_otp' && (
              <form onSubmit={handleLegacyVerifyOtp} className="space-y-5">
                <div className="flex items-center gap-3">
                  <Mail className="h-6 w-6 text-[#0B1F3A] dark:text-white" />
                  <div>
                    <h2 className="font-display text-2xl font-bold">Vérification par code OTP</h2>
                    <p className="text-sm text-[#64748B] dark:text-slate-400">
                      Saisissez le code à 6 chiffres envoyé à{' '}
                      <span className="font-medium text-[#0B1F3A] dark:text-white">
                        {legacyOtpEmail}
                      </span>
                      .
                    </p>
                  </div>
                </div>
                <input
                  type="text"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={legacyOtpCode}
                  onChange={(e) => setLegacyOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-center font-mono-tabular text-2xl font-bold tracking-[0.4em] text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={loading || legacyOtpCode.length !== 6}
                  className="w-full rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {loading ? 'Vérification...' : 'Valider le code OTP'}
                </button>
              </form>
            )}

            {/* 4. FORGOT & RESET PASSWORD */}
            {mode === 'forgot' && (
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <div>
                  <h2 className="font-display text-2xl font-bold">Mot de passe oublié</h2>
                  <p className="mt-1 text-sm text-[#64748B]">
                    Recevez un code OTP de réinitialisation sur votre adresse e-mail.
                  </p>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold">Adresse e-mail</label>
                  <input
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#0B1F3A] px-5 py-3 text-sm font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
                >
                  {loading ? 'Envoi...' : 'Envoyer le code OTP'}
                </button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={handleResetPassword} className="space-y-4">
                <h2 className="font-display text-2xl font-bold">Définir un nouveau mot de passe</h2>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Code OTP (6 chiffres)</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={resetOtp}
                    onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, ''))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-tabular text-lg tracking-widest dark:border-slate-700 dark:bg-[#0B1F3A]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">
                    Nouveau mot de passe (8+ caractères)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={resetNewPass}
                    onChange={(e) => setResetNewPass(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-[#0B1F3A]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#0B1F3A] px-5 py-3 text-sm font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
                >
                  {loading ? 'Mise à jour...' : 'Réinitialiser le mot de passe'}
                </button>
              </form>
            )}
          </div>
        </section>
      </main>

      {/* Assistance clientèle positionnée en bas juste avant le footer */}
      <section className="border-t border-slate-200 bg-[#F4F6F9] px-4 py-6 sm:px-6 dark:border-slate-800 dark:bg-[#0B1F3A]/60">
        <div className="mx-auto max-w-7xl">
          <SupportContactCard title="Besoin d’assistance ? Service client ADOCREDIT BANK" />
        </div>
      </section>

      <PublicFooter onNavigate={onNavigatePublic} />
    </div>
  );
}
