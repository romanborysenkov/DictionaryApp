// Ready-made sets are loaded on demand (one separate chunk), then turned into dictionary entries.
import { useEffect, useState } from 'react';
import type { EntryInput, Kind } from '../shared/api/types';
import type { RowKind, SetRow, WordSet } from './data';

export type { WordSet };

let cache: Promise<WordSet[]> | null = null;
export const loadSets = () => (cache ??= import('./data').then((m) => m.SETS));

export function useSets(): { sets: WordSet[] | undefined; failed: boolean } {
  const [sets, setSets] = useState<WordSet[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadSets().then((s) => { if (live) setSets(s); }, () => { cache = null; if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  return { sets, failed };
}

const KIND: Record<RowKind, Kind> = { w: 'word', p: 'phrase', pv: 'phrasal_verb', i: 'idiom' };
const POS: Record<string, string> = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb', conj: 'conjunction', prep: 'preposition', '': '' };

export const rowText = (r: SetRow) => r[0];

export function rowToEntry(set: WordSet, r: SetRow, tag: boolean): Partial<EntryInput> {
  const [en, uk, kind, pos, transcription, exEn, exUk] = r;
  return {
    kind: KIND[kind], text_en: en, translations: uk.split(';').map((s) => s.trim()).filter(Boolean),
    transcription, part_of_speech: POS[pos] ?? '', examples: exEn ? [{ en: exEn, uk: exUk }] : [],
    level: set.level, tags: tag ? [set.tag] : [],
  };
}
