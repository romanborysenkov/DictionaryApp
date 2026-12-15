import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import i18n from '../../i18n';

// A confirmation dialog in the app's own style (window.confirm is blocked in embedded pages and looks foreign).
function Dialog({ text, ok, danger, done }: { text: string; ok: string; danger: boolean; done: (v: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="confirm" onCancel={(e) => { e.preventDefault(); done(false); }}>
      <p>{text}</p>
      <div className="confirm-actions">
        <button type="button" className="btn" onClick={() => done(false)}>{i18n.t('common.cancel')}</button>
        <button type="button" className={`btn confirm-ok ${danger ? 'danger-solid' : 'primary'}`} autoFocus onClick={() => done(true)}>{ok}</button>
      </div>
    </dialog>
  );
}

export function confirmDialog(text: string, opts: { ok?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (v: boolean) => { root.unmount(); host.remove(); resolve(v); };
    root.render(<Dialog text={text} ok={opts.ok ?? i18n.t('common.ok')} danger={!!opts.danger} done={done} />);
  });
}
