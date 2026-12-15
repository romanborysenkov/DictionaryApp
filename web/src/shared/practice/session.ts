import type { Card, PracticeMode } from '../api/practice';
import type { Direction, Entry } from '../api/types';
import type { PracticeMode as ModeSetting, Settings } from '../settings/model';
import { startOfDay } from '../dates';
import { buildOf, clozeOf } from './exercises';

export type SessionItem = { key: string; entry: Entry; direction: Direction; mode: PracticeMode; isNew: boolean };

export type Plan = {
  due: number;        // cards waiting for review now
  fresh: number;      // new entries allowed today (quota left, limited by what exists)
  waitingNew: number; // new entries in the dictionary
  nextDue: Date | null;
};

const cardKey = (entryId: string, d: Direction) => `${entryId}:${d}`;

function shuffle<T>(xs: T[], rnd = Math.random) {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

type Ctx = { entries: Entry[]; cards: Card[]; settings: Settings; now?: Date };

// Which cards are due, and which entries are new. The second direction of a word opens the day after the first one
// was introduced: recognise it first, then produce it.
function analyse({ entries, cards, settings, now = new Date() }: Ctx) {
  const dirs = (['en_uk', 'uk_en'] as Direction[]).filter((d) => settings.study.directions[d]);
  const byKey = new Map(cards.map((c) => [cardKey(c.entry_id, c.direction), c]));
  const today = startOfDay(now).getTime();
  const firstSeen = new Map<string, number>();
  for (const c of cards) {
    const t = new Date(c.created_at).getTime();
    firstSeen.set(c.entry_id, Math.min(firstSeen.get(c.entry_id) ?? Infinity, t));
  }
  const introducedToday = [...firstSeen.values()].filter((t) => t >= today).length;

  const due: { entry: Entry; direction: Direction; at: number }[] = [];
  const newEntries: Entry[] = [];
  let nextDue: number | null = null;
  for (const e of entries) {
    const seen = firstSeen.get(e.id);
    if (seen === undefined) { newEntries.push(e); continue; }
    for (const d of dirs) {
      const c = byKey.get(cardKey(e.id, d));
      if (c) {
        const at = new Date(c.due).getTime();
        if (at <= now.getTime()) due.push({ entry: e, direction: d, at });
        else nextDue = nextDue === null ? at : Math.min(nextDue, at);
      } else if (seen < today) {
        due.push({ entry: e, direction: d, at: seen }); // the other direction, opened today
      }
    }
  }
  due.sort((a, b) => a.at - b.at);
  newEntries.sort((a, b) => a.created_at.localeCompare(b.created_at));
  const quota = Math.max(0, settings.study.newPerDay - introducedToday);
  return { dirs, due, newEntries, quota, nextDue, byKey };
}

export function plan(ctx: Ctx): Plan {
  const a = analyse(ctx);
  return { due: a.due.length, fresh: Math.min(a.quota, a.newEntries.length), waitingNew: a.newEntries.length, nextDue: a.nextDue ? new Date(a.nextDue) : null };
}

/** The mode for one card. A mode the entry has no material for falls back to typing the answer. */
function pickMode(setting: ModeSetting, x: { entry: Entry; direction: Direction; isNew: boolean }, entries: number, speech: boolean): PracticeMode {
  const { entry, direction, isNew } = x;
  switch (setting) {
    case 'listen': return direction === 'en_uk' ? 'listen' : 'type';
    case 'choice': return entries < 4 ? 'flashcard' : 'choice';
    case 'pairs': return entries < 2 ? 'flashcard' : 'pairs';
    case 'cloze': return clozeOf(entry) ? 'cloze' : 'type';
    case 'build': return buildOf(entry) ? 'build' : 'type';
    case 'flashcard': case 'type': return setting;
  }
  if (isNew) return 'flashcard'; // first meeting: see it whole
  const options: PracticeMode[] = ['flashcard', 'type', 'type'];
  if (entries >= 4) options.push('choice', 'choice');
  if (speech && direction === 'en_uk') options.push('listen');
  if (clozeOf(entry)) options.push('cloze', 'cloze');
  if (buildOf(entry)) options.push('build');
  return options[Math.floor(Math.random() * options.length)];
}

/** The pairs items from `pos` on that are shown on one board: up to 5 in a row, one per entry. */
export function pairsGroup(queue: SessionItem[], pos: number, max = 5): SessionItem[] {
  const group: SessionItem[] = [];
  const seen = new Set<string>();
  for (let i = pos; i < queue.length && group.length < max; i++) {
    const it = queue[i];
    if (it.mode !== 'pairs' || seen.has(it.entry.id)) break;
    seen.add(it.entry.id);
    group.push(it);
  }
  return group;
}

/**
 * A practice session: due cards first (oldest first), new entries mixed in evenly, at most sessionSize cards.
 * `ahead`: nothing is due, practise the cards that come due soonest instead.
 */
export function buildSession(ctx: Ctx & { mode: ModeSetting; speech: boolean; ahead?: boolean }): SessionItem[] {
  const a = analyse(ctx);
  const size = ctx.settings.study.sessionSize;
  const n = ctx.entries.length;
  const listenOnly = ctx.mode === 'listen';
  const dirOk = (d: Direction) => !listenOnly || d === 'en_uk';

  const due = a.due.filter((x) => dirOk(x.direction)).slice(0, size)
    .map((x) => ({ entry: x.entry, direction: x.direction, isNew: false }));
  const firstDir: Direction = a.dirs.includes('en_uk') ? 'en_uk' : 'uk_en';
  const fresh = (listenOnly && firstDir !== 'en_uk' ? [] : a.newEntries.slice(0, Math.min(a.quota, size - due.length)))
    .map((entry) => ({ entry, direction: firstDir, isNew: true }));

  let base = [...due];
  if (fresh.length) {
    // spread the new ones through the session
    const step = (due.length + fresh.length) / fresh.length;
    fresh.forEach((f, i) => base.splice(Math.min(base.length, Math.round(i * step + step / 2)), 0, f));
  }
  if (!base.length && ctx.ahead) {
    base = ctx.cards
      .filter((c) => a.dirs.includes(c.direction) && dirOk(c.direction))
      .sort((x, y) => x.due.localeCompare(y.due))
      .flatMap((c) => { const entry = ctx.entries.find((e) => e.id === c.entry_id); return entry ? [{ entry, direction: c.direction, isNew: false }] : []; })
      .slice(0, size);
    base = shuffle(base);
  }
  return base.map((x) => ({ key: cardKey(x.entry.id, x.direction), ...x, mode: pickMode(ctx.mode, x, n, ctx.speech) }));
}

/** Wrong answers for a multiple-choice question: other entries, preferring the same kind. */
export function distractors(entry: Entry, all: Entry[], direction: Direction, count = 3): string[] {
  const label = (e: Entry) => (direction === 'en_uk' ? e.translations[0] : e.text_en);
  const right = new Set((direction === 'en_uk' ? entry.translations : [entry.text_en]).map((s) => s.toLowerCase()));
  const pool = shuffle(all.filter((e) => e.id !== entry.id && !right.has(label(e).toLowerCase())));
  const same = pool.filter((e) => e.kind === entry.kind);
  const picked: string[] = [];
  for (const e of [...same, ...pool]) {
    const l = label(e);
    if (!picked.some((p) => p.toLowerCase() === l.toLowerCase())) picked.push(l);
    if (picked.length === count) break;
  }
  return picked;
}

export { shuffle, cardKey };
