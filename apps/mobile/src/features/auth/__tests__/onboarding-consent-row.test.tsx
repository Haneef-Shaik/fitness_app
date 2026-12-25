import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import { StyleSheet, type ViewStyle } from 'react-native';
import { t } from '@/lib/i18n';
import { ThemeProvider, type ColorScheme } from '@/theme';
import { contrastRatio } from '@/theme/contrast';
import { createPreferenceStore } from '@/theme/preference-store';
import { momentum } from '@/theme/themes/momentum';
import { Icon } from '@/ui';
import { EligibilityScreen } from '../EligibilityScreen';

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({ rpc: jest.fn(async () => ({ error: null })) }),
  supabase: null,
}));
// The notices the checkbox accepts, and an empty device draft (SC-5 replaced OnboardingScreen with EligibilityScreen).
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
 * The consent checkbox on onboarding at the WCAG 2.2 non-text bar (SC 1.4.11) in both schemes: the box reaches 3:1 on the
 * surface it is drawn on, off and on, and the state is a check mark and not only a colour. The whole row is the control.
 */
const NON_TEXT = 3;

/** The colour the row is actually drawn on: the nearest ancestor that paints a background. */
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
  // Wait for the notices: the row is drawn once the versions it accepts are known.
  await screen.findByText(/terms-test/);
}
const row = () => screen.getByRole('checkbox');
const box = () => {
  const icon = row().findAllByType(Icon)[0];
  if (!icon) throw new Error('The row has no box');
  return icon.props as { name: string; role: keyof typeof momentum.colors.dark };
};

describe.each(['dark', 'light'] as const)('onboarding consent checkbox · %s', (scheme) => {
  const colors = momentum.colors[scheme];

  it('is one labelled checkbox on the Momentum surface, at least a touch target high', async () => {
    await renderOnboarding(scheme);
    expect(row().props.accessibilityLabel).toContain(t('authAcceptNotices'));
    expect(row().props.accessibilityLabel).toContain('terms-test'); // the versions are heard too
    expect(row().props.accessibilityState.checked).toBe(false);
    expect(backdropOf(row())).toBe(colors.surface);
    expect((StyleSheet.flatten(row().props.style as ViewStyle).minHeight as number) >= 44).toBe(
      true,
    );
  });

  it('the empty box holds 3:1 on that surface', async () => {
    await renderOnboarding(scheme);
    expect(box().name).toBe('check_box_outline_blank');
    expect(contrastRatio(colors[box().role], colors.surface)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  it('a press on the row checks it with a mark that holds 3:1, and a second press takes it back', async () => {
    await renderOnboarding(scheme);
    fireEvent.press(row());
    expect(row().props.accessibilityState.checked).toBe(true);
    expect(box().name).toBe('check_box');
    expect(contrastRatio(colors[box().role], colors.surface)).toBeGreaterThanOrEqual(NON_TEXT);
    fireEvent.press(row());
    expect(row().props.accessibilityState.checked).toBe(false);
    expect(box().name).toBe('check_box_outline_blank');
  });

  it('the box still holds 3:1 when the answer is missing', async () => {
    await renderOnboarding(scheme);
    fireEvent.press(screen.getByLabelText(t('continue')));
    expect(await screen.findByText(t('authAcceptMissing'))).toBeTruthy();
    expect(contrastRatio(colors[box().role], colors.surface)).toBeGreaterThanOrEqual(NON_TEXT);
  });
});
