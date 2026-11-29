import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../services/apiClient.ts';

export interface EuropeanLanguage {
  code: string;
  label: string;
}

export const EUROPEAN_LANGUAGES: EuropeanLanguage[] = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
  { code: 'nl', label: 'Nederlands' },
  { code: 'pl', label: 'Polski' },
  { code: 'ro', label: 'Română' },
  { code: 'el', label: 'Ελληνικά' },
  { code: 'sv', label: 'Svenska' },
  { code: 'da', label: 'Dansk' },
  { code: 'fi', label: 'Suomi' },
  { code: 'no', label: 'Norsk' },
  { code: 'cs', label: 'Čeština' },
  { code: 'sk', label: 'Slovenčina' },
  { code: 'hu', label: 'Magyar' },
  { code: 'bg', label: 'Български' },
  { code: 'hr', label: 'Hrvatski' },
  { code: 'sr', label: 'Srpski' },
  { code: 'sl', label: 'Slovenščina' },
  { code: 'et', label: 'Eesti' },
  { code: 'lv', label: 'Latviešu' },
  { code: 'lt', label: 'Lietuvių' },
  { code: 'uk', label: 'Українська' },
  { code: 'ru', label: 'Русский' },
  { code: 'ga', label: 'Gaeilge' },
  { code: 'mt', label: 'Malti' },
  { code: 'is', label: 'Íslenska' },
  { code: 'sq', label: 'Shqip' },
  { code: 'mk', label: 'Македонски' },
  { code: 'bs', label: 'Bosanski' },
  { code: 'be', label: 'Беларуская' },
  { code: 'ca', label: 'Català' },
  { code: 'gl', label: 'Galego' },
  { code: 'eu', label: 'Euskara' },
  { code: 'cy', label: 'Cymraeg' },
  { code: 'lb', label: 'Lëtzebuergesch' },
];

const SUPPORTED_LANG_SET = new Set(EUROPEAN_LANGUAGES.map((l) => l.code));

