import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { CARD_TYPE_LABELS, formatMoney } from '../shared/banking.ts';
import type { BankCard } from '../types/api.ts';

interface BankCardVisualProps {
  card: BankCard;
  compact?: boolean;
  currency?: string;
}

export function BankCardVisual({ card, compact = false, currency }: BankCardVisualProps) {
  const [imgError, setImgError] = useState(false);
  const [showCvv, setShowCvv] = useState(false);

  const isPremium = card.cardType === 'premium';
  const isBlocked = card.status === 'blocked';
  const isInactive = card.status === 'deactivated' || card.status === 'replaced' || card.status === 'rejected';
  const displayCurrency = currency || card.accountCurrency || 'EUR';

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-[#142D4E] bg-[#0B1F3A] text-white shadow-sm select-none ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      } ${isInactive ? 'opacity-65' : ''}`}
      style={{ aspectRatio: '1.586 / 1' }}
    >
      {!imgError && (
        <img
          src="/src/assets/images/adocredit_card_guilloche_1795875847052.jpg"
          alt="Texture de sécurité ADOCREDIT BANK"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35 mix-blend-luminosity"
        />
      )}

      <div
        className={`pointer-events-none absolute inset-0 ${
          isPremium
            ? 'bg-gradient-to-br from-[#0B1F3A]/90 via-[#142D4E]/75 to-[#060F1D]/95'
            : 'bg-gradient-to-br from-[#0B1F3A]/85 via-[#142D4E]/80 to-[#0B1F3A]/95'
        }`}
      />

      <div className="relative z-10 flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-display text-sm font-bold tracking-wider text-white">
              ADOCREDIT BANK
            </div>
            <div className="mt-0.5 text-[11px] text-slate-300">
              {CARD_TYPE_LABELS[card.cardType]}
            </div>
          </div>
          <div className="text-right">
            <div className="border border-white/40 px-2 py-0.5 text-[10px] font-semibold tracking-widest text-white">
              CARTE DÉMO
            </div>
            <div className="mt-1 font-mono-tabular text-xs font-bold text-emerald-300">
              {formatMoney(card.balanceCents ?? 0, displayCurrency)}
            </div>
          </div>
        </div>

        <div className="my-auto flex items-center gap-3 pt-2">
          <svg
            width="36"
            height="26"
            viewBox="0 0 36 26"
            fill="none"
            className="shrink-0 opacity-90"
            aria-hidden="true"
          >
            <rect x="0.75" y="0.75" width="34.5" height="24.5" rx="4" stroke="#E2E8F0" strokeWidth="1.2" fill="#142D4E" />
            <path d="M12 1V25M24 1V25M1 9H12M24 9H35M1 17H12M24 17H35" stroke="#CBD5E1" strokeWidth="1" />
          </svg>
          <span className="text-[10px] tracking-widest text-slate-300 uppercase">
            Réseau international
          </span>
        </div>

        <div>
          <div className="font-mono-tabular text-base font-semibold tracking-[0.14em] text-white sm:text-lg">
            {card.maskedPanSim}
          </div>
          <div className="mt-3 flex items-end justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] tracking-wider text-slate-300 uppercase">Titulaire</div>
              <div className="truncate text-xs font-medium tracking-wide text-white">
                {card.holderName}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-[10px] tracking-wider text-slate-300 uppercase">Expire</div>
              <div className="font-mono-tabular text-xs font-medium text-white">
                {card.expirySim}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-[10px] tracking-wider text-slate-300 uppercase">CVV</div>
              <button
                type="button"
                onClick={() => setShowCvv((v) => !v)}
                className="inline-flex items-center gap-1 font-mono-tabular text-xs font-medium text-white hover:text-slate-200"
                title={showCvv ? 'Masquer le CVV' : 'Afficher le CVV'}
              >
                <span>{showCvv && card.cvvSim ? card.cvvSim : '•••'}</span>
                {showCvv ? <EyeOff className="h-3 w-3 opacity-80" /> : <Eye className="h-3 w-3 opacity-80" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {(isBlocked || card.status === 'pending') && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#060F1D]/70 backdrop-blur-[1px]">
          <div className="border border-white/50 bg-[#0B1F3A] px-4 py-1.5 text-xs font-semibold tracking-widest text-white uppercase">
            {card.status === 'pending' ? 'En attente de validation' : 'Carte bloquée'}
          </div>
        </div>
      )}
    </div>
  );
}

