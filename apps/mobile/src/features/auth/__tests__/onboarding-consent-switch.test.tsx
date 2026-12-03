import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Switch, type ViewStyle } from 'react-native';
import { ThemeProvider, type ColorScheme } from '@/theme';
import { contrastRatio } from '@/theme/contrast';
import { createPreferenceStore } from '@/theme/preference-store';
import { momentum } from '@/theme/themes/momentum';
import { OnboardingScreen } from '../OnboardingScreen';

jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: jest.fn(async () => ({ error: null })) }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

/**
 * The consent Switch on onboarding (DS-1 verifier, 3 Dec 2026). Its off track is what identifies the control
 * before the member consents, so it must reach the WCAG 2.2 non-text bar (SC 1.4.11) on the Screen's surface.
 * It used outlineVariant, which measures 2.09:1 in Dark and 1.92:1 in Light there. The on track
 * (secondaryContainer) stays below 3:1 on surface, so the on state is carried by the primary thumb, which
 * must hold 3:1 against both the surface and the on track. contrast.test.ts pins the same roles.
 */
const NON_TEXT = 3;

interface SwitchColors { trackColor: { false: string; true: string }; thumbColor: string }

async function renderOnboarding(scheme: ColorScheme) {
  const store = createPreferenceStore({ getItem: async () => scheme, setItem: async () => {} });
  await store.hydrate();
  const view = render(<ThemeProvider store={store}><OnboardingScreen onComplete={() => {}} /></ThemeProvider>);
  const root = view.toJSON() as { props: { style?: unknown } } | null;
  const backdrop = (StyleSheet.flatten(root?.props.style as ViewStyle) ?? {}).backgroundColor;
  const { trackColor, thumbColor } = screen.UNSAFE_getByType(Switch).props as SwitchColors;
  return { backdrop, trackColor, thumbColor };
}

describe.each(['dark', 'light'] as const)('onboarding consent switch · %s', (scheme) => {
  const colors = momentum.colors[scheme];

  it('sits on the Momentum surface', async () => {
    const { backdrop } = await renderOnboarding(scheme);
    expect(backdrop).toBe(colors.surface);
  });

  it('draws its off track in outline, at the 3:1 graphics bar on that surface', async () => {
    const { trackColor } = await renderOnboarding(scheme);
    expect(contrastRatio(trackColor.false, colors.surface)).toBeGreaterThanOrEqual(NON_TEXT);
    expect(trackColor.false).toBe(colors.outline);
  });

  it('shows the on state with a primary thumb that holds 3:1 on the surface and on the on track', async () => {
    const { trackColor, thumbColor } = await renderOnboarding(scheme);
    expect(thumbColor).toBe(colors.primary);
    expect(trackColor.true).toBe(colors.secondaryContainer);
    expect(contrastRatio(thumbColor, colors.surface)).toBeGreaterThanOrEqual(NON_TEXT);
    expect(contrastRatio(thumbColor, trackColor.true)).toBeGreaterThanOrEqual(NON_TEXT);
  });
});
