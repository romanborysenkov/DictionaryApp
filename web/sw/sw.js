/* Service worker: makes the app open without a connection.
 * - The app shell (index.html, scripts, styles, fonts, icons) is cached at install; the list is filled in at build time.
 * - Pages: network first (fresh version when online), the cached shell when offline.
 * - Pictures of entries (/api/v1/files/…): cache first; they never change.
 * - The rest of /api goes to the network: data lives in IndexedDB and syncs by itself. */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const SHELL = `dict-shell-${VERSION}`;
const FILES = 'dict-files';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dict-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function page(request) {
  try {
    const res = await withTimeout(fetch(request), 4000);
    if (res.ok) return res;
    throw new Error(String(res.status));
  } catch {
    return (await caches.match('/index.html', { cacheName: SHELL })) || Response.error();
  }
}

async function picture(request) {
  const cache = await caches.open(FILES);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

async function asset(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && new URL(request.url).pathname.startsWith('/assets/')) (await caches.open(SHELL)).put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/v1/files/')) return event.respondWith(picture(request));
  if (url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') return event.respondWith(page(request));
  event.respondWith(asset(request));
});

/* Reminders (Web Push). The server sends {title, body, url, tag}; an empty push still shows a generic reminder. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Dictionary', {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'reminder',
    renotify: true,
    data: { url: data.url || '/train' },
  }));
});

// A tap opens the app at the given page: an open window is reused, otherwise a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) {
        await w.focus();
        if ('navigate' in w) await w.navigate(url).catch(() => undefined);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
