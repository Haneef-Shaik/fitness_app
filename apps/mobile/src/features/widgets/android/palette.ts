import momentum from '@/theme/themes/momentum.json';
import { fontFiles } from '@/theme/tokens';

type Hex = `#${string}`;

/** The theme's colours a widget uses, per scheme. Widgets draw outside React, so `useTheme` is not available. */
export interface WidgetPalette {
  readonly card: Hex;
  readonly raised: Hex;
  readonly ink: Hex;
  readonly muted: Hex;
  readonly track: Hex;
  readonly fill: Hex;
  readonly accent: Hex;
  readonly onAccent: Hex;
}

function paletteOf(scheme: 'light' | 'dark'): WidgetPalette {
  const colors = momentum.colors[scheme];
  return {
    card: colors.surfaceContainer as Hex,
    raised: colors.surfaceHighest as Hex,
    ink: colors.onSurface as Hex,
    muted: colors.onSurfaceVariant as Hex,
    // A groove, not an outline: the figure and target are written beside the arc, which carries no meaning alone.
    track: colors.surface as Hex,
    fill: colors.primary as Hex,
    accent: colors.primaryContainer as Hex,
    onAccent: colors.onPrimaryContainer as Hex,
  };
}

export const WIDGET_PALETTES = Object.freeze({
  light: paletteOf('light'),
  dark: paletteOf('dark'),
});

/** The fonts the config plugin copies into the app's assets (app.config.ts). */
export function widgetFonts(locale: 'en' | 'hi') {
  const { devanagari, words, figures } = fontFiles;
  return locale === 'hi'
    ? { regular: devanagari['400'], bold: devanagari['700'], number: devanagari['700'] }
    : { regular: words['400'], bold: words['700'], number: figures['700'] };
}
