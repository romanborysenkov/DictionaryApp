// Checking a typed answer against the accepted ones.

export type { Strictness } from '../settings/model';
import type { Strictness } from '../settings/model';
export type Verdict = { result: 'correct' | 'typo' | 'wrong'; matched: string };

// Case, outer spaces, repeated spaces, punctuation at the edges, apostrophe styles and ё don't matter in any mode.
export function normalize(s: string) {
  return s.toLowerCase().normalize('NFC').replace(/[’ʼ`´]/g, "'").replace(/ё/g, 'е')
    .replace(/\s+/g, ' ').trim().replace(/^[\s.,!?;:"«»()-]+|[\s.,!?;:"«»()-]+$/g, '');
}

// Lenient mode also ignores a leading "to " / "a " / "an " / "the ", text in brackets and "щось/когось" style fillers.
function loosen(s: string) {
  return normalize(s.replace(/\([^)]*\)/g, ' '))
    .replace(/^(to|a|an|the)\s+/, '')
    .replace(/\b(sth|smth|smb|sb|someone|something|somebody)\b/g, '')
    .replace(/(^|\s)(щось|когось|чогось|комусь|чимось|кимось)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function distance(a: string, b: string) {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Typos allowed for an answer of this length: none for short words, then 1, 2 for long ones. */
export const allowedTypos = (len: number) => (len < 4 ? 0 : len < 9 ? 1 : 2);

export function check(input: string, accepted: string[], mode: Strictness): Verdict {
  const given = normalize(input);
  if (!given) return { result: 'wrong', matched: accepted[0] ?? '' };
  // Outside exact mode a leading "to " of an English verb is optional.
  const prep = mode === 'lenient' ? loosen : mode === 'typos' ? (x: string) => normalize(x).replace(/^to\s+/, '') : normalize;
  const g = prep(input);
  for (const a of accepted) if (prep(a) === g || normalize(a) === given) return { result: 'correct', matched: a };
  if (mode !== 'exact') {
    let best: { a: string; d: number } | null = null;
    for (const a of accepted) {
      const p = prep(a);
      const d = distance(g, p);
      if (d <= allowedTypos(p.length) && (!best || d < best.d)) best = { a, d };
    }
    if (best) return { result: 'typo', matched: best.a };
  }
  return { result: 'wrong', matched: accepted[0] ?? '' };
}

/** Marks where the typed text differs from the right one: for showing the fix letter by letter. */
export function diff(typed: string, right: string): { ch: string; wrong: boolean }[] {
  const a = normalize(typed);
  const b = right;
  const nb = normalize(b);
  // Align by edit distance, then mark the letters of the right answer that the typed one missed or changed.
  const n = a.length, m = nb.length;
  const dp = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === nb[j - 1] ? 0 : 1));
  const wrong = new Array<boolean>(m).fill(false);
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + (a[i - 1] === nb[j - 1] ? 0 : 1)) { wrong[j - 1] = a[i - 1] !== nb[j - 1]; i--; j--; }
    else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) { wrong[j - 1] = true; j--; }
    else i--;
  }
  // normalize() keeps length for letters, so map back onto the original right answer when lengths agree.
  const shown = b.length === nb.length ? b : nb;
  return [...shown].map((ch, k) => ({ ch, wrong: wrong[k] ?? false }));
}
