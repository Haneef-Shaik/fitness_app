import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { StyleSheet, Switch, type ViewStyle } from 'react-native';
import { ThemeProvider, type ColorScheme } from '@/theme';
import { contrastRatio } from '@/theme/contrast';
import { createPreferenceStore } from '@/theme/preference-store';
import { momentum } from '@/theme/themes/momentum';
import { EligibilityScreen } from '../EligibilityScreen';

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({ rpc: jest.fn(async () => ({ error: null })) }),
  supabase: null,
}));
// The notices the switch accepts, and an empty device draft (SC-5 replaced OnboardingScreen with EligibilityScreen).
jest.mock('../onboarding-api', () => ({
  providerName: jest.fn(async () => null),
  loadCurrentNotices: jest.fn(async () => ({ terms: 'terms-test', privacy: 'privacy-test' })),
  activateMember: jest.fn(),
}));
jest.mock('../session-actions', () => ({
  eligibilityDrafts: {
    load: jest.fn(async () => ({})),
    save: jest.fn(async (_id: string, draft: object) => draft),
    clear: jest.fn(async () => {}),
  },
  signOutAndForget: jest.fn(),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

/**
 * The consent Switch on onboarding (DS-1 verifier and review, 3 Dec 2026), at the WCAG 2.2 non-text bar
 * (SC 1.4.11) in both schemes. In each state, the parts that identify the control and its state reach 3:1
 * against what they touch:
 *  - off: the track (outline) on the backdrop, and the thumb (onSurface) on the backdrop and on that track.
 *    The track used outlineVariant, 2.09:1 Dark and 1.92:1 Light; a primary thumb on the outline track is
 *    1.50:1 in Light. iOS paints the off track from `ios_backgroundColor` (trackColor.false is only its
 *    border there), so both carry the same role;
 *  - on: the thumb (primary, the Momentum accent) on the backdrop and on the on track. The on track itself,
 *    secondaryContainer, is below 3:1 on surface (2.07:1 / 1.26:1) and nothing relies on it; in Light no
 *    role clears 3:1 against both the surface and a primary thumb.
 * contrast.test.ts pins the same role pairs.
 */
const NON_TEXT = 3;

interface SwitchProps {
  trackColor: { false: string; true: string };
  thumbColor: string;
  ios_backgroundColor?: string;
}

/** The colour the Switch is actually drawn on: the nearest ancestor that paints a background. */
function backdropOf(node: ReactTestInstance): string | undefined {
  for (let parent = node.parent; parent; parent = parent.parent) {
    const color = (StyleSheet.flatten(parent.props.style as ViewStyle) ?? {}).backgroundColor;
    if (typeof color === 'string') return color;
  }
  return undefined;
}

async function renderOnboarding(scheme: ColorScheme) {
  const store = createPreferenceStore({ getItem: async () => scheme, setItem: async () => {} });
  await store.hydrate();
  render(
    <ThemeProvider store={store}>
      <EligibilityScreen userId="11111111-1111-4111-8111-111111111111" onActivated={() => {}} />
    </ThemeProvider>,
  );
  // Wait for the notices and the draft: the switch is drawn once the versions it accepts are known.
  await screen.findByLabelText(/terms-test/);
  const consentSwitch = () => screen.UNSAFE_getByType(Switch);
  return {
    backdrop: backdropOf(consentSwitch()),
    props: () => consentSwitch().props as SwitchProps,
    turnOn: () =>
      act(() => {
        fireEvent(consentSwitch(), 'valueChange', true);
      }),
    turnOff: () =>
      act(() => {
        fireEvent(consentSwitch(), 'valueChange', false);
      }),
  };
}

describe.each(['dark', 'light'] as const)('onboarding consent switch · %s', (scheme) => {
  const colors = momentum.colors[scheme];

  it('sits on the Momentum surface', async () => {
    const { backdrop } = await renderOnboarding(scheme);
    expect(backdrop).toBe(colors.surface);
  });

  it('draws its off track in outline, at the 3:1 graphics bar on that surface, on Android and iOS', async () => {
    const { backdrop, props } = await renderOnboarding(scheme);
    const { trackColor, ios_backgroundColor: iosTrack } = props();
    expect(contrastRatio(trackColor.false, backdrop ?? '')).toBeGreaterThanOrEqual(NON_TEXT);
    expect(trackColor.false).toBe(colors.outline);
    expect(iosTrack).toBe(colors.outline);
  });

  it('shows the off state with a thumb that holds 3:1 on the surface and on the off track', async () => {
    const { backdrop, props } = await renderOnboarding(scheme);
    const { trackColor, thumbColor } = props();
    expect(contrastRatio(thumbColor, trackColor.false)).toBeGreaterThanOrEqual(NON_TEXT);
    expect(contrastRatio(thumbColor, backdrop ?? '')).toBeGreaterThanOrEqual(NON_TEXT);
    // Not redundant: a primary off-state thumb clears 3:1 in Dark, so only this exact role catches it there.
    expect(thumbColor).toBe(colors.onSurface);
  });

  it('returns to the off thumb when consent is withdrawn', async () => {
    const { props, turnOn, turnOff } = await renderOnboarding(scheme);
    turnOn();
    turnOff();
    const { value, thumbColor } = props() as SwitchProps & { value: boolean };
    expect(value).toBe(false);
    expect(thumbColor).toBe(colors.onSurface);
  });

  it('shows the on state with a primary thumb that holds 3:1 on the surface and on the on track', async () => {
    const { backdrop, props, turnOn } = await renderOnboarding(scheme);
    turnOn();
    const { value, trackColor, thumbColor } = props() as SwitchProps & { value: boolean };
    expect(value).toBe(true);
    expect(thumbColor).toBe(colors.primary);
    expect(trackColor.true).toBe(colors.secondaryContainer);
    expect(contrastRatio(thumbColor, backdrop ?? '')).toBeGreaterThanOrEqual(NON_TEXT);
    expect(contrastRatio(thumbColor, trackColor.true)).toBeGreaterThanOrEqual(NON_TEXT);
  });
});