// Fast built-in glossary for key institutional & banking labels (instant switch + offline fallback)
const CORE_GLOSSARY: Record<string, Record<string, string>> = {
  en: {
    'Banque numérique': 'Digital Bank',
    'Services': 'Services',
    'Avantages': 'Benefits',
    'Sécurité': 'Security',
    'Cadre légal': 'Legal framework',
    'Assistance': 'Support',
    'Se connecter': 'Sign in',
    'Ouvrir un compte': 'Open an account',
    'Tableau de bord': 'Dashboard',
    'Mes comptes': 'My accounts',
    'Virements': 'Transfers',
    'Dépôts': 'Deposits',
    'Cartes bancaires': 'Bank cards',
    'Bénéficiaires': 'Beneficiaries',
    'Historique': 'History',
    'Financements': 'Financing',
    'Documents & relevés': 'Documents & statements',
    'Notifications': 'Notifications',
    'Profil & paramètres': 'Profile & settings',
    'Déconnexion': 'Sign out',
    'Nouveau virement': 'New transfer',
    'Solde disponible': 'Available balance',
    'Solde comptable': 'Ledger balance',
    'Comptes bancaires': 'Bank accounts',
    'Poursuivre le transfert': 'Continue transfer',
    'Continuer': 'Continue',
    'Procéder au virement': 'Proceed with transfer',
    'Actualiser': 'Refresh',
    'Clients': 'Clients',
    'Comptes': 'Accounts',
    'Transactions': 'Transactions',
    'Profil & Sécurité': 'Profile & Security',
    'Audit & Sauvegardes': 'Audit & Backups',
  },
  es: {
    'Banque numérique': 'Banco digital',
    'Services': 'Servicios',
    'Avantages': 'Ventajas',
    'Sécurité': 'Seguridad',
    'Cadre légal': 'Marco legal',
    'Assistance': 'Asistencia',
    'Se connecter': 'Iniciar sesión',
    'Ouvrir un compte': 'Abrir una cuenta',
    'Tableau de bord': 'Panel de control',
    'Mes comptes': 'Mis cuentas',
    'Virements': 'Transferencias',
    'Dépôts': 'Depósitos',
    'Cartes bancaires': 'Tarjetas bancarias',
    'Bénéficiaires': 'Beneficiarios',
    'Historique': 'Historial',
    'Financements': 'Financiación',
    'Documents & relevés': 'Documentos y extractos',
    'Notifications': 'Notificaciones',
    'Profil & paramètres': 'Perfil y ajustes',
    'Déconnexion': 'Cerrar sesión',
    'Nouveau virement': 'Nueva transferencia',
    'Solde disponible': 'Saldo disponible',
    'Solde comptable': 'Saldo contable',
    'Comptes bancaires': 'Cuentas bancarias',
    'Poursuivre le transfert': 'Continuar transferencia',
    'Continuer': 'Continuar',
    'Procéder au virement': 'Proceder con la transferencia',
    'Actualiser': 'Actualizar',
  },
  de: {
    'Banque numérique': 'Digitale Bank',
    'Services': 'Dienste',
    'Avantages': 'Vorteile',
    'Sécurité': 'Sicherheit',
    'Cadre légal': 'Rechtsrahmen',
    'Assistance': 'Kundendienst',
    'Se connecter': 'Anmelden',
    'Ouvrir un compte': 'Konto eröffnen',
    'Tableau de bord': 'Übersicht',
    'Mes comptes': 'Meine Konten',
    'Virements': 'Überweisungen',
    'Dépôts': 'Einzahlungen',
    'Cartes bancaires': 'Bankkarten',
    'Bénéficiaires': 'Empfänger',
    'Historique': 'Verlauf',
    'Financements': 'Finanzierungen',
    'Documents & relevés': 'Dokumente & Auszüge',
    'Notifications': 'Mitteilungen',
    'Profil & paramètres': 'Profil & Einstellungen',
    'Déconnexion': 'Abmelden',
    'Nouveau virement': 'Neue Überweisung',
    'Solde disponible': 'Verfügbarer Saldo',
    'Solde comptable': 'Buchsaldo',
    'Comptes bancaires': 'Bankkonten',
    'Poursuivre le transfert': 'Überweisung fortsetzen',
    'Continuer': 'Weiter',
    'Procéder au virement': 'Überweisung ausführen',
    'Actualiser': 'Aktualisieren',
  },
  it: {
    'Banque numérique': 'Banca digitale',
    'Services': 'Servizi',
    'Avantages': 'Vantaggi',
    'Sécurité': 'Sicurezza',
    'Cadre légal': 'Quadro legale',
    'Assistance': 'Assistenza',
    'Se connecter': 'Accedi',
    'Ouvrir un compte': 'Apri un conto',
    'Tableau de bord': 'Pannello',
    'Mes comptes': 'I miei conti',
    'Virements': 'Bonifici',
    'Dépôts': 'Depositi',
    'Cartes bancaires': 'Carte bancarie',
    'Bénéficiaires': 'Beneficiari',
    'Historique': 'Cronologia',
    'Financements': 'Finanziamenti',
    'Documents & relevés': 'Documenti ed estratti',
    'Notifications': 'Notifiche',
    'Profil & paramètres': 'Profilo e impostazioni',
    'Déconnexion': 'Disconnetti',
    'Nouveau virement': 'Nuovo bonifico',
    'Solde disponible': 'Saldo disponibile',
    'Solde comptable': 'Saldo contabile',
    'Comptes bancaires': 'Conti bancari',
    'Poursuivre le transfert': 'Continua bonifico',
    'Continuer': 'Continua',
    'Procéder au virement': 'Procedi con il bonifico',
    'Actualiser': 'Aggiorna',
  },
  pt: {
    'Banque numérique': 'Banco digital',
    'Services': 'Serviços',
    'Avantages': 'Vantagens',
    'Sécurité': 'Segurança',
    'Cadre légal': 'Quadro legal',
    'Assistance': 'Assistência',
    'Se connecter': 'Iniciar sessão',
    'Ouvrir un compte': 'Abrir conta',
    'Tableau de bord': 'Painel',
    'Mes comptes': 'Minhas contas',
    'Virements': 'Transferências',
    'Dépôts': 'Depósitos',
    'Cartes bancaires': 'Cartões bancários',
    'Bénéficiaires': 'Beneficiários',
    'Historique': 'Histórico',
    'Financements': 'Financiamentos',
    'Documents & relevés': 'Documentos e extratos',
    'Notifications': 'Notificações',
    'Profil & paramètres': 'Perfil e definições',
    'Déconnexion': 'Terminar sessão',
    'Nouveau virement': 'Nova transferência',
    'Solde disponible': 'Saldo disponível',
    'Solde comptable': 'Saldo contabilístico',
    'Comptes bancaires': 'Contas bancárias',
    'Poursuivre le transfert': 'Prosseguir transferência',
    'Continuer': 'Continuar',
    'Procéder au virement': 'Avançar com a transferência',
    'Actualiser': 'Atualizar',
  },
  nl: {
    'Banque numérique': 'Digitale bank',
    'Se connecter': 'Inloggen',
    'Ouvrir un compte': 'Rekening openen',
    'Tableau de bord': 'Dashboard',
    'Virements': 'Overboekingen',
    'Dépôts': 'Stortingen',
    'Déconnexion': 'Uitloggen',
    'Continuer': 'Doorgaan',
  },
  pl: {
    'Banque numérique': 'Bank cyfrowy',
    'Se connecter': 'Zaloguj się',
    'Ouvrir un compte': 'Otwórz konto',
    'Tableau de bord': 'Panel',
    'Virements': 'Przelewy',
    'Dépôts': 'Wpłaty',
    'Déconnexion': 'Wyloguj się',
    'Continuer': 'Kontynuuj',
  },
  ro: {
    'Banque numérique': 'Bancă digitală',
    'Se connecter': 'Autentificare',
    'Ouvrir un compte': 'Deschide un cont',
    'Tableau de bord': 'Panou de control',
    'Virements': 'Transferuri',
    'Dépôts': 'Depuneri',
    'Déconnexion': 'Deconectare',
    'Continuer': 'Continuă',
  },
  el: {
    'Banque numérique': 'Ψηφιακή τράπεζα',
    'Se connecter': 'Σύνδεση',
    'Ouvrir un compte': 'Άνοιγμα λογαριασμού',
    'Tableau de bord': 'Πίνακας ελέγχου',
    'Virements': 'Μεταφορές',
    'Dépôts': 'Καταθέσεις',
    'Déconnexion': 'Αποσύνδεση',
    'Continuer': 'Συνέχεια',
  },
};

