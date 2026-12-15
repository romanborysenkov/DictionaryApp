// Browser side of push reminders: permission, subscription with the server's VAPID key, and the server's list of
// subscribed browsers. The reminder schedule itself lives in settings (settings.reminders); the server sends.

import { api } from './api/client';

export type PushInfo = { public_key: string; subscriptions: { endpoint: string; user_agent: string; created_at: string }[] };
export type PushSupport = 'ok' | 'demo' | 'unsupported' | 'no-worker';

export function pushSupport(): PushSupport {
  if (import.meta.env.VITE_DEMO === '1') return 'demo';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return 'ok';
}

/** iPhone/iPad Safari outside a Home Screen app: push needs the site installed first. */
export const needsInstallForPush = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) && !(window.matchMedia?.('(display-mode: standalone)').matches);

const fromB64url = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const toB64url = (buf: ArrayBuffer | null) =>
  buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error('no-worker'); // dev server: the service worker exists only in a production build
  return reg;
}

export const getPushInfo = () => api<PushInfo>('/push');

/** This browser's current subscription, if any. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'ok') return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Asks for permission and subscribes this browser. Throws 'denied' or 'no-worker' (as Error messages). */
export async function subscribeHere(publicKey: string) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('denied');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  // subscribed with another server key (the server's keys were made anew): start over
  if (sub && toB64url(sub.options.applicationServerKey) !== publicKey) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(publicKey) });
  const json = sub.toJSON();
  await api('/push/subscriptions', { method: 'POST', body: { endpoint: json.endpoint, keys: json.keys, user_agent: navigator.userAgent.slice(0, 200) } });
  return sub;
}

export async function unsubscribeHere() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api('/push/subscriptions/delete', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => undefined);
  await sub.unsubscribe();
}

export const sendTest = () => api<{ sent: number; failed: number }>('/push/test', { method: 'POST' });
