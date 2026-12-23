import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { Session } from '@supabase/supabase-js';
import { useAccountSession } from '../use-account-session';
import { clearSyncedCopies } from '../sign-out-copies';

// AP-6: a sign-out the member asked for, or another account taking the session, clears the first account's downloaded records.

const USER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const mockDeliberate = jest.fn(() => true);
const mockDetail = jest.fn();
const mockResolve = jest.fn();
let mockAuthHandler: ((event: string, session: Session | null) => void) | null = null;

jest.mock('../sign-out-copies', () => ({ clearSyncedCopies: jest.fn(async () => {}) }));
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
// Stable: a new function on each render would restart the hook's effect.
const onRecovery = jest.fn();

beforeEach(() => {
  clear.mockClear();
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
