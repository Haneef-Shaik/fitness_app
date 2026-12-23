import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { Session } from '@supabase/supabase-js';
import { useAccountSession } from '../use-account-session';
import { clearGymCopies, clearSyncedCopies } from '../sign-out-copies';
import { dropPhoneCopies } from '../phone-copies';

// AP-6: a sign-out the member asked for, or another account taking the session, clears the first account's downloaded records.

const USER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const mockDeliberate = jest.fn(() => true);
const mockDetail = jest.fn();
const mockResolve = jest.fn();
let mockAuthHandler: ((event: string, session: Session | null) => void) | null = null;

jest.mock('../phone-copies', () => ({ dropPhoneCopies: jest.fn(async () => {}) }));
jest.mock('../sign-out-copies', () => ({
  clearGymCopies: jest.fn(async () => {}),
  clearSyncedCopies: jest.fn(async () => {}),
}));
const mockValues = new Map<string, string>();
jest.mock('@/features/auth/device-store', () => ({
  deviceStore: {
    getItem: async (key: string) => mockValues.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockValues.set(key, value),
    removeItem: async (key: string) => void mockValues.delete(key),
  },
}));
jest.mock('@/lib/supabase', () => ({
  authStorageKey: null,
  supabase: {
    auth: {
      onAuthStateChange: (handler: (event: string, session: Session | null) => void) => {
        mockAuthHandler = handler;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
      getSession: async () => ({ data: { session: null }, error: null }),
      signOut: jest.fn(async () => ({ error: null })),
    },
  },
}));
jest.mock('@/lib/auth-storage', () => ({ authStorage: {} }));
jest.mock('@/lib/sign-out-intent', () => ({ signOutIsDeliberate: () => mockDeliberate() }));
jest.mock('@/lib/refusal-evidence', () => ({ takeRefusalDetail: () => mockDetail() }));
jest.mock('@/features/auth/onboarding-api', () => ({ loadAccountSnapshot: jest.fn() }));
jest.mock('@/features/auth/session-actions', () => ({
  deviceAdmits: async () => true,
  forgetAccount: jest.fn(async () => {}),
}));
jest.mock('@/features/auth/forget-refused', () => ({
  forgetRefused: jest.fn(async () => false),
  noteErasureTold: jest.fn(async () => {}),
  retryPendingErasures: jest.fn(async () => null),
  untoldErasure: jest.fn(async () => null),
}));
jest.mock('../cold-start', () => ({
  resolveColdStart: (...args: unknown[]) => mockResolve(...args),
}));

const sessionOf = (id: string) => ({ user: { id } }) as unknown as Session;
const clear = jest.mocked(clearSyncedCopies);
const clearGym = jest.mocked(clearGymCopies);
const dropStart = jest.mocked(dropPhoneCopies);
// Stable: a new function on each render would restart the hook's effect.
const onRecovery = jest.fn();

beforeEach(() => {
  clear.mockClear();
  clearGym.mockClear();
  dropStart.mockClear();
  mockDeliberate.mockReturnValue(true);
  mockDetail.mockReturnValue({ refused: false, erased: false });
  mockResolve.mockReset();
  mockAuthHandler = null;
  mockValues.clear();
});

async function signedIn(result: unknown = { kind: 'online', session: sessionOf(USER) }) {
  mockResolve.mockResolvedValue(result);
  const view = renderHook(() => useAccountSession(onRecovery));
  await waitFor(() => expect(view.result.current.state.phase).not.toBe('starting'));
  return view;
}
const emit = async (event: string, session: Session | null) => {
  await act(async () => mockAuthHandler!(event, session));
};

describe('clearing on the way out', () => {
  it('a sign-out the member asked for clears that account', async () => {
    await signedIn();
    await emit('SIGNED_OUT', null);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(clear.mock.calls[0]![0]).toBe(USER);
  });

  it('a session that only ended (no request of the member, no refusal) keeps the cache', async () => {
    mockDeliberate.mockReturnValue(false);
    await signedIn();
    await emit('SIGNED_OUT', null);
    expect(clear).not.toHaveBeenCalled();
  });

  it('a refusal is left to the refusal path, which parks or erases', async () => {
    mockDeliberate.mockReturnValue(false);
    mockDetail.mockReturnValue({ refused: true, erased: false });
    await signedIn();
    await emit('SIGNED_OUT', null);
    expect(clear).not.toHaveBeenCalled();
  });

  it('another account taking the session clears the first one, never its own', async () => {
    await signedIn();
    await emit('SIGNED_IN', sessionOf(USER));
    await emit('SIGNED_IN', sessionOf(OTHER));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    expect(clear.mock.calls[0]![0]).toBe(USER);
  });

  it('clears the first account even when its session ended on its own before the other signed in', async () => {
    mockDeliberate.mockReturnValue(false);
    await signedIn();
    await emit('SIGNED_IN', sessionOf(USER));
    await emit('SIGNED_OUT', null);
    expect(clear).not.toHaveBeenCalled();
    await emit('SIGNED_IN', sessionOf(OTHER));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    expect(clear.mock.calls[0]![0]).toBe(USER);
  });

  it('clears at the next start what a killed app had not finished clearing', async () => {
    mockValues.set('fitlog.offline-copies', JSON.stringify({ holder: USER, owed: [USER] }));
    mockResolve.mockResolvedValue({ kind: 'signed_out' });
    renderHook(() => useAccountSession(onRecovery));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    expect(clear.mock.calls[0]![0]).toBe(USER);
  });

  it('keeps a failed clearing owed, and settles one that worked', async () => {
    const owedNow = () =>
      (JSON.parse(mockValues.get('fitlog.offline-copies') ?? '{}') as { owed?: string[] }).owed;
    clear.mockRejectedValueOnce(new Error('disk full'));
    await signedIn();
    await emit('SIGNED_OUT', null);
    await waitFor(() => expect(owedNow()).toEqual([USER]));
    await emit('SIGNED_IN', sessionOf(USER));
    await waitFor(() => expect(owedNow()).toEqual([]));
    await emit('SIGNED_OUT', null);
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(owedNow()).toEqual([]));
  });

  it('a renewed token of the same account clears nothing', async () => {
    await signedIn();
    await emit('TOKEN_REFRESHED', sessionOf(USER));
    expect(clear).not.toHaveBeenCalled();
  });

  it('tells the clearing when the account is back, so it leaves the new store alone', async () => {
    await signedIn();
    await emit('SIGNED_OUT', null);
    const isBack = clear.mock.calls[0]![1]!;
    expect(isBack()).toBe(false);
    await emit('SIGNED_IN', sessionOf(USER));
    expect(isBack()).toBe(true);
  });

  it('closes the offline tree of one account when another signs in', async () => {
    const view = await signedIn({
      kind: 'offline',
      userId: USER,
      settled: new Promise(() => {}),
    });
    expect(view.result.current.state.phase).toBe('offline');
    await emit('SIGNED_IN', sessionOf(OTHER));
    expect(view.result.current.state.phase).toBe('online');
    await waitFor(() => expect(clear).toHaveBeenCalled());
    expect(clear.mock.calls[0]![0]).toBe(USER);
  });

  it('keeps the offline tree when the same account renews', async () => {
    const view = await signedIn({
      kind: 'offline',
      userId: USER,
      settled: new Promise(() => {}),
    });
    await emit('TOKEN_REFRESHED', sessionOf(USER));
    expect(view.result.current.state.phase).toBe('offline');
  });
});

