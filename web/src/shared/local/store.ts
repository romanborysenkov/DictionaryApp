// Local-first data: the dictionary and practice cards live in IndexedDB and in memory; every change is made here first
// and queued for the server (outbox); sync() sends the queue and pulls what changed elsewhere. So the app works the
// same offline, and changes from another device arrive on the next sync.

import { ApiError, api } from '../api/client';
import type { Entry, EntryInput, Status, Progress, Direction } from '../api/types';
import type { CardMemory } from '../practice/fsrs';
import { LEARNED_STABILITY } from '../practice/fsrs';
import { deleteDb, getAll, getMeta, openDb, write, type Write } from './db';
import { kv } from '../kv';

export type LocalEntry = Omit<Entry, 'status' | 'progress'>;
export type Card = CardMemory & { entry_id: string; direction: Direction; created_at: string };
type StoredCard = Card & { key: string };
export type ReviewOp = {
  id: string; entry_id: string; direction: Direction; rating: 1 | 2 | 3 | 4; mode: 'flashcard' | 'type' | 'choice' | 'listen' | 'pairs' | 'build' | 'cloze';
  reviewed_at: string; duration_ms: number; card: CardMemory;
};
/** One answer as kept for statistics (the card state is not needed there). */
export type Review = Omit<ReviewOp, 'card'>;
type Op =
  | { seq?: number; id: string; type: 'entry_put'; entry: EntryInput & { id: string } }
  | { seq?: number; id: string; type: 'entry_delete'; entry_id: string }
  | { seq?: number; id: string; type: 'review'; review: ReviewOp };

export type SyncState = {
  ready: boolean;
  online: boolean;
  syncing: boolean;
  pending: number;
  lastSyncAt: number | null;
  error: 'network' | 'server' | null;
  problems: Map<string, string>; // entry id → why the server refused it
};

const cardKey = (entryId: string, d: Direction) => `${entryId}:${d}`;

let db: IDBDatabase | null = null;
let userId: string | null = null;
let entries = new Map<string, LocalEntry>();
let cards = new Map<string, Card>();
let reviews = new Map<string, Review>();
let outbox: Op[] = [];
let cursor = 0;
let state: SyncState = { ready: false, online: navigator.onLine, syncing: false, pending: 0, lastSyncAt: null, error: null, problems: new Map() };
let version = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let interval: ReturnType<typeof setInterval> | undefined;
let running: Promise<void> | null = null;

function notify() {
  version++;
  state = { ...state, pending: outbox.length };
  for (const l of listeners) l();
}

export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getVersion = () => version;
export const getState = () => state;
export const allEntries = () => entries;
export const allCards = () => cards;
export const allReviews = () => reviews;

/** Learning status and per-direction progress, from the cards (the same rule as the server). */
export function derive(e: LocalEntry): Entry {
  const progress: Progress[] = [];
  for (const d of ['en_uk', 'uk_en'] as Direction[]) {
    const c = cards.get(cardKey(e.id, d));
    if (c) progress.push({ direction: d, state: c.state, stability: c.stability, reps: c.reps, lapses: c.lapses, due: c.due });
  }
  const status: Status = progress.length === 0 ? 'new'
    : progress.length === 2 && progress.every((p) => p.state === 'review' && p.stability >= LEARNED_STABILITY) ? 'learned' : 'learning';
  return { ...e, status, progress };
}

const strip = (e: Entry | LocalEntry): LocalEntry => {
  const { status: _s, progress: _p, ...rest } = e as Entry;
  void _s; void _p;
  return rest;
};

const toInput = (e: LocalEntry): EntryInput & { id: string } => ({
  id: e.id, kind: e.kind, text_en: e.text_en, translations: e.translations, transcription: e.transcription,
  part_of_speech: e.part_of_speech, examples: e.examples, notes: e.notes, level: e.level, image_id: e.image_id, tags: e.tags,
});

// ——— lifecycle ———

export async function start(uid: string) {
  if (userId === uid && db) return;
  stop();
  userId = uid;
  const d = await openDb(uid);
  if (userId !== uid) { d.close(); return; }
  db = d;
  const [es, cs, rs, ops, cur, problems] = await Promise.all([
    getAll<LocalEntry>(d, 'entries'), getAll<StoredCard>(d, 'cards'), getAll<Review>(d, 'reviews'), getAll<Op>(d, 'outbox'),
    getMeta<number>(d, 'cursor'), getMeta<[string, string][]>(d, 'problems'),
  ]);
  entries = new Map(es.map((e) => [e.id, e]));
  cards = new Map(cs.map(({ key, ...c }) => [key, c]));
  reviews = new Map(rs.map((r) => [r.id, r]));
  outbox = ops.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  cursor = cur ?? 0;
  state = { ...state, ready: true, online: navigator.onLine, problems: new Map(problems ?? []) };
  await adoptOldOutbox();
  notify();
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisible);
  interval = setInterval(() => { if (document.visibilityState === 'visible') void sync(); }, 60_000);
  void sync();
}

