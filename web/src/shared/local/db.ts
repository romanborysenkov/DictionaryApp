// A small promise wrapper over IndexedDB: one database per user, five stores.
//   entries  — dictionary entries as the server sends them (key: id)
//   cards    — practice cards (key: "entryId:direction")
//   reviews  — every answer, from all devices (key: id): statistics are counted from it
//   outbox   — changes waiting for the server, in order (auto key)
//   meta     — sync cursor and the like (key → value)

export type StoreName = 'entries' | 'cards' | 'reviews' | 'outbox' | 'meta';
const VERSION = 2; // 2: reviews

export const dbName = (userId: string) => `dict-${userId}`;

export function openDb(userId: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName(userId), VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('reviews')) db.createObjectStore('reviews', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

export function deleteDb(userId: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(dbName(userId));
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error ?? new Error('aborted'));
});

export function getAll<T>(db: IDBDatabase, store: StoreName): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

export function getMeta<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const req = db.transaction('meta').objectStore('meta').get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

// Several writes in one transaction: all or nothing.
export type Write =
  | { store: 'entries' | 'cards' | 'reviews' | 'outbox'; put: unknown }
  | { store: 'entries' | 'cards' | 'reviews' | 'outbox'; delete: IDBValidKey }
  | { store: 'meta'; key: string; value: unknown }
  | { store: StoreName; clear: true };

export function write(db: IDBDatabase, writes: Write[]): Promise<void> {
  const stores = [...new Set(writes.map((w) => w.store))];
  if (!stores.length) return Promise.resolve();
  const tx = db.transaction(stores, 'readwrite');
  for (const w of writes) {
    const s = tx.objectStore(w.store);
    if ('clear' in w) s.clear();
    else if ('put' in w) s.put(w.put);
    else if ('delete' in w) s.delete(w.delete);
    else s.put(w.value, w.key);
  }
  return done(tx);
}
