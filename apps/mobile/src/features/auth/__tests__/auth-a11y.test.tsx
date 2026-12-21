import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  controls,
  pressablesWithoutRole,
  smallControls,
  unnamedControls,
} from '@/ui/__tests__/a11y-audit';
import { setCurrentLocale, t } from '@/lib/i18n';
import { AuthFlow } from '../AuthFlow';
import { NewPasswordScreen } from '../NewPasswordScreen';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { renderThemed } from './support';

const TOUCH_TARGET = createTheme(momentum, 'light', 'android').dimensions.touchTarget;

/**
 * QA-3 box 2: every sign-in and sign-up screen (log in, sign up, A-11 the phone number, A-12 the code, the new-password
 * screen) gives a screen reader a role and a name on every control and 48 dp to press, at normal and at 200% text, in English
 * and in Hindi. Device notes are in docs/evidence/a11y-audit.md.
 */
const mockWindow = { fontScale: 1 };
const mockAuth = {
  signUp: jest.fn(),
  signInWithPassword: jest.fn(),
  resetPasswordForEmail: jest.fn(),
  resend: jest.fn(),
  signInWithOtp: jest.fn(),
  verifyOtp: jest.fn(),
  updateUser: jest.fn(),
  signOut: jest.fn(),
};

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    width: 411,
    height: 914,
    scale: 2.625,
    fontScale: mockWindow.fontScale,
  })),
}));
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  requireBackend: () => ({ auth: mockAuth }),
  supabase: { auth: mockAuth },
}));
jest.mock('expo-linking', () => ({ createURL: () => 'fitlog://auth/callback' }));
jest.mock('../provider-sign-in', () => ({
  providerConfiguration: () => null,
  offeredSignIns: () => [],
  signInWithProvider: jest.fn(),
  providerOutcomeKey: jest.requireActual('../provider-sign-in').providerOutcomeKey,
}));

beforeEach(() => {
  mockWindow.fontScale = 1;
  Object.values(mockAuth).forEach((mock) => mockReset(mock));
  mockAuth.signInWithOtp.mockResolvedValue({ data: {}, error: null });
});
function mockReset(mock: jest.Mock) {
  mock.mockReset();
}
afterEach(() => setCurrentLocale(undefined));

const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const type = (label: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);
const pick = (...labels: string[]) => labels.forEach(press);
const settle = async () => {
  for (let round = 0; round < 3; round++) await act(async () => {});
};

const screens: Record<string, () => Promise<void>> = {
  'log in (email and password)': async () => {
    await renderThemed(<AuthFlow />);
    press(t('authHaveAccount'));
  },
  'sign up (email and password)': async () => {
    await renderThemed(<AuthFlow />);
    press(t('authGetStarted'));
  },
  'A-11 the phone number': async () => {
    await renderThemed(<AuthFlow />);
    press(t('authGetStarted'));
    pick(t('authMethodPhone'), t('authMethodCode'));
  },
  'A-12 the code': async () => {
    await renderThemed(<AuthFlow />);
    press(t('authGetStarted'));
    pick(t('authMethodPhone'), t('authMethodCode'));
    type(t('authPhone'), '98765 43210');
    press(t('authSendCode'));
    await settle();
  },
  'the new-password screen': async () => {
    await renderThemed(<NewPasswordScreen onDone={jest.fn()} />);
  },
};

describe.each([
  ['English', 'en', 1],
  ['English at 200% text', 'en', 2],
  ['Hindi', 'hi', 1],
  ['Hindi at 200% text', 'hi', 2],
] as const)('%s', (_name, locale, fontScale) => {
  it.each(Object.keys(screens))(
    '%s: every control has a role and a name, and 48 dp to press',
    async (name) => {
      mockWindow.fontScale = fontScale;
      setCurrentLocale(locale);
      await screens[name]!();
      expect(controls().some((c) => c.props.accessibilityRole === 'button')).toBe(true);
      expect(unnamedControls()).toEqual([]);
      expect(pressablesWithoutRole()).toEqual([]);
      expect(smallControls(TOUCH_TARGET)).toEqual([]);
    },
  );
});