export function stop() {
  clearTimeout(timer);
  clearInterval(interval);
  window.removeEventListener('online', onOnline);
  window.removeEventListener('offline', onOffline);
  document.removeEventListener('visibilitychange', onVisible);
  db?.close();
  db = null;
  userId = null;
  entries = new Map();
  cards = new Map();
  reviews = new Map();
  outbox = [];
  cursor = 0;
  state = { ...state, ready: false, syncing: false, lastSyncAt: null, error: null, problems: new Map() };
  notify();
}

/** Sign-out: forget this user's local data. */
export async function wipe() {
  const uid = userId;
  stop();
  if (uid) await deleteDb(uid);
}

const onOnline = () => { state = { ...state, online: true }; notify(); void sync(); };
const onOffline = () => { state = { ...state, online: false }; notify(); };
const onVisible = () => { if (document.visibilityState === 'visible') void sync(); };

// Answers queued by the previous version of the app (localStorage) move into the outbox.
async function adoptOldOutbox() {
  const raw = kv.get('dict.outbox');
  if (!raw) return;
  try {
    const old = JSON.parse(raw) as ReviewOp[];
    await enqueue(old.map((r) => ({ id: crypto.randomUUID(), type: 'review' as const, review: r })), old.map((r) => ({ store: 'reviews' as const, put: asLogged(r) })));
    for (const r of old) reviews.set(r.id, asLogged(r));
  } catch { /* unreadable: drop it */ }
  kv.remove('dict.outbox');
}

// ——— local changes ———

async function enqueue(ops: Op[], writes: Write[]) {
  if (!db) throw new Error('local store is closed');
  // seq comes from IndexedDB's key generator; keep memory in the same order by assigning on write
  const tx = db.transaction([...new Set<string>(['outbox', ...writes.map((w) => w.store)])], 'readwrite');
  for (const w of writes) {
    const s = tx.objectStore(w.store);
    if ('clear' in w) s.clear();
    else if ('put' in w) s.put(w.put);
    else if ('delete' in w) s.delete(w.delete);
    else s.put(w.value, w.key);
  }
  const box = tx.objectStore('outbox');
  for (const op of ops) {
    const req = box.add(op);
    req.onsuccess = () => { op.seq = req.result as number; };
  }
  await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  outbox.push(...ops);
  notify();
  scheduleSync();
}

export function scheduleSync(ms = 800) {
  clearTimeout(timer);
  timer = setTimeout(() => void sync(), ms);
}

export class DuplicateError extends ApiError {
  constructor(public text: string) { super(409, 'duplicate', `«${text}» вже є у словнику`); }
}

/** The live entry with this English text (any case), other than `exceptId`. */
export function findByText(text: string, exceptId?: string) {
  const t = text.trim().toLowerCase();
  for (const e of entries.values()) if (e.id !== exceptId && e.text_en.toLowerCase() === t) return e;
  return undefined;
}

/** Creates or replaces entries. Throws DuplicateError for a single entry whose text is taken. */
export async function putEntries(list: LocalEntry[]) {
  if (list.length === 1) {
    const dup = findByText(list[0].text_en, list[0].id);
    if (dup) throw new DuplicateError(list[0].text_en);
  }
  const problems = new Map(state.problems);
  for (const e of list) { entries.set(e.id, e); problems.delete(e.id); }
  state = { ...state, problems };
  await enqueue(
    list.map((e) => ({ id: crypto.randomUUID(), type: 'entry_put' as const, entry: toInput(e) })),
    [...list.map((e) => ({ store: 'entries' as const, put: e })), { store: 'meta', key: 'problems', value: [...problems] }],
  );
}

export async function deleteEntry(id: string) {
  entries.delete(id);
  const writes: Write[] = [{ store: 'entries', delete: id }];
  for (const d of ['en_uk', 'uk_en'] as Direction[]) {
    if (cards.delete(cardKey(id, d))) writes.push({ store: 'cards', delete: cardKey(id, d) });
  }
  if (state.problems.has(id)) {
    const problems = new Map(state.problems);
    problems.delete(id);
    state = { ...state, problems };
    writes.push({ store: 'meta', key: 'problems', value: [...problems] });
  }
  await enqueue([{ id: crypto.randomUUID(), type: 'entry_delete', entry_id: id }], writes);
}

const asLogged = ({ card: _card, ...r }: ReviewOp): Review => { void _card; return r; };

export async function addReview(r: ReviewOp) {
  const key = cardKey(r.entry_id, r.direction);
  const before = cards.get(key);
  const card: Card = { ...r.card, entry_id: r.entry_id, direction: r.direction, created_at: before?.created_at ?? r.reviewed_at };
  cards.set(key, card);
  reviews.set(r.id, asLogged(r));
  await enqueue([{ id: r.id, type: 'review', review: r }], [{ store: 'cards', put: { ...card, key } }, { store: 'reviews', put: asLogged(r) }]);
}

// ——— sync ———

/** Sends the queue, then pulls changes. One at a time; a call during a sync waits for it. */
export function sync(): Promise<void> {
  if (!running) running = runSync().finally(() => { running = null; });
  return running;
}