function shouldSkipText(trimmed: string): boolean {
  if (!trimmed || trimmed.length < 2) return true;
  if (!/[A-Za-zÀ-ÿ]/.test(trimmed)) return true;
  if (/^ADOCREDIT(\s+BANK)?$/i.test(trimmed)) return true;
  if (/^[•·.\-_/|:%\d\s,+€$£]+$/.test(trimmed)) return true;
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^(CAT|COT|IMP|CFT|REF|TXN|FIN|TIC|DOC|ADM|ADCR)[-\dA-Z]+$/i.test(trimmed)) return true;
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{8,}$/.test(trimmed.replace(/\s+/g, ''))) return true;
  return false;
}

function isIgnoredElement(el: Element | null): boolean {
  let curr: Element | null = el;
  while (curr) {
    const tag = curr.tagName;
    if (
      tag === 'SCRIPT' ||
      tag === 'STYLE' ||
      tag === 'NOSCRIPT' ||
      tag === 'CODE' ||
      tag === 'PRE' ||
      tag === 'SVG' ||
      tag === 'INPUT' ||
      tag === 'TEXTAREA'
    ) {
      return true;
    }
    if (curr.getAttribute('data-no-translate') === 'true') return true;
    if (curr.classList?.contains('font-mono-tabular')) return true;
    curr = curr.parentElement;
  }
  return false;
}

