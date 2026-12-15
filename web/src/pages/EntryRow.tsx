import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { Entry } from '../shared/api/types';
import { useSyncState } from '../shared/local/hooks';

// One dictionary entry in a list: status dot, English text (+ kind for non-words), translations, status word.
export function EntryRow({ e }: { e: Entry }) {
  const { t } = useTranslation();
  const problem = useSyncState().problems.has(e.id);
  return (
    <Link to={`/dictionary/${e.id}`} className="row">
      <span className={`dot st-${e.status}`} aria-hidden="true" />
      <div className="main">
        <div className="title">{e.text_en}{e.kind !== 'word' && <span className="kind-badge">{t(`kinds_short.${e.kind}`)}</span>}{problem && <span className="problem-mark">{t('sync.problem_short')}</span>}</div>
        <div className="sub">{e.translations.join(', ')}</div>
      </div>
      <span className={`side st-${e.status}`}>{t(`status.${e.status}`)}</span>
    </Link>
  );
}
