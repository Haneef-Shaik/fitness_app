import { act, fireEvent, screen } from '@testing-library/react-native';
import { Keyboard, ScrollView, StyleSheet, TextInput, type KeyboardEvent } from 'react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { AuthFlow } from '../AuthFlow';
import { NewPasswordScreen } from '../NewPasswordScreen';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { renderThemed } from './support';

const theme = createTheme(momentum, 'light', 'android');
/** The room the screen keeps under the focused input for the control that follows it (its button, or the next field). */
const ROOM_UNDER = theme.spacing.section + theme.dimensions.touchTarget;

/**
 * QA-3, found by MB-1.offline: on the OnePlus CPH2381 the soft keyboard covered the Password field on the log-in and sign-up
 * screens. On every sign-in and sign-up screen (email and password, A-11 the phone number, A-12 the code, and the new-password
 * screen) the lower input and the button under it must be reachable above the open keyboard, at normal and at 200% text.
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

const WINDOW = 914;
const KEYBOARD = 320;
type Handler = (event: KeyboardEvent) => void;
const handlers = new Map<string, Handler>();
const scrolls: { y?: number }[] = [];

beforeEach(() => {
  handlers.clear();
  scrolls.length = 0;
  mockWindow.fontScale = 1;
  Object.values(mockAuth).forEach((mock) => mock.mockReset());
  mockAuth.signInWithOtp.mockResolvedValue({ data: {}, error: null });
  setCurrentLocale('en');
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, handler: Handler) => {
    handlers.set(name, handler);
    return { remove: () => handlers.delete(name) };
  }) as never);
  jest
    .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo')
    .mockImplementation(((options: { y?: number }) => void scrolls.push(options)) as never);
});
afterEach(() => {
  jest.restoreAllMocks();
  setCurrentLocale(undefined);
});

const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const type = (label: string, text: string) =>
  fireEvent.changeText(screen.getByLabelText(label), text);
const pick = (...labels: string[]) => labels.forEach(press);
const settle = async () => {
  for (let round = 0; round < 3; round++) await act(async () => {});
};

const screens: Record<string, { lowest: string; open: () => Promise<void> }> = {
  'log in (email and password)': {
    lowest: 'authPassword',
    open: async () => {
      await renderThemed(<AuthFlow />);
      press(t('authHaveAccount'));
    },
  },
  'sign up (email and password)': {
    lowest: 'authPassword',
    open: async () => {
      await renderThemed(<AuthFlow />);
      press(t('authGetStarted'));
    },
  },
  'A-11 the phone number': {
    lowest: 'authPhone',
    open: async () => {
      await renderThemed(<AuthFlow />);
      press(t('authGetStarted'));
      pick(t('authMethodPhone'), t('authMethodCode'));
    },
  },
  'A-12 the code': {
    lowest: 'authCodeLabel',
    open: async () => {
      await renderThemed(<AuthFlow />);
      press(t('authGetStarted'));
      pick(t('authMethodPhone'), t('authMethodCode'));
      type(t('authPhone'), '98765 43210');
      press(t('authSendCode'));
      await settle();
    },
  },
  'the new-password screen': {
    lowest: 'authConfirmPassword',
    open: async () => {
      await renderThemed(<NewPasswordScreen onDone={jest.fn()} />);
    },
  },
};

const keyboardOpen = () =>
  act(() => {
    (handlers.get('keyboardDidShow') ?? handlers.get('keyboardWillShow'))?.({
      endCoordinates: { height: KEYBOARD, screenY: WINDOW - KEYBOARD, width: 411, screenX: 0 },
    } as KeyboardEvent);
  });

describe.each([
  ['normal text', 1],
  ['200% text', 2],
])('with the soft keyboard open, at %s', (_, fontScale) => {
  it.each(Object.keys(screens))(
    '%s: the lowest input is scrolled clear above the keyboard',
    async (name) => {
      mockWindow.fontScale = fontScale;
      const spec = screens[name]!;
      await spec.open();
      const field = screen.getByLabelText(t(spec.lowest as never));
      expect(field).toBeTruthy();
      // The focused input starts just under the keyboard's top edge, as tall as 56 dp at this text size.
      const height = 56 * fontScale;
      const top = WINDOW - KEYBOARD + 8;
      jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
        measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) =>
          done(0, top, 300, height),
      } as never);
      keyboardOpen();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      const view = screen.UNSAFE_getAllByType(ScrollView)[0]!;
      // Room under the content as tall as the keyboard, so the button under the input can scroll up as well.
      expect(
        Number(StyleSheet.flatten(view.props.contentContainerStyle).paddingBottom),
      ).toBeGreaterThan(0);
      expect(scrolls).toHaveLength(1);
      const moved = scrolls[0]?.y ?? 0;
      // After the scroll the input's bottom edge, with the room for the control under it, is above the keyboard's top edge.
      expect(top + height + ROOM_UNDER - moved).toBeLessThanOrEqual(WINDOW - KEYBOARD);
    },
  );
});
