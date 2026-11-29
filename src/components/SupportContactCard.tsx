import { Mail, MessageCircle } from 'lucide-react';
import {
  SUPPORT_EMAIL,
  SUPPORT_MAILTO_URL,
  SUPPORT_WHATSAPP_DISPLAY,
  SUPPORT_WHATSAPP_URL,
} from '../shared/banking.ts';

export function SupportContactCard({
  compact = false,
  title = 'Service client ADOCREDIT BANK',
}: {
  compact?: boolean;
  title?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-slate-200 bg-white ${
        compact ? 'p-3' : 'p-4'
      } text-xs text-[#0B1F3A] dark:border-slate-700 dark:bg-[#0B1F3A] dark:text-slate-100`}
    >
      <div className="font-display font-bold text-[#0B1F3A] dark:text-white">{title}</div>
      <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-300">
        Contactez directement un conseiller par e-mail ou via WhatsApp :
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <a
          href={SUPPORT_MAILTO_URL}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1F3A] bg-white px-3 py-1.5 font-semibold text-[#0B1F3A] transition-colors hover:bg-[#F4F6F9] dark:border-slate-400 dark:bg-[#142D4E] dark:text-white"
        >
          <Mail className="h-3.5 w-3.5 shrink-0" />
          <span data-no-translate="true" className="font-mono-tabular">
            {SUPPORT_EMAIL}
          </span>
        </a>
        <a
          href={SUPPORT_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-1.5 font-semibold text-white transition-colors hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
        >
          <MessageCircle className="h-3.5 w-3.5 shrink-0" />
          <span>WhatsApp</span>
          <span data-no-translate="true" className="font-mono-tabular">
            {SUPPORT_WHATSAPP_DISPLAY}
          </span>
        </a>
      </div>
    </div>
  );
}
