import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSettings } from '../../app/settings';
import { useActivity, useCardsList, useEntries, useStoreVersion } from '../../shared/local/hooks';
import { allEntries, allReviews } from '../../shared/local/store';
import { accuracy, addDays, forecast, goalValue, hardest, isoDay, lastDays, streaks, type Day } from '../../shared/stats/stats';
import type { GoalKind } from '../../shared/settings/model';
import { Segmented } from '../../shared/ui/Segmented';
import { FlameIcon } from '../../shared/ui/icons';
import { BarChart, Heatmap, SplitBar, type Cell } from './charts';
import './stats.css';

const PERIODS = [7, 30, 90] as const;

function useFormat() {
  const { i18n } = useTranslation();
  const loc = i18n.language === 'uk' ? 'uk-UA' : 'en-GB';
  const date = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(loc, o);
  const parse = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
  return { loc, date, parse };
}

function Tiles({ activity, statuses }: { activity: Map<string, Day>; statuses: { new: number; learning: number; learned: number } }) {
  const { t } = useTranslation();
  const s = streaks(activity);
  const month = lastDays(activity, 30);
  const acc = accuracy(month);
  const answers = month.reduce((n, d) => n + d.reviews, 0);
  let total = 0;
  for (const d of activity.values()) total += d.reviews;
  const minutes = Math.round(month.reduce((n, d) => n + d.ms, 0) / 60_000);
  const time = minutes >= 60 ? t('stats.hours', { h: Math.floor(minutes / 60), m: minutes % 60 }) : t('stats.minutes', { count: minutes });
  const words = statuses.new + statuses.learning + statuses.learned;
  return (
    <div className="tiles">
      <div className={`tile${s.todayDone ? ' hot' : ''}`}>
        <span className="tile-label"><FlameIcon size={16} />{t('stats.streak')}</span>
        <strong>{t('stats.days', { count: s.current })}</strong>
        <span className="muted">{t('stats.best', { count: s.best })}</span>
      </div>
      <div className="tile">
        <span className="tile-label">{t('stats.words')}</span>
        <strong>{words}</strong>
        <span className="muted">{t('stats.learned', { count: statuses.learned })}</span>
      </div>
      <div className="tile">
        <span className="tile-label">{t('stats.answers')}</span>
        <strong>{total}</strong>
        <span className="muted">{t('stats.answers_30', { count: answers })}</span>
      </div>
      <div className="tile">
        <span className="tile-label">{t('stats.accuracy')}</span>
        <strong>{acc === null ? '—' : `${Math.round(acc * 100)}%`}</strong>
        <span className="muted">{t('stats.accuracy_hint')}</span>
      </div>
      <div className="tile">
        <span className="tile-label">{t('stats.time')}</span>
        <strong>{time}</strong>
        <span className="muted">{t('stats.time_hint')}</span>
      </div>
    </div>
  );
}

function Activity({ activity }: { activity: Map<string, Day> }) {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const { date, parse } = useFormat();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(30);
  const [metric, setMetric] = useState<GoalKind>(settings.goal.kind === 'new' ? 'reviews' : settings.goal.kind);
  const [table, setTable] = useState(false);
  const days = lastDays(activity, period);
  const unit = (n: number) => t(`goal.unit_${metric}`, { count: n });
  const bars = days.map((d, i) => {
    const day = parse(d.day);
    const v = goalValue(d, metric);
    return {
      key: d.day, value: v, strong: i === days.length - 1,
      label: period === 7 ? date(day, { weekday: 'short' }) : date(day, { day: 'numeric', month: 'short' }),
      tip: <span>{date(day, { weekday: 'long', day: 'numeric', month: 'long' })} · {unit(v)}</span>,
    };
  });
  const step = period === 7 ? 1 : period === 30 ? 7 : 15;
  return (
    <section className="card">
      <div className="card-head">
        <h2>{t('stats.activity')}</h2>
        <button type="button" className="link-btn" onClick={() => setTable(!table)}>{table ? t('stats.chart') : t('stats.table')}</button>
      </div>
      <div className="chart-filters">
        <Segmented label={t('stats.metric')} value={metric} onChange={setMetric}
          options={(['reviews', 'new', 'minutes'] as const).map((k) => ({ value: k, label: t(`goal.kind.${k}`) }))} />
        <Segmented label={t('stats.period')} value={String(period)} onChange={(v) => setPeriod(Number(v) as typeof period)}
          options={PERIODS.map((n) => ({ value: String(n), label: t('stats.period_n', { n }) }))} />
      </div>
      {table ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>{t('stats.col_day')}</th><th>{t(`goal.kind.${metric}`)}</th></tr></thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day}><td>{date(parse(d.day), { weekday: 'short', day: 'numeric', month: 'long' })}</td><td>{goalValue(d, metric)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <BarChart bars={bars} ariaLabel={`${t('stats.activity')}: ${t(`goal.kind.${metric}`)}`}
          goal={metric === settings.goal.kind ? settings.goal[metric] : undefined} goalLabel={t('stats.goal_line')}
          ticks={(i) => (days.length - 1 - i) % step === 0} />
      )}
    </section>
  );
}

