import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEntries } from '../../shared/api/entries';
import { KINDS, type Entry, type Kind, type Status } from '../../shared/api/types';
import { dayKey, dayLabel } from '../../shared/dates';
import { CloseIcon, LayersIcon, PlusIcon, SearchIcon, TagIcon } from '../../shared/ui/icons';
import { EntryRow } from '../EntryRow';
import { SyncBadge } from '../../shared/ui/SyncBadge';

// Groups entries (newest first) by the day they were added.
function byDay(items: Entry[]) {
  const groups: { key: string; first: string; items: Entry[] }[] = [];
  for (const e of items) {
    const key = dayKey(new Date(e.created_at));
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(e);
    else groups.push({ key, first: e.created_at, items: [e] });
  }
  return groups;
}

export function DictionaryPage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const kind = (params.get('kind') ?? '') as Kind | '';
  const tag = params.get('tag') ?? '';
  const status = (params.get('status') ?? '') as Status | '';
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);

  const set = (key: string, value: string) => {
    // From the live URL: the router's updater sees the params of the render that scheduled it, and the debounced
    // search would otherwise bring back a filter changed in between.
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  // Search as you type, a moment after the last key.
  useEffect(() => {
    if (text.trim() === q) return;
    const id = setTimeout(() => set('q', text.trim()), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const list = useEntries({ q, kind, tag, status, limit: 5000 });
  const data = list.data;
  const groups = useMemo(() => byDay(data?.items ?? []), [data]);
  const filtered = !!(q || kind || tag || status);
  const total = data?.counts.all ?? 0;

  return (
    <div className="page dict">
      <div className="page-head">
        <div>
          <h1>{t('dict.title')}</h1>
          {data && <div className="summary">{t('dict.summary', { count: total })}</div>}
          <div className="mobile-only head-sync"><SyncBadge quiet /></div>
        </div>
        <div className="actions">
          <Link to="/dictionary/bulk" className="btn" title={t('dict.bulk')}><LayersIcon size={18} /><span className="desktop-only">{t('dict.bulk')}</span></Link>
          <Link to="/dictionary/new" className="btn primary desktop-only"><PlusIcon size={18} />{t('dict.add')}</Link>
        </div>
      </div>

      <label className="search">
        <SearchIcon size={20} />
        <input type="search" value={text} placeholder={t('dict.search')} aria-label={t('dict.search')} onChange={(e) => setText(e.target.value)} />
        {text && <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} aria-label={t('dict.reset')} onClick={() => { setText(''); set('q', ''); }}><CloseIcon size={18} /></button>}
      </label>

      {total > 0 && (
        <div className="chips dict-chips" role="group" aria-label={t('dict.filters')}>
          {(['', ...KINDS] as const).map((k) => {
            const n = data?.counts[k || 'all'] ?? 0;
            if (k && n === 0 && kind !== k) return null;
            return (
              <button key={k || 'all'} type="button" className={`chip${kind === k ? ' on' : ''}`} aria-pressed={kind === k} onClick={() => set('kind', k)}>
                {t(`kinds_plural.${k || 'all'}`)} <span className="count">{n}</span>
              </button>
            );
          })}
          <label className={`chip select-chip${status ? ' on' : ''}`}>
            {status && <span className={`dot st-${status}`} aria-hidden="true" />}
            <select value={status} aria-label={t('dict.all_statuses')} onChange={(e) => set('status', e.target.value)}>
              <option value="">{t('dict.all_statuses')}</option>
              {(['new', 'learning', 'learned'] as const).map((st) => <option key={st} value={st}>{t(`status.${st}`)} · {data?.statuses[st] ?? 0}</option>)}
            </select>
          </label>
          {data && data.tags.length > 0 && (
            <label className={`chip select-chip${tag ? ' on' : ''}`}>
              <TagIcon size={16} />
              <select value={tag} aria-label={t('form.tags')} onChange={(e) => set('tag', e.target.value)}>
                <option value="">{t('dict.all_tags')}</option>
                {data.tags.map((tg) => <option key={tg} value={tg}>{tg}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {data && data.items.length === 0 && (
        filtered ? (
          <div className="empty">
            <h2>{t('dict.nothing_found')}</h2>
            <p>{t('dict.nothing_found_text')}</p>
            <button type="button" className="btn" onClick={() => { setText(''); setParams({}, { replace: true }); }}>{t('dict.reset')}</button>
          </div>
        ) : (
          <div className="empty">
            <h2>{t('dict.empty_title')}</h2>
            <p>{t('dict.empty_text')}</p>
            <div className="row-actions center-row">
              <Link to="/dictionary/new" className="btn primary"><PlusIcon size={18} />{t('dict.add')}</Link>
              <Link to="/dictionary/bulk" className="btn">{t('dict.bulk')}</Link>
            </div>
          </div>
        )
      )}

      {groups.map((g) => (
        <section key={g.key}>
          <div className="group-label">{dayLabel(g.first, i18n.language, t)}</div>
          <div className="list">{g.items.map((e) => <EntryRow key={e.id} e={e} />)}</div>
        </section>
      ))}

      <Link to="/dictionary/new" className="fab" aria-label={t('dict.add')}><PlusIcon size={26} /></Link>
    </div>
  );
}
