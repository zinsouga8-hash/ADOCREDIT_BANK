import { AlertTriangle, Coins } from 'lucide-react';
import type { DepositMethod } from '../types/api.ts';

export function UsdtDemoBanner({ method }: { method: DepositMethod }) {
  return (
    <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-xs dark:border-blue-800/70 dark:bg-blue-950/30">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Coins className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
          <div>
            <div className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
              {method.name}
            </div>
            <div className="text-[11px] font-medium text-blue-800 dark:text-blue-300">
              Présentation visuelle fictive — Aucun transfert réel
            </div>
          </div>
        </div>
        <span className="border border-blue-300 bg-white px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-blue-800 dark:border-blue-700 dark:bg-[#0B1F3A] dark:text-blue-300">
          DÉMO FICTIVE
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 rounded border border-blue-200/80 bg-white p-3 sm:grid-cols-2 dark:border-blue-900 dark:bg-[#0B1F3A]/60">
        <div>
          <div className="text-[11px] text-[#64748B]">Réseau affiché (simulé)</div>
          <div className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
            USDT — TRC20 (Environnement de test)
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#64748B]">Référence de démonstration</div>
          <div className="font-mono-tabular font-semibold text-[#0B1F3A] dark:text-white">
            DEMO-USDT-NO-REAL-WALLET
          </div>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded border border-amber-300 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          Aucune adresse de portefeuille crypto réelle n’est générée. N’envoyez jamais de fonds réels ni de cryptomonnaies : cette section simule uniquement l’interface de demande de dépôt avant validation administrative.
        </span>
      </div>
    </div>
  );
}
