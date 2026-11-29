import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setApiCredentials } from '../services/apiClient.ts';
import type { UserProfile } from '../types/api.ts';

interface AuthContextValue {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isRestoring: boolean;
  darkMode: boolean;
  toggleDarkMode: () => void;
  setSession: (token: string, csrfToken: string, user: UserProfile) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Auth token stays in HttpOnly cookie & CSRF token stays strictly in React memory
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ user: UserProfile; csrfToken?: string }>('/api/auth/me')
      .then((res) => {
        if (cancelled) return;
        if (res.csrfToken) {
          setApiCredentials({ csrfToken: res.csrfToken });
        }
        setUser(res.user);
      })
      .catch(() => {
        if (cancelled) return;
        setApiCredentials(null);
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsRestoring(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const setSession = useCallback((token: string, csrfToken: string, profile: UserProfile) => {
    setApiCredentials({ token, csrfToken });
    setUser(profile);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: UserProfile; csrfToken?: string }>('/api/auth/me');
      if (res.csrfToken) {
        setApiCredentials({ csrfToken: res.csrfToken });
      }
      setUser(res.user);
    } catch {
      setApiCredentials(null);
      setUser(null);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore if session already expired
    } finally {
      setApiCredentials(null);
      setUser(null);
      try {
        sessionStorage.removeItem('adocredit_client_tab');
        sessionStorage.removeItem('adocredit_admin_tab');
      } catch {
        // Ignore storage restrictions
      }
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isRestoring,
        darkMode,
        toggleDarkMode,
        setSession,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider');
  return ctx;
}
