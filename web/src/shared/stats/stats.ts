// Statistics counted on the device from local data (entries, cards, the answer log), so they work offline and include
// answers not yet sent. Days are the browser's local days.

import type { Card, LocalEntry, Review } from '../local/store';
import type { GoalKind } from '../settings/model';

const DAY = 86_400_000;

/** "2026-03-07": a local calendar day, sortable. */
export function isoDay(d: Date | number | string) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

/** Local midnight `n` days after `d` (negative: before). Steps by calendar days, so DST changes do not drift. */
export function addDays(d: Date, n: number) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return x;
}

export type Day = { day: string; reviews: number; correct: number; ms: number; added: number };
const emptyDay = (day: string): Day => ({ day, reviews: 0, correct: 0, ms: 0, added: 0 });

/** Activity per local day (only days with something). */
export function dailyActivity(entries: Iterable<LocalEntry>, reviews: Iterable<Review>): Map<string, Day> {
  const days = new Map<string, Day>();
  const at = (key: string) => { let d = days.get(key); if (!d) { d = emptyDay(key); days.set(key, d); } return d; };
  for (const r of reviews) {
    const d = at(isoDay(r.reviewed_at));
    d.reviews++;
    if (r.rating > 1) d.correct++;
    d.ms += Math.min(r.duration_ms, 5 * 60_000); // a card left open for an hour is not an hour of study
  }
  for (const e of entries) at(isoDay(e.created_at)).added++;
  return days;
}

/** `count` days ending today, oldest first, with empty days filled in. */
export function lastDays(days: Map<string, Day>, count: number, now = new Date()): Day[] {
  const out: Day[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const key = isoDay(addDays(now, -i));
    out.push(days.get(key) ?? emptyDay(key));
  }
  return out;
}

export const goalValue = (d: Day, kind: GoalKind) =>
  kind === 'new' ? d.added : kind === 'reviews' ? d.reviews : Math.floor(d.ms / 60_000);

const active = (d: Day | undefined) => !!d && (d.reviews > 0 || d.added > 0);

/**
 * Streak of days in a row with any study (an answer or a new word). Today not done yet does not break it: the
 * current streak then counts up to yesterday.
 */
export function streaks(days: Map<string, Day>, now = new Date()) {
  let current = 0;
  let cursor = active(days.get(isoDay(now))) ? now : addDays(now, -1);
  while (active(days.get(isoDay(cursor)))) { current++; cursor = addDays(cursor, -1); }

  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const key of [...days.keys()].filter((k) => active(days.get(k))).sort()) {
    const [y, m, d] = key.split('-').map(Number);
    const yesterday = isoDay(new Date(y, m - 1, d - 1));
    run = prev === yesterday ? run + 1 : 1;
    best = Math.max(best, run);
    prev = key;
  }
  return { current, best: Math.max(best, current), todayDone: active(days.get(isoDay(now))) };
}

/** Cards coming due on each of the next `count` days; overdue cards count for today. */
export function forecast(cards: Iterable<Card>, count: number, now = new Date()) {
  const out = Array.from({ length: count }, (_, i) => ({ day: isoDay(addDays(now, i)), due: 0 }));
  const index = new Map(out.map((d, i) => [d.day, i]));
  const today = addDays(now, 0).getTime();
  for (const c of cards) {
    const t = new Date(c.due).getTime();
    const i = t < today + DAY ? 0 : index.get(isoDay(t));
    if (i !== undefined) out[i].due++;
  }
  return out;
}

export type Hard = { entry: LocalEntry; again: number; answers: number };

/** Entries answered "again" (wrong) most often, among those still in the dictionary. */
export function hardest(entries: Map<string, LocalEntry>, reviews: Iterable<Review>, limit = 8): Hard[] {
  const by = new Map<string, { again: number; answers: number }>();
  for (const r of reviews) {
    const s = by.get(r.entry_id) ?? { again: 0, answers: 0 };
    s.answers++;
    if (r.rating === 1) s.again++;
    by.set(r.entry_id, s);
  }
  return [...by.entries()]
    .filter(([id, s]) => s.again > 0 && entries.has(id))
    .map(([id, s]) => ({ entry: entries.get(id)!, ...s }))
    .sort((a, b) => b.again - a.again || b.again / b.answers - a.again / a.answers || a.entry.text_en.localeCompare(b.entry.text_en))
    .slice(0, limit);
}

/** Share of answers that were not "again" over the last `days` days (null without answers). */
export function accuracy(days: Day[]) {
  const reviews = days.reduce((n, d) => n + d.reviews, 0);
  return reviews ? days.reduce((n, d) => n + d.correct, 0) / reviews : null;
}
