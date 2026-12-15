import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, upload } from './client';
import type { BulkResult, Entry, EntryInput, EntryList, Kind, Status } from './types';

export type EntryFilters = { q?: string; kind?: Kind | ''; tag?: string; status?: Status | ''; limit?: number };

function query(f: EntryFilters) {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.kind) p.set('kind', f.kind);
  if (f.tag) p.set('tag', f.tag);
  if (f.status) p.set('status', f.status);
  if (f.limit) p.set('limit', String(f.limit));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const useEntries = (f: EntryFilters = {}) =>
  useQuery({ queryKey: ['entries', f], queryFn: () => api<EntryList>(`/entries${query(f)}`), placeholderData: (prev) => prev });

export const useEntry = (id: string | undefined) =>
  useQuery({ queryKey: ['entry', id], queryFn: () => api<Entry>(`/entries/${id}`), enabled: !!id });

function useInvalidate() {
  const qc = useQueryClient();
  return (entry?: Entry) => {
    void qc.invalidateQueries({ queryKey: ['entries'] });
    if (entry) qc.setQueryData(['entry', entry.id], entry);
  };
}

export function useSaveEntry() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: EntryInput }) =>
      id ? api<Entry>(`/entries/${id}`, { method: 'PUT', body: input })
         : api<Entry>('/entries', { method: 'POST', body: { ...input, id: crypto.randomUUID() } }),
    onSuccess: (e) => done(e),
  });
}

export function useDeleteEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/entries/${id}`, { method: 'DELETE' }),
    onSuccess: (_r, id) => {
      qc.removeQueries({ queryKey: ['entry', id] });
      void qc.invalidateQueries({ queryKey: ['entries'] });
    },
  });
}

export function useBulkAdd() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (items: Partial<EntryInput>[]) => api<BulkResult>('/entries/bulk', { method: 'POST', body: { items } }),
    onSuccess: () => done(),
  });
}

export const uploadImage = (file: File) => upload<{ id: string }>('/files', file);
export const fileUrl = (id: string) => `/api/v1/files/${id}`;
