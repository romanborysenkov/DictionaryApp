import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../shared/api/client';
import type { Me } from '../shared/api/types';
import { ACCENTS, GOAL_KINDS, GOAL_LIMITS, type Settings } from '../shared/settings/model';
import { errorText } from '../shared/errorText';
import { useAuth } from '../app/auth';
import { useSettings } from '../app/settings';
import { LogoutIcon, SpeakerIcon } from '../shared/ui/icons';
import { Segmented } from '../shared/ui/Segmented';
import { useInstall } from '../shared/install';
import { canSpeak, speak } from '../shared/speech';
import { RemindersSection } from './RemindersSection';

function InterfaceSection() {
  const { t } = useTranslation();
  const { settings, update, syncError } = useSettings();
  const install = useInstall();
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
      {install && (
        <div className="setting">
          <span className="setting-label">{t('sync.install')}<br /><span className="muted small">{t('sync.install_hint')}</span></span>
          <button type="button" className="btn" onClick={() => void install()}>{t('sync.install')}</button>
        </div>
      )}
    </section>
  );
}

function StudySection() {
  const { t } = useTranslation();
  const { settings, update } = useSettings();
  const setStudy = (patch: Partial<Settings['study']>) => update((s) => ({ ...s, study: { ...s.study, ...patch } }));
  const dirs = settings.study.directions;
  return (
    <section className="card">
      <h2>{t('settings2.study')}</h2>
      <label className="setting">
        <span className="setting-label">{t('settings2.new_per_day')}</span>
        <input className="num" type="number" min={1} max={100} value={settings.study.newPerDay}
          onChange={(e) => setStudy({ newPerDay: Number(e.target.value) || 1 })} />
      </label>
      <label className="setting">
        <span className="setting-label">{t('settings2.session_size')}</span>
        <input className="num" type="number" min={5} max={200} step={5} value={settings.study.sessionSize}
          onChange={(e) => setStudy({ sessionSize: Number(e.target.value) || 5 })} />
      </label>
      <div className="setting">
        <span className="setting-label">{t('settings2.directions')}</span>
        <div className="chips">
          {(['en_uk', 'uk_en'] as const).map((d) => (
            <button key={d} type="button" className={`chip${dirs[d] ? ' on' : ''}`} aria-pressed={dirs[d]}
              onClick={() => { const next = { ...dirs, [d]: !dirs[d] }; if (next.en_uk || next.uk_en) setStudy({ directions: next }); }}>
              {t(`train.dir.${d}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="setting">
        <span className="setting-label">{t('settings2.strictness')}</span>
        <Segmented label={t('settings2.strictness')} value={settings.study.strictness} onChange={(strictness) => setStudy({ strictness })}
          options={[
            { value: 'exact', label: t('settings2.strict_exact') },
            { value: 'typos', label: t('settings2.strict_typos') },
            { value: 'lenient', label: t('settings2.strict_lenient') },
          ]} />
        <p className="muted small setting-note">{t('settings2.strict_hint')}</p>
      </div>
    </section>
  );
}

function GoalSection() {
  const { t } = useTranslation();
  const { settings, update } = useSettings();
  const goal = settings.goal;
  const [min, max] = GOAL_LIMITS[goal.kind];
  const setGoal = (patch: Partial<Settings['goal']>) => update((s) => ({ ...s, goal: { ...s.goal, ...patch } }));
  return (
    <section className="card">
      <h2>{t('settings3.goal')}</h2>
      <div className="setting">
        <span className="setting-label">{t('settings3.goal_kind')}</span>
        <Segmented label={t('settings3.goal_kind')} value={goal.kind} onChange={(kind) => setGoal({ kind })}
          options={GOAL_KINDS.map((k) => ({ value: k, label: t(`goal.kind.${k}`) }))} />
      </div>
      <label className="setting">
        <span className="setting-label">{t('settings3.goal_amount')}</span>
        <input className="num" type="number" min={min} max={max} step={goal.kind === 'reviews' ? 5 : 1} value={goal[goal.kind]}
          onChange={(e) => setGoal({ [goal.kind]: Number(e.target.value) || min })} />
      </label>
      <p className="muted small setting-note">{t('settings3.goal_hint')}</p>
    </section>
  );
}

function AudioSection() {
  const { t } = useTranslation();
  const { settings, update } = useSettings();
  const setAudio = (patch: Partial<Settings['audio']>) => update((s) => ({ ...s, audio: { ...s.audio, ...patch } }));
  return (
    <section className="card">
      <h2>{t('settings2.audio')}</h2>
      <div className="setting">
        <span className="setting-label">{t('settings2.voice_accent')}</span>
        <Segmented label={t('settings2.voice_accent')} value={settings.audio.accent} onChange={(accent) => setAudio({ accent })}
          options={[{ value: 'en-GB', label: t('settings2.accent_gb') }, { value: 'en-US', label: t('settings2.accent_us') }]} />
      </div>
      <div className="setting">
        <span className="setting-label">{t('settings2.rate')}</span>
        <Segmented label={t('settings2.rate')} value={settings.audio.rate} onChange={(rate) => setAudio({ rate })}
          options={[{ value: 'normal', label: t('settings2.rate_normal') }, { value: 'slow', label: t('settings2.rate_slow') }]} />
      </div>
      <label className="setting">
        <span className="setting-label">{t('settings2.autoplay')}</span>
        <input type="checkbox" className="switch" checked={settings.study.autoplay}
          onChange={(e) => update((s) => ({ ...s, study: { ...s.study, autoplay: e.target.checked } }))} />
      </label>
      {canSpeak() && (
        <button type="button" className="btn" onClick={() => speak('The quick brown fox jumps over the lazy dog', settings.audio.accent, settings.audio.rate)}>
          <SpeakerIcon size={18} />{t('settings2.test')}
        </button>
      )}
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
      <StudySection />
      <GoalSection />
      <RemindersSection />
      <AudioSection />
      <AccountSection />
    </div>
  );
}
