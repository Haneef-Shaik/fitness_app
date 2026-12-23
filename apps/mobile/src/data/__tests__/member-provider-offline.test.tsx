/**
 * MB-1.offline (D15, D17) through the real MemberProvider: the cold start of a stored sign-in whose access token has run out.
 * Real: the provider, the start decision, the renewal, the member store, the session actions and the first-run record.
 * Faked: the auth client (what it answers, and when), the device's secure storage, the member cache file and the server calls.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { Operation } from '@fitlog/domain';
import { t } from '@/lib/i18n';
import { deliberately } from '@/lib/sign-out-intent';
import { noteRefusal, takeRefusal } from '@/lib/refusal-evidence';
import { firstRun } from '@/features/auth/session-actions';
import { OWNER, renderThemed } from '@/features/auth/__tests__/support';
import { MemberProvider, useMember } from '../MemberProvider';
import { rewriteInTurn } from '../store-closing';
import { emptyMemberData, type LocalCache, type MemberData, type Profile } from '../types';

const PROFILE: Profile = {
  id: OWNER,
  displayName: 'Saved on this phone',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const NOW = Date.now();
type Answer = { data: { session: unknown }; error: unknown };

const mock = {
  stored: null as string | null,
  /** Resolves the pending `getSession()` of the auth client; never called = the client is still retrying. */
  answerSession: (_: Answer) => {},
  getSession: jest.fn(),
  listener: undefined as ((event: string, session: unknown) => void) | undefined,
  cache: undefined as { saved: unknown; cleared: number; opened: number } | undefined,
  /** A pending close of the member cache (a store still writing): the cache's close waits for it. */
  holdClose: null as Promise<void> | null,
  /** A pending read of the member cache: the workspace is still opening while it waits. */
  holdRead: null as Promise<void> | null,
  signOut: jest.fn(),
  loadProfile: jest.fn(),
  loadMemberData: jest.fn(),
  currentUserId: jest.fn(),
  /** The account status the server gives once it can be asked. */
  account: jest.fn(),
};

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('@/lib/supabase', () => {
  const auth = {
    getSession: (...args: unknown[]) => mock.getSession(...args),
    onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
      mock.listener = listener;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    },
    signOut: (...args: unknown[]) => mock.signOut(...args),
    startAutoRefresh: jest.fn(),
    stopAutoRefresh: jest.fn(),
  };
  const backend = { auth };
  return {
    supabase: backend,
    backendConfigured: true,
    authStorageKey: 'sb-test-auth-token',
    requireBackend: () => backend,
  };
});
jest.mock('@/lib/auth-storage', () => ({
  authStorage: { getItem: async () => mock.stored },
}));
jest.mock('@/data/api', () => ({
  loadProfile: (...a: unknown[]) => mock.loadProfile(...a),
  currentUserId: (...a: unknown[]) => mock.currentUserId(...a),
  loadMemberData: (...a: unknown[]) => mock.loadMemberData(...a),
  sendOperation: async () => undefined,
}));
jest.mock('@/data/cache', () => ({
  openCache: async () => {
    const state = mock.cache;
    if (!state) throw new Error('no cache');
    state.opened += 1;
    const cache: LocalCache = {
      read: async () => {
        await mock.holdRead;
        return state.saved as {
          data: MemberData;
          operations: Operation[];
          drafts: Record<string, unknown>;
        };
      },
      write: async (data, operations, drafts) => {
        state.saved = { data, operations, drafts };
      },
      close: async () => {
        await mock.holdClose;
      },
      // A refusal parks the unsent operations and clears the rest (D17): to the member that is the same as a clear.
      park: async () => {
        state.cleared += 1;
        state.saved = null;
        return 0;
      },
      restoreParked: async () => 0,
      clear: async () => {
        state.cleared += 1;
        state.saved = null;
      },
    };
    return cache;
  },
}));
jest.mock('@/data/gym-outbox', () => ({ syncGymOutbox: async () => {} }));
jest.mock('@/features/auth/onboarding-api', () => ({
  loadAccountSnapshot: (...a: unknown[]) => mock.account(...a),
}));
jest.mock('@/features/auth/OnboardingGate', () => ({
  OnboardingGate: ({ children }: { children: unknown }) => children,
}));
jest.mock('@/lib/auth-callback', () => ({
  AUTH_CALLBACK_PATH: '/auth/callback',
  createAuthCallbackHandler: () => async () => {},
}));
jest.mock('expo-linking', () => ({
  createURL: () => 'fitlog://auth/callback',
  getInitialURL: async () => null,
  addEventListener: () => ({ remove: () => {} }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useRootNavigationState: () => ({ key: 'root' }),
}));
jest.mock('expo-secure-store', () => {
  const kept = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => kept.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void kept.set(key, value),
    deleteItemAsync: async (key: string) => void kept.delete(key),
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000009' }));
jest.mock('../../features/auth/provider-sign-in', () => ({
  providerConfiguration: () => null,
  offeredSignIns: () => [],
  signInWithProvider: jest.fn(),
  providerOutcomeKey: () => null,
}));

const stored = (expiresInS: number) =>
  JSON.stringify({
    access_token: 'a',
    refresh_token: 'r',
    expires_at: Math.floor(NOW / 1000) + expiresInS,
    user: { id: OWNER },
  });
const noNetwork = () =>
  Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError', status: 0 });
const refusal = (code: string, status = 400) => ({ name: 'AuthApiError', status, code });

/** The auth client answering after its own retries: nothing for a long time, then this. */
function clientStillRetrying() {
  mock.getSession.mockImplementation(
    () => new Promise<Answer>((resolve) => (mock.answerSession = resolve)),
  );
}

function Probe() {
  const { offline } = useMember();
  return <Text>{offline ? 'APP offline' : 'APP online'}</Text>;
}
async function open() {
  await renderThemed(
    <MemberProvider>
      <Probe />
    </MemberProvider>,
  );
}
const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const admittedCache = () => {
  mock.cache = {
    saved: { data: emptyMemberData(), operations: [], drafts: { __profile: PROFILE } },
    cleared: 0,
    opened: 0,
  };
};

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW });
  mock.stored = stored(-2 * 3600);
  mock.listener = undefined;
  mock.getSession.mockReset();
  takeRefusal();
  mock.holdClose = null;
  mock.holdRead = null;
  mock.signOut.mockReset().mockResolvedValue({ error: null });
  mock.loadProfile.mockReset().mockRejectedValue(new Error('must not be asked while offline'));
  mock.loadMemberData.mockReset().mockResolvedValue(emptyMemberData());
  mock.currentUserId.mockReset().mockResolvedValue(OWNER);
  mock.account.mockReset().mockImplementation(async () => ({
    state: {
      session: { userId: OWNER, emailVerified: true },
      accountStatus: 'active',
      profile: { setupStep: 'done' },
    },
    answers: {},
  }));
  admittedCache();
  await firstRun.clear(OWNER);
  await firstRun.markAdmitted(OWNER);
});
afterEach(() => jest.useRealTimers());

