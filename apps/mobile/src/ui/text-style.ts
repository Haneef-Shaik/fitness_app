import { getCurrentLocale, useLocale, type Locale } from '@/lib/i18n';
import { textStyleFor, useTheme, type TextScript, type TypeVariant } from '@/theme';

/** The script for text in a language: Hindi is set in Devanagari, everything else in Latin. */
export function scriptFor(lang: Locale = getCurrentLocale()): TextScript {
  return lang === 'hi' ? 'devanagari' : 'latin';
}

export interface TextStyleOptions {
  /** The language of the text when it differs from the app's. */
  readonly lang?: Locale | undefined;
  /** `false` keeps the variant's size whatever the system text size. */
  readonly allowFontScaling?: boolean | undefined;
  /** Replaces the variant's cap on growth (React Native semantics: below 1 means no cap). */
  readonly maxFontSizeMultiplier?: number | null | undefined;
}

/**
 * The rendered style for a variant at the current system text size, for the app's text components
 * (`AppText`, `Field`), in the app's current language unless `lang` says otherwise. Render it with native font scaling off (`allowFontScaling={false}`): the
 * style already applies the system size, scaling size and line height together (see `textStyleFor`).
 */
export function useTextStyle(variant: TypeVariant, { lang, allowFontScaling = true, maxFontSizeMultiplier }: TextStyleOptions = {}) {
  const { theme, fontScale } = useTheme();
  // Subscribing re-renders the text when the app language changes, so its script style follows.
  const appLocale = useLocale();
  return textStyleFor(theme, variant, scriptFor(lang ?? appLocale), allowFontScaling ? fontScale : 1, maxFontSizeMultiplier ?? undefined).style;
}
