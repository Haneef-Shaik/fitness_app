/**
 * PL-11 screen tests: what a member sees after the server refuses their sign-in. An erased account is told so in plain words
 * and loses what the phone kept; a merely revoked session is asked to sign in again and keeps its unsent sets parked. The
 * provider, the gate, `forgetAccount` and the status call are the real ones; only the network and the storage are faked.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Text, type AppStateStatus } from 'react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { noteRefusal } from '@/lib/refusal-evidence';
import { ThemeProvider } from '@/theme';
import { MemberProvider } from '../MemberProvider';

const USER = '00000000-0000-4000-8000-000000000001';

const mockCalls: string[] = [];
const mockDevice = new Map<string, string>();
/** Keys the fake secure store fails to read. */
const mockUnreadable = new Set<string>();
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
    getItem: async (key: string) => {
      if (mockUnreadable.has(key)) throw new Error('secure store locked');
      return mockDevice.get(key) ?? null;
    },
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
/** Neither erased notice: the one after a refusal, nor the one told late. */
const notErasedNotice = () => {
  expect(screen.queryByText(t('authErasedTitle'))).toBeNull();
  expect(screen.queryByText(t('authErasedLaterTitle'))).toBeNull();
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
  mockUnreadable.clear();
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
/** The notice told late: whoever holds the phone may read it, so it never says the account is theirs. */
const toldLate = () => {
  expect(screen.getByText(t('authErasedLaterTitle'))).toBeTruthy();
  expect(screen.getByText(t('authErasedLaterBody'))).toBeTruthy();
  expect(screen.queryByText(/your account/i)).toBeNull();
  expect(screen.queryByText(/create a new account/i)).toBeNull();
  expect(screen.queryByText(/sign in again/i)).toBeNull();
  expect(screen.queryByText(t('authErasedTitle'))).toBeNull();
};
const askedToSignInAgain = () => {
  expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
  expect(screen.getByText(t('authRefusedBody'))).toBeTruthy();
  expect(screen.getByText(/sign in again/i)).toBeTruthy();
  notErasedNotice();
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
    toldLate();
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
    toldLate();
    expect(server).not.toHaveBeenCalled();
    expect(mockCalls).toEqual([]);
    expect(pending()).toEqual([]);
  });

  it('never calls the account theirs when the phone has since been used by someone else', async () => {
    let auth: (event: string, session: unknown) => void = () => {};
    mockAuth.onChange = (handler) => {
      auth = handler;
    };
    mockSnapshot.mockResolvedValue(otherSnapshot);
    const view = await launch();
    askedToSignInAgain();
    fireEvent.press(screen.getByText(t('authRefusedAction')));
    await tick();
    await act(async () => auth('SIGNED_IN', otherSession));
    await settleAll();
    // The other member opens the app again, and the first account is now confirmed erased.
    view.unmount();
    mockStart.mockResolvedValue({ kind: 'online', session: otherSession });
    server.mockImplementation(says('erased'));
    const second = await launch();
    notErasedNotice();
    // Confirmed while the other member had the app open, and still owed.
    expect(pending()).toEqual([{ i: USER, e: 1, c: 1 }]);
    await act(async () => auth('SIGNED_OUT', null));
    await settleAll();
    notErasedNotice();
    await reopen(second);
    toldLate();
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
    toldLate();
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
    toldLate();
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

  it('says the late notice in Hindi too, without calling the account theirs', async () => {
    setCurrentLocale('hi');
    leftBehind({ i: USER, e: 1, c: 1 });
    mockStart.mockResolvedValue({ kind: 'signed_out' });
    await launch();
    expect(t('authErasedLaterTitle')).toMatch(/[ऀ-ॿ]/);
    expect(t('authErasedLaterBody')).toMatch(/[ऀ-ॿ]/);
    expect(screen.getByText(t('authErasedLaterTitle'))).toBeTruthy();
    expect(screen.getByText(t('authErasedLaterBody'))).toBeTruthy();
    expect(screen.queryByText(/आपका|अपना|नया खाता/)).toBeNull();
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
    toldLate();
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
    toldLate();
    expect(server).not.toHaveBeenCalled();
    expect(pending()).toEqual([]);
  });
});

