import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Entry, EntryList, Kind, Status } from '../api/types';
import { KINDS } from '../api/types';
import { allCards, allEntries, allReviews, derive, getState, getVersion, subscribe, type Card } from './store';
import { dailyActivity, type Day } from '../stats/stats';

export const useStoreVersion = () => useSyncExternalStore(subscribe, getVersion);
export const useSyncState = () => { useStoreVersion(); return getState(); };

export type EntryFilters = { q?: string; kind?: Kind | ''; tag?: string; status?: Status | ''; limit?: number };

const fold = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

/** All live entries with status and progress, newest first. Recomputed when the store changes. */
export function useAllEntries(): Entry[] | undefined {
  const v = useStoreVersion();
  return useMemo(() => {
    if (!getState().ready) return undefined;
    return [...allEntries().values()].map(derive)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
}

// Same shape and rules as GET /entries: search in English and translations, filters, counts over the whole dictionary.
export function useEntries(f: EntryFilters = {}): { data: EntryList | undefined; isSuccess: boolean; isError: boolean } {
  const all = useAllEntries();
  const data = useMemo(() => {
    if (!all) return undefined;
    const q = fold(f.q?.trim() ?? '');
    const items = all.filter((e) =>
      (!q || fold(e.text_en).includes(q) || fold(e.translations.join(' ')).includes(q))
      && (!f.kind || e.kind === f.kind) && (!f.tag || e.tags.includes(f.tag)) && (!f.status || e.status === f.status));
    const counts = { all: all.length } as EntryList['counts'];
    for (const k of KINDS) counts[k] = all.filter((e) => e.kind === k).length;
    const statuses = { new: 0, learning: 0, learned: 0 } as EntryList['statuses'];
    for (const e of all) statuses[e.status]++;
    const tags = [...new Set(all.flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b));
    return { items: f.limit ? items.slice(0, f.limit) : items, total: items.length, counts, statuses, tags };
  }, [all, f.q, f.kind, f.tag, f.status, f.limit]);
  return { data, isSuccess: !!data, isError: false };
}

export function useEntry(id: string | undefined): { data: Entry | undefined; isError: boolean } {
  const v = useStoreVersion();
  return useMemo(() => {
    const ready = getState().ready;
    const e = id ? allEntries().get(id) : undefined;
    return { data: e ? derive(e) : undefined, isError: ready && !e };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, id]);
}

export function useCardsList(): Card[] | undefined {
  const v = useStoreVersion();
  return useMemo(() => (getState().ready ? [...allCards().values()] : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [v]);
}

/** Activity per local day (answers, correct answers, time, added entries), recomputed when the store changes. */
export function useActivity(): Map<string, Day> | undefined {
  const v = useStoreVersion();
  return useMemo(() => (getState().ready ? dailyActivity(allEntries().values(), allReviews().values()) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [v]);
}

/** A local action with the parts of useMutation the pages use. */
export function useAction<V, R>(fn: (v: V) => Promise<R>) {
  const [s, setS] = useState<{ isPending: boolean; isError: boolean; isSuccess: boolean; error: unknown; data: R | undefined }>(
    { isPending: false, isError: false, isSuccess: false, error: null, data: undefined });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const mutateAsync = useCallback(async (v: V) => {
    setS({ isPending: true, isError: false, isSuccess: false, error: null, data: undefined });
    try {
      const data = await fnRef.current(v);
      setS({ isPending: false, isError: false, isSuccess: true, error: null, data });
      return data;
    } catch (error) {
      setS({ isPending: false, isError: true, isSuccess: false, error, data: undefined });
      throw error;
    }
  }, []);
  const mutate = useCallback((v: V, opts?: { onSuccess?: (r: R) => void }) => {
    mutateAsync(v).then((r) => opts?.onSuccess?.(r), () => undefined);
  }, [mutateAsync]);
  const reset = useCallback(() => setS({ isPending: false, isError: false, isSuccess: false, error: null, data: undefined }), []);
  return { ...s, mutate, mutateAsync, reset };
}
