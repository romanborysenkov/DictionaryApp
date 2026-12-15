// Calendar helpers in the browser's local time.
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

// "Сьогодні" / "Вчора" / "12 грудня" (with the year when it is not this year).
export function dayLabel(iso: string, locale: string, t: (k: string) => string) {
  const d = new Date(iso);
  const today = startOfDay();
  const diff = Math.round((today.getTime() - startOfDay(d).getTime()) / 86_400_000);
  if (diff === 0) return t('dates.today');
  if (diff === 1) return t('dates.yesterday');
  return d.toLocaleDateString(locale === 'uk' ? 'uk-UA' : 'en-GB', {
    day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
  });
}

export const shortDate = (iso: string, locale: string) =>
  new Date(iso).toLocaleDateString(locale === 'uk' ? 'uk-UA' : 'en-GB', { day: 'numeric', month: 'short' });
