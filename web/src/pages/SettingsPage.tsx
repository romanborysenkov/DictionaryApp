import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../shared/api/client';
import type { Me } from '../shared/api/types';
import { ACCENTS, type Settings } from '../shared/settings/model';
import { errorText } from '../shared/errorText';
import { useAuth } from '../app/auth';
import { useSettings } from '../app/settings';
import { LogoutIcon } from '../shared/ui/icons';

function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function InterfaceSection() {
  const { t } = useTranslation();
  const { settings, update, syncError } = useSettings();
  const setUi = (patch: Partial<Settings['ui']>) => update((s) => ({ ...s, ui: { ...s.ui, ...patch } }));
  return (
    <section className="card">
      <h2>{t('settings.interface')}</h2>
      <div className="setting">
        <span className="setting-label">{t('settings.language')}</span>
        <Segmented label={t('settings.language')} value={settings.ui.locale} onChange={(locale) => setUi({ locale })}
          options={[{ value: 'uk', label: 'Українська' }, { value: 'en', label: 'English' }]} />
      </div>
      <div className="setting">
        <span className="setting-label">{t('settings.theme')}</span>
        <Segmented label={t('settings.theme')} value={settings.ui.theme} onChange={(theme) => setUi({ theme })}
          options={[
            { value: 'light', label: t('settings.theme_light') },
            { value: 'dark', label: t('settings.theme_dark') },
            { value: 'system', label: t('settings.theme_system') },
          ]} />
      </div>
      <div className="setting">
        <span className="setting-label">{t('settings.accent')}</span>
        <div className="swatches" role="radiogroup" aria-label={t('settings.accent')}>
          {ACCENTS.map((a) => (
            <button key={a} type="button" role="radio" aria-checked={settings.ui.accent === a} data-swatch={a}
              className={`swatch${settings.ui.accent === a ? ' on' : ''}`} title={t(`settings.accent_names.${a}`)}
              aria-label={t(`settings.accent_names.${a}`)} onClick={() => setUi({ accent: a })} />
          ))}
        </div>
      </div>
      {syncError && <p className="warn">{t('settings.sync_failed')}</p>}
    </section>
  );
}

function AccountSection() {
  const { t, i18n } = useTranslation();
  const { me, signedIn, logout } = useAuth();
  const [name, setName] = useState(me?.display_name ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const rename = useMutation({
    mutationFn: () => api<Me>('/me', { method: 'PATCH', body: { display_name: name } }),
    onSuccess: signedIn,
  });
  const password = useMutation({
    mutationFn: () => api('/me/password', { method: 'POST', body: { current_password: current, new_password: next } }),
    onSuccess: () => { setCurrent(''); setNext(''); if (me && !me.has_password) signedIn({ ...me, has_password: true }); },
  });
  if (!me) return null;

  const submitName = (e: FormEvent) => { e.preventDefault(); rename.mutate(); };
  const submitPassword = (e: FormEvent) => { e.preventDefault(); password.mutate(); };

  return (
    <section className="card">
      <h2>{t('settings.account')}</h2>
      <p className="muted">{t('settings.signed_in_as', { email: me.email })}</p>
      {me.google.linked && <p className="muted">{t('settings.google_linked', { email: me.google.email })}</p>}

      <form className="form inline" onSubmit={submitName}>
        <label className="field grow">
          <span>{t('settings.display_name')}</span>
          <input value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn" disabled={rename.isPending || name.trim() === me.display_name}>{t('common.save')}</button>
      </form>
      {rename.isError && <p className="error">{errorText(rename.error, t, i18n.language)}</p>}

      <h3>{t('settings.password_title')}</h3>
      <form className="form" onSubmit={submitPassword}>
        {me.has_password && (
          <label className="field">
            <span>{t('settings.current_password')}</span>
            <input type="password" required value={current} autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} />
          </label>
        )}
        <label className="field">
          <span>{t('settings.new_password')}</span>
          <input type="password" required minLength={8} value={next} autoComplete="new-password" onChange={(e) => setNext(e.target.value)} />
          <small className="muted">{t('auth.password_hint')}</small>
        </label>
        {password.isError && <p className="error">{errorText(password.error, t, i18n.language)}</p>}
        {password.isSuccess && <p className="ok">{t('settings.password_changed')}</p>}
        <div><button className="btn" disabled={password.isPending}>{t(me.has_password ? 'settings.change_password' : 'settings.set_password')}</button></div>
      </form>

      <hr />
      <button type="button" className="btn danger" onClick={() => void logout()}><LogoutIcon size={18} />{t('settings.logout')}</button>
    </section>
  );
}

export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <div className="page narrow">
      <h1 className="page-title">{t('nav.settings')}</h1>
      <InterfaceSection />
      <AccountSection />
      <p className="muted small">{t('settings.more_soon')}</p>
    </div>
  );
}
