import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useBulkAdd } from '../shared/api/entries';
import { useAllEntries } from '../shared/local/hooks';
import { rowToEntry, useSets } from '../sets/load';
import { canSpeak, speak } from '../shared/speech';
import { useSettings } from '../app/settings';
import { PlusIcon, SpeakerIcon } from '../shared/ui/icons';

// One entry from the ready-made sets a day, preferring ones not yet in the dictionary. Same word all day.
export function WordOfDay() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'uk';
  const { settings } = useSettings();
  const { sets } = useSets();
  const all = useAllEntries();
  const add = useBulkAdd();
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / 86_400_000);
  const pick = useMemo(() => {
    if (!sets || !all) return null;
    const owned = new Set(all.map((e) => e.text_en.toLowerCase()));
    const rows = sets.flatMap((set) => set.rows.map((row) => ({ set, row })));
    const fresh = rows.filter((x) => !owned.has(x.row[0].toLowerCase()));
    const pool = fresh.length ? fresh : rows;
    return pool[(day * 7919) % pool.length];
    // the word stays the same when it is added during the day
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sets, day, !!all]);
  if (!pick) return null;
  const [en, uk, , , ipa, exEn, exUk] = pick.row;
  const have = all?.some((e) => e.text_en.toLowerCase() === en.toLowerCase());

  return (
    <section className="card wotd">
      <div className="eyebrow">{t('home2.wotd')}</div>
      <div className="wotd-word" lang="en">{en}</div>
      <div className="wotd-tr">{uk.split(';').map((s) => s.trim()).join(', ')}{ipa && <span className="muted"> · {ipa}</span>}</div>
      {exEn && <p className="wotd-ex" lang="en">{exEn}</p>}
      {exUk && <p className="muted">{exUk}</p>}
      <div className="wotd-foot">
        <Link to={`/sets/${pick.set.id}`} className="small">{t('home2.wotd_from', { set: pick.set.title[lang] })}</Link>
        <span className="row-actions" style={{ margin: 0 }}>
          {canSpeak() && <button type="button" className="icon-btn outlined" aria-label={t('train.listen_again')} onClick={() => speak(en, settings.audio.accent, settings.audio.rate)}><SpeakerIcon size={20} /></button>}
          {have ? <span className="badge">{t('home2.wotd_added')}</span> : (
            <button type="button" className="btn" disabled={add.isPending} onClick={() => void add.mutateAsync([rowToEntry(pick.set, pick.row, false)])}>
              <PlusIcon size={18} />{t('home2.wotd_add')}
            </button>
          )}
        </span>
      </div>
    </section>
  );
}
