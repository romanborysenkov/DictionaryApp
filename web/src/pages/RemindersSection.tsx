import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../app/settings';
import { browserTimeZone, type Settings } from '../shared/settings/model';
import { currentSubscription, getPushInfo, needsInstallForPush, pushSupport, sendTest, subscribeHere } from '../shared/push';
import { BellIcon } from '../shared/ui/icons';

// Monday first, as on a Ukrainian calendar; values are JS weekdays (0 = Sunday).
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function RemindersSection() {
  const { t } = useTranslation();
  const { settings, update } = useSettings();
  const qc = useQueryClient();
  const r = settings.reminders;
  const support = pushSupport();
  const info = useQuery({ queryKey: ['push'], queryFn: getPushInfo, enabled: support === 'ok', retry: false });
  const [here, setHere] = useState<string | null | undefined>(undefined); // this browser's endpoint
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => { void currentSubscription().then((s) => setHere(s?.endpoint ?? null), () => setHere(null)); }, []);

  const setR = (patch: Partial<Settings['reminders']>) =>
    update((s) => ({ ...s, reminders: { ...s.reminders, ...patch, tz: browserTimeZone() } }));

  const fail = (e: unknown) => {
    const why = e instanceof Error ? e.message : '';
    const name = e instanceof DOMException ? e.name : '';
    setMessage({ kind: 'error', text: why === 'denied' || name === 'NotAllowedError' ? t('settings3.denied')
      : why === 'no-worker' ? t('settings3.unsupported')
      : name === 'AbortError' || name === 'NotSupportedError' || name === 'InvalidStateError' ? t('settings3.push_failed')
      : !navigator.onLine ? t('settings3.offline') : t('errors.generic') });
  };

  const subscribe = async () => {
    if (!info.data) throw new Error(navigator.onLine ? 'server' : 'offline');
    const sub = await subscribeHere(info.data.public_key);
    setHere(sub.endpoint);
    await qc.invalidateQueries({ queryKey: ['push'] });
  };

  const toggle = async (on: boolean) => {
    setMessage(null);
    if (!on) { setR({ enabled: false }); return; }
    setBusy(true);
    try {
      if (!here || !info.data?.subscriptions.some((s) => s.endpoint === here)) await subscribe();
      setR({ enabled: true });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const test = async () => {
    setMessage(null);
    setBusy(true);
    try { await sendTest(); setMessage({ kind: 'ok', text: t('settings3.test_sent') }); } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const devices = info.data?.subscriptions.length ?? 0;
  const subscribedHere = !!here && !!info.data?.subscriptions.some((s) => s.endpoint === here);
  const weekdays = t('settings3.weekdays', { returnObjects: true }) as string[];

  return (
    <section className="card">
      <h2>{t('settings3.reminders')}</h2>
      {support === 'demo' ? <p className="muted">{t('settings3.demo')}</p>
        : support !== 'ok' ? <p className="muted">{t('settings3.unsupported')}</p> : (
          <>
            <label className="setting">
              <span className="setting-label">{t('settings3.reminders_on')}<br /><span className="muted small">{t('settings3.reminders_hint')}</span></span>
              <input type="checkbox" className="switch" checked={r.enabled} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
            </label>
            {needsInstallForPush() && <p className="muted small setting-note">{t('settings3.ios_hint')}</p>}
            {r.enabled && (
              <>
                <label className="setting">
                  <span className="setting-label">{t('settings3.time')}</span>
                  <input className="num time" type="time" value={r.time} required
                    onChange={(e) => { if (/^\d\d:\d\d$/.test(e.target.value)) setR({ time: e.target.value }); }} />
                </label>
                <div className="setting">
                  <span className="setting-label">{t('settings3.days')}</span>
                  <div className="chips">
                    {WEEK.map((d) => {
                      const on = r.days.includes(d);
                      return (
                        <button key={d} type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={on}
                          onClick={() => { const days = on ? r.days.filter((x) => x !== d) : [...r.days, d]; if (days.length) setR({ days }); }}>
                          {weekdays[d]}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <label className="setting">
                  <span className="setting-label">{t('settings3.only_if_behind')}</span>
                  <input type="checkbox" className="switch" checked={r.onlyIfBehind} onChange={(e) => setR({ onlyIfBehind: e.target.checked })} />
                </label>
                <p className="muted small setting-note">
                  {t('settings3.tz', { tz: r.tz })}
                  {info.data && <> · {t('settings3.devices', { count: devices })}</>}
                </p>
                {info.data && !subscribedHere && (
                  <div className="setting">
                    <span className="setting-label muted">{t('settings3.this_device_off')}</span>
                    <button type="button" className="btn" disabled={busy}
                      onClick={() => { setMessage(null); setBusy(true); subscribe().catch(fail).finally(() => setBusy(false)); }}>
                      {t('settings3.subscribe_here')}
                    </button>
                  </div>
                )}
                <button type="button" className="btn" disabled={busy || devices === 0} onClick={() => void test()}>
                  <BellIcon size={18} />{t('settings3.test')}
                </button>
              </>
            )}
            {message && <p className={message.kind === 'ok' ? 'ok' : 'error'}>{message.text}</p>}
          </>
        )}
    </section>
  );
}
