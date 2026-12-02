import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  Bell,
  Check,
  Copy,
  CreditCard,
  FileText,
  HelpCircle,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Shield,
  Sun,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  CURRENCIES,
  CurrencyCode,
  TX_TYPE_LABELS,
  convertCents,
  formatCustomAccountIdentifier,
  formatMoney,
} from '../shared/banking.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest, resolveApiUrl } from '../services/apiClient.ts';
import type {
  BankAccount,
  BankCard,
  BankNotification,
  BankTransaction,
  Beneficiary,
  CardTransaction,
  DepositMethod,
  DepositRequest,
  FinancingRequest,
} from '../types/api.ts';
import { BalanceChart, ChartPoint } from '../components/BalanceChart.tsx';
import { LanguageSelector } from '../components/LanguageSelector.tsx';
import { StatusText } from '../components/StatusText.tsx';
import { SupportContactCard } from '../components/SupportContactCard.tsx';
import { AccountsView, DepositView, TransfersView } from '../components/client/ClientAccountsAndOps.tsx';
import { BeneficiariesView, CardsView } from '../components/client/ClientCardsAndBeneficiaries.tsx';
import {
  DocumentsView,
  FinancingView,
  NotificationsView,
  ProfileSettingsView,
  SupportZohoView,
  TransactionsHistoryView,
} from '../components/client/ClientServicesViews.tsx';

export type ClientTab =
  | 'dashboard'
  | 'accounts'
  | 'transfers'
  | 'deposits'
  | 'cards'
  | 'beneficiaries'
  | 'history'
  | 'financing'
  | 'documents'
  | 'notifications'
  | 'profile'
  | 'support';

const NAV_ITEMS: Array<{ id: ClientTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'accounts', label: 'Mes comptes', icon: Wallet },
  { id: 'transfers', label: 'Virements', icon: ArrowLeftRight },
  { id: 'deposits', label: 'Dépôts', icon: ArrowDownLeft },
  { id: 'cards', label: 'Cartes bancaires', icon: CreditCard },
  { id: 'beneficiaries', label: 'Bénéficiaires', icon: Users },
  { id: 'history', label: 'Historique', icon: History },
  { id: 'financing', label: 'Financements', icon: Landmark },
  { id: 'documents', label: 'Documents & relevés', icon: FileText },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'profile', label: 'Profil & paramètres', icon: UserCheck },
  { id: 'support', label: 'Assistance', icon: HelpCircle },
];

const VALID_CLIENT_TABS = new Set<ClientTab>(NAV_ITEMS.map((item) => item.id));

