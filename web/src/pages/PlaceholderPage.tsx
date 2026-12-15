import { useTranslation } from 'react-i18next';

// A section that comes in a later stage of the plan (see PROJECT_CONTEXT.md, section 6).
export function PlaceholderPage({ kind, stage }: { kind: 'dictionary' | 'train' | 'sets' | 'stats'; stage: number }) {
  const { t } = useTranslation();
  return (
    <div className="page">
      <h1 className="page-title">{t(`nav.${kind}`)}</h1>
      <section className="card placeholder">
        <span className="badge">{t('common.soon')} · {t('placeholder.stage', { n: stage })}</span>
        <p>{t(`placeholder.${kind}`)}</p>
      </section>
    </div>
  );
}
