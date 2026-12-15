import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from './client';
import type { Direction } from './types';
import type { CardMemory, Rating } from '../practice/fsrs';

export type Card = CardMemory & { entry_id: string; direction: Direction; created_at: string };
export type PracticeMode = 'flashcard' | 'type' | 'choice' | 'listen';

export type Review = {
  id: string;
  entry_id: string;
  direction: Direction;
  rating: Rating;
  mode: PracticeMode;
  reviewed_at: string;
  duration_ms: number;
  card: CardMemory;
};

export const useCards = () =>
  useQuery({ queryKey: ['cards'], queryFn: () => api<{ items: Card[] }>('/cards').then((r) => r.items) });

// Answers wait in localStorage until the server has them, so a dropped connection loses nothing.
const OUTBOX = 'dict.outbox';
const readOutbox = (): Review[] => {
  try { return JSON.parse(localStorage.getItem(OUTBOX) ?? '[]') as Review[]; } catch { return []; }
};
const writeOutbox = (items: Review[]) => {
  if (items.length) localStorage.setItem(OUTBOX, JSON.stringify(items));
  else localStorage.removeItem(OUTBOX);
};
export const pendingReviews = () => readOutbox().length;

let flushing: Promise<boolean> | null = null;

/** Sends waiting answers. Resolves true when nothing is left waiting. */
export function flushReviews(): Promise<boolean> {
  if (!flushing) flushing = sendAll().finally(() => { flushing = null; });
  return flushing;
}

async function sendAll(): Promise<boolean> {
  for (;;) {
    const batch = readOutbox().slice(0, 500);
    if (!batch.length) return true;
    try {
      await api('/reviews', { method: 'POST', body: { items: batch } });
    } catch (e) {
      // The server refused the data itself: drop it, or it would block every later answer.
      const dataError = e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 403, 408, 429].includes(e.status);
      if (!dataError) return false;
    }
    const sent = new Set(batch.map((r) => r.id));
    writeOutbox(readOutbox().filter((r) => !sent.has(r.id)));
  }
}

export function saveReview(r: Review) {
  writeOutbox([...readOutbox(), r]);
  return flushReviews();
}

/** After a session: refresh what depends on card states. */
export function useRefreshPractice() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['cards'] });
    void qc.invalidateQueries({ queryKey: ['entries'] });
    void qc.invalidateQueries({ queryKey: ['entry'] });
  };
}
