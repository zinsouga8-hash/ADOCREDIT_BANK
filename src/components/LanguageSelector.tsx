import { Globe2 } from 'lucide-react';
import { EUROPEAN_LANGUAGES, useLanguage } from '../context/LanguageContext.tsx';

export function LanguageSelector({ compact = false }: { compact?: boolean }) {
  const { lang, setLang, isTranslating } = useLanguage();

  return (
    <div
      data-no-translate="true"
      className={`inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 sm:gap-1.5 sm:px-2.5 ${
        compact ? 'h-9' : 'h-9 sm:h-10'
      } text-xs font-medium text-[#0B1F3A] dark:border-slate-700 dark:bg-[#142D4E] dark:text-white`}
    >
      <Globe2 className={`h-3.5 w-3.5 shrink-0 ${isTranslating ? 'animate-pulse' : ''}`} />
      <select
        data-no-translate="true"
        aria-label="Langue de l'interface"
        value={lang}
        onChange={(e) => setLang(e.target.value)}
        className="max-w-[82px] cursor-pointer bg-transparent pr-0.5 text-xs font-semibold text-[#0B1F3A] focus:outline-none sm:max-w-[132px] sm:pr-1 dark:text-white"
      >
        {EUROPEAN_LANGUAGES.map((l) => (
          <option
            key={l.code}
            value={l.code}
            className="bg-white text-[#0B1F3A] dark:bg-[#0B1F3A] dark:text-white"
          >
            {l.label}
          </option>
        ))}
      </select>
    </div>
  );
}
