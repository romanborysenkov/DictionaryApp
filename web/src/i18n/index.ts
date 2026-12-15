import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import uk from './uk.json';
import en from './en.json';
import { readCachedSettings } from '../shared/settings/storage';

void i18n.use(initReactI18next).init({
  resources: { uk: { translation: uk }, en: { translation: en } },
  lng: readCachedSettings().ui.locale,
  fallbackLng: 'uk',
  interpolation: { escapeValue: false },
});

i18n.on('languageChanged', (lng) => { document.documentElement.lang = lng; });
document.documentElement.lang = i18n.language;

export default i18n;
