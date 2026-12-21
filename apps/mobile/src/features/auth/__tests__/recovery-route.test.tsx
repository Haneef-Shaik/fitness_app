import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { MemberProvider } from '@/data/MemberProvider';
import { setCurrentLocale, t } from '@/lib/i18n';
import { deliberately } from '@/lib/sign-out-intent';
import { OWNER, renderThemed, settle } from './support';

type Listener = (event: string, session: unknown) => void;
const mockAuthState = {
  session: null as unknown,
  listener: undefined as Listener | undefined,
  updateUser: jest.fn(),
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
jest.mock('@/lib/supabase', () => {
  const auth = {
    getSession: async () => ({ data: { session: mockAuthState.session }, error: null }),
    onAuthStateChange: (listener: Listener) => {
      mockAuthState.listener = listener;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    },
    startAutoRefresh: jest.fn(),
    stopAutoRefresh: jest.fn(),
    updateUser: (...args: unknown[]) => mockAuthState.updateUser(...args),
  };
  const backend = { auth };
  return { supabase: backend, backendConfigured: true, requireBackend: () => backend };
});
jest.mock('@/lib/auth-callback', () => ({
  AUTH_CALLBACK_PATH: '/auth/callback',
  createAuthCallbackHandler: () => async () => {},
}));
jest.mock('expo-linking', () => ({
  createURL: () => 'fitlog://auth/callback',
  getInitialURL: async () => null,
  addEventListener: () => ({ remove: () => {} }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
// The gate and the workspace have their own tests; here they only mark that the session reached them.
jest.mock('../OnboardingGate', () => ({
  OnboardingGate: () => {
    const { Text: Label } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Label>Gate reached</Label>;
  },
}));
jest.mock('../provider-sign-in', () => ({
  providerConfiguration: () => null,
  offeredSignIns: () => [],
  signInWithProvider: jest.fn(),
  providerOutcomeKey: () => null,
}));

const session = { user: { id: OWNER, email_confirmed_at: '2026-12-01T00:00:00Z' } };
beforeEach(() => {
  mockAuthState.session = null;
  mockAuthState.listener = undefined;
  mockAuthState.updateUser.mockReset();
  setCurrentLocale('en');
});
afterEach(() => setCurrentLocale(undefined));

async function open() {
  await renderThemed(
    <MemberProvider>
      <Text>The app</Text>
    </MemberProvider>,
  );
  await settle();
}
const emit = (event: string, next: unknown) =>
  act(() => {
    mockAuthState.listener?.(event, next);
  });

describe('the routes above the app', () => {
  it('no session shows the welcome screen, never the gate or the app', async () => {
    await open();
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
    expect(screen.queryByText('Gate reached')).toBeNull();
  });

  it('a session goes through the onboarding gate before anything else', async () => {
    mockAuthState.session = session;
    await open();
    expect(screen.getByText('Gate reached')).toBeTruthy();
    expect(screen.queryByText('The app')).toBeNull();
  });

  it('a reset link (PASSWORD_RECOVERY) shows A-05b first, and the new password then continues to the gate', async () => {
    await open();
    await emit('PASSWORD_RECOVERY', session);
    expect(screen.getByText(t('authNewPasswordTitle'))).toBeTruthy();
    expect(screen.queryByText('Gate reached')).toBeNull();

    mockAuthState.updateUser.mockResolvedValue({ data: {}, error: null });
    const password = 'a long enough phrase';
    fireEvent.changeText(screen.getByLabelText(t('authNewPassword')), password);
    fireEvent.changeText(screen.getByLabelText(t('authConfirmPassword')), password);
    fireEvent.press(screen.getByLabelText(t('authSaveAndLogin')));
    await settle();
    expect(mockAuthState.updateUser).toHaveBeenCalledWith({ password });
    expect(screen.getByText('Gate reached')).toBeTruthy();
  });

  it('signing out during a reset returns to the welcome screen, not the stale reset screen', async () => {
    await open();
    await emit('PASSWORD_RECOVERY', session);
    // the member's own sign-out (the real client marks it, see lib/sign-out-intent.ts); a SIGNED_OUT nobody asked for is a refusal
    await deliberately(async () => emit('SIGNED_OUT', null));
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
  });
});
