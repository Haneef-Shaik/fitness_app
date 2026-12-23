import { act, fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text } from 'react-native';
import { t } from '@/lib/i18n';
import { OnboardingGate } from '../OnboardingGate';
import * as profilePrefetch from '@/data/profile-prefetch';
import * as shellPrefetch from '@/shell/access-prefetch';
import { discardAccountSnapshot, identityOf, prefetchAccountSnapshot } from '../snapshot-prefetch';
import { CONFIRMED_MAX_AGE_MS, createFirstRun } from '../first-run';
import { OWNER, memoryStore, renderThemed, settle } from './support';
import {
  DEVICE_POSTGREST_UNREACHABLE,
  FORBIDDEN_403,
  GATEWAY_502_EMPTY_CODE,
  NODE_POSTGREST_UNREACHABLE,
  POSTGREST_ABORTED,
  REVOKED_SESSION_401,
  SERVER_500_WITH_BODY,
} from './real-failures';

// The cold start of an account the server cannot be asked about, with every layer real except the three edges the device
// owns: the supabase client (a fake answering with the shapes supabase-js really returns), the encrypted device store and
// the member cache. SC-5's gate tests mocked the API and `deviceAdmits` themselves, so the real wiring was never run.

const BANNED_403 = { message: 'banned', code: '42501', status: 403 } as const;
const OTHER = '00000000-0000-4000-8000-000000000002';
const mockClient = { rpc: jest.fn(), from: jest.fn() };
const mockDevice = memoryStore();
const mockCaches = new Map<string, { __profile?: unknown } | null>();
/** Whose member cache was opened, in order: a superseded attempt must not open one. */
const mockOpened: string[] = [];
const mockHold: { next: Promise<void> | null } = { next: null };
const mockCacheClearFails = { on: false };
/** How a refused account's cache was dealt with: parked (the unsent sets kept) or cleared outright (erased). */
const mockCacheCalls: string[] = [];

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
  supabase: null,
  requireBackend: () => mockClient,
}));
jest.mock('../device-store', () => ({
  deviceStore: {
    getItem: (key: string) => mockDevice.getItem(key),
    setItem: (key: string, value: string) => mockDevice.setItem(key, value),
    removeItem: (key: string) => mockDevice.removeItem(key),
  },
}));
jest.mock('@/data/cache', () => ({
  openCache: async (userId: string) => {
    mockOpened.push(userId);
    // a test can hold the first open of a cache until it says so (a slow keychain or disk)
    const hold = mockHold.next;
    mockHold.next = null;
    if (hold) await hold;
    return {
      read: async () => {
        const drafts = mockCaches.get(userId);
        return drafts ? { data: {}, operations: [], drafts } : null;
      },
      close: async () => {},
      // A refusal parks the unsent operations and clears the rest (D17): the member-visible cache is cleared either way.
      park: async () => {
        mockCacheCalls.push('park');
        if (mockCacheClearFails.on) throw new Error('disk');
        mockCaches.set(userId, null);
        return 0;
      },
      restoreParked: async () => 0,
      clear: async () => {
        mockCacheCalls.push('clear');
        if (mockCacheClearFails.on) throw new Error('disk');
        mockCaches.set(userId, null);
      },
    };
  },
}));

const profileRow = (setup_step: string) => ({
  setup_step,
  setup_answers: {},
  display_name: 'Arjun',
  date_of_birth: '1990-01-01',
});
const query = (result: object) => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.retry = () => chain;
  chain.maybeSingle = async () => result;
  return chain;
};
/** The server answers: the account status and the profile row. */
function serverAnswers(accountStatus: string, row: ReturnType<typeof profileRow> | null) {
  mockClient.rpc.mockResolvedValue({ data: accountStatus, error: null, status: 200 });
  mockClient.from.mockReturnValue(query({ data: row, error: null, status: 200 }));
}
/** The response supabase-js returns for the first call when no HTTP answer came back (status 0, error without a status). */
const unreachable = (error: object = DEVICE_POSTGREST_UNREACHABLE) => ({
  data: null,
  error,
  count: null,
  status: 0,
  statusText: '',
});
const session = { user: { id: OWNER, email_confirmed_at: '2026-12-01T00:00:00Z' } } as never;
const sessionOf = (id: string) =>
  ({ user: { id, email_confirmed_at: '2026-12-01T00:00:00Z' } }) as never;
