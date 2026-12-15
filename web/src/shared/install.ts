import { useEffect, useState } from 'react';

// "Install the app" (Chrome/Edge/Android): the browser offers it once; we keep the event to show our own button.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; listeners.forEach((l) => l()); });
window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((l) => l()); });

export function useInstall() {
  const [, setTick] = useState(0);
  useEffect(() => { const l = () => setTick((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  return deferred ? async () => { await deferred?.prompt(); deferred = null; listeners.forEach((l) => l()); } : null;
}