describe('box 1: more than an hour after the last renewal, with no network', () => {
  it('opens the admitted account on its own data with the offline notice, well inside 3 s, while the client is still retrying', async () => {
    clientStillRetrying();
    await open();
    await pass(1_300);
    expect(screen.getByText('APP offline')).toBeTruthy();
    // nothing waited on the auth client's retries: the profile and the member data were never asked of the server
    expect(mock.loadProfile).not.toHaveBeenCalled();
    expect(mock.loadMemberData).not.toHaveBeenCalled();
  });

  it('opens it too when the renewal fails by network at once', async () => {
    mock.getSession.mockResolvedValue({ data: { session: null }, error: noNetwork() });
    await open();
    await pass(100);
    expect(screen.getByText('APP offline')).toBeTruthy();
  });

  it('opens it when the renewal ends in a gateway error or a timeout (not a refusal)', async () => {
    for (const status of [503, 504]) {
      mock.getSession.mockResolvedValue({
        data: { session: null },
        error: { name: 'AuthRetryableFetchError', status },
      });
      const view = await renderThemed(
        <MemberProvider>
          <Probe />
        </MemberProvider>,
      );
      await pass(100);
      expect(screen.getByText('APP offline')).toBeTruthy();
      view.unmount();
    }
  });

  it('keeps the stored sign-in: it asks again, and when the network is back the account works as before', async () => {
    mock.getSession
      .mockImplementationOnce(
        () => new Promise<Answer>((resolve) => (mock.answerSession = resolve)),
      )
      .mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    await open();
    await pass(1_300);
    mock.answerSession({ data: { session: null }, error: noNetwork() });
    // a store tick asks the server (refused at once while offline) and starts the renewal again; the next tick gets through
    await pass(16_000);
    await pass(16_000);
    // the retry found the network: the member store's own timer reached the server
    expect(mock.getSession.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mock.loadMemberData).toHaveBeenCalled();
    expect(screen.getByText('APP online')).toBeTruthy();
  });

  it('the client\'s own "signed out" initial event, which it sends after its retries, does not close the open account', async () => {
    clientStillRetrying();
    await open();
    await pass(1_300);
    mock.answerSession({ data: { session: null }, error: noNetwork() });
    act(() => mock.listener?.('INITIAL_SESSION', null));
    await pass(100);
    expect(screen.getByText('APP offline')).toBeTruthy();
    expect(mock.cache?.cleared).toBe(0);
  });

  it('an account this device never admitted is not opened from a cache', async () => {
    await firstRun.clear(OWNER);
    mock.cache = { saved: null, cleared: 0, opened: 0 };
    mock.getSession.mockResolvedValue({ data: { session: null }, error: noNetwork() });
    await open();
    await pass(100);
    expect(screen.queryByText(/APP/)).toBeNull();
    expect(screen.getByText(t('errorTitle'))).toBeTruthy();
    expect(screen.getByLabelText(t('authRetry'))).toBeTruthy();
  });

  it('a renewal that is only slow still ends well: a success after the wait leaves the account open and online', async () => {
    clientStillRetrying();
    await open();
    await pass(1_300);
    mock.answerSession({ data: { session: { user: { id: OWNER } } }, error: null });
    await pass(16_000);
    expect(mock.loadMemberData).toHaveBeenCalled();
    expect(screen.getByText('APP online')).toBeTruthy();
  });
});

