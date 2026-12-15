// The shape of user settings and their defaults. The server stores the object as-is (user_settings.settings);
// anything missing is filled from DEFAULTS, so adding a setting needs no migration.
export type Locale = 'uk' | 'en';
// light = «Зошит», dark = «Вечір» (see UI_KIT.md).
export type ThemePreference = 'light' | 'dark' | 'system';
// 'theme' = the theme's own accent (navy ink in «Зошит», mint in «Вечір»).
export const ACCENTS = ['theme', 'indigo', 'teal', 'green', 'amber', 'rose', 'violet'] as const;
export type Accent = (typeof ACCENTS)[number];

export type VoiceAccent = 'en-US' | 'en-GB';
export type SpeechRate = 'normal' | 'slow';
export const MODES = ['mix', 'flashcard', 'type', 'choice', 'listen', 'pairs', 'build', 'cloze'] as const;
export type PracticeMode = (typeof MODES)[number];
export type Strictness = 'exact' | 'typos' | 'lenient';
export const GOAL_KINDS = ['new', 'reviews', 'minutes'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];
export const GOAL_LIMITS: Record<GoalKind, [number, number]> = { new: [1, 100], reviews: [5, 1000], minutes: [1, 240] };

export type Settings = {
  ui: { locale: Locale; theme: ThemePreference; accent: Accent; themeChosen: boolean }; // themeChosen: the look was picked on first start
  study: {
    newPerDay: number;            // new entries a day
    sessionSize: number;          // cards in one session
    mode: PracticeMode;           // the last chosen mode
    directions: { en_uk: boolean; uk_en: boolean };
    strictness: Strictness;       // how typed answers are checked
    autoplay: boolean;            // say the English word when it appears
  };
  audio: { accent: VoiceAccent; rate: SpeechRate };
  // The daily goal: one kind counts, each kind keeps its own amount.
  goal: { kind: GoalKind; new: number; reviews: number; minutes: number };
  // Push reminders. The server reads these fields too (ReminderJob.cpp): keep names in step.
  reminders: {
    enabled: boolean;
    time: string;              // "HH:MM", local time
    days: number[];            // 0 = Sunday … 6 = Saturday
    onlyIfBehind: boolean;     // skip the reminder when today's goal is already met
    tz: string;                // IANA time zone of the browser that saved the settings
  };
};

export const DEFAULTS: Settings = {
  ui: { locale: 'uk', theme: 'system', accent: 'theme', themeChosen: false },
  study: { newPerDay: 10, sessionSize: 20, mode: 'mix', directions: { en_uk: true, uk_en: true }, strictness: 'typos', autoplay: false },
  audio: { accent: 'en-GB', rate: 'normal' },
  goal: { kind: 'new', new: 10, reviews: 50, minutes: 15 },
  reminders: { enabled: false, time: '19:00', days: [0, 1, 2, 3, 4, 5, 6], onlyIfBehind: true, tz: 'UTC' },
};

export const browserTimeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };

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
    goal: {
      kind: GOAL_KINDS.includes(s.goal.kind) ? s.goal.kind : 'new',
      new: clampInt(s.goal.new, ...GOAL_LIMITS.new, DEFAULTS.goal.new),
      reviews: clampInt(s.goal.reviews, ...GOAL_LIMITS.reviews, DEFAULTS.goal.reviews),
      minutes: clampInt(s.goal.minutes, ...GOAL_LIMITS.minutes, DEFAULTS.goal.minutes),
    },
    reminders: {
      enabled: s.reminders.enabled === true,
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(s.reminders.time) ? s.reminders.time : DEFAULTS.reminders.time,
      days: [...new Set(s.reminders.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(),
      onlyIfBehind: s.reminders.onlyIfBehind !== false,
      tz: typeof s.reminders.tz === 'string' && s.reminders.tz.length <= 64 ? s.reminders.tz : 'UTC',
    },
    audio: { accent: s.audio.accent === 'en-US' ? 'en-US' : 'en-GB', rate: s.audio.rate === 'slow' ? 'slow' : 'normal' },
    ui: {
      locale: ui.locale === 'en' ? 'en' : 'uk',
      theme: (['light', 'dark', 'system'] as const).includes(ui.theme) ? ui.theme : 'system',
      accent: ACCENTS.includes(ui.accent) ? ui.accent : 'theme',
      themeChosen: ui.themeChosen === true,
    },
  };
}