function Calendar({ activity }: { activity: Map<string, Day> }) {
  const { t } = useTranslation();
  const { date } = useFormat();
  const weeksCount = window.matchMedia?.('(max-width: 600px)').matches ? 16 : 26; // a phone shows four months
  const now = new Date();
  const today = isoDay(now);
  const monday = addDays(now, -((now.getDay() + 6) % 7));
  const first = addDays(monday, -7 * (weeksCount - 1));
  const weeks: Cell[][] = [];
  const months: string[] = [];
  let lastMonth = -1;
  let lastLabel = -10;
  for (let w = 0; w < weeksCount; w++) {
    const week: Cell[] = [];
    for (let d = 0; d < 7; d++) {
      const day = addDays(first, w * 7 + d);
      const key = isoDay(day);
      const n = activity.get(key)?.reviews ?? 0;
      week.push({ key, value: n, future: key > today, label: date(day, { weekday: 'short', day: 'numeric', month: 'long' }), tip: <span>{t('stats.tip_reviews', { count: n })}</span> });
    }
    // a month name where the month starts; skipped when it would run into the previous one (needs ~3 columns)
    const m = addDays(first, w * 7).getMonth();
    const fits = w - lastLabel >= 3 && (w > 0 || addDays(first, 14).getMonth() === m);
    months.push(m !== lastMonth && fits ? date(addDays(first, w * 7), { month: 'short' }) : '');
    if (months[w]) lastLabel = w;
    lastMonth = m;
    weeks.push(week);
  }
  const rowLabels = [0, 1, 2, 3, 4, 5, 6].map((i) => (i % 2 === 0 ? date(addDays(monday, i), { weekday: 'short' }) : ''));
  return (
    <section className="card">
      <div className="card-head"><h2>{t('stats.calendar')}</h2><span className="muted small">{t('stats.calendar_hint')}</span></div>
      <Heatmap weeks={weeks} rowLabels={rowLabels} monthLabels={months} ariaLabel={t('stats.calendar')} less={t('stats.less')} more={t('stats.more')} />
    </section>
  );
}

function Forecast() {
  const { t } = useTranslation();
  const { date, parse } = useFormat();
  const cards = useCardsList();
  if (!cards) return null;
  const days = forecast(cards, 14);
  const bars = days.map((d, i) => {
    const day = parse(d.day);
    return {
      key: d.day, value: d.due, strong: i === 0,
      label: i === 0 ? t('stats.today_due') : date(day, { day: 'numeric', month: 'short' }),
      tip: <span>{date(day, { weekday: 'long', day: 'numeric', month: 'long' })} · {t('stats.tip_due', { count: d.due })}</span>,
    };
  });
  return (
    <section className="card">
      <div className="card-head"><h2>{t('stats.forecast')}</h2></div>
      <p className="muted small chart-note">{t('stats.forecast_hint')}</p>
      <BarChart bars={bars} height={140} ariaLabel={t('stats.forecast')} ticks={(i) => i % 7 === 0 || i === 13} />
    </section>
  );
}

function Hardest() {
  const { t } = useTranslation();
  const v = useStoreVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => hardest(allEntries(), allReviews().values()), [v]);
  return (
    <section className="card">
      <div className="card-head"><h2>{t('stats.hardest')}</h2></div>
      <p className="muted small chart-note">{t('stats.hardest_hint')}</p>
      {list.length === 0 ? <p className="muted">{t('stats.nothing_hard')}</p> : (
        <ol className="hard-list">
          {list.map((h) => (
            <li key={h.entry.id}>
              <Link to={`/dictionary/${h.entry.id}`}>
                <span className="hard-text"><strong>{h.entry.text_en}</strong><span className="muted">{h.entry.translations.join(', ')}</span></span>
                <span className="hard-count">{t('stats.again', { again: h.again, answers: h.answers })}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function StatsPage() {
  const { t } = useTranslation();
  const activity = useActivity();
  const entries = useEntries();
  const statuses = entries.data?.statuses;
  if (!activity || !statuses) return <div className="page"><h1 className="page-title">{t('nav.stats')}</h1></div>;
  const empty = activity.size === 0;
  return (
    <div className="page stats">
      <h1 className="page-title">{t('nav.stats')}</h1>
      {empty ? <section className="card"><p className="muted">{t('stats.empty')}</p></section> : (
        <>
          <Tiles activity={activity} statuses={statuses} />
          <Activity activity={activity} />
          <div className="stats-grid">
            <Calendar activity={activity} />
            <section className="card">
              <div className="card-head"><h2>{t('stats.progress')}</h2></div>
              <SplitBar parts={(['new', 'learning', 'learned'] as const).map((k) => ({ key: k, label: t(`stats.status.${k}`), value: statuses[k] }))} />
            </section>
            <Forecast />
            <Hardest />
          </div>
        </>
      )}
    </div>
  );
}
