import { formatDateTime } from '@/lib/i18n';

/**
 * A state must never crash its screen over a date: a corrupted cached time or a time zone the platform
 * does not know gives null, and the caller shows its words without a time.
 */
export function safeDateTime(instant: string | number | Date, timeZone: string): string | null {
  try {
    return formatDateTime(instant, timeZone);
  } catch {
    return null;
  }
}
