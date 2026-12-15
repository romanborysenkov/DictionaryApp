// FSRS-5 spaced repetition scheduler (https://github.com/open-spaced-repetition), default parameters.
// Runs on the client so practice works offline; the server stores the resulting card state.
//
// Stability S: days until the chance of recall falls to 90%. Difficulty D: 1..10.
// Ratings: 1 again (forgot), 2 hard, 3 good, 4 easy.

export type Rating = 1 | 2 | 3 | 4;
export type CardState = 'learning' | 'review' | 'relearning';

export type CardMemory = {
  state: CardState;
  stability: number;
  difficulty: number;
  due: string;         // ISO time
  last_review: string; // ISO time
  reps: number;
  lapses: number;
};

const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925,
  1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];
const DECAY = -0.5;
const FACTOR = 19 / 81; // so that R(S, S) = 0.9
const DAY = 86_400_000;
export const RETENTION = 0.9;
export const MAX_INTERVAL_DAYS = 36500;
export const RELEARN_MINUTES = 10; // a forgotten card comes back this soon

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Chance of recall after `days` with stability `s`. */
export const retrievability = (days: number, s: number) => Math.pow(1 + (FACTOR * days) / s, DECAY);

const initStability = (g: Rating) => Math.max(W[g - 1], 0.1);
const initDifficulty = (g: Rating) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);

function nextDifficulty(d: number, g: Rating) {
  const delta = -W[6] * (g - 3);
  const damped = d + (delta * (10 - d)) / 9;
  return clamp(W[7] * initDifficulty(4) + (1 - W[7]) * damped, 1, 10);
}

function recallStability(d: number, s: number, r: number, g: Rating) {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy);
}

function forgetStability(d: number, s: number, r: number) {
  const f = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r));
  return Math.min(f, s / Math.exp(W[17] * W[18]));
}

// A second answer on the same day.
const shortTermStability = (s: number, g: Rating) => s * Math.exp(W[17] * (g - 3 + W[18]));

/** Days until the next review for a stability, at the target retention. */
export function intervalDays(s: number) {
  const days = (s / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1);
  return clamp(Math.round(days), 1, MAX_INTERVAL_DAYS);
}

/** The card after an answer. `card` is undefined for a card never answered before. */
export function schedule(card: CardMemory | undefined, g: Rating, now = new Date()): CardMemory {
  let s: number;
  let d: number;
  if (!card) {
    s = initStability(g);
    d = initDifficulty(g);
  } else {
    const elapsed = (now.getTime() - new Date(card.last_review).getTime()) / DAY;
    d = nextDifficulty(card.difficulty, g);
    if (elapsed < 1) s = shortTermStability(card.stability, g);
    else {
      const r = retrievability(elapsed, card.stability);
      s = g === 1 ? forgetStability(card.difficulty, card.stability, r) : recallStability(card.difficulty, card.stability, r, g);
    }
  }
  s = clamp(s, 0.01, MAX_INTERVAL_DAYS);

  const wasReview = card?.state === 'review';
  const forgot = g === 1;
  const state: CardState = forgot ? (wasReview || card?.state === 'relearning' ? 'relearning' : 'learning') : 'review';
  const due = forgot ? new Date(now.getTime() + RELEARN_MINUTES * 60_000) : new Date(now.getTime() + intervalDays(s) * DAY);
  return {
    state, stability: s, difficulty: d, due: due.toISOString(), last_review: now.toISOString(),
    reps: (card?.reps ?? 0) + 1, lapses: (card?.lapses ?? 0) + (forgot && wasReview ? 1 : 0),
  };
}

/** What each rating would lead to: for the labels under the rating buttons. */
export function preview(card: CardMemory | undefined, now = new Date()) {
  return ([1, 2, 3, 4] as Rating[]).map((g) => ({ rating: g, due: new Date(schedule(card, g, now).due) }));
}

/** Learned = remembered for three weeks or more (same rule as the server's entry status). */
export const LEARNED_STABILITY = 21;
