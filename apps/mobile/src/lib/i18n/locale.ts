export type Locale = 'en' | 'hi';

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'hi'];

/** Each language named in its own script, as language pickers show them. Not translated. */
export const LANGUAGE_NAMES: Readonly<Record<Locale, string>> = Object.freeze({
  en: 'English',
  hi: 'हिन्दी',
});

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'hi';
}

/** PRD §5.3: follow a supported device language, otherwise English. */
export function resolveLocale(deviceLocale: string): Locale {
  return deviceLocale.toLowerCase().split(/[-_]/)[0] === 'hi' ? 'hi' : 'en';
}

let device: Locale | undefined;

/** Read once: building an Intl formatter on every t() call is costly on Hermes (review L3). */
function deviceLocale(): Locale {
  device ??= resolveLocale(Intl.DateTimeFormat().resolvedOptions().locale);
  return device;
}

/** The explicit choice, from the account profile or the device store. undefined follows the device. */
let explicitLocale: Locale | undefined;
const listeners = new Set<(explicit: Locale | undefined) => void>();

export function getCurrentLocale(): Locale {
  return explicitLocale ?? deviceLocale();
}

/**
 * Sets the explicit choice. A value the catalog does not have (a corrupted or newer cached profile)
 * follows the device instead of throwing, so the app still opens offline (review L2). User choices
 * are refused earlier, by the language store's setLanguage.
 */
export function setCurrentLocale(locale: Locale | undefined): void {
  const next = isLocale(locale) ? locale : undefined;
  if (next === explicitLocale) return;
  explicitLocale = next;
  [...listeners].forEach((listener) => listener(next));
}

/** Notified with the new explicit choice whenever it changes. Returns an unsubscribe function. */
export function subscribeLocale(listener: (explicit: Locale | undefined) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
