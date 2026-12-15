import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/onest';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './i18n';
import { App } from './app/App';

// Some embedded frames have no usable IndexedDB: the demo then keeps its data in memory.
async function idbWorks() {
  try {
    await new Promise<void>((resolve, reject) => {
      const r = indexedDB.open('dict-probe');
      r.onsuccess = () => { r.result.close(); resolve(); };
      r.onerror = () => reject(r.error);
    });
    return true;
  } catch { return false; }
}

async function boot() {
  if (import.meta.env.VITE_DEMO === '1' && !(await idbWorks())) await import('fake-indexeddb/auto');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
void boot();

// Offline support: the service worker caches the app (production builds only; see sw/sw.js).
if (import.meta.env.PROD && import.meta.env.VITE_DEMO !== '1' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
}
