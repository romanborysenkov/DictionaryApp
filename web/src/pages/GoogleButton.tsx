import { useEffect, useRef } from 'react';

// Google Identity Services: loads the script once and renders Google's own button.
// The callback receives an ID token ("credential") that the server checks with Google.
type Gsi = {
  accounts: { id: {
    initialize: (o: { client_id: string; callback: (r: { credential: string }) => void }) => void;
    renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
  } };
};

let loading: Promise<Gsi> | null = null;
function loadGsi(): Promise<Gsi> {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve((window as unknown as { google: Gsi }).google);
    s.onerror = () => { loading = null; reject(new Error('gsi')); };
    document.head.appendChild(s);
  });
  return loading;
}

export function GoogleButton({ clientId, locale, theme, onCredential }: {
  clientId: string; locale: string; theme: 'light' | 'dark'; onCredential: (credential: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;

  useEffect(() => {
    let alive = true;
    loadGsi()
      .then((g) => {
        if (!alive || !ref.current) return;
        g.accounts.id.initialize({ client_id: clientId, callback: (r) => cb.current(r.credential) });
        ref.current.innerHTML = '';
        g.accounts.id.renderButton(ref.current, {
          type: 'standard', theme: theme === 'dark' ? 'filled_black' : 'outline', size: 'large', shape: 'pill',
          text: 'continue_with', locale, width: 320,
        });
      })
      .catch(() => { /* offline or blocked: the email form still works */ });
    return () => { alive = false; };
  }, [clientId, locale, theme]);

  return <div ref={ref} className="google-btn" />;
}
