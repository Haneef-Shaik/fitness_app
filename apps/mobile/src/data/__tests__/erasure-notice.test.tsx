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
/** What the fake cache does when asked to park or clear: by default both finish at once. */
const mockCache = { park: async () => {}, clear: async () => {} };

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
const mockAuth = {
  onChange: (_: (event: string, session: unknown) => void): void => {},
};
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  authStorageKey: null,
  requireBackend: () => ({}),
  supabase: {
    auth: {
      onAuthStateChange: (handler: (event: string, session: unknown) => void) => {
        mockAuth.onChange(handler);
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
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
      await mockCache.park();
      return 1;
    },
    restoreParked: async () => 0,
    clear: async () => {
      mockCalls.push('clear');
      await mockCache.clear();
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
jest.mock('@/features/auth/SetupStepScreen', () => ({
  SetupStepScreen: () => {
    const { Text: Words } = jest.requireActual('react-native');
    return <Words>Their own setup</Words>;
  },
}));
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
const PENDING = 'fitlog.erasure-pending';
const OTHER = '00000000-0000-4000-8000-000000000002';
/** The stored list: `i` the account, `e` confirmed erased, `c` cleared, `t` the member told. */
const pending = () => JSON.parse(mockDevice.get(PENDING) ?? '[]') as object[];
/** What an earlier run of the app left on the phone about a refused account. */
const leftBehind = (entry: object) => {
  mockDevice.set(PENDING, JSON.stringify([entry]));
  mockDevice.set(`fitlog.firstrun.${USER}.refused`, '1');
};
const notErasedNotice = () => {
  expect(screen.queryByText(t('authErasedTitle'))).toBeNull();
};
/** Another member's account, open and at its own setup step. */
const otherSession = { user: { id: OTHER, email_confirmed_at: '2026-12-01T00:00:00Z' } };
const otherSnapshot = {
  state: {
    session: { userId: OTHER, emailVerified: true },
    accountStatus: 'active',
    profile: { setupStep: 'units' },
  },
  answers: {},
  displayName: null,
  dateOfBirth: null,
};
/** The notice is closed, the app is opened again: nothing is said, asked or cleared a second time. */
async function neverAgain(view: { unmount(): void }) {
  fireEvent.press(screen.getByText(t('authErasedAction')));
  await tick();
  expect(screen.getByText('Welcome screen')).toBeTruthy();
  await reopen(view);
  notErasedNotice();
  expect(screen.getByText('Welcome screen')).toBeTruthy();
  expect(server).not.toHaveBeenCalled();
  expect(mockCalls).toEqual([]);
  expect(pending()).toEqual([]);
}
/** A server whose answer the test sends when it chooses. */
function heldAnswer() {
  let answer: (response: Response) => void = () => {};
  server.mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
  );
  return async () => {
    await act(async () => answer(await says('erased')()));
    await settleAll();
  };
}
async function launch() {
  const view = render(
    <ThemeProvider>
      <MemberProvider>
        <Text>Member home</Text>
      </MemberProvider>
    </ThemeProvider>,
  );
  await settleAll();
  return view;
}
async function settleAll() {
  for (let i = 0; i < 8; i += 1) await tick();
}
/** The app is closed and opened again, signed out: the refused sign-in is gone from the phone by then. */
async function reopen(view: { unmount(): void }) {
  view.unmount();
  mockCalls.length = 0;
  server.mockClear();
  mockStart.mockResolvedValue({ kind: 'signed_out' });
  return launch();
}

beforeEach(() => {
  setCurrentLocale('en');
  mockCalls.length = 0;
  mockDevice.clear();
  mockStart.mockReset();
  mockSnapshot.mockReset();
  mockCache.park = async () => {};
  mockCache.clear = async () => {};
  mockAuth.onChange = () => {};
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

  it('still clears and tells the member who left the notice before the answer arrived', async () => {
    const erasedNow = heldAnswer();
    const view = await launch();
    askedToSignInAgain();
    fireEvent.press(screen.getByText(t('authRefusedAction')));
    await tick();
    await erasedNow();
    expect(mockCalls).toEqual(['park', 'clear']);
    toldErased();
    await neverAgain(view);
  });

  it('does not interrupt another member, and tells the erased one at the next signed-out start', async () => {
    let auth: (event: string, session: unknown) => void = () => {};
    mockAuth.onChange = (handler) => {
      auth = handler;
    };
    const erasedNow = heldAnswer();
    mockSnapshot.mockResolvedValue(otherSnapshot);
    const view = await launch();
    fireEvent.press(screen.getByText(t('authRefusedAction')));
    await tick();
    await act(async () => auth('SIGNED_IN', otherSession));
    await settleAll();
    await erasedNow();
    notErasedNotice();
    expect(screen.getByText('Their own setup')).toBeTruthy();
    expect(pending()).toEqual([{ i: USER, e: 1, c: 1 }]);

    server.mockImplementation(says('unknown'));
    await reopen(view);
    toldErased();
    expect(server).not.toHaveBeenCalled();
    expect(mockCalls).toEqual([]);
    expect(pending()).toEqual([]);
  });

  it('clears without a second notice when clearing failed after the member was told', async () => {
    server.mockImplementation(says('erased'));
    mockCache.clear = async () => {
      throw new Error('database is locked');
    };
    const view = await launch();
    toldErased();
    expect(pending()).toEqual([{ i: USER, e: 1, t: 1 }]);
    mockCache.clear = async () => {};
    await reopen(view);
    notErasedNotice();
    expect(screen.getByText('Welcome screen')).toBeTruthy();
    expect(mockCalls).toEqual(['clear']);
    expect(server).not.toHaveBeenCalled();
    expect(pending()).toEqual([]);
  });

  it('tells a member once when the refusal itself said the account is gone', async () => {
    mockStart.mockResolvedValue({ kind: 'refused', userId: USER, erased: true });
    const view = await launch();
    toldErased();
    await neverAgain(view);
  });

  it('does not start clearing until the parking has finished', async () => {
    server.mockImplementation(says('erased'));
    let parked: () => void = () => {};
    mockCache.park = () =>
      new Promise<void>((resolve) => {
        parked = resolve;
      });
    await launch();
    expect(mockCalls).toEqual(['park']);
    await act(async () => parked());
    await settleAll();
    expect(mockCalls).toEqual(['park', 'clear']);
  });

  it('asks again at the next start when the erasure was not confirmed yet, then clears and tells the member', async () => {
    const view = await launch();
    askedToSignInAgain();
    expect(pending()).toEqual([{ i: USER }]);
    server.mockImplementation(says('erased'));
    await reopen(view);
    toldErased();
    expect(mockCalls).toEqual(['clear']);
    expect(pending()).toEqual([]);
  });

  it('asks again at the next start when the status could not be asked', async () => {
    server.mockImplementation(async () => {
      throw new TypeError('Network request failed');
    });
    const view = await launch();
    server.mockImplementation(says('erased'));
    await reopen(view);
    toldErased();
    expect(mockCalls).toEqual(['clear']);
  });

  it('keeps asking, once a start, while the account is only refused', async () => {
    const view = await launch();
    await reopen(view);
    expect(server).toHaveBeenCalledTimes(1);
    expect(mockCalls).toEqual([]);
    expect(screen.getByText('Welcome screen')).toBeTruthy();
    expect(pending()).toEqual([{ i: USER }]);
  });

  it('never asks about an account that was admitted again, and drops it from the list', async () => {
    const view = await launch();
    // What the gate writes on the next server answer of `home`.
    mockDevice.delete(`fitlog.firstrun.${USER}.refused`);
    server.mockImplementation(says('erased'));
    await reopen(view);
    expect(server).not.toHaveBeenCalled();
    expect(mockCalls).toEqual([]);
    expect(pending()).toEqual([]);
  });

  it('asks a second, revoked account to sign in again after an erased one', async () => {
    let auth: (event: string, session: unknown) => void = () => {};
    mockAuth.onChange = (handler) => {
      auth = handler;
    };
    server.mockImplementation(says('erased'));
    await launch();
    toldErased();
    fireEvent.press(screen.getByText(t('authErasedAction')));
    server.mockImplementation(says('unknown'));
    mockSnapshot.mockRejectedValue(
      Object.assign(new Error('Current sign-in required'), { code: '42501', status: 403 }),
    );
    await act(async () =>
      auth('SIGNED_IN', { user: { id: OTHER, email_confirmed_at: '2026-12-01T00:00:00Z' } }),
    );
    await settleAll();
    askedToSignInAgain();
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

describe('what an earlier run left unfinished', () => {
  it('tells a member the app closed on before the notice, without the network, and finishes clearing', async () => {
    leftBehind({ i: USER, e: 1 });
    mockStart.mockResolvedValue({ kind: 'signed_out' });
    server.mockImplementation(async () => {
      throw new TypeError('Network request failed');
    });
    const view = await launch();
    toldErased();
    expect(server).not.toHaveBeenCalled();
    expect(mockCalls).toEqual(['clear']);
    await neverAgain(view);
  });

  it('clears an erased account while another is open, and tells its member when nobody is signed in', async () => {
    leftBehind({ i: USER });
    mockStart.mockResolvedValue({ kind: 'online', session: otherSession });
    mockSnapshot.mockResolvedValue(otherSnapshot);
    server.mockImplementation(says('erased'));
    const view = await launch();
    notErasedNotice();
    expect(screen.getByText('Their own setup')).toBeTruthy();
    expect(mockCalls).toEqual(['clear']);
    expect(pending()).toEqual([{ i: USER, e: 1, c: 1 }]);
    await reopen(view);
    toldErased();
    expect(server).not.toHaveBeenCalled();
    expect(pending()).toEqual([]);
  });
});

describe('a refusal the onboarding gate finds with a sign-in the phone still holds', () => {
  const session = { user: { id: USER, email_confirmed_at: '2026-12-01T00:00:00Z' } };
  const refusal = Object.assign(new Error('Current sign-in required'), {
    code: '42501',
    status: 403,
  });
  const pendingDeletion = {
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

  it('asks a session that was only revoked to sign in again, and keeps its unsent sets', async () => {
    mockSnapshot.mockRejectedValue(refusal);
    await launch();
    askedToSignInAgain();
    expect(mockCalls).toEqual(['park']);
  });

  it('tells a member so at once when the refusal says the account is gone', async () => {
    mockSnapshot.mockRejectedValue(
      Object.assign(new Error('User not found'), { code: 'user_not_found', status: 404 }),
    );
    await launch();
    toldErased();
    expect(server).not.toHaveBeenCalled();
    expect(mockCalls).toEqual(['clear']);
  });

  it('still clears and tells the member who signed out of the unavailable screen before the answer', async () => {
    mockSnapshot.mockResolvedValue(pendingDeletion);
    const erasedNow = heldAnswer();
    let auth: (event: string, session: unknown) => void = () => {};
    mockAuth.onChange = (handler) => {
      auth = handler;
    };
    const view = await launch();
    fireEvent.press(screen.getByText(t('authSignOut')));
    await act(async () => auth('SIGNED_OUT', null));
    await erasedNow();
    expect(mockCalls).toEqual(['park', 'clear']);
    toldErased();
    await neverAgain(view);
  });

  it('tells an erased member so when the account reads as unavailable', async () => {
    mockSnapshot.mockResolvedValue(pendingDeletion);
    server.mockImplementation(says('erased'));
    await launch();
    toldErased();
    expect(mockCalls).toContain('clear');
  });

  it('keeps the unavailable screen for an account that was not erased', async () => {
    mockSnapshot.mockResolvedValue(pendingDeletion);
    await launch();
    expect(screen.getByText(t('authUnavailableTitle'))).toBeTruthy();
    expect(mockCalls).toEqual(['park']);
  });
});
