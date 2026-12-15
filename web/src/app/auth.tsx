import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../shared/api/client';
import type { Me } from '../shared/api/types';

type AuthState = {
  me: Me | null;
  loading: boolean;
  signedIn: (me: Me) => void;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

// null = not signed in (401); other errors bubble up as a failed query.
async function loadMe(): Promise<Me | null> {
  try {
    return await api<Me>('/me');
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['me'], queryFn: loadMe, staleTime: 5 * 60_000, retry: 1 });

  const signedIn = useCallback((me: Me) => qc.setQueryData(['me'], me), [qc]);
  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    // Not qc.clear(): that would detach the live ['me'] observer, which would keep showing the old user.
    qc.setQueryData(['me'], null);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
  }, [qc]);

  return (
    <AuthContext.Provider value={{ me: q.data ?? null, loading: q.isPending, signedIn, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
