import { useTranslation } from 'react-i18next';
import { useSettings } from '../app/settings';
import type { ThemePreference } from '../shared/settings/model';
import { CheckIcon, PlayIcon } from '../shared/ui/icons';
import { Logo } from '../shared/ui/Logo';
import './theme.css';

// A small live sample of a theme: the real tokens, scoped by data-theme on the sample itself.
function Sample({ theme }: { theme: 'light' | 'dark' }) {
  return (
    <div className="theme-sample" data-theme={theme} aria-hidden="true">
      <div className="ts-card">
        <div className="ts-word">reliable</div>
        <div className="ts-ipa">/rɪˈlaɪəbl/</div>
        <div className="ts-tr"><span className="mark">надійний</span></div>
      </div>
      <div className="ts-row"><span className="ts-btn"><PlayIcon size={11} /> 12</span><span className="ts-chip" /><span className="ts-chip short" /></div>
    </div>
  );
}

/** The two looks side by side, plus "as the device". */
export function ThemeChoices({ compact = false, ownAccent = false }: { compact?: boolean; ownAccent?: boolean }) {
  const { t } = useTranslation();
  const { settings, update } = useSettings();
  // on first start the theme's own accent comes with it
  const set = (theme: ThemePreference) => update((s) => ({ ...s, ui: { ...s.ui, theme, ...(ownAccent ? { accent: 'theme' as const } : {}) } }));
  const current = settings.ui.theme;
  return (
    <div className={`theme-choices${compact ? ' compact' : ''}`} role="radiogroup" aria-label={t('settings.theme')}>
      {(['light', 'dark'] as const).map((th) => (
        <button key={th} type="button" role="radio" aria-checked={current === th} className={`theme-choice${current === th ? ' on' : ''}`} onClick={() => set(th)}>
          <Sample theme={th} />
          <span className="tc-text">
            <span className="tc-name">{t(`theme.${th}`)}{current === th && <CheckIcon size={18} />}</span>
            {!compact && <span className="tc-hint">{t(`theme.${th}_hint`)}</span>}
          </span>
        </button>
      ))}
      <button type="button" role="radio" aria-checked={current === 'system'} className={`theme-system${current === 'system' ? ' on' : ''}`} onClick={() => set('system')}>
        <span className="tc-name">{t('theme.system')}{current === 'system' && <CheckIcon size={18} />}</span>
        <span className="tc-hint">{t('theme.system_hint')}</span>
      </button>
    </div>
  );
}

/** First start: choose how the app looks. */
export function WelcomeTheme() {
  const { t } = useTranslation();
  const { update } = useSettings();
  return (
    <div className="welcome">
      <div className="welcome-in">
        <Logo size={48} />
        <h1>{t('theme.welcome_title')}</h1>
        <p className="muted">{t('theme.welcome_text')}</p>
        <ThemeChoices ownAccent />
        <button type="button" className="btn primary wide big" onClick={() => update((s) => ({ ...s, ui: { ...s.ui, accent: 'theme', themeChosen: true } }))}>
          {t('theme.continue')}
        </button>
      </div>
    </div>
  );
}
