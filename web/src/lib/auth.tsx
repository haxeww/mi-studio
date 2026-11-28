import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import type { AuthState, User } from '../../../shared/types.ts';
import { http, onUnauthorized } from './api.ts';
import { supabase } from './supabase.ts';
import { lockVault } from './vault-store.ts';

interface AuthContextValue {
  user: User;
  isOwner: boolean;
  refresh: () => Promise<unknown>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuthState() {
  return useQuery({ queryKey: ['auth'], queryFn: () => http.get<AuthState>('/auth/state'), staleTime: Infinity, retry: 1 });
}

export function AuthProvider({ user, children }: { user: User; children: ReactNode }) {
  const qc = useQueryClient();
  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: ['auth'] }), [qc]);
  const logout = useCallback(async () => {
    lockVault();
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } finally {
      qc.clear();
      qc.setQueryData<AuthState>(['auth'], { needsSetup: false, user: null });
    }
  }, [qc]);

  useEffect(
    () =>
      onUnauthorized(() => {
        lockVault();
        void supabase.auth.signOut({ scope: 'local' });
        qc.setQueryData<AuthState>(['auth'], { needsSetup: false, user: null });
      }),
    [qc],
  );

  const value = useMemo(() => ({ user, isOwner: user.role === 'owner', refresh, logout }), [user, refresh, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
