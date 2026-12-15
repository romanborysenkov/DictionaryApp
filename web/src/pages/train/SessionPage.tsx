import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEntries } from '../../shared/api/entries';
import { flushReviews, pendingReviews, saveReview, useCards, useRefreshPractice, type Card } from '../../shared/api/practice';
import { useSettings } from '../../app/settings';
import { MODES, type PracticeMode as ModeSetting } from '../../shared/settings/model';
import { schedule, type Rating } from '../../shared/practice/fsrs';
import { buildSession, pairsGroup, plan, type SessionItem } from '../../shared/practice/session';
import { canSpeak } from '../../shared/speech';
import { CloseIcon } from '../../shared/ui/icons';
import { confirmDialog } from '../../shared/ui/confirm';
import { Choice, Flashcard, Listen, TypeAnswer } from './modes';
import { Build, Cloze, Pairs } from './moreModes';
import { DoneView, type Outcome } from './DoneView';
import './train.css';

const MAX_REPEATS = 2;   // a forgotten card comes back this many times in one session
const REPEAT_GAP = 4;    // ...this many cards later

export function SessionPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const modeParam = params.get('mode') as ModeSetting | null;
  const mode: ModeSetting = modeParam && MODES.includes(modeParam) ? modeParam : 'mix';
  const { settings } = useSettings();
  const entriesQ = useEntries({ limit: 5000 });
  const cardsQ = useCards();
  const refresh = useRefreshPractice();

  // Card states changed in this page (newer than the server's copy until it is refetched).
  const local = useRef(new Map<string, Card>());
  const [round, setRound] = useState(0);
  const [ahead, setAhead] = useState(params.get('ahead') === '1');
  const [queue, setQueue] = useState<SessionItem[] | null>(null);
  const [pos, setPos] = useState(0);
  const outcomes = useRef(new Map<string, Outcome>());
  const repeats = useRef(new Map<string, number>());
  const started = useRef(Date.now());
  const shownAt = useRef(Date.now());
  const [pending, setPending] = useState(0);

  const entries = entriesQ.data?.items;
  const cards = useMemo(() => {
    if (!cardsQ.data) return undefined;
    const merged = new Map(cardsQ.data.map((c) => [`${c.entry_id}:${c.direction}`, c]));
    for (const [k, c] of local.current) {
      const server = merged.get(k);
      if (!server || server.last_review <= c.last_review) merged.set(k, c);
    }
    return [...merged.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardsQ.data, round]);
  const cardMap = useMemo(() => new Map((cards ?? []).map((c) => [`${c.entry_id}:${c.direction}`, c])), [cards]);

  // Build the session once the data is there (and again for "more").
  useEffect(() => {
    if (!entries || !cards || queue) return;
    setQueue(buildSession({ entries, cards, settings, mode, speech: canSpeak(), ahead }));
    setPos(0);
    outcomes.current = new Map();
    repeats.current = new Map();
    started.current = Date.now();
    shownAt.current = Date.now();
  }, [entries, cards, queue, settings, mode, ahead]);

  // Send what is waiting from earlier sessions.
  useEffect(() => { void flushReviews().then(() => setPending(pendingReviews())); }, []);

  const finished = queue !== null && pos >= queue.length;
  useEffect(() => {
    if (finished) { void flushReviews().then(() => { setPending(pendingReviews()); refresh(); }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  // Answers for the items shown at `pos` (one, or a whole pairs board); the time on screen is split between them.
  const answer = (given: [SessionItem, Rating][]) => {
    const now = new Date();
    const spent = Math.min(3_600_000, now.getTime() - shownAt.current) / given.length;
    let next = queue!;
    given.forEach(([item, rating], i) => {
      const before = cardMap.get(item.key);
      const after = schedule(before, rating, now);
      const card: Card = { ...after, entry_id: item.entry.id, direction: item.direction, created_at: before?.created_at ?? now.toISOString() };
      local.current.set(item.key, card);
      cardMap.set(item.key, card);
      void saveReview({
        id: crypto.randomUUID(), entry_id: item.entry.id, direction: item.direction, rating, mode: item.mode,
        reviewed_at: new Date(now.getTime() + i).toISOString(), duration_ms: Math.round(spent), card: after,
      }).then(() => setPending(pendingReviews()));

      const o = outcomes.current.get(item.key) ?? { item, first: rating, mistakes: 0, card };
      outcomes.current.set(item.key, { ...o, mistakes: o.mistakes + (rating === 1 ? 1 : 0), card });

      const r = repeats.current.get(item.key) ?? 0;
      if (rating === 1 && r < MAX_REPEATS) {
        repeats.current.set(item.key, r + 1);
        // a forgotten card comes back in a mode that asks for the answer
        const again = item.mode === 'choice' ? 'type' : item.mode === 'pairs' ? (entries!.length >= 4 ? 'choice' : 'flashcard') : item.mode;
        next = [...next];
        next.splice(Math.min(next.length, pos + given.length + REPEAT_GAP), 0, { ...item, isNew: false, mode: again });
      }
    });
    if (next !== queue) setQueue(next);
    shownAt.current = Date.now();
    setPos(pos + given.length);
  };

  const close = async () => {
    if (queue && pos > 0 && !finished && !(await confirmDialog(t('train.close_confirm'), { ok: t('train.close') }))) return;
    refresh();
    navigate('/train');
  };

  const again = (aheadNext: boolean) => {
    setAhead(aheadNext);
    setRound((n) => n + 1);
    setQueue(null);
  };

  if (entriesQ.isError || cardsQ.isError) return <div className="train"><p className="error">{t('errors.network')}</p><Link to="/train" className="btn">{t('train.title')}</Link></div>;
  if (!queue || !entries || !cards) return <div className="train"><p className="muted center">{t('common.loading')}</p></div>;

  if (queue.length === 0) {
    return (
      <div className="train">
        <div className="empty">
          <h2>{t('train.nothing')}</h2>
          <div className="row-actions center-row"><Link to="/train" className="btn primary">{t('train.title')}</Link></div>
        </div>
      </div>
    );
  }

  if (finished) {
    const live = [...cardMap.values()];
    const p = plan({ entries, cards: live, settings });
    return (
      <div className="train">
        <DoneView outcomes={[...outcomes.current.values()]} seconds={Math.round((Date.now() - started.current) / 1000)}
          next={p.due + p.fresh} canAhead={live.length > 0} pending={pending} settings={settings} cards={live}
          onMore={() => again(p.due + p.fresh === 0)} />
      </div>
    );
  }

  let item = queue[pos];
  // A pairs board needs two entries at least; a lone one is asked another way.
  const group = item.mode === 'pairs' ? pairsGroup(queue, pos) : [];
  if (item.mode === 'pairs' && group.length < 2) item = { ...item, mode: entries.length >= 4 ? 'choice' : 'flashcard' };
  const props = { item, card: cardMap.get(item.key), entries, settings, onAnswer: (r: Rating) => answer([[item, r]]) };
  return (
    <div className="train">
      <header className="t-head">
        <button type="button" className="icon-btn" aria-label={t('train.close')} onClick={() => void close()}><CloseIcon /></button>
        <div className="t-track" role="progressbar" aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={pos} aria-label={t('train.progress', { done: pos, total: queue.length })}>
          <div style={{ width: `${(pos / queue.length) * 100}%` }} />
        </div>
        <span className="t-count">{pos}/{queue.length}</span>
      </header>
      <div className="t-mode">{t(`train.modes.${item.mode}`)}{['flashcard', 'type', 'choice'].includes(item.mode) && ` · ${t(`train.dir.${item.direction}`)}`}</div>
      {item.mode === 'flashcard' && <Flashcard key={pos} {...props} />}
      {item.mode === 'type' && <TypeAnswer key={pos} {...props} />}
      {item.mode === 'choice' && <Choice key={pos} {...props} />}
      {item.mode === 'listen' && <Listen key={pos} {...props} />}
      {item.mode === 'pairs' && <Pairs key={pos} items={group} settings={settings} onAnswer={(rs) => answer(group.map((g, i) => [g, rs[i]]))} />}
      {item.mode === 'build' && <Build key={pos} {...props} />}
      {item.mode === 'cloze' && <Cloze key={pos} {...props} />}
      {pending > 0 && <p className="warn small center t-pending">{t('train.pending', { count: pending })}</p>}
    </div>
  );
}
