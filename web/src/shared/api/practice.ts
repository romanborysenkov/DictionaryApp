// Practice data from the local store: cards, and answers queued for the server.
import type { CardMemory } from '../practice/fsrs';
import { addReview, getState, sync, type Card, type ReviewOp } from '../local/store';
import { useCardsList } from '../local/hooks';

export type { Card };
export type PracticeMode = ReviewOp['mode'];
export type Review = ReviewOp & { card: CardMemory };

export const useCards = () => { const data = useCardsList(); return { data, isError: false }; };
export const saveReview = (r: Review) => addReview(r);
export const flushReviews = () => sync().then(() => getState().pending === 0);
export const pendingReviews = () => getState().pending;
/** Kept for the callers: the local store updates every view by itself. */
export const useRefreshPractice = () => () => undefined;
