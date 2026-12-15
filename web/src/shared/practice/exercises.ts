// Material for the sentence modes, taken from an entry's first example.
import type { Entry } from '../api/types';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Forms of one English word: work → works, worked, working; make → making; try → tried; stop → stopped.
function wordForms(w: string) {
  const x = esc(w);
  const forms = [`${x}(?:s|es|ed|d|ing|er|est)?`];
  if (/e$/i.test(w) && w.length > 2) forms.push(`${esc(w.slice(0, -1))}(?:ing|ed|er|est)`);
  if (/[^aeiou]y$/i.test(w)) forms.push(`${esc(w.slice(0, -1))}(?:ied|ies|ier|iest|ily)`);
  if (/[^aeiou][aeiou][bdgklmnprt]$/i.test(w)) forms.push(`${x}${esc(w.slice(-1))}(?:ed|ing|er)`);
  return `(?:${forms.join('|')})`;
}

export type Cloze = { before: string; answer: string; after: string; hint: string };

/**
 * The example sentence with the entry cut out. The answer is the form used in the sentence (a verb may be "worked").
 * Only the first word of a phrase may change its form ("gets on my nerves" for "get on my nerves").
 */
export function clozeOf(e: Entry): Cloze | null {
  const x = e.examples[0];
  const words = e.text_en.trim().split(/\s+/);
  if (!x?.en || !words[0] || e.text_en.length > 40) return null;
  const body = [wordForms(words[0]), ...words.slice(1).map(esc)].join('\\s+');
  const m = new RegExp(`(?<![\\p{L}'’])${body}(?![\\p{L}])`, 'iu').exec(x.en);
  if (!m) return null;
  return { before: x.en.slice(0, m.index), answer: m[0], after: x.en.slice(m.index + m[0].length), hint: x.uk };
}

export type Build = { tokens: string[]; prompt: string; sentence: boolean };

/** Words to put in order: the example sentence (3–14 words), or the entry itself if it is a phrase. */
export function buildOf(e: Entry): Build | null {
  const x = e.examples[0];
  const tokens = (s: string) => s.trim().replace(/[.!?]+$/, '').split(/\s+/).filter(Boolean);
  if (x?.en && x.uk) {
    const t = tokens(x.en);
    if (t.length >= 3 && t.length <= 14) return { tokens: t, prompt: x.uk, sentence: true };
  }
  const t = tokens(e.text_en);
  if (t.length >= 2 && t.length <= 14) return { tokens: t, prompt: e.translations[0] ?? '', sentence: false };
  return null;
}

/** For comparing word tiles: case and punctuation around a word don't matter. */
export const tokenKey = (s: string) => s.toLowerCase().replace(/[’ʼ]/g, "'").replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');