async function open(sess = session) {
  const view = await renderThemed(
    <OnboardingGate session={sess}>
      <Text>The app</Text>
    </OnboardingGate>,
  );
  await settle();
  return view;
}
const admitted = (id = OWNER) => createFirstRun(mockDevice).markAdmitted(id);

beforeEach(() => {
  mockClient.rpc.mockReset();
  mockClient.from.mockReset();
  mockDevice.kept.clear();
  mockCaches.clear();
  mockOpened.length = 0;
  mockHold.next = null;
  mockCacheClearFails.on = false;
  mockCacheCalls.length = 0;
});

describe('a cold start with no HTTP answer, on an account this device has admitted', () => {
  it.each([
    ['the failure captured on the device', DEVICE_POSTGREST_UNREACHABLE],
    ['the failure captured in node', NODE_POSTGREST_UNREACHABLE],
    ['a request aborted by a timeout', POSTGREST_ABORTED],
  ])('%s opens the app from the saved profile', async (_, failure) => {
    await admitted();
    mockClient.rpc.mockResolvedValue(unreachable(failure));
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('also opens when the profile read, not the status call, is the one that cannot be answered', async () => {
    await admitted();
    mockClient.rpc.mockResolvedValue({ data: 'active', error: null, status: 200 });
    mockClient.from.mockReturnValue(query(unreachable()));
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('an account set up before the gate existed (no marker, a cached profile) opens too', async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    mockClient.rpc.mockResolvedValue(unreachable());
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('writes the marker the next cold start reads: home online, then the same account opens offline', async () => {
    serverAnswers('active', profileRow('done'));
    const firstLaunch = await open();
    expect(screen.getByText('The app')).toBeTruthy();
    expect(await createFirstRun(mockDevice).wasAdmitted(OWNER)).toBe(true);
    // a kill and relaunch with the backend gone: a new gate, the same device store
    firstLaunch.unmount();
    mockClient.rpc.mockResolvedValue(unreachable());
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });
});

describe('a cold start with no HTTP answer, on an account this device has not admitted', () => {
  it('shows the load-failed state with Retry: never onboarding, never the app, never data', async () => {
    mockClient.rpc.mockResolvedValue(unreachable());
    await open();
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.queryByText(t('authEligTitle'))).toBeNull();
    expect(screen.getByText(t('errorTitle'))).toBeTruthy();
    expect(screen.getByText(t('errorConnectionBody'))).toBeTruthy();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });

  it('Retry works once the backend is back', async () => {
    mockClient.rpc.mockResolvedValueOnce(unreachable());
    await open();
    serverAnswers('active', profileRow('done'));
    fireEvent.press(screen.getByLabelText(t('authRetry')));
    await settle();
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it("another account's marker or cache never opens the app for this account", async () => {
    await admitted(OTHER);
    mockCaches.set(OTHER, { __profile: { id: OTHER } });
    mockClient.rpc.mockResolvedValue(unreachable());
    await open(sessionOf(OWNER));
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });

  it('an account that was never onboarded, or is under 18, is not admitted offline: the server answer took the marker back', async () => {
    await admitted();
    // online, the server says the account is not activated (an under-18 attempt leaves it so)
    serverAnswers('none', null);
    const firstLaunch = await open();
    expect(await createFirstRun(mockDevice).wasAdmitted(OWNER)).toBe(false);
    // the next cold start has no network
    firstLaunch.unmount();
    mockClient.rpc.mockResolvedValue(unreachable());
    await open();
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.queryByText(t('authEligTitle'))).toBeNull();
  });
});

describe('a server answer is never "the network is down", even on an admitted device', () => {
  it.each([
    ['a 401 (revoked session)', { ...REVOKED_SESSION_401 }, 401],
    ['a 403', { ...FORBIDDEN_403 }, 403],
    ['a 500 with a body', { ...SERVER_500_WITH_BODY, status: undefined }, 500],
    ['a gateway 502 with an empty code', { ...GATEWAY_502_EMPTY_CODE, status: undefined }, 502],
  ])('%s shows the error panel, never the cached app', async (_, error, status) => {
    await admitted();
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    mockClient.rpc.mockResolvedValue({ data: null, error, count: null, status, statusText: '' });
    await open();
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });
});

describe('a failure that is not an error object, on an admitted device', () => {
  it.each([
    ['undefined', undefined],
    ['a string', 'fetch failed'],
    ['null', null],
  ])('a rejection with %s shows the error panel, never the cached app', async (_, failure) => {
    await admitted();
    mockClient.rpc.mockRejectedValue(failure);
    await open();
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });
});

describe('a backend that accepts the connection and never answers', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const never = () => new Promise(() => {});
  const pass = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });

  it('shows the checking state first, then opens an account admitted long ago once the wait is over', async () => {
    // Older than the week the app opens on before asking (G19.cold): the server is waited for, as for every account before.
    await createFirstRun(mockDevice).markAdmitted(
      OWNER,
      () => Date.now() - CONFIRMED_MAX_AGE_MS - 1,
    );
    mockClient.rpc.mockReturnValue(never());
    await renderThemed(
      <OnboardingGate session={session}>
        <Text>The app</Text>
      </OnboardingGate>,
    );
    await pass(1000);
    expect(screen.getByText(t('authCheckingAccount'))).toBeTruthy();
    expect(screen.queryByText('The app')).toBeNull();
    await pass(15_000);
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('an account this device has not admitted gets the load-failed state with Retry, not an endless spinner', async () => {
    mockClient.rpc.mockReturnValue(never());
    await renderThemed(
      <OnboardingGate session={session}>
        <Text>The app</Text>
      </OnboardingGate>,
    );
    await pass(15_000);
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });

  it('a slow answer that arrives in time is still used', async () => {
    mockClient.rpc.mockReturnValue(
      new Promise((resolve) =>
        setTimeout(() => resolve({ data: 'active', error: null, status: 200 }), 4000),
      ),
    );
    mockClient.from.mockReturnValue(query({ data: profileRow('units'), error: null, status: 200 }));
    await renderThemed(
      <OnboardingGate session={session}>
        <Text>The app</Text>
      </OnboardingGate>,
    );
    await pass(5000);
    expect(screen.getByText(t('authUnitsTitle'))).toBeTruthy();
  });
});

describe('the account check asked when the sign-in became known (QA-3.cold)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    discardAccountSnapshot();
  });
  afterEach(() => jest.useRealTimers());
  const never = () => new Promise(() => {});
  const pass = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  const gate = () =>
    renderThemed(
      <OnboardingGate session={session}>
        <Text>The app</Text>
      </OnboardingGate>,
    );

  it('is used by the gate and not asked again', async () => {
    serverAnswers('active', profileRow('done'));
    prefetchAccountSnapshot(identityOf(session));
    await gate();
    await pass(50);
    expect(screen.getByText('The app')).toBeTruthy();
    expect(mockClient.rpc).toHaveBeenCalledTimes(1);
  });

  it('is not used by a gate that asks again after Retry', async () => {
    mockClient.rpc.mockReturnValue(never());
    prefetchAccountSnapshot(identityOf(session));
    await gate();
    await pass(15_000);
    expect(mockClient.rpc).toHaveBeenCalledTimes(1);
    serverAnswers('active', profileRow('done'));
    fireEvent.press(screen.getByLabelText(t('authRetry')));
    await pass(50);
    expect(mockClient.rpc).toHaveBeenCalledTimes(2);
    expect(screen.getByText('The app')).toBeTruthy();
  });

  it('never shows "Checking your account" for longer than ten seconds from the moment the gate mounts, whatever the early read does', async () => {
    mockClient.rpc.mockReturnValue(never());
    prefetchAccountSnapshot(identityOf(session));
    await pass(4000);
    await gate();
    await pass(9_900);
    expect(screen.getByText(t('authCheckingAccount'))).toBeTruthy();
    await pass(200);
    expect(screen.queryByText(t('authCheckingAccount'))).toBeNull();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });

  it('an early read that was refused shows the refusal, never the cached app', async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    mockClient.rpc.mockResolvedValue({
      data: null,
      error: { ...BANNED_403 },
      count: null,
      status: 403,
      statusText: '',
    });
    mockClient.from.mockReturnValue(query({ data: null, error: null, status: 200 }));
    prefetchAccountSnapshot(identityOf(session));
    await gate();
    await pass(50);
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });

  it('a member still in setup does not get the profile asked before the setup: it is dropped, so the workspace reads the finished one', async () => {
    const dropProfile = jest.spyOn(profilePrefetch, 'discardProfile');
    try {
      serverAnswers('active', profileRow('units'));
      await gate();
      await pass(50);
      expect(dropProfile).toHaveBeenCalled();
    } finally {
      dropProfile.mockRestore();
    }
  });

  it('a member who is ready for the app keeps the profile asked early', async () => {
    const dropProfile = jest.spyOn(profilePrefetch, 'discardProfile');
    try {
      serverAnswers('active', profileRow('done'));
      await gate();
      await pass(50);
      expect(dropProfile).not.toHaveBeenCalled();
      expect(screen.getByText('The app')).toBeTruthy();
    } finally {
      dropProfile.mockRestore();
    }
  });

  it('a disabled account found by the gate drops the early profile and gym roles too', async () => {
    const dropProfile = jest.spyOn(profilePrefetch, 'discardProfile');
    const dropRoles = jest.spyOn(shellPrefetch, 'discardShellAccess');
    try {
      serverAnswers('disabled', profileRow('done'));
      await gate();
      await pass(50);
      expect(dropProfile).toHaveBeenCalled();
      expect(dropRoles).toHaveBeenCalled();
    } finally {
      dropProfile.mockRestore();
      dropRoles.mockRestore();
    }
  });

  it('a refusal found by the gate drops the early profile and gym roles too, not only the cache', async () => {
    const dropProfile = jest.spyOn(profilePrefetch, 'discardProfile');
    const dropRoles = jest.spyOn(shellPrefetch, 'discardShellAccess');
    try {
      mockClient.rpc.mockResolvedValue({
        data: null,
        error: { ...BANNED_403 },
        count: null,
        status: 403,
        statusText: '',
      });
      mockClient.from.mockReturnValue(query({ data: null, error: null, status: 200 }));
      await gate();
      await pass(50);
      expect(dropProfile).toHaveBeenCalled();
      expect(dropRoles).toHaveBeenCalled();
    } finally {
      dropProfile.mockRestore();
      dropRoles.mockRestore();
    }
  });

  it('is dropped on sign-out: the gate of the next sign-in asks for itself', async () => {
    serverAnswers('active', profileRow('done'));
    prefetchAccountSnapshot(identityOf(session));
    discardAccountSnapshot();
    await gate();
    await pass(50);
    // The dropped read was asked once; the gate asks again for itself.
    expect(mockClient.rpc).toHaveBeenCalledTimes(2);
    expect(screen.getByText('The app')).toBeTruthy();
  });
});

