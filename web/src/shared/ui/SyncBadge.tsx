import { useTranslation } from 'react-i18next';
import { useSyncState } from '../local/hooks';
import { sync } from '../local/store';

// Where the data stands: synced, syncing, offline with changes waiting, or failed (tap to retry).
// `quiet`: show nothing while everything is fine (phone header).
export function SyncBadge({ quiet = false }: { quiet?: boolean }) {
  const { t } = useTranslation();
  const s = useSyncState();
  if (!s.ready) return null;
  const offline = !s.online || s.error === 'network';
  let tone = 'ok';
  let text = t('sync.synced');
  if (offline) { tone = 'off'; text = s.pending ? t('sync.offline_pending', { count: s.pending }) : t('sync.offline'); }
  else if (s.error) { tone = 'bad'; text = t('sync.error'); }
  else if (s.syncing) { tone = 'busy'; text = t('sync.syncing'); }
  else if (s.pending) { tone = 'busy'; text = t('sync.pending', { count: s.pending }); }
  if (quiet && tone === 'ok') return null;
  return (
    <button type="button" className={`sync-badge ${tone}`} onClick={() => void sync()} title={t('sync.retry')} aria-live="polite">
      <span className="sync-dot" aria-hidden="true" />{text}
    </button>
  );
}
