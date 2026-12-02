import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  CreditCard,
  FileCheck2,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { PermissionCode, ROLE_LABELS, TX_TYPE_LABELS, formatMoney } from '../shared/banking.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest, resolveApiUrl } from '../services/apiClient.ts';
import type {
  AuditLogEntry,
  BankAccount,
  BankCard,
  BankTransaction,
  DepositMethod,
  DepositRequest,
  FinancingRequest,
  PublicLoanRequest,
  UserProfile,
} from '../types/api.ts';
import { BalanceChart } from '../components/BalanceChart.tsx';
import { LanguageSelector } from '../components/LanguageSelector.tsx';
import { StatusText } from '../components/StatusText.tsx';
import { AdminAccountsView, AdminClientsView } from '../components/admin/AdminClientsAndAccounts.tsx';
import {
  AdminCardsView,
  AdminFinancingView,
  AdminTransactionsView,
} from '../components/admin/AdminCardsTxFinancing.tsx';
import {
  AdminDepositMethodsView,
  AdminDepositRequestsView,
} from '../components/admin/AdminDepositsViews.tsx';
import { AdminAuditAndSystemView, AdminStaffView } from '../components/admin/AdminGovernanceViews.tsx';

type AdminTab =
  | 'dashboard'
  | 'clients'
  | 'accounts'
  | 'cards'
  | 'deposits'
  | 'deposit_methods'
  | 'transactions'
  | 'financing'
  | 'staff'
  | 'audit';

const VALID_ADMIN_TABS = new Set<AdminTab>([
  'dashboard',
  'clients',
  'accounts',
  'cards',
  'deposits',
  'deposit_methods',
  'transactions',
  'financing',
  'staff',
  'audit',
]);

function readInitialAdminTab(): AdminTab {
  try {
    const saved = sessionStorage.getItem('adocredit_admin_tab') as AdminTab | null;
    if (saved && VALID_ADMIN_TABS.has(saved)) return saved;
  } catch {
    // ignore
  }
  return 'dashboard';
}

interface AdminDashboardStats {
  totalClients: number;
  activeClients: number;
  inactiveClients?: number;
  pendingRegistrations: number;
  totalAccounts: number;
  activeAccounts: number;
  pendingApprovalAccounts: number;
  suspendedAccounts: number;
  totalCards: number;
  activeCards: number;
  blockedCards: number;
  pendingCards: number;
  totalTransactions: number;
  pendingTransactions: number;
  totalFinancing: number;
  pendingFinancing: number;
  totalPublicLoans?: number;
  pendingPublicLoans?: number;
  totalDepositRequests?: number;
  pendingDepositRequests?: number;
}

