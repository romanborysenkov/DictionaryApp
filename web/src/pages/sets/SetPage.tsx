import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useBulkAdd } from '../../shared/api/entries';
import { errorText } from '../../shared/errorText';
import { BackIcon } from '../../shared/ui/icons';
import { rowToEntry, useSets } from '../../sets/load';
import { useOwnedTexts } from './SetsPage';
import './sets.css';

export function SetPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'uk';
  const navigate = useNavigate();
  const { sets, failed } = useSets();
  const owned = useOwnedTexts();
  const add = useBulkAdd();
  const set = sets?.find((s) => s.id === id);
  // Rows the user unticked (by English text); everything new is ticked by default.
  const [off, setOff] = useState<Set<string>>(new Set());
  const [tag, setTag] = useState(true);
  const [added, setAdded] = useState<number | null>(null);

  const fresh = useMemo(() => set && owned ? set.rows.filter((r) => !owned.has(r[0].toLowerCase())) : [], [set, owned]);
  const chosen = fresh.filter((r) => !off.has(r[0]));

  const back = <button type="button" className="icon-btn" aria-label={t('word.back')} onClick={() => navigate('/sets')}><BackIcon /></button>;
  if (!sets || !owned) return <div className="page narrow"><div className="bar">{back}</div><p className="muted">{failed ? t('errors.network') : t('common.loading')}</p></div>;
  if (!set) return <div className="page narrow"><div className="bar">{back}</div><p className="muted">{t('sets.not_found')}</p></div>;

  const toggle = (text: string) => setOff((s) => { const n = new Set(s); if (n.has(text)) n.delete(text); else n.add(text); return n; });
  const allOn = chosen.length === fresh.length;
  const setAll = () => setOff(allOn ? new Set(fresh.map((r) => r[0])) : new Set());
  const submit = async () => {
    const r = await add.mutateAsync(chosen.map((row) => rowToEntry(set, row, tag)));
    setAdded(r.created);
    setOff(new Set());
  };

  return (
    <div className="page narrow set-page">
      <div className="bar">{back}<h1>{set.title[lang]}</h1></div>
      <p className="muted">{set.about[lang]} · <span className="badge">{set.level}</span></p>

      {added !== null && (
        <div className="card set-done" role="status">
          <p className="ok">{t('sets.added', { count: added })}</p>
          <div className="row-actions"><Link to="/train" className="btn primary">{t('sets.to_train')}</Link><Link to="/sets" className="btn">{t('sets.more_sets')}</Link></div>
        </div>
      )}

      {fresh.length > 0 ? (
        <div className="set-tools">
          <button type="button" className="chip" onClick={setAll}>{allOn ? t('sets.none') : t('sets.all')}</button>
          <label className="check"><input type="checkbox" checked={tag} onChange={(e) => setTag(e.target.checked)} />{t('sets.tag', { tag: set.tag })}</label>
        </div>
      ) : added === null && <p className="ok">{t('sets.everything_added')}</p>}

      <div className="list set-list">
        {set.rows.map((r) => {
          const have = owned.has(r[0].toLowerCase());
          const on = !have && !off.has(r[0]);
          return (
            <label key={r[0]} className={`row${have ? ' have' : ''}`}>
              <input type="checkbox" checked={have || on} disabled={have} onChange={() => toggle(r[0])} />
              <span className="main">
                <span className="title">{r[0]}{r[4] && <span className="tr">{r[4]}</span>}</span>
                <span className="sub">{r[1].split(';').map((s) => s.trim()).join(', ')}</span>
              </span>
              {have && <span className="side muted">{t('sets.have')}</span>}
            </label>
          );
        })}
      </div>

      {fresh.length > 0 && (
        <div className="form-footer sticky">
          <button type="button" className="btn primary wide" disabled={chosen.length === 0 || add.isPending} onClick={() => void submit()}>
            {t('sets.add', { count: chosen.length })}
          </button>
          {add.isError && <p className="error small">{errorText(add.error, t, i18n.language)}</p>}
        </div>
      )}
    </div>
  );
}
