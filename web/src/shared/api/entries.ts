// The dictionary, served from the local store (works offline; see shared/local/store.ts).
import { upload } from './client';
import type { Entry, EntryInput, BulkResult } from './types';
import { DuplicateError, deleteEntry, findByText, putEntries, type LocalEntry } from '../local/store';
import { allEntries } from '../local/store';
import { useAction, useEntries, useEntry, type EntryFilters } from '../local/hooks';
import { guessKind } from '../importText';
import { derive } from '../local/store';

export { useEntries, useEntry };
export type { EntryFilters };

function toLocal(input: Partial<EntryInput>, id: string, created?: string): LocalEntry {
  const now = new Date().toISOString();
  const text = (input.text_en ?? '').trim();
  return {
    id, kind: input.kind ?? guessKind(text), text_en: text,
    translations: [...new Set((input.translations ?? []).map((t) => t.trim()).filter(Boolean))].slice(0, 12),
    transcription: input.transcription ?? '', part_of_speech: input.part_of_speech ?? '',
    examples: (input.examples ?? []).filter((x) => x.en.trim()).slice(0, 10), notes: input.notes ?? '',
    level: input.level ?? null, image_id: input.image_id ?? null,
    tags: [...new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean))].slice(0, 20),
    created_at: created ?? now, updated_at: now,
  };
}

export function useSaveEntry() {
  return useAction(async ({ id, input }: { id?: string; input: EntryInput }): Promise<Entry> => {
    const existing = id ? allEntries().get(id) : undefined;
    const e = toLocal(input, id ?? crypto.randomUUID(), existing?.created_at);
    await putEntries([e]);
    return derive(e);
  });
}

export function useDeleteEntry() {
  return useAction((id: string) => deleteEntry(id));
}

/** Many at once (quick add, CSV): duplicates of existing entries, or within the list, are skipped. */
export function useBulkAdd() {
  return useAction(async (items: Partial<EntryInput>[]): Promise<BulkResult> => {
    const seen = new Set<string>();
    const fresh: LocalEntry[] = [];
    const skipped: string[] = [];
    const base = Date.now();
    items.forEach((it, i) => {
      const text = (it.text_en ?? '').trim();
      const key = text.toLowerCase();
      if (!text || !(it.translations ?? []).some((t) => t.trim())) return;
      if (seen.has(key) || findByText(text)) { skipped.push(text); return; }
      seen.add(key);
      // keep the list order: later lines are "newer" by a millisecond
      fresh.push(toLocal(it, crypto.randomUUID(), new Date(base + i).toISOString()));
    });
    if (fresh.length) await putEntries(fresh);
    return { created: fresh.length, skipped };
  });
}

export { DuplicateError };
export const uploadImage = (file: File) => upload<{ id: string }>('/files', file);
export const fileUrl = (id: string) => `/api/v1/files/${id}`;