describe('a superseded attempt never decides anything', () => {
  let switchTo: (id: string) => void = () => {};
  function Switchable() {
    const [id, setId] = useState(OWNER);
    switchTo = setId;
    return (
      <OnboardingGate session={sessionOf(id)}>
        <Text>The app</Text>
      </OnboardingGate>
    );
  }
  const mountSwitchable = () => renderThemed(<Switchable />);
  const never = () => new Promise(() => {});
  const pass = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("a signed-out screen: when the gate unmounts while waiting, the wait running out opens no one's cache", async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    mockClient.rpc.mockReturnValue(never());
    const view = await mountSwitchable();
    await pass(1000);
    view.unmount();
    await pass(15_000);
    expect(mockOpened).toEqual([]);
  });

  it("another account's attempt: the first account's wait running out later neither opens its cache nor changes the screen", async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    mockClient.rpc.mockReturnValueOnce(never()).mockResolvedValue(unreachable());
    await mountSwitchable();
    await pass(1000);
    act(() => switchTo(OTHER));
    await pass(15_000);
    // the second account is not admitted here: load-failed, not the first account's cached app
    expect(mockOpened).toEqual([OTHER]);
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });

  it('an attempt that is superseded while its device check is still running does not set the screen afterwards', async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    let release: () => void = () => {};
    mockHold.next = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockClient.rpc.mockResolvedValue(unreachable());
    await mountSwitchable();
    await pass(100);
    // the first account's cache open is held; meanwhile the member switches to an account this device never admitted
    act(() => switchTo(OTHER));
    await pass(100);
    release();
    await pass(100);
    expect(screen.queryByText('The app')).toBeNull();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });
});

