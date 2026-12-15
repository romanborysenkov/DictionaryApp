import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import i18n from '../i18n';
import { api } from '../shared/api/client';
import { DEFAULTS, sanitize, withDefaults, type Settings } from '../shared/settings/model';
import { readCachedSettings, writeCachedSettings } from '../shared/settings/storage';
import { useAuth } from './auth';

type SettingsState = {
  settings: Settings;
  resolvedTheme: 'light' | 'dark';
  update: (change: (s: Settings) => Settings) => void;
  syncError: boolean;
};

const SettingsContext = createContext<SettingsState | null>(null);
const systemDark = () => !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

// Holds the settings, applies the visible ones (language, theme, accent) to the page and keeps them in step with the
// server: on sign-in the server copy wins if it has one; otherwise the local copy is uploaded. Changes are saved locally
// at once and sent to the server shortly after.
export function SettingsProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [settings, setSettings] = useState<Settings>(readCachedSettings);
  const [sysDark, setSysDark] = useState(systemDark);
  const [syncError, setSyncError] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const userId = me?.id;

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => setSysDark(mq.matches);
    mq?.addEventListener('change', on);
    return () => mq?.removeEventListener('change', on);
  }, []);

  const resolvedTheme = settings.ui.theme === 'system' ? (sysDark ? 'dark' : 'light') : settings.ui.theme;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.accent = settings.ui.accent;
    if (i18n.language !== settings.ui.locale) void i18n.changeLanguage(settings.ui.locale);
  }, [resolvedTheme, settings.ui.accent, settings.ui.locale]);

  const push = useCallback((s: Settings) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api('/settings', { method: 'PUT', body: { settings: s } })
        .then(() => setSyncError(false))
        .catch(() => setSyncError(true));
    }, 400);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    api<{ settings: unknown }>('/settings')
      .then(({ settings: stored }) => {
        if (cancelled) return;
        if (stored && typeof stored === 'object' && Object.keys(stored).length > 0) {
          const next = sanitize(withDefaults(DEFAULTS, stored));
          setSettings(next);
          writeCachedSettings(next);
        } else {
          push(readCachedSettings());
        }
      })
      .catch(() => { /* offline: keep the local copy */ });
    return () => { cancelled = true; };
  }, [userId, push]);

  const update = useCallback((change: (s: Settings) => Settings) => {
    setSettings((prev) => {
      const next = sanitize(change(prev));
      writeCachedSettings(next);
      if (userId) push(next);
      return next;
    });
  }, [userId, push]);

  return <SettingsContext.Provider value={{ settings, resolvedTheme, update, syncError }}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings outside SettingsProvider');
  return ctx;
}