async function runSync() {
  if (!db) return;
  const myDb = db;
  state = { ...state, syncing: true };
  notify();
  try {
    await push(myDb);
    await pull(myDb);
    if (db === myDb) state = { ...state, lastSyncAt: Date.now(), error: null, online: true };
  } catch (e) {
    if (db === myDb) state = { ...state, error: e instanceof ApiError && e.code === 'network' ? 'network' : 'server', online: !(e instanceof ApiError && e.code === 'network') && navigator.onLine };
  } finally {
    state = { ...state, syncing: false };
    notify();
  }
}

type PushResult = { id: string; ok: boolean; code?: string; message?: string };

async function push(myDb: IDBDatabase) {
  while (outbox.length && db === myDb) {
    const batch = outbox.slice(0, 500);
    const body = { ops: batch.map(({ seq: _seq, ...op }) => { void _seq; return op; }) };
    const { results } = await api<{ results: PushResult[] }>('/sync/push', { method: 'POST', body });
    const byId = new Map(results.map((r) => [r.id, r]));
    const problems = new Map(state.problems);
    for (const op of batch) {
      if (op.type !== 'entry_put') continue;
      const r = byId.get(op.id);
      if (r && !r.ok) problems.set(op.entry.id, r.message || r.code || 'error');
      else problems.delete(op.entry.id);
    }
    const sent = new Set(batch.map((o) => o.seq));
    outbox = outbox.filter((o) => !sent.has(o.seq));
    state = { ...state, problems };
    await write(myDb, [...batch.map((o) => ({ store: 'outbox' as const, delete: o.seq! })), { store: 'meta', key: 'problems', value: [...problems] }]);
    notify();
  }
}

type PullPage = {
  reset: boolean; cursor: number; more: boolean; entries: (Entry | { id: string; deleted: true })[]; cards: Card[];
  reviews?: Review[]; // absent from servers older than stage 4
};

async function pull(myDb: IDBDatabase) {
  for (let guard = 0; guard < 1000 && db === myDb; guard++) {
    const page = await api<PullPage>(`/sync?since=${cursor}&limit=2000`);
    if (db !== myDb) return;
    const writes: Write[] = [];
    if (page.reset) {
      // the server does not know our cursor (restored database): take everything again, keep what is still queued
      const keep = new Set(outbox.flatMap((o) => (o.type === 'entry_put' ? [o.entry.id] : [])));
      for (const id of [...entries.keys()]) if (!keep.has(id)) entries.delete(id);
      cards = new Map();
      writes.push({ store: 'cards', clear: true });
      const queued = new Set(outbox.flatMap((o) => (o.type === 'review' ? [o.review.id] : [])));
      for (const id of [...reviews.keys()]) if (!queued.has(id)) reviews.delete(id);
      writes.push({ store: 'reviews', clear: true }, ...[...reviews.values()].map((r) => ({ store: 'reviews' as const, put: r })));
      for (const id of keep) writes.push({ store: 'entries', put: entries.get(id) });
      cursor = 0;
      await write(myDb, [{ store: 'entries', clear: true }, ...writes, { store: 'meta', key: 'cursor', value: 0 }]);
      continue;
    }
    // entries with changes still queued here keep the local version (ours is newer)
    const pendingIds = new Set(outbox.flatMap((o) => (o.type === 'entry_put' ? [o.entry.id] : o.type === 'entry_delete' ? [o.entry_id] : [])));
    for (const e of page.entries) {
      if (pendingIds.has(e.id)) continue;
      if ('deleted' in e) {
        entries.delete(e.id);
        writes.push({ store: 'entries', delete: e.id });
        for (const d of ['en_uk', 'uk_en'] as Direction[]) {
          if (cards.delete(cardKey(e.id, d))) writes.push({ store: 'cards', delete: cardKey(e.id, d) });
        }
      } else {
        const local = strip(e);
        entries.set(e.id, local);
        writes.push({ store: 'entries', put: local });
      }
    }
    for (const c of page.cards) {
      const key = cardKey(c.entry_id, c.direction);
      const mine = cards.get(key);
      if (mine && mine.last_review > c.last_review) continue;
      const card: Card = { entry_id: c.entry_id, direction: c.direction, state: c.state, stability: c.stability, difficulty: c.difficulty,
        due: c.due, last_review: c.last_review, reps: c.reps, lapses: c.lapses, created_at: c.created_at };
      cards.set(key, card);
      writes.push({ store: 'cards', put: { ...card, key } });
    }
    for (const r of page.reviews ?? []) {
      const review: Review = { id: r.id, entry_id: r.entry_id, direction: r.direction, rating: r.rating, mode: r.mode, reviewed_at: r.reviewed_at, duration_ms: r.duration_ms };
      reviews.set(r.id, review);
      writes.push({ store: 'reviews', put: review });
    }
    cursor = page.cursor;
    writes.push({ store: 'meta', key: 'cursor', value: cursor });
    await write(myDb, writes);
    if (page.entries.length || page.cards.length || page.reviews?.length) notify();
    if (!page.more) return;
  }
}