function readInitialClientTab(): ClientTab {
  try {
    const saved = sessionStorage.getItem('adocredit_client_tab') as ClientTab | null;
    if (saved && VALID_CLIENT_TABS.has(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'dashboard';
}

export function ClientPortal({ onSwitchToAdmin }: { onSwitchToAdmin: () => void }) {
  const { user, logout, darkMode, toggleDarkMode } = useAuth();
  const [tab, setTab] = useState<ClientTab>(readInitialClientTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [cards, setCards] = useState<BankCard[]>([]);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [notifications, setNotifications] = useState<BankNotification[]>([]);
  const [financing, setFinancing] = useState<FinancingRequest[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [cardTransactions, setCardTransactions] = useState<CardTransaction[]>([]);
  const [depositMethods, setDepositMethods] = useState<DepositMethod[]>([]);
  const [depositRequests, setDepositRequests] = useState<DepositRequest[]>([]);
  const [preselectedBeneficiary, setPreselectedBeneficiary] = useState<string | undefined>();
  const [preselectedDepositMethodId, setPreselectedDepositMethodId] = useState<string | undefined>();
  const [resumeTransferTx, setResumeTransferTx] = useState<BankTransaction | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [overview, bens] = await Promise.all([
        apiRequest<{
          accounts: BankAccount[];
          cards: BankCard[];
          transactions: BankTransaction[];
          notifications: BankNotification[];
          financing: FinancingRequest[];
          cardTransactions?: CardTransaction[];
          depositMethods?: DepositMethod[];
          depositRequests?: DepositRequest[];
        }>('/api/client/overview'),
        apiRequest<{ beneficiaries: Beneficiary[] }>('/api/client/beneficiaries'),
      ]);
      setAccounts(overview.accounts);
      setCards(overview.cards);
      setTransactions(overview.transactions);
      setNotifications(overview.notifications);
      setFinancing(overview.financing);
      setCardTransactions(overview.cardTransactions || []);
      setDepositMethods(overview.depositMethods || []);
      setDepositRequests(overview.depositRequests || []);
      setBeneficiaries(bens.beneficiaries);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const onFocus = () => {
      void loadData();
    };
    window.addEventListener('focus', onFocus);

    let es: EventSource | null = null;
    try {
      es = new EventSource(resolveApiUrl('/api/client/events'), { withCredentials: true });
      es.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.type && parsed.type !== 'connected') {
            void loadData();
          }
        } catch {
          // ignore ping or malformed event
        }
      };
    } catch {
      // ignore SSE setup errors on unsupported browsers
    }

    return () => {
      window.removeEventListener('focus', onFocus);
      if (es) es.close();
    };
  }, [loadData]);

  const primaryCurrency: CurrencyCode = user?.preferredCurrency || accounts[0]?.currency || 'EUR';

  const { totalAvailableCents, totalLedgerCents } = useMemo(() => {
    let avail = 0;
    let ledger = 0;
    for (const acc of accounts) {
      avail += convertCents(acc.availableBalanceCents, acc.currency, primaryCurrency).convertedCents;
      ledger += convertCents(acc.ledgerBalanceCents, acc.currency, primaryCurrency).convertedCents;
    }
    return { totalAvailableCents: avail, totalLedgerCents: ledger };
  }, [accounts, primaryCurrency]);

  const balanceChartPoints: ChartPoint[] = useMemo(() => {
    const accountIds = new Set(accounts.map((a) => a.id));
    if (transactions.length === 0) {
      return [{ label: 'Actuel', valueCents: totalAvailableCents }];
    }
    const sorted = [...transactions].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-10);
    let running = Math.max(0, totalAvailableCents - sorted.reduce((acc, t) => {
      const c = convertCents(t.amountCents, t.currency, primaryCurrency).convertedCents;
      const isIn = Boolean(t.toAccountId && accountIds.has(t.toAccountId) && !t.fromAccountId);
      const isOut = Boolean(t.fromAccountId && accountIds.has(t.fromAccountId) && !t.toAccountId);
      return acc + (isIn ? c : isOut ? -c : 0);
    }, 0));

    const pts: ChartPoint[] = [];
    for (const t of sorted) {
      const c = convertCents(t.amountCents, t.currency, primaryCurrency).convertedCents;
      const isIn = Boolean(t.toAccountId && accountIds.has(t.toAccountId) && !t.fromAccountId);
      const isOut = Boolean(t.fromAccountId && accountIds.has(t.fromAccountId) && !t.toAccountId);
      if (isIn) running += c;
      if (isOut) running = Math.max(0, running - c);
      pts.push({
        label: new Date(t.createdAt).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }),
        valueCents: running,
      });
    }
    return pts;
  }, [accounts, transactions, totalAvailableCents, primaryCurrency]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeTabTitle = NAV_ITEMS.find((n) => n.id === tab)?.label || 'Tableau de bord';
  const isClientInactive =
    user?.status === 'pending_approval' ||
    user?.status === 'inactive' ||
    (accounts.length > 0 && accounts.every((a) => a.status !== 'active'));

  const handleTabChange = (next: ClientTab) => {
    setTab(next);
    setMobileMenuOpen(false);
    try {
      sessionStorage.setItem('adocredit_client_tab', next);
    } catch {
      // ignore
    }
  };

  const primaryAccount = accounts[0] || null;
  const handleCopyIdentifier = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-hidden bg-white text-[#0B1F3A] dark:bg-[#060F1D] dark:text-slate-100">
      {/* Desktop Navy Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-[#0B1F3A] text-white lg:flex">
        <div className="border-b border-white/10 px-6 py-5">
          <div className="font-display text-lg font-bold tracking-tight text-white">
            ADOCREDIT BANK
          </div>
          <div className="mt-1 text-[11px] text-slate-300">
            Banque numérique
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabChange(item.id)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#0B1F3A] font-semibold'
                    : 'text-slate-200 hover:bg-[#142D4E] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="font-mono-tabular text-[11px] font-bold">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 text-xs">
          {user?.isAdminStaff && (
            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="mb-2 flex w-full items-center gap-2 rounded-lg border border-white/25 px-3 py-2 font-semibold text-white hover:bg-[#142D4E]"
            >
              <Shield className="h-4 w-4" />
              <span>Panneau Administration</span>
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-slate-300 hover:bg-[#142D4E] hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[#0B1F3A] text-white">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <span className="font-display text-base font-bold">ADOCREDIT BANK</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Fermer le menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTabChange(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm ${
                      tab === item.id ? 'bg-white font-semibold text-[#0B1F3A]' : 'text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="space-y-2 border-t border-white/10 p-3 text-xs">
              {user?.isAdminStaff && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSwitchToAdmin();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg border border-white/25 px-3 py-2 font-semibold text-white hover:bg-[#142D4E]"
                >
                  <Shield className="h-4 w-4" />
                  <span>Panneau Administration</span>
                </button>
              )}
              <button
                type="button"
                onClick={logout}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-200"
              >
                <LogOut className="h-4 w-4" />
                <span>Déconnexion</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract (3 zones) */}
        <header className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 sm:gap-6 sm:px-6 sm:py-3.5 dark:border-slate-800 dark:bg-[#0B1F3A]">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu"
              className="rounded-lg border border-slate-200 p-2 lg:hidden dark:border-slate-700"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="truncate text-xs font-semibold text-[#0B1F3A] sm:text-sm dark:text-white">
              <span className="hidden sm:inline">ADOCREDIT BANK / </span>
              {activeTabTitle}
            </div>
          </div>

          <div className="hidden items-center gap-4 text-xs text-[#64748B] sm:flex dark:text-slate-300">
            <span>
              {user?.firstName} {user?.lastName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{user?.clientCode}</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <LanguageSelector compact />
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Basculer le thème"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 hover:bg-[#F4F6F9] dark:border-slate-700 dark:hover:bg-[#142D4E]"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('transfers')}
              className="rounded-lg bg-emerald-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 sm:px-3.5 whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Virement</span>
              <span className="hidden sm:inline">Nouveau virement</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 p-3 sm:p-8">
          {loading ? (
            <div className="space-y-4">
              <div className="h-28 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
              <div className="h-64 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
            </div>
          ) : (
            <>
              {tab === 'dashboard' && (
                <div className="space-y-8">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <h1 className="font-display text-2xl font-bold text-[#0B1F3A] sm:text-3xl dark:text-white">
                        Bonjour, {user?.firstName}
                      </h1>
                      <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">
                        Synthèse consolidée de vos comptes et opérations ({CURRENCIES[primaryCurrency].name}).
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleTabChange('deposits')}
                        className="rounded-lg border border-[#0B1F3A] bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:bg-transparent dark:text-white"
                      >
                        + Effectuer un dépôt
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTabChange('cards')}
                        className="rounded-lg bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] dark:bg-white dark:text-[#0B1F3A]"
                      >
                        Gérer mes cartes
                      </button>
                    </div>
                  </div>

                  {/* 4-column KPI strip */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                      <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                        Solde disponible
                      </div>
                      <div className="mt-2 font-mono-tabular text-2xl font-bold text-[#0B1F3A] dark:text-white">
                        {formatMoney(totalAvailableCents, primaryCurrency)}
                      </div>
                      <div className="mt-1 text-xs text-[#64748B]">Consolidé en {primaryCurrency}</div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                      <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                        Solde comptable
                      </div>
                      <div className="mt-2 font-mono-tabular text-2xl font-bold text-[#0B1F3A] dark:text-white">
                        {formatMoney(totalLedgerCents, primaryCurrency)}
                      </div>
                      <div className="mt-1 text-xs text-[#64748B]">Opérations en cours incluses</div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                      <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                        Comptes bancaires
                      </div>
                      <div className="mt-2 font-mono-tabular text-2xl font-bold text-[#0B1F3A] dark:text-white">
                        {accounts.length}
                      </div>
                      <div className="mt-1 text-xs text-[#64748B]">
                        {accounts.filter((a) => a.status === 'active').length} actif(s)
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                      <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                        Cartes bancaires
                      </div>
                      <div className="mt-2 font-mono-tabular text-2xl font-bold text-[#0B1F3A] dark:text-white">
                        {cards.length}
                      </div>
                      <div className="mt-1 text-xs text-[#64748B]">
                        {cards.filter((c) => c.status === 'active').length} active(s)
                      </div>
                    </div>
                  </div>

                  {/* Chart + Recent Notifications */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <div className="lg:col-span-8">
                      <BalanceChart
                        points={balanceChartPoints}
                        currency={primaryCurrency}
                        title="Évolution du solde consolidé"
                      />
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-[#F4F6F9]/60 p-5 lg:col-span-4 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                          Notifications récentes
                        </h3>
                        <button
                          type="button"
                          onClick={() => handleTabChange('notifications')}
                          className="text-xs font-medium text-[#142D4E] hover:underline dark:text-slate-300"
                        >
                          Tout voir
                        </button>
                      </div>
                      <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                        {notifications.slice(0, 4).map((n) => (
                          <div key={n.id} className="py-2.5">
                            <div className="text-xs font-semibold text-[#0B1F3A] dark:text-white">
                              {n.title}
                            </div>
                            <p className="mt-0.5 text-xs text-[#64748B] line-clamp-2">{n.message}</p>
                          </div>
                        ))}
                        {notifications.length === 0 && (
                          <p className="py-4 text-xs text-[#64748B]">Aucune notification récente.</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Identifiant de compte personnalisé */}
                  {primaryAccount && (
                    <div className="rounded-xl border border-slate-200 bg-[#F4F6F9]/70 p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/50">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs font-semibold tracking-wide text-[#64748B] uppercase dark:text-slate-300">
                            Identifiant de compte ({primaryAccount.label})
                          </div>
                          <div
                            data-no-translate="true"
                            className="break-all font-mono-tabular text-sm font-bold text-[#0B1F3A] sm:text-base dark:text-white"
                          >
                            {formatCustomAccountIdentifier(primaryAccount.ibanSim)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyIdentifier(primaryAccount.ibanSim)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B1F3A] bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-[#F4F6F9] dark:border-slate-500 dark:bg-[#060F1D] dark:text-white"
                        >
                          {copiedId ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedId ? 'Copié !' : 'Copier l’identifiant'}</span>
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-[#64748B] dark:text-slate-400">
                        Cet identifiant personnalisé propre à ADOCREDIT BANK est généré à titre technique et ne constitue pas un IBAN français officiel utilisable pour recevoir ou envoyer de véritables virements bancaires externes.
                      </p>
                    </div>
                  )}

                  {/* Latest Transactions */}
                  <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                    <div className="mb-4 flex items-center justify-between">
                      <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                        Dernières transactions
                      </h3>
                      <button
                        type="button"
                        onClick={() => handleTabChange('history')}
                        className="text-xs font-semibold text-[#0B1F3A] hover:underline dark:text-slate-200"
                      >
                        Historique complet →
                      </button>
                    </div>
                    {transactions.length === 0 ? (
                      <p className="py-6 text-center text-sm text-[#64748B]">
                        Aucune transaction enregistrée.
                      </p>
                    ) : (
                      <>
                        {/* Mobile cards */}
                        <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                          {transactions.slice(0, 6).map((tx) => (
                            <div key={tx.id} className="space-y-1.5 py-3 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono-tabular font-semibold text-[#64748B]">
                                  {tx.reference}
                                </span>
                                <span className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                                  {formatMoney(tx.amountCents, tx.currency)}
                                </span>
                              </div>
                              <div className="font-medium text-[#0B1F3A] dark:text-white">
                                {TX_TYPE_LABELS[tx.operationType]}
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-[#64748B]">{tx.description}</span>
                                <StatusText status={tx.status} />
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Desktop table */}
                        <div className="hidden overflow-x-auto md:block">
                          <table className="w-full text-left text-sm">
                            <thead className="border-b border-slate-200 text-xs text-[#64748B] dark:border-slate-800">
                              <tr>
                                <th className="py-2 pr-4 font-medium">Référence</th>
                                <th className="py-2 pr-4 font-medium">Opération</th>
                                <th className="py-2 pr-4 font-medium">Statut</th>
                                <th className="py-2 text-right font-medium">Montant</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {transactions.slice(0, 6).map((tx) => (
                                <tr key={tx.id}>
                                  <td className="py-3 pr-4 font-mono-tabular text-xs text-[#64748B]">
                                    {tx.reference}
                                  </td>
                                  <td className="py-3 pr-4">
                                    <div className="font-medium text-[#0B1F3A] dark:text-white">
                                      {TX_TYPE_LABELS[tx.operationType]}
                                    </div>
                                    <div className="text-xs text-[#64748B]">{tx.description}</div>
                                  </td>
                                  <td className="py-3 pr-4">
                                    <StatusText status={tx.status} />
                                  </td>
                                  <td className="py-3 text-right font-mono-tabular font-semibold">
                                    {formatMoney(tx.amountCents, tx.currency)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Message sur le statut du compte déplacé en BAS du tableau de bord */}
                  {isClientInactive && (
                    <div className="space-y-3 rounded-xl border border-red-300 bg-red-50/70 px-4 py-4 sm:px-5 dark:border-red-800/60 dark:bg-red-950/30">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-400" />
                          <div className="space-y-1 text-sm">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="font-display font-bold text-[#0B1F3A] dark:text-white">
                                {user?.status === 'pending_approval'
                                  ? 'Dossier en attente d’approbation administrative'
                                  : "Votre demande d'ouverture de compte a bien été approuvée par ADOCREDIT BANK."}
                              </span>
                              <StatusText status={user?.status === 'pending_approval' ? 'pending_approval' : 'inactive'} />
                            </div>
                            <p className="text-xs leading-relaxed text-[#334155] dark:text-slate-300">
                              {user?.status === 'pending_approval'
                                ? 'Votre demande d’ouverture de compte est en cours d’examen par notre administration. Vos opérations financières seront disponibles après approbation puis activation.'
                                : "Votre compte demeure actuellement inactif jusqu'à son activation finale par notre administration. Les virements et dépôts seront disponibles dès activation."}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleTabChange('support')}
                          className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                        >
                          Ouvrir un ticket support
                        </button>
                      </div>
                      <SupportContactCard compact title="Service clientèle ADOCREDIT BANK" />
                    </div>
                  )}
                </div>
              )}

              {tab === 'accounts' && (
                <AccountsView
                  accounts={accounts}
                  transactions={transactions}
                  defaultCurrency={primaryCurrency}
                  onRefresh={loadData}
                  onSelectOperation={(op) => handleTabChange(op)}
                />
              )}
              {tab === 'transfers' && (
                <TransfersView
                  accounts={accounts}
                  transactions={transactions}
                  beneficiaries={beneficiaries}
                  initialBeneficiaryId={preselectedBeneficiary}
                  initialResumeTx={resumeTransferTx}
                  onClearResumeTx={() => setResumeTransferTx(null)}
                  isClientInactive={isClientInactive}
                  clientStatus={user?.status}
                  onRefresh={loadData}
                  onNavigateSupport={() => handleTabChange('support')}
                />
              )}
              {tab === 'deposits' && (
                <DepositView
                  accounts={accounts}
                  depositMethods={depositMethods}
                  depositRequests={depositRequests}
                  preselectedMethodId={preselectedDepositMethodId}
                  onClearPreselectedMethod={() => setPreselectedDepositMethodId(undefined)}
                  onRefresh={loadData}
                  onNavigateSupport={() => handleTabChange('support')}
                />
              )}
              {tab === 'cards' && (
                <CardsView
                  cards={cards}
                  accounts={accounts}
                  transactions={transactions}
                  cardTransactions={cardTransactions}
                  depositMethods={depositMethods}
                  onRefresh={loadData}
                  onOpenDepositsWithMethod={(methodId) => {
                    setPreselectedDepositMethodId(methodId);
                    handleTabChange('deposits');
                  }}
                />
              )}
              {tab === 'beneficiaries' && (
                <BeneficiariesView
                  beneficiaries={beneficiaries}
                  onRefresh={loadData}
                  onStartTransfer={(benId) => {
                    setPreselectedBeneficiary(benId);
                    handleTabChange('transfers');
                  }}
                />
              )}
              {tab === 'history' && (
                <TransactionsHistoryView
                  transactions={transactions}
                  accounts={accounts}
                  depositRequests={depositRequests}
                  cardTransactions={cardTransactions}
                  onResumeTransfer={(tx) => {
                    setResumeTransferTx(tx);
                    handleTabChange('transfers');
                  }}
                />
              )}
              {tab === 'financing' && (
                <FinancingView
                  financing={financing}
                  accounts={accounts}
                  defaultCurrency={primaryCurrency}
                  onRefresh={loadData}
                />
              )}
              {tab === 'documents' && (
                <DocumentsView accounts={accounts} transactions={transactions} financing={financing} />
              )}
              {tab === 'notifications' && (
                <NotificationsView notifications={notifications} onRefresh={loadData} />
              )}
              {tab === 'profile' && <ProfileSettingsView />}
              {tab === 'support' && <SupportZohoView />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
