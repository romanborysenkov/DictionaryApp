import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../app/auth';
import { useSettings } from '../app/settings';
import { useEntries } from '../shared/api/entries';
import { useCards } from '../shared/api/practice';
import { useActivity } from '../shared/local/hooks';
import { goalValue, isoDay, streaks } from '../shared/stats/stats';
import { plan } from '../shared/practice/session';
import { startOfDay } from '../shared/dates';
import { BookIcon, FlameIcon, GearIcon, LayersIcon, PlayIcon, PlusIcon } from '../shared/ui/icons';
import { EntryRow } from './EntryRow';
import { Logo } from '../shared/ui/Logo';
import { SyncBadge } from '../shared/ui/SyncBadge';
import { QuickAdd } from './QuickAdd';
import { WordOfDay } from './WordOfDay';
import './home.css';

// A ring for "how much of the goal": value / goal.
function GoalRing({ value, goal, label }: { value: number; goal: number; label: string }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const part = Math.min(1, goal ? value / goal : 0);
  return (
    <svg className="ring" viewBox="0 0 92 92" role="img" aria-label={label}>
      <circle cx="46" cy="46" r={r} fill="none" className="ring-track" strokeWidth="10" />
      <circle cx="46" cy="46" r={r} fill="none" className="ring-fill" strokeWidth="10" strokeLinecap="round"
        strokeDasharray={`${part * c} ${c}`} transform="rotate(-90 46 46)" />
      <text x="46" y="45" textAnchor="middle" className="ring-value">{value}</text>
      <text x="46" y="61" textAnchor="middle" className="ring-sub">/ {goal}</text>
    </svg>
  );
}

export function HomePage() {
  const { t, i18n } = useTranslation();
  const { me } = useAuth();
  const { settings } = useSettings();
  const entries = useEntries({ limit: 5000 });
  const items = entries.data?.items ?? [];
  const cards = useCards();
  const p = cards.data ? plan({ entries: items, cards: cards.data, settings }) : null;
  const toDo = p ? Math.min(settings.study.sessionSize, p.due + p.fresh) : 0;
  const total = entries.data?.counts.all ?? 0;
  const weekAgo = startOfDay().getTime() - 6 * 86_400_000;
  const addedWeek = items.filter((e) => new Date(e.created_at).getTime() >= weekAgo).length;
  const activity = useActivity();
  const kind = settings.goal.kind;
  const goal = settings.goal[kind];
  const today = activity?.get(isoDay(new Date()));
  const done = today ? goalValue(today, kind) : 0;
  const streak = activity ? streaks(activity) : null;
  const date = new Date().toLocaleDateString(i18n.language === 'uk' ? 'uk-UA' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="page home">
      <header className="home-bar mobile-only">
        <div className="brand"><Logo /><span>{t('app.name')}</span></div>
        <span className="home-bar-end"><SyncBadge quiet /><Link to="/settings" className="icon-btn" aria-label={t('nav.settings')}><GearIcon /></Link></span>
      </header>

      <div className="home-hello">
        <p className="muted">{date.charAt(0).toUpperCase() + date.slice(1)}</p>
        <h1>{t('home2.date_hello', { name: me?.display_name || '' })}</h1>
      </div>

      {entries.isSuccess && total === 0 ? (
        <section className="card hero">
          <h2>{t('home.empty_title')}</h2>
          <p className="muted">{t('home.empty_text')}</p>
          <div className="row-actions">
            <Link to="/dictionary/new" className="btn primary"><PlusIcon size={18} />{t('home.add_words')}</Link>
            <Link to="/dictionary/bulk" className="btn"><BookIcon size={18} />{t('dict.bulk')}</Link>
            <Link to="/sets" className="btn"><LayersIcon size={18} />{t('home.browse_sets')}</Link>
          </div>
        </section>
      ) : null}
      {entries.isSuccess && total === 0 && <WordOfDay />}
      {entries.isSuccess && total === 0 ? null : (
        <div className="home-grid">
          <section className="card today">
            <div className="today-top">
              <GoalRing value={done} goal={goal} label={`${t('goal.title')} · ${t(`goal.kind.${kind}`)}: ${done} / ${goal}`} />
              <div>
                <div className="eyebrow">{t('goal.title')} · {t(`goal.kind.${kind}`)}</div>
                <div className="today-title">{done >= goal ? t('goal.done') : t('goal.left', { what: t(`goal.unit_${kind}`, { count: goal - done }) })}</div>
                <div className="today-sub">{t('home2.in_dict', { count: total })}<br />{t('home2.this_week', { count: addedWeek })}</div>
              </div>
            </div>
            {streak && (
              <Link to="/stats" className={`streak${streak.todayDone ? ' on' : ''}`}>
                <FlameIcon size={18} />
                <span>{streak.current > 0 ? t('goal.streak', { count: streak.current }) : t('goal.streak_none')}</span>
                {streak.current > 0 && !streak.todayDone && <span className="muted">· {t('goal.streak_keep')}</span>}
              </Link>
            )}
            <Link to="/train" className="btn primary wide big"><PlayIcon />{toDo > 0 ? t('home2.start_count', { count: toDo }) : t('home2.start')}</Link>
            {p && <p className="muted small center">{p.due > 0 ? t('home2.due_today', { count: p.due }) : t('home2.all_caught_up')}</p>}
          </section>
          <WordOfDay />
          <QuickAdd className="desktop-only" />
        </div>
      )}

      {items.length > 0 && (
        <section className="recent">
          <div className="section-head">
            <h2>{t('home2.recent')}</h2>
            <Link to="/dictionary">{t('home2.all', { count: total })}</Link>
          </div>
          <div className="list">
            {items.slice(0, 5).map((e) => <EntryRow key={e.id} e={e} />)}
          </div>
        </section>
      )}
    </div>
  );
}
