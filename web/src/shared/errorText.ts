import type { TFunction } from 'i18next';
import { ApiError } from './api/client';

// Server messages are Ukrainian; in English (and for network failures) fall back to generic texts.
export function errorText(e: unknown, t: TFunction, locale: string): string {
  if (e instanceof ApiError) {
    if (e.code === 'network') return t('errors.network');
    if (e.code === 'duplicate' && locale !== 'uk') return t('errors.duplicate');
    if (locale === 'uk' && e.message) return e.message;
  }
  return t('errors.generic');
}
