import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEntries } from '../../shared/api/entries';
import { useCards } from '../../shared/api/practice';
import { useSettings } from '../../app/settings';
import { MODES, type PracticeMode } from '../../shared/settings/model';
import { plan } from '../../shared/practice/session';
import { relative } from '../../shared/practice/format';
import { canSpeak } from '../../shared/speech';
import { PlayIcon, PlusIcon } from '../../shared/ui/icons';
import './train.css';

export function TrainPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { settings, update } = useSettings();
  const entries = useEntries({ limit: 5000 });
  const cards = useCards();
  const mode = settings.study.mode;
  const setMode = (m: PracticeMode) => update((s) => ({ ...s, study: { ...s.study, mode: m } }));
  const toggleDir = (d: 'en_uk' | 'uk_en') => update((s) => {
    const next = { ...s.study.directions, [d]: !s.study.directions[d] };
    return next.en_uk || next.uk_en ? { ...s, study: { ...s.study, directions: next } } : s;
  });

  if (!entries.data || !cards.data) return <div className="page narrow"><h1>{t('train.title')}</h1><p className="muted">{entries.isError || cards.isError ? t('errors.network') : t('common.loading')}</p></div>;

  const items = entries.data.items;
  const p = plan({ entries: items, cards: cards.data, settings });
  const count = Math.min(settings.study.sessionSize, p.due + p.fresh);
  const start = (ahead = false) => navigate(`/train/session?mode=${mode}${ahead ? '&ahead=1' : ''}`);

  if (items.length === 0) {
    return (
      <div className="page narrow">
        <h1>{t('train.title')}</h1>
        <div className="empty">
          <h2>{t('train.empty')}</h2>
          <p>{t('train.empty_text')}</p>
          <Link to="/dictionary/new" className="btn primary"><PlusIcon size={18} />{t('train.add_words')}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow train-setup">
      <h1>{t('train.title')}</h1>
      <div className="plan">
        <div><b>{p.due}</b><span>{t('train.due')}</span></div>
        <div><b>{p.fresh}</b><span>{t('train.new')}</span></div>
      </div>
      {p.waitingNew > p.fresh && <p className="muted small">{t('train.new_waiting', { count: p.waitingNew })}</p>}

      <h2 className="card-label">{t('train.mode')}</h2>
      <div className="modes" role="radiogroup" aria-label={t('train.mode')}>
        {MODES.map((m) => {
          const off = m === 'listen' && !canSpeak();
          return (
            <button key={m} type="button" role="radio" aria-checked={mode === m} disabled={off}
              className={`mode-card${mode === m ? ' on' : ''}`} onClick={() => setMode(m)}>
              <span className="m-title">{t(`train.modes.${m}`)}</span>
              <span className="m-hint">{off ? t('train.no_speech') : t(`train.modes_hint.${m}`)}</span>
            </button>
          );
        })}
      </div>

      <h2 className="card-label">{t('train.directions')}</h2>
      <div className="chips">
        {(['en_uk', 'uk_en'] as const).map((d) => (
          <button key={d} type="button" className={`chip${settings.study.directions[d] ? ' on' : ''}`} aria-pressed={settings.study.directions[d]} onClick={() => toggleDir(d)}>
            {t(`train.dir.${d}`)}
          </button>
        ))}
      </div>

      <div className="setup-foot">
        {count > 0 ? (
          <button type="button" className="btn primary wide big" onClick={() => start()}><PlayIcon />{t('train.start', { count })}</button>
        ) : (
          <>
            <div className="card center">
              <h2>{t('train.nothing')}</h2>
              <p className="muted">{t('train.nothing_text', { when: p.nextDue ? relative(p.nextDue, i18n.language) : '—' })}</p>
            </div>
            <div className="row-actions center-row">
              <Link to="/dictionary/new" className="btn"><PlusIcon size={18} />{t('train.add_words')}</Link>
              {cards.data.length > 0 && <button type="button" className="btn primary" onClick={() => start(true)}>{t('train.ahead')}</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
