import { NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookIcon, CardsIcon, ChartIcon, GearIcon, HomeIcon, LayersIcon } from '../shared/ui/icons';
import './shell.css';

const NAV = [
  { to: '/', key: 'home', Icon: HomeIcon },
  { to: '/dictionary', key: 'dictionary', Icon: BookIcon },
  { to: '/train', key: 'train', Icon: CardsIcon },
  { to: '/sets', key: 'sets', Icon: LayersIcon },
  { to: '/stats', key: 'stats', Icon: ChartIcon },
] as const;

// Desktop: a sidebar. Phone: a bottom tab bar, settings in the top bar.
export function AppShell() {
  const { t } = useTranslation();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={32} height={32} />
          <span>{t('app.name')}</span>
        </div>
        <nav className="side-nav">
          {NAV.map(({ to, key, Icon }) => (
            <NavLink key={key} to={to} end={to === '/'} className="side-link">
              <Icon />
              <span>{t(`nav.${key}`)}</span>
            </NavLink>
          ))}
        </nav>
        <NavLink to="/settings" className="side-link side-settings">
          <GearIcon />
          <span>{t('nav.settings')}</span>
        </NavLink>
      </aside>

      <header className="topbar">
        <div className="brand">
          <img src="/icon.svg" alt="" width={28} height={28} />
          <span>{t('app.name')}</span>
        </div>
        <NavLink to="/settings" className="icon-btn" aria-label={t('nav.settings')}>
          <GearIcon />
        </NavLink>
      </header>

      <main className="content">
        <Outlet />
      </main>

      <nav className="tabbar">
        {NAV.map(({ to, key, Icon }) => (
          <NavLink key={key} to={to} end={to === '/'} className="tab">
            <Icon size={24} />
            <span>{t(`nav.${key}`)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
