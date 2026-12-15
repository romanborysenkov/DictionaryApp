// localStorage that never throws: in a sandboxed frame or a locked-down browser it falls back to memory for this visit.
const mem = new Map<string, string>();

export const kv = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return mem.get(key) ?? null; }
  },
  set(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { mem.set(key, value); }
  },
  remove(key: string) {
    try { localStorage.removeItem(key); } catch { mem.delete(key); }
  },
};
