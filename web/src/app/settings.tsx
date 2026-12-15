import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import i18n from '../i18n';
import { ApiError, api } from '../shared/api/client';

const DIRTY = 'dict.settings.dirty'; // set while a change has not reached the server
import { DEFAULTS, sanitize, withDefaults, type Settings } from '../shared/settings/model';
import { readCachedSettings, writeCachedSettings } from '../shared/settings/storage';
import { useAuth } from './auth';
import { kv } from '../shared/kv';

type SettingsState = {
  settings: Settings;
  resolvedTheme: 'light' | 'dark';
  update: (change: (s: Settings) => Settings) => void;
  syncError: boolean;
  loaded: boolean; // the server copy was read (or could not be: offline)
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
  const [loaded, setLoaded] = useState(false);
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
    root.style.colorScheme = resolvedTheme;
    for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = resolvedTheme === 'dark' ? '#12141C' : '#F6F1E7';
    if (i18n.language !== settings.ui.locale) void i18n.changeLanguage(settings.ui.locale);
  }, [resolvedTheme, settings.ui.accent, settings.ui.locale]);

  const push = useCallback((s: Settings) => {
    clearTimeout(timer.current);
    kv.set(DIRTY, '1'); // at once: a reload before the request must not let the older server copy win
    timer.current = setTimeout(() => {
      api('/settings', { method: 'PUT', body: { settings: s } })
        .then(() => { kv.remove(DIRTY); setSyncError(false); })
        .catch((e) => setSyncError(!(e instanceof ApiError && e.code === 'network')));
    }, 400);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    api<{ settings: unknown }>('/settings')
      .then(({ settings: stored }) => {
        if (cancelled) return;
        if (kv.get(DIRTY)) {
          push(readCachedSettings()); // changed offline: ours is newer
        } else if (stored && typeof stored === 'object' && Object.keys(stored).length > 0) {
          const next = sanitize(withDefaults(DEFAULTS, stored));
          setSettings(next);
          writeCachedSettings(next);
        } else {
          push(readCachedSettings());
        }
        setLoaded(true);
      })
      .catch(() => { if (!cancelled) setLoaded(true); /* offline: keep the local copy */ });
    return () => { cancelled = true; };
  }, [userId, push]);

  // Back online: send settings changed while offline.
  useEffect(() => {
    const on = () => { if (userId && kv.get(DIRTY)) push(readCachedSettings()); };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [userId, push]);

  const update = useCallback((change: (s: Settings) => Settings) => {
    setSettings((prev) => {
      const next = sanitize(change(prev));
      writeCachedSettings(next);
      if (userId) push(next);
      return next;
    });
  }, [userId, push]);

  return <SettingsContext.Provider value={{ settings, resolvedTheme, update, syncError, loaded }}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings outside SettingsProvider');
  return ctx;
}
