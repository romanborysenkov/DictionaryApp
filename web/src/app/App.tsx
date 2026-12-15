import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';

// The demo build runs inside an embedded page where the address bar is not ours: routes live in memory.
const Router = import.meta.env.VITE_DEMO === '1' ? MemoryRouter : BrowserRouter;
import { useTranslation } from 'react-i18next';
import { AuthProvider, useAuth } from './auth';
import { SettingsProvider } from './settings';
import { AppShell } from './AppShell';
import { LoginPage } from '../pages/LoginPage';
import { HomePage } from '../pages/HomePage';
import { SetsPage } from '../pages/sets/SetsPage';
import { SetPage } from '../pages/sets/SetPage';
import { SettingsPage } from '../pages/SettingsPage';
import { DictionaryPage } from '../pages/dictionary/DictionaryPage';
import { WordPage } from '../pages/dictionary/WordPage';
import { EntryFormPage } from '../pages/dictionary/EntryFormPage';
import { BulkPage } from '../pages/dictionary/BulkPage';
import { TrainPage } from '../pages/train/TrainPage';
import { SessionPage } from '../pages/train/SessionPage';
import { StatsPage } from '../pages/stats/StatsPage';
import { WelcomeTheme } from '../pages/ThemePicker';
import { useSettings } from './settings';

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, networkMode: 'always' }, mutations: { networkMode: 'always' } } });

function Gate() {
  const { me, loading } = useAuth();
  const { settings, loaded } = useSettings();
  const { t } = useTranslation();
  if (loading) return <div className="splash">{t('common.loading')}</div>;
  if (!me) {
    return (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }
  // First start: pick a look (after the stored settings arrived, so another device's choice counts).
  if (!settings.ui.themeChosen) return loaded ? <WelcomeTheme /> : <div className="splash">{t('common.loading')}</div>;
  return (
    <Routes>
      <Route path="train/session" element={<SessionPage />} />
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="dictionary" element={<DictionaryPage />} />
        <Route path="dictionary/new" element={<EntryFormPage key="new" />} />
        <Route path="dictionary/bulk" element={<BulkPage />} />
        <Route path="dictionary/:id" element={<WordPage />} />
        <Route path="dictionary/:id/edit" element={<EntryFormPage key="edit" />} />
        <Route path="train" element={<TrainPage />} />
        <Route path="sets" element={<SetsPage />} />
        <Route path="sets/:id" element={<SetPage />} />
        <Route path="stats" element={<StatsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SettingsProvider>
          <Router>
            <Gate />
          </Router>
        </SettingsProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
