import { NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookIcon, CardsIcon, ChartIcon, GearIcon, HomeIcon, LayersIcon } from '../shared/ui/icons';
import { Logo } from '../shared/ui/Logo';
import { SyncBadge } from '../shared/ui/SyncBadge';
import './shell.css';

const NAV = [
  { to: '/', key: 'home', Icon: HomeIcon },
  { to: '/dictionary', key: 'dictionary', Icon: BookIcon },
  { to: '/train', key: 'train', Icon: CardsIcon },
  { to: '/sets', key: 'sets', Icon: LayersIcon },
  { to: '/stats', key: 'stats', Icon: ChartIcon },
] as const;

// Desktop: a sidebar. Phone: a bottom tab bar; every page draws its own header (the home page has the logo and settings).
export function AppShell() {
  const { t } = useTranslation();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><Logo size={32} /><span>{t('app.name')}</span></div>
        <nav className="side-nav">
          {NAV.map(({ to, key, Icon }) => (
            <NavLink key={key} to={to} end={to === '/'} className="side-link">
              <Icon />
              <span>{t(`nav.${key}`)}</span>
            </NavLink>
          ))}
          <NavLink to="/settings" className="side-link">
            <GearIcon />
            <span>{t('nav.settings')}</span>
          </NavLink>
        </nav>
        <div className="side-foot"><SyncBadge /></div>
      </aside>

      <main className="content">
        {import.meta.env.VITE_DEMO === '1' && <div className="demo-banner">{t('demo.banner')}</div>}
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
