import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { Card } from '../../shared/api/practice';
import type { Settings } from '../../shared/settings/model';
import { LEARNED_STABILITY, type Rating } from '../../shared/practice/fsrs';
import type { SessionItem } from '../../shared/practice/session';
import { startOfDay } from '../../shared/dates';
import { FlameIcon } from '../../shared/ui/icons';

export type Outcome = { item: SessionItem; first: Rating; mistakes: number; card: Card };

export function DoneView({ outcomes, seconds, next, canAhead, pending, settings, cards, onMore }: {
  outcomes: Outcome[]; seconds: number; next: number; canAhead: boolean; pending: number; settings: Settings; cards: Card[]; onMore: () => void;
}) {
  const { t } = useTranslation();
  const total = outcomes.length;
  const right = outcomes.filter((o) => o.first >= 2).length;
  const fresh = outcomes.filter((o) => o.item.isNew).length;
  const learned = outcomes.filter((o) => o.card.state === 'review' && o.card.stability >= LEARNED_STABILITY).length;
  const misses = outcomes.filter((o) => o.mistakes > 0).sort((a, b) => b.mistakes - a.mistakes);
  const today = startOfDay().getTime();
  const firstSeen = new Map<string, number>();
  for (const c of cards) firstSeen.set(c.entry_id, Math.min(firstSeen.get(c.entry_id) ?? Infinity, new Date(c.created_at).getTime()));
  const newToday = [...firstSeen.values()].filter((x) => x >= today).length;
  const goalDone = newToday >= settings.study.newPerDay;

  return (
    <>
      <main className="t-main done">
        <section className="center">
          <div className="done-badge"><FlameIcon size={46} /></div>
          <h1>{t('train.done_title')}</h1>
          <p className="muted">{goalDone ? t('train.done_goal') : next > 0 ? t('train.done_more_due', { count: next }) : t('home2.all_caught_up')}</p>
        </section>
        <div className="done-stats">
          <div><b>{total}</b><span>{t('train.stat_cards', { count: total })}</span></div>
          <div><b>{total ? Math.round((right / total) * 100) : 0}%</b><span>{t('train.stat_correct')}</span></div>
          <div><b>{seconds < 60 ? t('train.sec', { count: seconds }) : t('train.min', { count: Math.round(seconds / 60) })}</b><span>{t('train.stat_time')}</span></div>
        </div>
        {(learned > 0 || fresh > 0) && (
          <div className="done-chips">
            {learned > 0 && <span className="good">{t('train.learned_now', { count: learned })}</span>}
            {fresh > 0 && <span className="accent">{t('train.new_now', { count: fresh })}</span>}
          </div>
        )}
        {misses.length > 0 && (
          <section>
            <h2 className="done-h2">{t('train.repeat_title')}</h2>
            <div className="list">
              {misses.map((o) => (
                <Link key={o.item.key} to={`/dictionary/${o.item.entry.id}`} className="row">
                  <div className="main"><div className="title">{o.item.entry.text_en}</div><div className="sub">{o.item.entry.translations.join(', ')}</div></div>
                  <span className="side miss">{t('train.mistakes', { count: o.mistakes })}</span>
                </Link>
              ))}
            </div>
          </section>
        )}
        {pending > 0 && <p className="warn small">{t('train.pending', { count: pending })}</p>}
      </main>
      <div className="t-foot row2">
        <Link to="/" className="btn big grow">{t('train.home')}</Link>
        {(next > 0 || canAhead) && (
          <button type="button" className="btn primary big grow" autoFocus onClick={onMore}>
            {next > 0 ? t('train.more', { count: Math.min(next, settings.study.sessionSize) }) : t('train.more_ahead')}
          </button>
        )}
      </div>
    </>
  );
}