describe('box 2 (D17): a session the server refused', () => {
  it('is refused at the start, says so, and clears the cache, the admission and the draft', async () => {
    mock.getSession.mockResolvedValue({
      data: { session: null },
      error: refusal('user_banned', 403),
    });
    await open();
    await pass(100);
    expect(screen.queryByText(/APP/)).toBeNull();
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(1);
    expect(await firstRun.wasAdmitted(OWNER)).toBe(false);
    expect(mock.loadProfile).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText(t('authRefusedAction')));
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
  });

  it('after the refusal, no later offline start opens the account again', async () => {
    mock.getSession.mockResolvedValue({
      data: { session: null },
      error: refusal('refresh_token_not_found'),
    });
    const view = await renderThemed(
      <MemberProvider>
        <Probe />
      </MemberProvider>,
    );
    await pass(100);
    view.unmount();
    admittedCache(); // even a cache that survived somehow
    mock.stored = stored(-2 * 3600);
    mock.getSession.mockResolvedValue({ data: { session: null }, error: noNetwork() });
    await renderThemed(
      <MemberProvider>
        <Probe />
      </MemberProvider>,
    );
    await pass(100);
    expect(screen.queryByText(/APP/)).toBeNull();
  });

  it('a refusal that arrives after an offline open closes the open workspace and clears the cache (the network came back)', async () => {
    clientStillRetrying();
    await open();
    await pass(1_300);
    expect(screen.getByText('APP offline')).toBeTruthy();
    mock.answerSession({ data: { session: null }, error: refusal('user_banned', 403) });
    await pass(100);
    expect(screen.queryByText(/APP/)).toBeNull();
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(1);
  });

  it.each(['disabled', 'deletion_pending'] as const)(
    'an account that renews its token but is %s is refused as soon as the network is back (the gate was skipped offline)',
    async (accountStatus) => {
      clientStillRetrying();
      await open();
      await pass(1_300);
      mock.account.mockImplementation(async () => ({
        state: {
          session: { userId: OWNER, emailVerified: true },
          accountStatus,
          profile: { setupStep: 'done' },
        },
        answers: {},
      }));
      mock.answerSession({ data: { session: { user: { id: OWNER } } }, error: null });
      await pass(100);
      expect(screen.queryByText(/APP/)).toBeNull();
      expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
      expect(mock.cache?.cleared).toBe(1);
      expect(await firstRun.wasAdmitted(OWNER)).toBe(false);
    },
  );

  it('an active account that renews its token stays open, and its status was asked once', async () => {
    clientStillRetrying();
    await open();
    await pass(1_300);
    mock.answerSession({ data: { session: { user: { id: OWNER } } }, error: null });
    await pass(100);
    expect(mock.account).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/APP/)).toBeTruthy();
    expect(mock.cache?.cleared).toBe(0);
  });

  it('a status check the server refuses (a banned account) closes the account too', async () => {
    clientStillRetrying();
    await open();
    await pass(1_300);
    mock.account.mockRejectedValue({ status: 403, code: 'user_banned' });
    mock.answerSession({ data: { session: { user: { id: OWNER } } }, error: null });
    await pass(100);
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
  });

  it('a refusal found by a later retry closes it too', async () => {
    mock.getSession
      .mockImplementationOnce(
        () => new Promise<Answer>((resolve) => (mock.answerSession = resolve)),
      )
      .mockResolvedValue({ data: { session: null }, error: refusal('session_not_found') });
    await open();
    await pass(1_300);
    mock.answerSession({ data: { session: null }, error: noNetwork() });
    await pass(16_000);
    expect(screen.queryByText(/APP/)).toBeNull();
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
  });

  it('a server that refuses the profile read of a saved account is a refusal, not "could not load"', async () => {
    mock.stored = stored(1800);
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    mock.loadProfile.mockReset().mockRejectedValue({ status: 403, code: 'session_not_found' });
    await open();
    await pass(100);
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
    expect(screen.queryByText(t('loadFailed'))).toBeNull();
    expect(mock.cache?.cleared).toBe(1);
  });

  it("a sign-out nobody asked for while the app is open is a refusal; the member's own sign-out keeps the cache", async () => {
    mock.stored = stored(1800);
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    mock.loadProfile.mockReset().mockResolvedValue(PROFILE);
    await open();
    await pass(100);
    expect(screen.getByText(/APP/)).toBeTruthy();
    noteRefusal(); // the client's fetch saw the server refuse the renewal
    act(() => mock.listener?.('SIGNED_OUT', null));
    await pass(50);
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(1);
    // the client is told to forget the session, so it cannot renew it and bring the account back
    expect(mock.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('the cache of a refused account is cleared only after the store that was open has finished closing', async () => {
    clientStillRetrying();
    await open();
    await pass(1_300);
    let release: () => void = () => {};
    mock.holdClose = new Promise<void>((resolve) => (release = resolve));
    mock.answerSession({ data: { session: null }, error: refusal('user_banned', 403) });
    await pass(100);
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(0);
    release();
    await pass(100);
    expect(mock.cache?.cleared).toBe(1);
  });

  it('a refusal that lands while the workspace is still opening waits for the opening before it clears the cache', async () => {
    clientStillRetrying();
    let release: () => void = () => {};
    mock.holdRead = new Promise<void>((resolve) => (release = resolve));
    await open();
    await pass(1_300);
    mock.answerSession({ data: { session: null }, error: refusal('user_banned', 403) });
    await pass(100);
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(0);
    release();
    await pass(100);
    expect(mock.cache?.cleared).toBe(1);
  });

  it('a member signing out is signed out even if a refusal was just seen: their own choice keeps the cache', async () => {
    mock.stored = stored(1800);
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    mock.loadProfile.mockReset().mockResolvedValue(PROFILE);
    await open();
    await pass(100);
    noteRefusal();
    await act(async () => {
      await deliberately(async () => mock.listener?.('SIGNED_OUT', null));
    });
    await pass(50);
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(0);
  });

  it('a session that ended with no refusal seen (a 429, a captive portal) signs out and keeps the cache', async () => {
    mock.stored = stored(1800);
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    mock.loadProfile.mockReset().mockResolvedValue(PROFILE);
    await open();
    await pass(100);
    act(() => mock.listener?.('SIGNED_OUT', null));
    await pass(50);
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
    expect(screen.queryByText(t('authRefusedTitle'))).toBeNull();
    expect(mock.cache?.cleared).toBe(0);
    expect(await firstRun.wasAdmitted(OWNER)).toBe(true);
  });

  it('a refusal noted for one sign-out is used up: the next unexplained sign-out keeps the cache', async () => {
    noteRefusal();
    expect(takeRefusal()).toBe(true);
    expect(takeRefusal()).toBe(false);
  });

  it('a refusal and its SIGNED_OUT event arriving together refuse the account once', async () => {
    clientStillRetrying();
    await open();
    await pass(1_300);
    noteRefusal();
    await act(async () => {
      mock.listener?.('SIGNED_OUT', null);
      mock.answerSession({ data: { session: null }, error: refusal('user_banned', 403) });
    });
    await pass(100);
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(1);
  });

  it('after a refusal, signing in again arms it again', async () => {
    mock.stored = stored(1800);
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    mock.loadProfile.mockReset().mockResolvedValue(PROFILE);
    await open();
    await pass(100);
    noteRefusal();
    act(() => mock.listener?.('SIGNED_OUT', null));
    await pass(50);
    fireEvent.press(screen.getByLabelText(t('authRefusedAction')));
    admittedCache();
    act(() => mock.listener?.('SIGNED_IN', { user: { id: OWNER } }));
    await pass(100);
    expect(screen.getByText(/APP/)).toBeTruthy();
    noteRefusal();
    act(() => mock.listener?.('SIGNED_OUT', null));
    await pass(50);
    expect(screen.getByText(t('authRefusedTitle'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(1);
  });

  it('a late outcome of an account the member already left decides nothing for the next one', async () => {
    const OTHER = '00000000-0000-4000-8000-000000000002';
    clientStillRetrying();
    await open();
    await pass(1_300);
    await act(async () => {
      await deliberately(async () => mock.listener?.('SIGNED_OUT', null));
    });
    act(() => mock.listener?.('SIGNED_IN', { user: { id: OTHER } }));
    await pass(50);
    mock.answerSession({ data: { session: null }, error: refusal('user_banned', 403) });
    await pass(100);
    expect(screen.queryByText(t('authRefusedTitle'))).toBeNull();
    expect(mock.cache?.cleared).toBe(0);
  });

  it('the client losing the sign-in with no refusal seen closes an offline account to the sign-in screen, cache kept', async () => {
    mock.getSession
      .mockImplementationOnce(
        () => new Promise<Answer>((resolve) => (mock.answerSession = resolve)),
      )
      .mockResolvedValue({ data: { session: null }, error: null });
    await open();
    await pass(1_300);
    mock.answerSession({ data: { session: null }, error: noNetwork() });
    await pass(16_000);
    await pass(16_000);
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(0);
  });

  it('a start whose client call throws does not wait for ever: it is "could not ask", so an admitted account opens offline', async () => {
    mock.getSession.mockImplementation(() => {
      throw new Error('storage exploded');
    });
    await open();
    await pass(100);
    expect(screen.getByText('APP offline')).toBeTruthy();
  });

  it('the member signing out goes to the welcome screen and the cache stays', async () => {
    mock.stored = stored(1800);
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    mock.loadProfile.mockReset().mockResolvedValue(PROFILE);
    await open();
    await pass(100);
    await act(async () => {
      await deliberately(async () => mock.listener?.('SIGNED_OUT', null));
    });
    await pass(50);
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
    expect(mock.cache?.cleared).toBe(0);
  });
});

describe('starts that are not offline', () => {
  it('a stored sign-in that has not expired opens through the client as before, with no offline notice', async () => {
    mock.stored = stored(1800);
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    mock.loadProfile.mockReset().mockResolvedValue(PROFILE);
    await open();
    await pass(200);
    expect(screen.getByText('APP online')).toBeTruthy();
  });

  it('nothing stored goes to the welcome screen', async () => {
    mock.stored = null;
    mock.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await open();
    await pass(100);
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
  });

  it('a start that cannot read the stored sign-in leaves the decision to the client', async () => {
    mock.stored = '{not json';
    mock.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await open();
    await pass(100);
    expect(screen.getByText(t('authWelcomeHeadline'))).toBeTruthy();
  });

  it('Retry after "not admitted" starts again and opens the account once the network answers', async () => {
    await firstRun.clear(OWNER);
    mock.cache = { saved: null, cleared: 0, opened: 0 };
    mock.getSession.mockResolvedValueOnce({ data: { session: null }, error: noNetwork() });
    await open();
    await pass(100);
    mock.stored = stored(1800);
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: OWNER } } }, error: null });
    mock.loadProfile.mockReset().mockResolvedValue(PROFILE);
    fireEvent.press(screen.getByLabelText(t('authRetry')));
    await pass(200);
    expect(screen.getByText(/APP/)).toBeTruthy();
  });
});

describe('AP-6: a clearing of the cache that is still running', () => {
  it('the workspace opens only after it, so it reads what the clearing left', async () => {
    let finish = () => {};
    const clearing = rewriteInTurn(OWNER, () => new Promise<void>((resolve) => (finish = resolve)));
    clientStillRetrying();
    await open();
    await pass(1_300);
    expect(screen.queryByText(/APP/)).toBeNull();
    await act(async () => {
      finish();
      await clearing;
    });
    await pass(100);
    expect(screen.getByText('APP offline')).toBeTruthy();
  });
});
