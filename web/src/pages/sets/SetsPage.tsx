import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAllEntries } from '../../shared/local/hooks';
import { useSets } from '../../sets/load';
import './sets.css';

/** Lower-case English texts already in the dictionary. */
export function useOwnedTexts() {
  const all = useAllEntries();
  return all && new Set(all.map((e) => e.text_en.toLowerCase()));
}

export function SetsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'uk';
  const { sets, failed } = useSets();
  const owned = useOwnedTexts();

  return (
    <div className="page sets">
      <h1 className="page-title">{t('nav.sets')}</h1>
      <p className="muted">{t('sets.intro')}</p>
      {!sets || !owned ? <p className="muted">{failed ? t('errors.network') : t('common.loading')}</p> : (
        <div className="set-grid">
          {sets.map((s) => {
            const have = s.rows.filter((r) => owned.has(r[0].toLowerCase())).length;
            const all = have === s.rows.length;
            return (
              <Link key={s.id} to={`/sets/${s.id}`} className="set-card">
                <span className="set-top"><span className="badge">{s.level}</span>{all && <span className="badge full">{t('sets.all_added')}</span>}</span>
                <span className="set-title">{s.title[lang]}</span>
                <span className="set-about">{s.about[lang]}</span>
                <span className="set-count">{t('sets.in_dict', { have, total: s.rows.length })}</span>
                <span className="bar-track"><span className={`bar-fill${all ? ' done' : ''}`} style={{ width: `${(have / s.rows.length) * 100}%` }} /></span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
