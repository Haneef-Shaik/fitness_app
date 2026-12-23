/**
 * PL-11 screen tests: what a member sees after the server refuses their sign-in. An erased account is told so in plain words
 * and loses what the phone kept; a merely revoked session is asked to sign in again and keeps its unsent sets parked. The
 * provider, the gate, `forgetAccount` and the status call are the real ones; only the network and the storage are faked.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { MemberProvider } from '../MemberProvider';

const USER = '00000000-0000-4000-8000-000000000001';

const mockCalls: string[] = [];
const mockDevice = new Map<string, string>();
const mockStart = jest.fn();
const mockSnapshot = jest.fn();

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
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  authStorageKey: null,
  requireBackend: () => ({}),
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: jest.fn() } } }),
      getSession: async () => ({ data: { session: null }, error: null }),
      signOut: async () => ({ error: null }),
      startAutoRefresh: jest.fn(),
      stopAutoRefresh: jest.fn(),
    },
  },
}));
jest.mock('../cold-start', () => ({ resolveColdStart: () => mockStart() }));
jest.mock('../cache', () => ({
  openCache: async () => ({
    read: async () => null,
    write: async () => {},
    close: async () => {},
    park: async () => {
      mockCalls.push('park');
      return 1;
    },
    restoreParked: async () => 0,
    clear: async () => {
      mockCalls.push('clear');
    },
  }),
}));
jest.mock('@/features/auth/device-store', () => ({
  deviceStore: {
    getItem: async (key: string) => mockDevice.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockDevice.set(key, value),
    removeItem: async (key: string) => void mockDevice.delete(key),
  },
}));
jest.mock('@/features/settings/push-device', () => ({ releasePushDevice: async () => {} }));
jest.mock('@/features/auth/onboarding-api', () => ({
  loadAccountSnapshot: (...args: unknown[]) => mockSnapshot(...args),
}));
jest.mock('@/shell/access-prefetch', () => ({
  prefetchShellAccess: jest.fn(),
  discardShellAccess: jest.fn(),
}));
jest.mock('../profile-prefetch', () => ({
  prefetchProfile: jest.fn(),
  discardProfile: jest.fn(),
  loadProfileEarly: jest.fn(async () => null),
}));
jest.mock('@/features/auth/AuthFlow', () => ({
  AuthFlow: () => {
    const { Text: Words } = jest.requireActual('react-native');
    return <Words>Welcome screen</Words>;
  },
}));
jest.mock('@/features/auth/FirstRunOffers', () => ({
  FirstRunOffers: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/features/auth/NewPasswordScreen', () => ({ NewPasswordScreen: () => null }));
jest.mock('@/features/auth/SetupStepScreen', () => ({ SetupStepScreen: () => null }));
jest.mock('@/features/auth/EligibilityScreen', () => ({ EligibilityScreen: () => null }));
jest.mock('@/features/gym/join/JoinGymFlow', () => ({ JoinGymFlow: () => null }));
jest.mock('../CommitBenchmarkScreen', () => ({ CommitBenchmarkScreen: () => null }));
jest.mock('@/lib/auth-callback', () => ({
  AUTH_CALLBACK_PATH: '/auth/callback',
  createAuthCallbackHandler: () => async () => {},
}));
jest.mock('expo-linking', () => ({
  createURL: () => 'fitlog://auth/callback',
  getInitialURL: async () => null,
  addEventListener: () => ({ remove: () => {} }),
}));

const savedEnv = { ...process.env };
let server: jest.SpyInstance;
const says = (status: 'erased' | 'unknown') => async () =>
  ({ status: 200, json: async () => ({ status }) }) as unknown as Response;

const tick = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
async function launch() {
  render(
    <ThemeProvider>
      <MemberProvider>
        <Text>Member home</Text>
      </MemberProvider>
    </ThemeProvider>,
  );
  for (let i = 0; i < 6; i += 1) await tick();
}

beforeEach(() => {
  setCurrentLocale('en');
  mockCalls.length = 0;
  mockDevice.clear();
  mockStart.mockReset();
  mockSnapshot.mockReset();
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://backend.example';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  server = jest.spyOn(global, 'fetch').mockImplementation(says('unknown'));
});
afterEach(() => server.mockRestore());
afterAll(() => {
  process.env = savedEnv;
});

const toldErased = () => {
  expect(screen.getByText(t('authErasedTitle'))).toBeTruthy();
  expect(screen.getByText(t('authErasedBody'))).toBeTruthy();
  expect(screen.queryByText(/sign in again/i)).toBeNull();
  expect(screen.queryByText(t('authRefusedTitle'))).toBeNull();
};
const askedToSignInAgain = () => {
  expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
  expect(screen.getByText(t('authRefusedBody'))).toBeTruthy();
  expect(screen.getByText(/sign in again/i)).toBeTruthy();
  expect(screen.queryByText(t('authErasedTitle'))).toBeNull();
};

describe('a sign-in the server refused', () => {
  beforeEach(() => mockStart.mockResolvedValue({ kind: 'refused', userId: USER }));

  it('tells an erased member so in plain words, and clears what the phone kept after parking it', async () => {
    server.mockImplementation(says('erased'));
    await launch();
    toldErased();
    // Parked first (the D17 step), cleared only once the server confirmed: the two never run at the same time.
    expect(mockCalls).toEqual(['park', 'clear']);
    fireEvent.press(screen.getByText(t('authErasedAction')));
    await tick();
    expect(screen.getByText('Welcome screen')).toBeTruthy();
  });

  it('asks a merely revoked session to sign in again, and keeps its unsent sets', async () => {
    await launch();
    askedToSignInAgain();
    expect(mockCalls).toEqual(['park']);
    expect(server).toHaveBeenCalledTimes(1);
  });

  it('asks to sign in again, and deletes nothing, when the status cannot be asked', async () => {
    server.mockImplementation(async () => {
      throw new TypeError('Network request failed');
    });
    await launch();
    askedToSignInAgain();
    expect(mockCalls).toEqual(['park']);
  });

  it('still clears the phone when the member leaves the notice before the answer arrives', async () => {
    let answer: (response: Response) => void = () => {};
    server.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    await launch();
    askedToSignInAgain();
    fireEvent.press(screen.getByText(t('authRefusedAction')));
    await tick();
    await act(async () => answer(await says('erased')()));
    for (let i = 0; i < 4; i += 1) await tick();
    expect(mockCalls).toEqual(['park', 'clear']);
    expect(screen.getByText('Welcome screen')).toBeTruthy();
  });

  it('asks nothing when the refusal itself said the account is gone', async () => {
    mockStart.mockResolvedValue({ kind: 'refused', userId: USER, erased: true });
    await launch();
    toldErased();
    expect(server).not.toHaveBeenCalled();
    expect(mockCalls).toEqual(['clear']);
  });

  it('says it in Hindi to a Hindi member', async () => {
    server.mockImplementation(says('erased'));
    setCurrentLocale('hi');
    await launch();
    expect(t('authErasedTitle')).toMatch(/[ऀ-ॿ]/);
    expect(screen.getByText(t('authErasedTitle'))).toBeTruthy();
    expect(screen.getByText(t('authErasedBody'))).toBeTruthy();
  });
});

describe('a refusal the onboarding gate finds with a sign-in the phone still holds', () => {
  const session = { user: { id: USER, email_confirmed_at: '2026-12-01T00:00:00Z' } };
  const refusal = Object.assign(new Error('Current sign-in required'), {
    code: '42501',
    status: 403,
  });
  const pending = {
    state: {
      session: { userId: USER, emailVerified: true },
      accountStatus: 'deletion_pending',
      profile: { setupStep: 'done' },
    },
    answers: {},
    displayName: null,
    dateOfBirth: null,
  };
  beforeEach(() => mockStart.mockResolvedValue({ kind: 'online', session }));

  it('tells an erased member so when the server refuses the session', async () => {
    mockSnapshot.mockRejectedValue(refusal);
    server.mockImplementation(says('erased'));
    await launch();
    toldErased();
    expect(mockCalls).toContain('clear');
  });

  it('keeps the error screen, and the parked sets, for a session that was only revoked', async () => {
    mockSnapshot.mockRejectedValue(refusal);
    await launch();
    expect(screen.getByText(t('errorTitle'))).toBeTruthy();
    expect(screen.queryByText(t('authErasedTitle'))).toBeNull();
    expect(mockCalls).toEqual(['park']);
  });

  it('tells an erased member so when the account reads as unavailable', async () => {
    mockSnapshot.mockResolvedValue(pending);
    server.mockImplementation(says('erased'));
    await launch();
    toldErased();
    expect(mockCalls).toContain('clear');
  });

  it('keeps the unavailable screen for an account that was not erased', async () => {
    mockSnapshot.mockResolvedValue(pending);
    await launch();
    expect(screen.getByText(t('authUnavailableTitle'))).toBeTruthy();
    expect(mockCalls).toEqual(['park']);
  });
});