export function AdminPortal({ onSwitchToClient }: { onSwitchToClient: () => void }) {
  const { user, logout, darkMode, toggleDarkMode } = useAuth();
  const [tab, setTab] = useState<AdminTab>(readInitialAdminTab);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [adminError, setAdminError] = useState('');

  const selectTab = (next: AdminTab) => {
    setTab(next);
    setMobileOpen(false);
    try {
      sessionStorage.setItem('adocredit_admin_tab', next);
    } catch {
      // ignore
    }
  };

  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [clients, setClients] = useState<UserProfile[]>([]);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [cards, setCards] = useState<BankCard[]>([]);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [financing, setFinancing] = useState<FinancingRequest[]>([]);
  const [publicLoans, setPublicLoans] = useState<PublicLoanRequest[]>([]);
  const [depositMethods, setDepositMethods] = useState<DepositMethod[]>([]);
  const [depositRequests, setDepositRequests] = useState<DepositRequest[]>([]);
  const [recentAudit, setRecentAudit] = useState<AuditLogEntry[]>([]);

  const perms = new Set<PermissionCode>(user?.permissions || []);
  const permsKey = (user?.permissions || []).join(',');

  const loadAdminData = useCallback(async () => {
    setRefreshing(true);
    try {
      const activePerms = new Set<string>(permsKey ? permsKey.split(',') : []);
      const tasks: Promise<void>[] = [
        apiRequest<{ stats: AdminDashboardStats; recentAudit: AuditLogEntry[] }>('/api/admin/dashboard').then((r) => {
          setStats(r.stats);
          setRecentAudit(r.recentAudit);
        }),
      ];
      if (activePerms.has('clients:read')) {
        tasks.push(
          apiRequest<{ clients: UserProfile[] }>('/api/admin/clients').then((r) => setClients(r.clients))
        );
      }
      if (activePerms.has('accounts:read')) {
        tasks.push(
          apiRequest<{ accounts: BankAccount[] }>('/api/admin/accounts').then((r) => setAccounts(r.accounts)),
          apiRequest<{ methods: DepositMethod[] }>('/api/admin/deposit-methods').then((r) =>
            setDepositMethods(r.methods)
          )
        );
      }
      if (activePerms.has('cards:read')) {
        tasks.push(
          apiRequest<{ cards: BankCard[] }>('/api/admin/cards').then((r) => setCards(r.cards))
        );
      }
      if (activePerms.has('transactions:read')) {
        tasks.push(
          apiRequest<{ transactions: BankTransaction[] }>('/api/admin/transactions').then((r) =>
            setTransactions(r.transactions)
          ),
          apiRequest<{ depositRequests: DepositRequest[] }>('/api/admin/deposit-requests').then((r) =>
            setDepositRequests(r.depositRequests)
          )
        );
      }
      if (activePerms.has('financing:read')) {
        tasks.push(
          apiRequest<{ financing: FinancingRequest[] }>('/api/admin/financing').then((r) =>
            setFinancing(r.financing)
          ),
          apiRequest<{ publicLoans: PublicLoanRequest[] }>('/api/admin/public-loans').then((r) =>
            setPublicLoans(r.publicLoans)
          )
        );
      }
      const results = await Promise.allSettled(tasks);
      const firstRejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (firstRejected) {
        const msg =
          firstRejected.reason instanceof Error
            ? firstRejected.reason.message
            : 'Erreur lors de la synchronisation des données administratives.';
        setAdminError(msg);
      } else {
        setAdminError('');
      }
    } finally {
      setRefreshing(false);
    }
  }, [user?.id, permsKey]);

  useEffect(() => {
    void loadAdminData();
    const onFocus = () => {
      void loadAdminData();
    };
    window.addEventListener('focus', onFocus);

    let es: EventSource | null = null;
    try {
      es = new EventSource(resolveApiUrl('/api/admin/events'), { withCredentials: true });
      es.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.type && parsed.type !== 'connected') {
            void loadAdminData();
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // ignore SSE fallback errors
    }

    return () => {
      window.removeEventListener('focus', onFocus);
      if (es) es.close();
    };
  }, [loadAdminData]);

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, visible: true },
    { id: 'clients', label: 'Clients', icon: Users, visible: perms.has('clients:read') },
    { id: 'accounts', label: 'Comptes', icon: Wallet, visible: perms.has('accounts:read') },
    { id: 'cards', label: 'Cartes', icon: CreditCard, visible: perms.has('cards:read') },
    { id: 'deposits', label: 'Dépôts', icon: ArrowDownLeft, visible: perms.has('transactions:read') },
    {
      id: 'deposit_methods',
      label: 'Moyens de dépôt',
      icon: Settings2,
      visible: perms.has('accounts:read'),
    },
    { id: 'transactions', label: 'Transactions', icon: Activity, visible: perms.has('transactions:read') },
    { id: 'financing', label: 'Financements', icon: Landmark, visible: perms.has('financing:read') },
    { id: 'staff', label: 'Profil & Sécurité', icon: ShieldAlert, visible: perms.has('admins:manage') },
    { id: 'audit', label: 'Audit & Sauvegardes', icon: FileCheck2, visible: perms.has('audit:read') },
  ];

  const txChartPoints = transactions
    .slice(0, 10)
    .reverse()
    .map((t) => ({
      label: new Date(t.createdAt).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }),
      valueCents: t.amountCents,
    }));

  const primaryRoleLabel = user?.roles[0] ? ROLE_LABELS[user.roles[0]] : 'Administration';

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-hidden bg-white text-[#0B1F3A] dark:bg-[#060F1D] dark:text-slate-100">
      <aside className="hidden w-64 shrink-0 flex-col bg-[#0B1F3A] text-white lg:flex">
        <div className="border-b border-white/10 px-6 py-5">
          <div className="font-display text-lg font-bold tracking-tight">ADOCREDIT BANK</div>
          <div className="mt-1 text-[11px] text-slate-300">Banque numérique · Administration</div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3 py-4">
          {navItems
            .filter((i) => i.visible)
            .map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap ${
                    tab === item.id
                      ? 'bg-white font-semibold text-[#0B1F3A]'
                      : 'text-slate-200 hover:bg-[#142D4E]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'clients' && (stats?.pendingRegistrations ?? 0) > 0 && (
                    <span className="font-mono-tabular text-[11px] font-bold">
                      {stats?.pendingRegistrations}
                    </span>
                  )}
                  {item.id === 'cards' && (stats?.pendingCards ?? 0) > 0 && (
                    <span className="font-mono-tabular text-[11px] font-bold">
                      {stats?.pendingCards}
                    </span>
                  )}
                  {item.id === 'deposits' && (stats?.pendingDepositRequests ?? 0) > 0 && (
                    <span className="font-mono-tabular text-[11px] font-bold">
                      {stats?.pendingDepositRequests}
                    </span>
                  )}
                  {item.id === 'financing' && (stats?.pendingFinancing ?? 0) > 0 && (
                    <span className="font-mono-tabular text-[11px] font-bold">
                      {stats?.pendingFinancing}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>
        <div className="border-t border-white/10 p-4 text-xs">
          <button
            type="button"
            onClick={onSwitchToClient}
            className="mb-2 flex w-full items-center gap-2 rounded-lg border border-white/25 px-3 py-2 font-medium text-white hover:bg-[#142D4E]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Vue Espace Client</span>
          </button>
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

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[#0B1F3A] text-white">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <span className="font-display font-bold">ADOCREDIT BANK</span>
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Fermer le menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {navItems
                .filter((i) => i.visible)
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm ${
                        tab === item.id ? 'bg-white font-semibold text-[#0B1F3A]' : 'text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {item.id === 'clients' && (stats?.pendingRegistrations ?? 0) > 0 && (
                        <span className="font-mono-tabular text-xs font-bold">
                          {stats?.pendingRegistrations}
                        </span>
                      )}
                      {item.id === 'cards' && (stats?.pendingCards ?? 0) > 0 && (
                        <span className="font-mono-tabular text-xs font-bold">
                          {stats?.pendingCards}
                        </span>
                      )}
                      {item.id === 'deposits' && (stats?.pendingDepositRequests ?? 0) > 0 && (
                        <span className="font-mono-tabular text-xs font-bold">
                          {stats?.pendingDepositRequests}
                        </span>
                      )}
                      {item.id === 'financing' && (stats?.pendingFinancing ?? 0) > 0 && (
                        <span className="font-mono-tabular text-xs font-bold">
                          {stats?.pendingFinancing}
                        </span>
                      )}
                    </button>
                  );
                })}
            </nav>
            <div className="space-y-2 border-t border-white/10 p-3 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onSwitchToClient();
                }}
                className="flex w-full items-center gap-2 rounded-lg border border-white/25 px-3 py-2 font-medium text-white hover:bg-[#142D4E]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Vue Espace Client</span>
              </button>
              <button
                type="button"
                onClick={logout}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-slate-200 hover:bg-[#142D4E]"
              >
                <LogOut className="h-4 w-4" />
                <span>Déconnexion</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">

        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:flex-nowrap sm:gap-6 sm:px-6 sm:py-3.5 dark:border-slate-800 dark:bg-[#0B1F3A]">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Ouvrir le menu"
              className="shrink-0 rounded-lg border border-slate-200 p-2 lg:hidden dark:border-slate-700"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0 truncate text-xs font-semibold sm:text-sm">
              <span className="hidden sm:inline">Administration ADOCREDIT BANK / </span>
              {navItems.find((i) => i.id === tab)?.label}
            </div>
          </div>

          <div className="hidden items-center gap-3 text-xs text-[#64748B] sm:flex dark:text-slate-300">
            <span>
              {user?.firstName} {user?.lastName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#0B1F3A] dark:text-white">{primaryRoleLabel}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LanguageSelector compact />
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Basculer le thème"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadAdminData()}
              aria-label="Actualiser les données"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-2.5 text-xs font-semibold text-white hover:bg-[#142D4E] disabled:opacity-60 sm:px-3.5 dark:bg-white dark:text-[#0B1F3A]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 p-3 sm:p-8">
          {adminError && (
            <div className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100">
              <span>{adminError}</span>
              <button
                type="button"
                onClick={() => void loadAdminData()}
                className="shrink-0 rounded bg-red-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
              >
                Réessayer
              </button>
            </div>
          )}

          {tab === 'dashboard' && stats && (
            <div className="space-y-6 sm:space-y-8">
              <div>
                <h1 className="font-display text-xl font-bold sm:text-2xl">
                  Tableau de bord de gouvernance
                </h1>
                <p className="text-sm text-[#64748B]">
                  Indicateurs dynamiques et supervision de la plateforme ADOCREDIT BANK.
                </p>
              </div>

              {stats.pendingRegistrations > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#0B1F3A]/30 bg-[#F4F6F9] px-4 py-4 sm:px-5 dark:border-slate-700 dark:bg-[#0B1F3A]">
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
                      {stats.pendingRegistrations} demande(s) d’ouverture de compte en attente d’approbation
                    </div>
                    <p className="mt-0.5 text-xs text-[#64748B] dark:text-slate-300">
                      Examinez les informations saisies et les pièces justificatives avant d’approuver ou de refuser chaque dossier (l’activation s’effectue séparément).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectTab('clients')}
                    className="w-full rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142D4E] sm:w-auto dark:bg-white dark:text-[#0B1F3A]"
                  >
                    Examiner les demandes
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                  <div className="text-xs text-[#64748B]">Clients enregistrés</div>
                  <div className="mt-2 font-mono-tabular text-2xl font-bold">{stats.totalClients}</div>
                  <div className="mt-1 text-xs text-[#64748B]">
                    {stats.activeClients} actif(s) · {stats.inactiveClients ?? 0} inactif(s) · {stats.pendingRegistrations} en attente
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                  <div className="text-xs text-[#64748B]">Comptes bancaires</div>
                  <div className="mt-2 font-mono-tabular text-2xl font-bold">{stats.totalAccounts}</div>
                  <div className="mt-1 text-xs text-[#64748B]">
                    {stats.activeAccounts} actif(s) · {stats.pendingApprovalAccounts} en attente · {stats.suspendedAccounts} suspendu(s)
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                  <div className="text-xs text-[#64748B]">Cartes bancaires</div>
                  <div className="mt-2 font-mono-tabular text-2xl font-bold">{stats.totalCards}</div>
                  <div className="mt-1 text-xs text-[#64748B]">
                    {stats.activeCards} active(s) · {stats.blockedCards} bloquée(s) · {stats.pendingCards} en attente
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                  <div className="text-xs text-[#64748B]">Transactions & Financements</div>
                  <div className="mt-2 font-mono-tabular text-2xl font-bold">
                    {stats.totalTransactions} / {stats.totalFinancing}
                  </div>
                  <div className="mt-1 text-xs text-[#64748B]">
                    {stats.pendingTransactions} op. en attente · {stats.pendingFinancing} financement(s)
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="min-w-0 lg:col-span-7">
                  <BalanceChart
                    points={txChartPoints}
                    currency="EUR"
                    title="Activité récente des transactions (montants nominaux)"
                  />
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-5 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                  <h3 className="mb-3 font-display text-sm font-bold">Derniers événements d’audit</h3>
                  <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                    {recentAudit.slice(0, 7).map((l) => (
                      <div key={l.id} className="py-2">
                        <div className="flex flex-wrap justify-between gap-1 font-medium">
                          <span className="truncate font-mono-tabular">{l.action}</span>
                          <span className="shrink-0 text-[#64748B]">
                            {new Date(l.createdAt).toLocaleTimeString('fr-FR')}
                          </span>
                        </div>
                        <div className="truncate text-[#64748B]">{l.actorEmail || 'Système'}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {transactions.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-[#0B1F3A]/40">
                  <h3 className="mb-3 font-display text-base font-bold">Opérations récentes</h3>

                  {/* Mobile cards */}
                  <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                    {transactions.slice(0, 8).map((t) => (
                      <div key={t.id} className="space-y-1.5 py-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tabular font-semibold">{t.reference}</span>
                          <span className="font-mono-tabular font-bold">
                            {formatMoney(t.amountCents, t.currency)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[#64748B]">
                            {t.ownerLabel} · {TX_TYPE_LABELS[t.operationType]}
                          </span>
                          <StatusText status={t.status} />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-[#64748B] dark:border-slate-800">
                        <tr>
                          <th className="py-2 pr-4">Référence</th>
                          <th className="py-2 pr-4">Client</th>
                          <th className="py-2 pr-4">Type</th>
                          <th className="py-2 pr-4">Statut</th>
                          <th className="py-2 text-right">Montant</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {transactions.slice(0, 8).map((t) => (
                          <tr key={t.id}>
                            <td className="py-2.5 pr-4 font-mono-tabular font-semibold">{t.reference}</td>
                            <td className="py-2.5 pr-4">{t.ownerLabel}</td>
                            <td className="py-2.5 pr-4">{TX_TYPE_LABELS[t.operationType]}</td>
                            <td className="py-2.5 pr-4">
                              <StatusText status={t.status} />
                            </td>
                            <td className="py-2.5 text-right font-mono-tabular font-semibold">
                              {formatMoney(t.amountCents, t.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'clients' && (
            <AdminClientsView
              clients={clients}
              canWrite={perms.has('clients:write')}
              onRefresh={loadAdminData}
            />
          )}
          {tab === 'accounts' && (
            <AdminAccountsView
              accounts={accounts}
              clients={clients}
              canWrite={perms.has('accounts:write')}
              onRefresh={loadAdminData}
            />
          )}
          {tab === 'cards' && (
            <AdminCardsView
              cards={cards}
              canWrite={perms.has('cards:write')}
              onRefresh={loadAdminData}
            />
          )}
          {tab === 'deposits' && (
            <AdminDepositRequestsView
              depositRequests={depositRequests}
              canWrite={perms.has('transactions:write')}
              onRefresh={loadAdminData}
            />
          )}
          {tab === 'deposit_methods' && (
            <AdminDepositMethodsView
              methods={depositMethods}
              canWrite={perms.has('accounts:write')}
              onRefresh={loadAdminData}
            />
          )}
          {tab === 'transactions' && (
            <AdminTransactionsView
              transactions={transactions}
              canWrite={perms.has('transactions:write')}
              onRefresh={loadAdminData}
            />
          )}
          {tab === 'financing' && (
            <AdminFinancingView
              financing={financing}
              publicLoans={publicLoans}
              canWrite={perms.has('financing:write')}
              onRefresh={loadAdminData}
            />
          )}
          {tab === 'staff' && perms.has('admins:manage') && <AdminStaffView />}
          {tab === 'audit' && perms.has('audit:read') && (
            <AdminAuditAndSystemView canBackup={perms.has('system:backup')} />
          )}
        </main>
      </div>
    </div>
  );
}
