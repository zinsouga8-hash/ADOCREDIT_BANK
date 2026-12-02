import { CheckCircle2, Clock, Lock, MinusCircle, XCircle } from 'lucide-react';

const STATUS_CONFIG: Record<string, { label: string; colorClass: string; icon: 'ok' | 'wait' | 'lock' | 'bad' | 'muted' }> = {
  active: { label: 'Actif', colorClass: 'text-emerald-700 dark:text-emerald-400', icon: 'ok' },
  completed: { label: 'Terminé', colorClass: 'text-emerald-700 dark:text-emerald-400', icon: 'ok' },
  approved: { label: 'Validé', colorClass: 'text-emerald-700 dark:text-emerald-400', icon: 'ok' },
  pending: { label: 'En attente', colorClass: 'text-amber-700 dark:text-amber-400', icon: 'wait' },
  pending_validation: { label: 'En attente de validation', colorClass: 'text-amber-700 dark:text-amber-400', icon: 'wait' },
  pending_approval: { label: 'En attente d’approbation', colorClass: 'text-amber-700 dark:text-amber-400', icon: 'wait' },
  pending_verification: { label: 'Vérification requise', colorClass: 'text-amber-700 dark:text-amber-400', icon: 'wait' },
  info_requested: { label: 'Informations demandées', colorClass: 'text-blue-700 dark:text-blue-400', icon: 'wait' },
  processing: { label: 'En cours', colorClass: 'text-blue-700 dark:text-blue-400', icon: 'wait' },
  in_progress: { label: 'En cours', colorClass: 'text-blue-700 dark:text-blue-400', icon: 'wait' },
  shipped: { label: 'Expédiée', colorClass: 'text-blue-700 dark:text-blue-400', icon: 'wait' },
  delivered: { label: 'Livrée', colorClass: 'text-emerald-700 dark:text-emerald-400', icon: 'ok' },
  submitted: { label: 'Soumise', colorClass: 'text-blue-700 dark:text-blue-400', icon: 'wait' },
  under_review: { label: 'En cours d’examen', colorClass: 'text-blue-700 dark:text-blue-400', icon: 'wait' },
  inactive: { label: 'Compte inactif', colorClass: 'text-red-700 dark:text-red-400', icon: 'lock' },
  blocked: { label: 'Bloqué', colorClass: 'text-red-700 dark:text-red-400', icon: 'lock' },
  suspended: { label: 'Suspendu', colorClass: 'text-red-700 dark:text-red-400', icon: 'lock' },
  rejected: { label: 'Rejeté', colorClass: 'text-red-700 dark:text-red-400', icon: 'bad' },
  cancelled: { label: 'Annulé', colorClass: 'text-slate-500 dark:text-slate-400', icon: 'muted' },
  closed: { label: 'Clôturé', colorClass: 'text-slate-500 dark:text-slate-400', icon: 'muted' },
  disabled: { label: 'Désactivé', colorClass: 'text-slate-500 dark:text-slate-400', icon: 'muted' },
  deactivated: { label: 'Désactivée', colorClass: 'text-slate-500 dark:text-slate-400', icon: 'muted' },
  replaced: { label: 'Remplacée', colorClass: 'text-slate-500 dark:text-slate-400', icon: 'muted' },
  draft: { label: 'Brouillon', colorClass: 'text-slate-500 dark:text-slate-400', icon: 'muted' },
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
