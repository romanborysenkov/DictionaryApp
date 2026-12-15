// The shape of user settings and their defaults. The server stores the object as-is (user_settings.settings);
// anything missing is filled from DEFAULTS, so adding a setting needs no migration.
export type Locale = 'uk' | 'en';
export type ThemePreference = 'light' | 'dark' | 'system';
export const ACCENTS = ['indigo', 'teal', 'green', 'amber', 'rose', 'violet'] as const;
export type Accent = (typeof ACCENTS)[number];

export type VoiceAccent = 'en-US' | 'en-GB';
export type SpeechRate = 'normal' | 'slow';
export const MODES = ['mix', 'flashcard', 'type', 'choice', 'listen'] as const;
export type PracticeMode = (typeof MODES)[number];
export type Strictness = 'exact' | 'typos' | 'lenient';

export type Settings = {
  ui: { locale: Locale; theme: ThemePreference; accent: Accent };
  study: {
    newPerDay: number;            // new entries a day
    sessionSize: number;          // cards in one session
    mode: PracticeMode;           // the last chosen mode
    directions: { en_uk: boolean; uk_en: boolean };
    strictness: Strictness;       // how typed answers are checked
    autoplay: boolean;            // say the English word when it appears
  };
  audio: { accent: VoiceAccent; rate: SpeechRate };
};

export const DEFAULTS: Settings = {
  ui: { locale: 'uk', theme: 'system', accent: 'indigo' },
  study: { newPerDay: 10, sessionSize: 20, mode: 'mix', directions: { en_uk: true, uk_en: true }, strictness: 'typos', autoplay: false },
  audio: { accent: 'en-GB', rate: 'normal' },
};

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

// Deep-merges stored values over defaults; values of the wrong type fall back to the default.
export function withDefaults<T>(defaults: T, stored: unknown): T {
  if (!isPlain(defaults) || !isPlain(stored)) {
    return (stored !== undefined && typeof stored === typeof defaults && Array.isArray(stored) === Array.isArray(defaults) ? stored : defaults) as T;
  }
  const out: Plain = { ...stored };
  for (const [k, v] of Object.entries(defaults)) out[k] = withDefaults(v, stored[k]);
  return out as T;
}

const clampInt = (v: number, min: number, max: number, fallback: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

export function sanitize(s: Settings): Settings {
  const ui = s.ui;
  return {
    ...s,
    study: {
      ...s.study,
      newPerDay: clampInt(s.study.newPerDay, 1, 100, DEFAULTS.study.newPerDay),
      sessionSize: clampInt(s.study.sessionSize, 5, 200, DEFAULTS.study.sessionSize),
      mode: MODES.includes(s.study.mode) ? s.study.mode : 'mix',
      strictness: (['exact', 'typos', 'lenient'] as const).includes(s.study.strictness) ? s.study.strictness : 'typos',
      // at least one direction stays on
      directions: s.study.directions.en_uk || s.study.directions.uk_en ? s.study.directions : { en_uk: true, uk_en: true },
    },
    audio: { accent: s.audio.accent === 'en-US' ? 'en-US' : 'en-GB', rate: s.audio.rate === 'slow' ? 'slow' : 'normal' },
    ui: {
      locale: ui.locale === 'en' ? 'en' : 'uk',
      theme: (['light', 'dark', 'system'] as const).includes(ui.theme) ? ui.theme : 'system',
      accent: ACCENTS.includes(ui.accent) ? ui.accent : 'indigo',
    },
  };
}
