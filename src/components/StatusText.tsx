import { AlertCircle, CheckCircle2, Clock, Lock, MinusCircle, XCircle } from 'lucide-react';

const STATUS_CONFIG: Record<string, { label: string; colorClass: string; icon: 'ok' | 'wait' | 'lock' | 'bad' | 'muted' }> = {
  active: { label: 'Actif', colorClass: 'text-[#0B1F3A] dark:text-slate-100', icon: 'ok' },
  completed: { label: 'Terminé', colorClass: 'text-[#0B1F3A] dark:text-slate-100', icon: 'ok' },
  approved: { label: 'Approuvée', colorClass: 'text-[#0B1F3A] dark:text-slate-100', icon: 'ok' },
  pending: { label: 'En attente', colorClass: 'text-[#142D4E] dark:text-slate-300', icon: 'wait' },
  processing: { label: 'En cours', colorClass: 'text-[#142D4E] dark:text-slate-300', icon: 'wait' },
  submitted: { label: 'Soumise', colorClass: 'text-[#142D4E] dark:text-slate-300', icon: 'wait' },
  under_review: { label: 'En cours d’examen', colorClass: 'text-[#142D4E] dark:text-slate-300', icon: 'wait' },
  pending_verification: { label: 'Vérification requise', colorClass: 'text-[#64748B]', icon: 'wait' },
  draft: { label: 'Brouillon', colorClass: 'text-[#64748B]', icon: 'muted' },
  blocked: { label: 'Bloqué', colorClass: 'text-slate-700 dark:text-slate-300', icon: 'lock' },
  suspended: { label: 'Suspendu', colorClass: 'text-slate-700 dark:text-slate-300', icon: 'lock' },
  deactivated: { label: 'Désactivée', colorClass: 'text-[#64748B]', icon: 'muted' },
  replaced: { label: 'Remplacée', colorClass: 'text-[#64748B]', icon: 'muted' },
  closed: { label: 'Clôturé', colorClass: 'text-[#64748B]', icon: 'muted' },
  disabled: { label: 'Désactivé', colorClass: 'text-[#64748B]', icon: 'muted' },
  rejected: { label: 'Refusé', colorClass: 'text-slate-700 dark:text-slate-300', icon: 'bad' },
  cancelled: { label: 'Annulé', colorClass: 'text-[#64748B]', icon: 'bad' },
};

export function StatusText({ status, customLabel }: { status: string; customLabel?: string }) {
  const cfg = STATUS_CONFIG[status] || {
    label: status,
    colorClass: 'text-[#64748B]',
    icon: 'muted' as const,
  };
  const label = customLabel || cfg.label;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.colorClass}`}>
      {cfg.icon === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
      {cfg.icon === 'wait' && <Clock className="h-3.5 w-3.5 shrink-0" />}
      {cfg.icon === 'lock' && <Lock className="h-3.5 w-3.5 shrink-0" />}
      {cfg.icon === 'bad' && <XCircle className="h-3.5 w-3.5 shrink-0" />}
      {cfg.icon === 'muted' && <MinusCircle className="h-3.5 w-3.5 shrink-0" />}
      <span>{label}</span>
    </span>
  );
}

export function SimulationNoticeBar() {
  return (
    <div className="flex items-center gap-2 border-b border-slate-200 bg-[#F4F6F9] px-4 py-2 text-xs text-[#142D4E] dark:border-slate-800 dark:bg-[#0B1F3A]/60 dark:text-slate-200">
      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#0B1F3A] dark:text-slate-300" />
      <span>
        ADOCREDIT BANK — Plateforme de simulation bancaire (Siège fictif en France). Les soldes, cartes et opérations affichés n’ont aucune valeur financière réelle.
      </span>
    </div>
  );
}
