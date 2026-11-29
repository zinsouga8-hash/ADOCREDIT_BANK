import { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { LanguageProvider } from './context/LanguageContext.tsx';
import { AdminAuthPage } from './pages/AdminAuthPage.tsx';
import { AdminPortal } from './pages/AdminPortal.tsx';
import { AuthPortal } from './pages/AuthPortal.tsx';
import { ClientPortal } from './pages/ClientPortal.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import type { PublicRouteView } from './components/PublicChrome.tsx';

function AppRouter() {
  const { isAuthenticated, isRestoring, user } = useAuth();
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (pathname.startsWith('/admin')) {
      document.title = 'ADOCREDIT BANK — Administration';
    } else if (isAuthenticated && user) {
      document.title = 'ADOCREDIT BANK — Espace Client';
    } else if (pathname === '/login') {
      document.title = 'ADOCREDIT BANK — Connexion';
    } else if (pathname === '/register') {
      document.title = 'ADOCREDIT BANK — Ouvrir un compte';
    } else {
      document.title = 'ADOCREDIT BANK — Banque numérique';
    }
  }, [pathname, isAuthenticated, user]);

  const navigatePath = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleNavigatePublic = useCallback(
    (view: PublicRouteView, sectionId?: string) => {
      const targetPath = view === 'home' ? '/' : view === 'login' ? '/login' : '/register';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
      setPathname(targetPath);

      if (sectionId) {
        setTimeout(() => {
          const el = document.getElementById(sectionId);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth' });
          }
        }, 60);
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    []
  );

  if (isRestoring) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-white text-[#0B1F3A] dark:bg-[#060F1D] dark:text-white">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#0B1F3A] text-white dark:bg-white dark:text-[#0B1F3A]">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M3 20H21M5 17V10M9.5 17V10M14.5 17V10M19 17V10M12 4L3 8.5H21L12 4Z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div className="mt-4 font-display text-base font-bold tracking-tight">ADOCREDIT BANK</div>
        <div className="mt-1 text-xs text-[#64748B] dark:text-slate-400">
          Restauration sécurisée de votre session...
        </div>
      </div>
    );
  }

  // Hidden dedicated administration route (/admin)
  if (pathname.startsWith('/admin')) {
    if (isAuthenticated && user?.isAdminStaff) {
      return <AdminPortal onSwitchToClient={() => navigatePath('/')} />;
    }
    return <AdminAuthPage onReturnPublic={() => navigatePath('/')} />;
  }

  // Authenticated client / user portal
  if (isAuthenticated && user) {
    return <ClientPortal onSwitchToAdmin={() => navigatePath('/admin')} />;
  }

  // Public views
  if (pathname === '/login') {
    return <AuthPortal initialMode="login" onNavigatePublic={handleNavigatePublic} />;
  }
  if (pathname === '/register') {
    return <AuthPortal initialMode="register" onNavigatePublic={handleNavigatePublic} />;
  }

  return <LandingPage onNavigate={handleNavigatePublic} />;
}

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </LanguageProvider>
  );
}
