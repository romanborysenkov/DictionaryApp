// The demo build has no server: these answers stand in for the C++ API. Data lives in the browser only.
import { seed } from './seed';
import { kv } from '../shared/kv';

const ME = { id: 'demo-user', email: 'demo@example.com', display_name: 'Друже', has_password: true, created_at: new Date().toISOString(), google: { linked: false, email: null } };
const get = kv.get;
const set = (k: string, v: string | null) => (v === null ? kv.remove(k) : kv.set(k, v));

const json = (status: number, body: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, code: string, message: string) => json(status, { error: { code, message } });

export async function demoFetch(path: string, method: string, body: unknown): Promise<Response> {
  await new Promise((r) => setTimeout(r, 60));
  const url = new URL(path, 'http://demo');
  const p = url.pathname;
  const signedIn = get('demo.signedOut') !== '1';
  const me = { ...ME, display_name: get('demo.name') ?? ME.display_name };

  if (p === '/auth/config') return json(200, { signup_open: true, google_client_id: null });
  if (p === '/auth/login' || p === '/auth/register') { set('demo.signedOut', null); return json(p.endsWith('register') ? 201 : 200, me); }
  if (p === '/auth/logout') { set('demo.signedOut', '1'); return json(204, undefined); }
  if (p === '/auth/refresh') return fail(401, 'unauthenticated', 'Увійди');
  if (!signedIn) return fail(401, 'unauthenticated', 'Увійди');
  if (p === '/me' && method === 'GET') return json(200, me);
  if (p === '/me' && method === 'PATCH') { set('demo.name', String((body as { display_name?: string })?.display_name ?? '')); return json(200, { ...me, display_name: get('demo.name') }); }
  if (p === '/me/password') return json(204, undefined);
  if (p === '/settings') {
    if (method === 'PUT') { set('demo.settings', JSON.stringify((body as { settings: unknown }).settings)); return json(200, { settings: (body as { settings: unknown }).settings }); }
    return json(200, { settings: JSON.parse(get('demo.settings') ?? '{}') });
  }
  if (p === '/sync') {
    const since = Number(url.searchParams.get('since') ?? 0);
    if (since === 0) { const s = seed(); return json(200, { reset: false, cursor: 1, more: false, entries: s.entries, cards: s.cards, reviews: s.reviews }); }
    return json(200, { reset: false, cursor: since, more: false, entries: [], cards: [], reviews: [] });
  }
  if (p === '/sync/push') {
    const ops = (body as { ops: { id: string }[] }).ops;
    return json(200, { results: ops.map((o) => ({ id: o.id, ok: true })) });
  }
  if (p.startsWith('/push')) return fail(400, 'demo', 'У демо сповіщень немає');
  if (p === '/files') return fail(400, 'demo', 'У демо картинки не зберігаються');
  return fail(404, 'not_found', 'Немає в демо');
}
