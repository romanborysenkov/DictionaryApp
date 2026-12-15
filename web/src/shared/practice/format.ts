import type { TFunction } from 'i18next';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

/** "10 хв", "3 дні", "2 міс." — how long until a moment. */
export function formatIn(ms: number, t: TFunction) {
  if (ms < HOUR) return t('train.in.min', { count: Math.max(1, Math.round(ms / MIN)) });
  if (ms < 20 * HOUR) return t('train.in.hour', { count: Math.round(ms / HOUR) });
  const days = Math.max(1, Math.round(ms / DAY));
  if (days < 31) return t('train.in.day', { count: days });
  if (days < 365) return t('train.in.month', { count: Math.round(days / 30.4) });
  return t('train.in.year', { count: Math.round((days / 365) * 10) / 10 });
}

/** "завтра", "через 3 дні", "через 2 години". */
export function relative(date: Date, locale: string, now = new Date()) {
  const rtf = new Intl.RelativeTimeFormat(locale === 'uk' ? 'uk' : 'en', { numeric: 'auto' });
  const ms = date.getTime() - now.getTime();
  if (ms < HOUR) return rtf.format(Math.max(1, Math.round(ms / MIN)), 'minute');
  if (ms < 20 * HOUR) return rtf.format(Math.round(ms / HOUR), 'hour');
  const days = Math.max(1, Math.round(ms / DAY));
  if (days < 31) return rtf.format(days, 'day');
  if (days < 365) return rtf.format(Math.round(days / 30.4), 'month');
  return rtf.format(Math.round(days / 365), 'year');
}
