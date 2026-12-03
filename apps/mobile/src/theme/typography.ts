import {
  devanagariLineHeightRatio,
  fontFiles,
  fontScaling,
  lineHeightGrid,
  platformType,
  typeAliases,
  typeScale,
  type FontRole,
  type FontWeightToken,
  type TypeToken,
} from './tokens';
import type { ThemePlatform } from './types';

export type TypeScaleName = keyof typeof typeScale;
export type TypeVariant = TypeScaleName | keyof typeof typeAliases;

/**
 * A ready React Native text style. It holds style keys only, so it can be spread into any `style`.
 * The family names the weight; `fontWeight` is set on iOS only (see `styleFor`).
 */
export interface TextStyleToken {
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight?: FontWeightToken;
}

type Scale = { readonly [Name in TypeScaleName]: TypeToken };
type ByVariant<T> = { readonly [Variant in TypeVariant]: T };

/** Heaviest first, so the heavier weight wins when two are equally near. */
const WEIGHTS_HEAVIEST_FIRST: readonly FontWeightToken[] = ['700', '600', '400'];

/** The registered family for a role at an exact bundled weight. It throws rather than fall back. */
export function fontFamilyFor(role: FontRole, weight: FontWeightToken): string {
  const files: Partial<Record<FontWeightToken, string>> = fontFiles[role];
  const family = files[weight];
  if (!family) throw new Error(`No bundled ${role} font at weight ${weight}`);
  return family;
}

/** The bundled weight nearest the requested one, for a script that lacks it (Hindi has no 600). */
export function nearestBundledWeight(role: FontRole, weight: FontWeightToken): FontWeightToken {
  const available = WEIGHTS_HEAVIEST_FIRST.filter((candidate) => candidate in fontFiles[role]);
  const distance = (candidate: FontWeightToken) => Math.abs(Number(candidate) - Number(weight));
  const [first, ...rest] = available;
  if (!first) throw new Error(`No bundled ${role} font`);
  return rest.reduce(
    (best, candidate) => (distance(candidate) < distance(best) ? candidate : best),
    first,
  );
}

/**
 * React Native's `maxFontSizeMultiplier` for a size: full scaling up to `fullScaleMaxSize`, then a
 * linear taper to no growth at `fixedFromSize`. Rounded to two decimals.
 */
export function maxFontSizeMultiplierFor(fontSize: number): number {
  const { maxFontScale, fullScaleMaxSize, fixedFromSize } = fontScaling;
  const share = Math.min(
    1,
    Math.max(0, (fixedFromSize - fontSize) / (fixedFromSize - fullScaleMaxSize)),
  );
  return Math.round((1 + (maxFontScale - 1) * share) * 100) / 100;
}

/**
 * The scale for an OS font scale under a cap, with React Native's `maxFontSizeMultiplier` semantics:
 * a cap of 1 or more limits it, below 1 means none. `textStyleFor` applies it to size and line height.
 */
export function effectiveFontScale(fontScale: number, maxFontSizeMultiplier: number): number {
  return maxFontSizeMultiplier >= 1 ? Math.min(fontScale, maxFontSizeMultiplier) : fontScale;
}

/**
 * Each bundled weight is its own family (`GoogleSansFlex_700Bold`), so the family alone picks the
 * face. On Android, expo-font registers every face in the NORMAL typeface slot, and React Native maps
 * a fontWeight of 700 or more to the BOLD slot: the lookup misses and Android draws a system font
 * (measured on the DS-2 release build). On the web the face is declared at the normal weight, so a
 * bold weight would be synthesised. iOS resolves the family by name and matches the weight within
 * it, so there the bundled weight is named too.
 */
function styleFor(
  platform: ThemePlatform,
  role: FontRole,
  token: TypeToken,
  lineHeight: number,
): TextStyleToken {
  const weight = nearestBundledWeight(role, token.fontWeight);
  const style = { fontFamily: fontFamilyFor(role, weight), fontSize: token.fontSize, lineHeight };
  return platform === 'ios' ? { ...style, fontWeight: weight } : style;
}

function latinStyle(platform: ThemePlatform, token: TypeToken): TextStyleToken {
  return styleFor(platform, token.role, token, token.lineHeight);
}

/** Hindi words use Noto Sans Devanagari and a taller line box; figures stay Latin digits. */
function devanagariStyle(platform: ThemePlatform, token: TypeToken): TextStyleToken {
  if (token.role === 'figures') return latinStyle(platform, token);
  const tall =
    Math.ceil((token.fontSize * devanagariLineHeightRatio) / lineHeightGrid) * lineHeightGrid;
  return styleFor(platform, 'devanagari', token, Math.max(token.lineHeight, tall));
}

function scaleFor(platform: ThemePlatform): Scale {
  if (platform !== 'ios') return typeScale;
  return {
    ...typeScale,
    bodyLarge: { ...typeScale.bodyLarge, fontSize: platformType.iosBodySize },
  };
}

function mapScale<T>(scale: Scale, toValue: (token: TypeToken) => T): ByVariant<T> {
  const named = Object.fromEntries(
    Object.entries(scale).map(([name, token]) => [name, toValue(token)]),
  ) as Record<TypeScaleName, T>;
  const aliased = Object.fromEntries(
    Object.entries(typeAliases).map(([alias, name]) => [alias, named[name]]),
  );
  return { ...named, ...aliased } as ByVariant<T>;
}

/** The script a run of text is set in: Latin words and figures, or Hindi words. */
export type TextScript = 'latin' | 'devanagari';

/** The theme's typography, as `createTheme` exposes it. */
export interface ThemeTypography {
  readonly typography: ByVariant<TextStyleToken>;
  readonly devanagariTypography: ByVariant<TextStyleToken>;
  readonly maxFontSizeMultiplier: ByVariant<number>;
}

/**
 * The rendered style for a variant in a script at the system text size (`fontScale`). Hindi gets its
 * own line box; figures stay in the figure face in either script.
 *
 * Size and line height scale by one factor, capped per variant (or by `cap`; below 1 means none).
 * Android 14+ native scaling converts the two separately and non-linearly, which shrinks line boxes
 * relative to the text and clipped glyphs at 200% (docs/evidence/DS-2). So text components render
 * this style with native font scaling off: the system size is still honoured, just linearly.
 */
export function textStyleFor(
  theme: ThemeTypography,
  variant: TypeVariant,
  script: TextScript,
  fontScale: number,
  cap: number = theme.maxFontSizeMultiplier[variant],
) {
  const base =
    script === 'devanagari' ? theme.devanagariTypography[variant] : theme.typography[variant];
  const scale = effectiveFontScale(fontScale, cap);
  const style: TextStyleToken =
    scale === 1
      ? base
      : { ...base, fontSize: base.fontSize * scale, lineHeight: base.lineHeight * scale };
  return { style, scale } as const;
}

/** Every variant, by name, for Latin and Hindi text, with its text-scaling cap. */
export function createTypography(platform: ThemePlatform) {
  const scale = scaleFor(platform);
  return {
    latin: mapScale(scale, (token) => latinStyle(platform, token)),
    devanagari: mapScale(scale, (token) => devanagariStyle(platform, token)),
    maxFontSizeMultiplier: mapScale(scale, (token) => maxFontSizeMultiplierFor(token.fontSize)),
  } as const;
}
