/**
 * The component kit's test harness (DS-4). Renders a kit component in a chosen colour scheme, system
 * text size and Reduce Motion setting, the way the app's providers would.
 *
 * A test file using it must mock the window size so the text size can be set:
 *   jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
 *     __esModule: true,
 *     default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
 *   }));
 * A test file using it must also mock Reanimated with DS-3's fake, so `scheduled` shows what a
 * component asked to animate (the jest config may not add setup files, so each file says so):
 *   jest.mock('react-native-reanimated', () => jest.requireActual('@/motion/__tests__/reanimated-fake'));
 */
import { render, screen } from '@testing-library/react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import type { ReactElement } from 'react';
import { StyleSheet, useWindowDimensions, type StyleProp } from 'react-native';
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { createTheme } from '@/theme/theme';
import { iconFontFile } from '@/theme/tokens';
import { iconGlyphs } from '../icon-glyphs';
import { momentum } from '@/theme/themes/momentum';
import type { ColorScheme } from '@/theme/types';
import { resetAnimations } from '@/motion/__tests__/reanimated-fake';

export interface KitConditions {
  readonly scheme?: ColorScheme;
  /** The system text size: 1 is 100%, 2 is 200%. */
  readonly fontScale?: number;
  readonly reduced?: boolean;
}

export const schemes = ['dark', 'light'] as const satisfies readonly ColorScheme[];

/** jest-expo runs as iOS; the provider builds the same theme for the same platform and scheme. */
export const themeFor = (scheme: ColorScheme) => createTheme(momentum, scheme, 'ios');

export function setFontScale(fontScale: number) {
  jest.mocked(useWindowDimensions).mockReturnValue({
    width: 411,
    height: 914,
    scale: 2.625,
    fontScale,
  });
}

export async function renderKit(
  ui: ReactElement,
  { scheme = 'dark', fontScale = 1, reduced = false }: KitConditions = {},
) {
  resetAnimations();
  setFontScale(fontScale);
  const store = createPreferenceStore({ getItem: async () => scheme, setItem: async () => {} });
  await store.hydrate();
  const view = render(
    <ThemeProvider store={store}>
      <ReducedMotionProvider store={fixedReducedMotionStore(reduced)}>{ui}</ReducedMotionProvider>
    </ThemeProvider>,
  );
  return { ...view, theme: themeFor(scheme) };
}

/** A host element's style, flattened (Pressable style functions are called unpressed). */
export function flat(style: unknown): Record<string, unknown> {
  const resolved =
    typeof style === 'function'
      ? (style as (s: { pressed: boolean }) => unknown)({ pressed: false })
      : style;
  return (StyleSheet.flatten(resolved as StyleProp<object>) ?? {}) as Record<string, unknown>;
}

/** Every rendered text node's flattened style, for text-size assertions. */
export function textStyles(): Record<string, unknown>[] {
  return screen.UNSAFE_root.findAll(isText).map((node) => flat(node.props.style));
}

/** A host `Text` element (the instance's type is a string for host components, but not typed as one). */
export function isText(node: ReactTestInstance): boolean {
  return (node.type as unknown) === 'Text';
}

/** The name of every icon drawn, in render order, read back from the glyph each one shows. */
export function iconNames(): string[] {
  const byGlyph = new Map(
    Object.entries(iconGlyphs).map(([name, code]) => [String.fromCodePoint(code), name]),
  );
  return screen.UNSAFE_root.findAll(
    (node) => isText(node) && flat(node.props.style).fontFamily === iconFontFile,
  ).map(
    (node) => byGlyph.get(String(node.props.children)) ?? `unknown:${String(node.props.children)}`,
  );
}

/** Every visible string drawn by a text that is not an icon, in render order. */
export function words(): string[] {
  return screen.UNSAFE_root.findAll(
    (node) => isText(node) && flat(node.props.style).fontFamily !== iconFontFile,
  ).map((node) => [node.props.children].flat().join(''));
}

/** The drawn size of every icon, in render order. */
export function iconSizes(): number[] {
  return screen.UNSAFE_root.findAll(
    (node) => isText(node) && flat(node.props.style).fontFamily === iconFontFile,
  ).map((node) => Number(flat(node.props.style).fontSize));
}