describe('a taken-back admission outranks the cached profile (D17)', () => {
  it.each(['disabled', 'deletion_pending'] as const)(
    'an account the server answers as %s is forgotten here: the next start with no network does not open its cache',
    async (accountStatus) => {
      mockCaches.set(OWNER, { __profile: { id: OWNER } });
      await admitted();
      serverAnswers(accountStatus, profileRow('done'));
      const first = await open();
      expect(screen.queryByText('The app')).toBeNull();
      expect(await createFirstRun(mockDevice).wasAdmitted(OWNER)).toBe(false);
      expect(mockCaches.get(OWNER)).toBeNull();
      first.unmount();
      mockClient.rpc.mockResolvedValue(unreachable());
      await open();
      expect(screen.queryByText('The app')).toBeNull();
      expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
    },
  );

  it('even when the cache cannot be cleared, a refusal the server made is remembered: the cached profile no longer admits', async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    mockCacheClearFails.on = true;
    await admitted();
    serverAnswers('disabled', profileRow('done'));
    const first = await open();
    first.unmount();
    mockClient.rpc.mockResolvedValue(unreachable());
    await open();
    expect(screen.queryByText('The app')).toBeNull();
  });

  it('a revoked session (session_not_found) on the account check forgets the account too, and shows the error panel', async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    await admitted();
    mockClient.rpc.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: 'session_not_found',
        message: 'Session from session_id claim in JWT does not exist',
      },
      status: 403,
    });
    await open();
    expect(screen.queryByText('The app')).toBeNull();
    expect(mockCaches.get(OWNER)).toBeNull();
    // Parked, not wiped: a revoked session may be lifted, and the unsent sets are the member's (OD19-D17).
    expect(mockCacheCalls).toEqual(['park']);
  });

  it('an account the server says no longer exists (user_not_found) is the erasure: its cache is cleared outright, not parked (AC30)', async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    await admitted();
    mockClient.rpc.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: 'user_not_found',
        message: 'User from sub claim in JWT does not exist',
      },
      status: 403,
    });
    await open();
    expect(mockCaches.get(OWNER)).toBeNull();
    expect(mockCacheCalls).toEqual(['clear']);
  });

  it('a gateway error is not a refusal: the cache and the admission stay', async () => {
    mockCaches.set(OWNER, { __profile: { id: OWNER } });
    await admitted();
    mockClient.rpc.mockResolvedValue({ data: null, error: GATEWAY_502_EMPTY_CODE, status: 502 });
    await open();
    expect(mockCaches.get(OWNER)).toEqual({ __profile: { id: OWNER } });
    expect(await createFirstRun(mockDevice).wasAdmitted(OWNER)).toBe(true);
  });

  it('an account that is active again and finishes setup is admitted again (the refusal is lifted)', async () => {
    await admitted();
    serverAnswers('disabled', profileRow('done'));
    const first = await open();
    first.unmount();
    serverAnswers('active', profileRow('done'));
    const second = await open();
    expect(screen.getByText('The app')).toBeTruthy();
    second.unmount();
    mockClient.rpc.mockResolvedValue(unreachable());
    await open();
    expect(screen.getByText('The app')).toBeTruthy();
  });
});
