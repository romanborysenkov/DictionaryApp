import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../shared/api/client';
import type { AuthConfig, Me } from '../shared/api/types';
import { errorText } from '../shared/errorText';
import { useAuth } from '../app/auth';
import { useSettings } from '../app/settings';
import { GoogleButton } from './GoogleButton';
import './auth.css';

export function LoginPage() {
  const { t, i18n } = useTranslation();
  const { signedIn } = useAuth();
  const { settings, resolvedTheme, update } = useSettings();
  const config = useQuery({ queryKey: ['auth-config'], queryFn: () => api<AuthConfig>('/auth/config') });
  const [mode, setMode] = useState<'login' | 'register' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // With no users yet the page opens on sign-up.
  const signupOpen = !!config.data?.signup_open;
  const current = mode ?? (signupOpen ? 'register' : 'login');

  const run = async (fn: () => Promise<Me>) => {
    setBusy(true);
    setErr('');
    try {
      signedIn(await fn());
    } catch (e) {
      setErr(errorText(e, t, i18n.language));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => current === 'register'
      ? api<Me>('/auth/register', { method: 'POST', body: { email, password, display_name: name } })
      : api<Me>('/auth/login', { method: 'POST', body: { email, password } }));
  };

  return (
    <div className="auth-page">
      <div className="auth-lang">
        {(['uk', 'en'] as const).map((l) => (
          <button key={l} type="button" className={settings.ui.locale === l ? 'on' : ''}
            onClick={() => update((s) => ({ ...s, ui: { ...s.ui, locale: l } }))}>
            {l.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="auth-card">
        <img src="/icon.svg" alt="" width={56} height={56} />
        <h1>{t('app.name')}</h1>
        <p className="muted">{t('app.tagline')}</p>

        <h2>{t(current === 'register' ? 'auth.register_title' : 'auth.login_title')}</h2>
        {current === 'register' && signupOpen && <p className="note">{t('auth.first_user')}</p>}

        {config.data?.google_client_id && (
          <>
            <GoogleButton clientId={config.data.google_client_id} locale={settings.ui.locale} theme={resolvedTheme}
              onCredential={(credential) => void run(() => api<Me>('/auth/google', { method: 'POST', body: { credential } }))} />
            <div className="divider"><span>{t('common.or')}</span></div>
          </>
        )}

        <form onSubmit={submit} className="form">
          {current === 'register' && (
            <label className="field">
              <span>{t('auth.name')}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
            </label>
          )}
          <label className="field">
            <span>{t('auth.email')}</span>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </label>
          <label className="field">
            <span>{t('auth.password')}</span>
            <input type="password" required minLength={current === 'register' ? 8 : undefined} value={password}
              onChange={(e) => setPassword(e.target.value)} autoComplete={current === 'register' ? 'new-password' : 'current-password'} />
            {current === 'register' && <small className="muted">{t('auth.password_hint')}</small>}
          </label>
          {err && <p className="error" role="alert">{err}</p>}
          <button className="btn primary wide" disabled={busy}>{t(current === 'register' ? 'auth.register' : 'auth.login')}</button>
        </form>

        {signupOpen && (
          <button type="button" className="link" onClick={() => { setErr(''); setMode(current === 'register' ? 'login' : 'register'); }}>
            {t(current === 'register' ? 'auth.to_login' : 'auth.to_register')}
          </button>
        )}
      </div>
    </div>
  );
}