// PRD 20.1.1 "logout": however the session ended, other people's records go. The member's own stay (MB-1.offline).
describe('the gym copies when a session ends on its own', () => {
  beforeEach(() => mockDeliberate.mockReturnValue(false));

  it('a session that only ended drops the gym copies of that account', async () => {
    await signedIn();
    await emit('SIGNED_IN', sessionOf(USER));
    await emit('SIGNED_OUT', null);
    await waitFor(() => expect(clearGym).toHaveBeenCalledTimes(1));
    expect(clearGym.mock.calls[0]![0]).toBe(USER);
    expect(clear).not.toHaveBeenCalled();
  });

  it('a renewal of an offline start that finds the sign-in gone drops them too', async () => {
    let settle: (answer: unknown) => void = () => {};
    const view = await signedIn({
      kind: 'offline',
      userId: USER,
      settled: new Promise((resolve) => (settle = resolve)),
    });
    await act(async () => settle({ kind: 'signed_out' }));
    await waitFor(() => expect(view.result.current.state.phase).toBe('signed_out'));
    await waitFor(() => expect(clearGym).toHaveBeenCalledTimes(1));
    expect(clearGym.mock.calls[0]![0]).toBe(USER);
  });

  it('a start that finds nobody signed in drops those of whoever was last here, so a failed or killed try is repeated', async () => {
    mockValues.set('fitlog.offline-copies', JSON.stringify({ holder: USER, owed: [] }));
    await signedIn({ kind: 'signed_out' });
    await waitFor(() => expect(clearGym).toHaveBeenCalledTimes(1));
    expect(clearGym.mock.calls[0]![0]).toBe(USER);
    expect(clearGym.mock.calls[0]![1]!()).toBe(false);
    // G19.cold's start copies go on the same retry, so a drop the app was killed during is finished.
    expect(dropStart.mock.calls[0]![0]).toBe(USER);
  });

  it('a phone nobody has signed in on clears nothing', async () => {
    await signedIn({ kind: 'signed_out' });
    await act(async () => {});
    expect(clearGym).not.toHaveBeenCalled();
  });
});

// The owed record is what survives a kill or a failed write, so what it repeats must be both clearings (AP-6 and G19.cold).
describe('a clearing that is still owed', () => {
  it('drops the start copies too, before it is settled', async () => {
    mockValues.set('fitlog.offline-copies', JSON.stringify({ holder: OTHER, owed: [USER] }));
    mockResolve.mockResolvedValue({ kind: 'online', session: sessionOf(OTHER) });
    dropStart.mockRejectedValueOnce(new Error('disk full'));
    renderHook(() => useAccountSession(onRecovery));
    await waitFor(() => expect(dropStart).toHaveBeenCalledTimes(1));
    expect(dropStart.mock.calls[0]![0]).toBe(USER);
    await act(async () => {});
    expect(JSON.parse(mockValues.get('fitlog.offline-copies')!).owed).toEqual([USER]);
  });

  it('leaves an account that is signed in again alone', async () => {
    await signedIn();
    clear.mockImplementationOnce(async () => {
      mockAuthHandler!('SIGNED_IN', sessionOf(USER));
    });
    await emit('SIGNED_OUT', null);
    await act(async () => {});
    // Once, for the session that ended; the owed clearing does not add a second drop of an account that is back.
    expect(dropStart).toHaveBeenCalledTimes(1);
  });
});