describe('an old erasure record and an account that is open', () => {
  const session = { user: { id: USER, email_confirmed_at: '2026-12-01T00:00:00Z' } };
  const answers = (setupStep: string) => ({
    ...otherSnapshot,
    state: {
      session: { userId: USER, emailVerified: true },
      accountStatus: 'active',
      profile: { setupStep },
    },
  });

  it.each(['done', 'units'])(
    'is left alone until the gate answers, and dropped when it admits the account (%s)',
    async (step) => {
      leftBehind({ i: USER, e: 1 });
      mockStart.mockResolvedValue({ kind: 'online', session });
      let answer: (snapshot: unknown) => void = () => {};
      mockSnapshot.mockImplementation(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const view = await launch();
      expect(mockCalls).toEqual([]);
      expect(pending()).toEqual([{ i: USER, e: 1 }]);
      await act(async () => answer(answers(step)));
      await settleAll();
      expect(pending()).toEqual([]);
      await reopen(view);
      notErasedNotice();
      expect(mockCalls).toEqual([]);
    },
  );

  it('is dropped when an account opened offline is later read as active', async () => {
    leftBehind({ i: USER, e: 1 });
    let renewed: (outcome: unknown) => void = () => {};
    mockStart.mockResolvedValue({
      kind: 'offline',
      userId: USER,
      settled: new Promise((resolve) => {
        renewed = resolve;
      }),
    });
    mockSnapshot.mockResolvedValue(answers('done'));
    const view = await launch();
    await act(async () => renewed({ kind: 'session', session }));
    await settleAll();
    expect(pending()).toEqual([]);
    await reopen(view);
    notErasedNotice();
    expect(mockCalls).toEqual([]);
  });

  it('is kept when an account opened offline reads as active with no profile', async () => {
    leftBehind({ i: USER, e: 1, c: 1 });
    let renewed: (outcome: unknown) => void = () => {};
    mockStart.mockResolvedValue({
      kind: 'offline',
      userId: USER,
      settled: new Promise((resolve) => {
        renewed = resolve;
      }),
    });
    mockSnapshot.mockResolvedValue({
      ...answers('done'),
      state: { ...answers('done').state, profile: null },
    });
    await launch();
    await act(async () => renewed({ kind: 'session', session }));
    await settleAll();
    expect(mockSnapshot).toHaveBeenCalled();
    expect(pending()).toEqual([{ i: USER, e: 1, c: 1 }]);
  });

  it('is not dropped by an active answer that arrives after the account was refused', async () => {
    let auth: (event: string, signedIn: unknown) => void = () => {};
    mockAuth.onChange = (handler) => {
      auth = handler;
    };
    leftBehind({ i: USER, e: 1, c: 1 });
    let renewed: (outcome: unknown) => void = () => {};
    mockStart.mockResolvedValue({
      kind: 'offline',
      userId: USER,
      settled: new Promise((resolve) => {
        renewed = resolve;
      }),
    });
    let answer: (snapshot: unknown) => void = () => {};
    mockSnapshot.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await launch();
    await act(async () => renewed({ kind: 'session', session }));
    noteRefusal();
    await act(async () => auth('SIGNED_OUT', null));
    await settleAll();
    askedToSignInAgain();
    await act(async () => answer(answers('done')));
    await settleAll();
    expect(pending()).toEqual([{ i: USER, e: 1, c: 1 }]);
  });

  it('is not acted on for a sign-in this device has not admitted', async () => {
    leftBehind({ i: USER, e: 1 });
    mockStart.mockResolvedValue({ kind: 'not_admitted', userId: USER });
    await launch();
    expect(mockCalls).toEqual([]);
    expect(pending()).toEqual([{ i: USER, e: 1 }]);
  });

  it('is kept when the gate reads no activated account', async () => {
    leftBehind({ i: USER, e: 1 });
    mockStart.mockResolvedValue({ kind: 'online', session });
    mockSnapshot.mockResolvedValue({
      ...answers('done'),
      state: { ...answers('done').state, accountStatus: 'none', profile: null },
    });
    await launch();
    expect(pending()).toEqual([{ i: USER, e: 1 }]);
  });

  it('is not acted on for an account opened offline', async () => {
    leftBehind({ i: USER, e: 1 });
    mockStart.mockResolvedValue({ kind: 'offline', userId: USER, settled: new Promise(() => {}) });
    await launch();
    expect(mockCalls).not.toContain('clear');
    expect(pending()).toEqual([{ i: USER, e: 1 }]);
  });
});

describe('a confirmed erasure is neither lost nor told twice', () => {
  // Held until the test ends, then released: what is in hand lives in the module, so nothing may stay unfinished.
  const held: (() => void)[] = [];
  const neverDone = () => new Promise<void>((resolve) => held.push(resolve));
  afterEach(async () => {
    held.splice(0).forEach((release) => release());
    await settleAll();
  });
  const refusedHere = () => mockStart.mockResolvedValue({ kind: 'refused', userId: USER });

  it.each([
    ['the refusal', () => refusedHere()],
    [
      'the next start',
      () => {
        leftBehind({ i: USER });
        mockStart.mockResolvedValue({ kind: 'signed_out' });
      },
    ],
  ])('writes the confirmation down before clearing, at %s', async (_, arrange) => {
    arrange();
    server.mockImplementation(says('erased'));
    mockCache.clear = neverDone;
    await launch();
    expect(mockCalls).toContain('clear');
    expect(pending()).toEqual([{ i: USER, e: 1 }]);
  });

  it('does not tell a second time when the answer of a retry arrives after the notice', async () => {
    leftBehind({ i: USER });
    mockStart.mockResolvedValue({
      kind: 'online',
      session: { user: { id: USER, email_confirmed_at: '2026-12-01T00:00:00Z' } },
    });
    let gateFails: (error: Error) => void = () => {};
    mockSnapshot.mockImplementation(
      () =>
        new Promise((_, reject) => {
          gateFails = reject;
        }),
    );
    const erasedNow = heldAnswer();
    await launch();
    expect(server).toHaveBeenCalledTimes(1);
    await act(async () =>
      gateFails(
        Object.assign(new Error('User not found'), { code: 'user_not_found', status: 404 }),
      ),
    );
    await settleAll();
    toldErased();
    fireEvent.press(screen.getByText(t('authErasedAction')));
    await tick();
    await erasedNow();
    notErasedNotice();
    expect(screen.getByText('Welcome screen')).toBeTruthy();
    expect(pending()).toEqual([]);
  });

  it('does not tell again when clearing finishes after the notice was left', async () => {
    mockStart.mockResolvedValue({ kind: 'refused', userId: USER, erased: true });
    let cleared: () => void = () => {};
    mockCache.clear = () =>
      new Promise<void>((resolve) => {
        cleared = resolve;
      });
    await launch();
    toldErased();
    fireEvent.press(screen.getByText(t('authErasedAction')));
    await tick();
    await act(async () => cleared());
    await settleAll();
    notErasedNotice();
    expect(screen.getByText('Welcome screen')).toBeTruthy();
  });

  it('leaves an account that is being handled to its refusal: one ask, nothing cleared early', async () => {
    leftBehind({ i: USER });
    refusedHere();
    mockCache.park = neverDone;
    await launch();
    expect(server).toHaveBeenCalledTimes(1);
    expect(mockCalls).toEqual(['park']);
  });

  it('keeps the record when it cannot tell whether the account was admitted again', async () => {
    leftBehind({ i: USER });
    mockUnreadable.add(`fitlog.firstrun.${USER}.refused`);
    mockStart.mockResolvedValue({ kind: 'signed_out' });
    await launch();
    expect(pending()).toEqual([{ i: USER }]);
    expect(server).not.toHaveBeenCalled();
    expect(mockCalls).toEqual([]);
  });

  it('does not replace an account opened offline with another account’s notice', async () => {
    leftBehind({ i: USER, e: 1 });
    mockStart.mockResolvedValue({ kind: 'offline', userId: OTHER, settled: new Promise(() => {}) });
    await launch();
    notErasedNotice();
    expect(screen.queryByText('Welcome screen')).toBeNull();
    expect(pending()).toEqual([{ i: USER, e: 1, c: 1 }]);
  });

  it('does not replace another account’s refusal notice, and keeps the record', async () => {
    leftBehind({ i: USER, e: 1 });
    mockStart.mockResolvedValue({ kind: 'refused', userId: OTHER });
    await launch();
    askedToSignInAgain();
    expect(pending()).toContainEqual({ i: USER, e: 1, c: 1 });
  });

  it('counts a notice as seen only once the app is in front', async () => {
    const listeners = new Set<(state: AppStateStatus) => void>();
    // Swapped by hand: restoring a spy over the preset's own mock would leave it returning nothing.
    const listen = AppState.addEventListener;
    AppState.addEventListener = ((_: string, handler: (state: AppStateStatus) => void) => {
      listeners.add(handler);
      return { remove: () => void listeners.delete(handler) };
    }) as never;
    const before = AppState.currentState;
    AppState.currentState = 'background';
    try {
      leftBehind({ i: USER, e: 1, c: 1 });
      mockStart.mockResolvedValue({ kind: 'signed_out' });
      await launch();
      toldLate();
      expect(pending()).toEqual([{ i: USER, e: 1, c: 1 }]);
      AppState.currentState = 'active';
      await act(async () => [...listeners].forEach((handler) => handler('active')));
      await settleAll();
      expect(pending()).toEqual([]);
    } finally {
      AppState.currentState = before;
      AppState.addEventListener = listen;
    }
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
    toldLate();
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
