import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../app/auth';
import { BookIcon, LayersIcon } from '../shared/ui/icons';

export function HomePage() {
  const { t } = useTranslation();
  const { me } = useAuth();
  return (
    <div className="page">
      <h1 className="page-title">{t('home.hello', { name: me?.display_name || '' })}</h1>
      <section className="card hero">
        <h2>{t('home.empty_title')}</h2>
        <p className="muted">{t('home.empty_text')}</p>
        <div className="row">
          <Link to="/dictionary" className="btn primary"><BookIcon size={18} />{t('home.add_words')}</Link>
          <Link to="/sets" className="btn"><LayersIcon size={18} />{t('home.browse_sets')}</Link>
        </div>
      </section>
    </div>
  );
}
