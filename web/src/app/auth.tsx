import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../shared/api/client';
import type { Me } from '../shared/api/types';
import * as local from '../shared/local/store';
import i18n from '../i18n';

type AuthState = {
  me: Me | null;
  loading: boolean;
  signedIn: (me: Me) => void;
  logout: () => Promise<boolean>;
};

const AuthContext = createContext<AuthState | null>(null);

const ME_KEY = 'dict.me';
const cachedMe = (): Me | null => { try { return JSON.parse(localStorage.getItem(ME_KEY) ?? 'null') as Me | null; } catch { return null; } };

// null = not signed in (401). Without a connection the last known user is used, so the app opens offline.
async function loadMe(): Promise<Me | null> {
  try {
    const me = await api<Me>('/me');
    localStorage.setItem(ME_KEY, JSON.stringify(me));
    return me;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) { localStorage.removeItem(ME_KEY); return null; }
    if (e instanceof ApiError && e.code === 'network') { const me = cachedMe(); if (me) return me; }
    throw e;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['me'], queryFn: loadMe, staleTime: 5 * 60_000, retry: 1, networkMode: 'always' });

  const signedIn = useCallback((me: Me) => { localStorage.setItem(ME_KEY, JSON.stringify(me)); qc.setQueryData(['me'], me); }, [qc]);
  // Resolves false when the user chose to stay (changes not yet on the server would be lost).
  const logout = useCallback(async () => {
    await local.sync();
    const pending = local.getState().pending;
    if (pending > 0 && !window.confirm(i18n.t('sync.logout_confirm', { count: pending }))) return false;
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    localStorage.removeItem(ME_KEY);
    localStorage.removeItem('dict.settings.dirty');
    await local.wipe();
    if ('caches' in window) await caches.delete('dict-files'); // pictures of this user
    // Not qc.clear(): that would detach the live ['me'] observer, which would keep showing the old user.
    qc.setQueryData(['me'], null);
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    return true;
  }, [qc]);

  // Open this user's local data (dictionary, cards, queued changes) as soon as we know who it is.
  const userId = q.data?.id;
  useEffect(() => { if (userId) void local.start(userId); }, [userId]);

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
