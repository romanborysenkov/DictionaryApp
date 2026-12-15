import { DEFAULTS, sanitize, withDefaults, type Settings } from './model';
import { kv } from '../kv';

// Settings are cached in localStorage so the page opens in the right language and theme before (and without) the server.
const KEY = 'dict.settings';

export function readCachedSettings(): Settings {
  try {
    const raw = kv.get(KEY);
    if (raw) return sanitize(withDefaults(DEFAULTS, JSON.parse(raw)));
  } catch { /* storage unavailable or broken JSON */ }
  return DEFAULTS;
}

export function writeCachedSettings(s: Settings) {
  kv.set(KEY, JSON.stringify(s));
}