interface LanguageContextValue {
  lang: string;
  setLang: (code: string) => void;
  isTranslating: boolean;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

const STORAGE_LANG_KEY = 'adocredit_lang';
const STORAGE_CACHE_PREFIX = 'adocredit_tr_v1_';

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_LANG_KEY);
      if (saved && SUPPORTED_LANG_SET.has(saved)) return saved;
    } catch {
      // ignore
    }
    return 'fr';
  });
  const [isTranslating, setIsTranslating] = useState(false);

  const originalTextMapRef = useRef(new WeakMap<Text, string>());
  const lastAppliedMapRef = useRef(new WeakMap<Text, string>());
  const attrOriginalsRef = useRef(
    new WeakMap<HTMLElement, { placeholder?: string; title?: string }>()
  );
  const memCacheRef = useRef<Record<string, Record<string, string>>>({});
  const inFlightRef = useRef<Set<string>>(new Set());

  const getLangDict = useCallback((targetLang: string): Record<string, string> => {
    if (!memCacheRef.current[targetLang]) {
      let persisted: Record<string, string> = {};
      try {
        const raw = localStorage.getItem(`${STORAGE_CACHE_PREFIX}${targetLang}`);
        if (raw) persisted = JSON.parse(raw) || {};
      } catch {
        persisted = {};
      }
      memCacheRef.current[targetLang] = {
        ...persisted,
        ...(CORE_GLOSSARY[targetLang] || {}),
      };
    }
    return memCacheRef.current[targetLang];
  }, []);

  const persistLangDict = useCallback((targetLang: string) => {
    try {
      const dict = memCacheRef.current[targetLang];
      if (!dict) return;
      const entries = Object.entries(dict).slice(-450);
      localStorage.setItem(`${STORAGE_CACHE_PREFIX}${targetLang}`, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // ignore quota errors
    }
  }, []);

  const setLang = useCallback((code: string) => {
    const clean = SUPPORTED_LANG_SET.has(code) ? code : 'fr';
    try {
      localStorage.setItem(STORAGE_LANG_KEY, clean);
    } catch {
      // ignore
    }
    document.documentElement.lang = clean;
    setLangState(clean);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    let active = true;
    let debounceTimer: number | null = null;
    const origMap = originalTextMapRef.current;
    const appliedMap = lastAppliedMapRef.current;
    const attrMap = attrOriginalsRef.current;

    const applyOrCollect = async () => {
      if (!active || !document.body) return;

      const textNodes: Text[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const textNode = node as Text;
        const parent = textNode.parentElement;
        if (parent && !isIgnoredElement(parent)) {
          const currentVal = textNode.nodeValue ?? '';
          const lastApplied = appliedMap.get(textNode);
          if (!origMap.has(textNode) || (lastApplied !== undefined && currentVal !== lastApplied)) {
            origMap.set(textNode, currentVal);
          }
          textNodes.push(textNode);
        }
        node = walker.nextNode();
      }

      const attrEls = Array.from(
        document.body.querySelectorAll<HTMLElement>('[placeholder], [title]')
      ).filter((el) => el.getAttribute('data-no-translate') !== 'true');

      for (const el of attrEls) {
        const saved = attrMap.get(el) || {};
        const ph = el.getAttribute('placeholder');
        const tt = el.getAttribute('title');
        if (lang === 'fr') {
          if (saved.placeholder !== undefined && ph !== saved.placeholder) {
            el.setAttribute('placeholder', saved.placeholder);
          }
          if (saved.title !== undefined && tt !== saved.title) {
            el.setAttribute('title', saved.title);
          }
        } else {
          if (saved.placeholder === undefined && ph) saved.placeholder = ph;
          if (saved.title === undefined && tt) saved.title = tt;
          attrMap.set(el, saved);
        }
      }

      if (lang === 'fr') {
        for (const textNode of textNodes) {
          const original = origMap.get(textNode);
          if (original !== undefined && textNode.nodeValue !== original) {
            appliedMap.set(textNode, original);
            textNode.nodeValue = original;
          }
        }
        setIsTranslating(false);
        return;
      }

      const dict = getLangDict(lang);
      const missingSet = new Set<string>();

      const applyCached = () => {
        for (const textNode of textNodes) {
          const original = origMap.get(textNode);
          if (original === undefined) continue;
          const trimmed = original.trim();
          if (shouldSkipText(trimmed)) continue;

          const translated = dict[trimmed];
          if (translated && translated !== trimmed) {
            const lead = original.match(/^\s*/)?.[0] || '';
            const trail = original.match(/\s*$/)?.[0] || '';
            const nextVal = `${lead}${translated}${trail}`;
            if (textNode.nodeValue !== nextVal) {
              appliedMap.set(textNode, nextVal);
              textNode.nodeValue = nextVal;
            }
          } else if (!inFlightRef.current.has(`${lang}:${trimmed}`)) {
            missingSet.add(trimmed);
          }
        }

        for (const el of attrEls) {
          const saved = attrMap.get(el);
          if (!saved) continue;
          if (saved.placeholder && !shouldSkipText(saved.placeholder.trim())) {
            const k = saved.placeholder.trim();
            if (dict[k]) el.setAttribute('placeholder', dict[k]);
            else if (!inFlightRef.current.has(`${lang}:${k}`)) missingSet.add(k);
          }
          if (saved.title && !shouldSkipText(saved.title.trim())) {
            const k = saved.title.trim();
            if (dict[k]) el.setAttribute('title', dict[k]);
            else if (!inFlightRef.current.has(`${lang}:${k}`)) missingSet.add(k);
          }
        }
      };

      applyCached();

      const missing = Array.from(missingSet);
      if (missing.length === 0) {
        setIsTranslating(false);
        return;
      }

      setIsTranslating(true);
      try {
        for (let i = 0; i < missing.length; i += 45) {
          if (!active) break;
          const chunk = missing.slice(i, i + 45);
          chunk.forEach((txt) => inFlightRef.current.add(`${lang}:${txt}`));
          try {
            const res = await apiRequest<{ translations: string[] }>('/api/public/translate', {
              method: 'POST',
              body: { targetLang: lang, texts: chunk },
            });
            if (!active) break;
            chunk.forEach((src, idx) => {
              const out = res.translations?.[idx];
              if (out && typeof out === 'string') {
                dict[src] = out;
              }
            });
          } catch {
            // Keep source text silently if translation service temporarily unreachable
          } finally {
            chunk.forEach((txt) => inFlightRef.current.delete(`${lang}:${txt}`));
          }
        }
        if (active) {
          persistLangDict(lang);
          applyCached();
        }
      } finally {
        if (active) setIsTranslating(false);
      }
    };

    const scheduleRun = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void applyOrCollect();
      }, 90);
    };

    void applyOrCollect();

    const observer = new MutationObserver(() => {
      scheduleRun();
    });
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    return () => {
      active = false;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }, [lang, getLangDict, persistLangDict]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, isTranslating }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage doit être utilisé dans LanguageProvider');
  return ctx;
}
