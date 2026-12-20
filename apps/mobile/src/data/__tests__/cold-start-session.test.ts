import { beginColdStart, startColdStart, takeColdStart, warmOnline } from '../cold-start-session';
import type { Session } from '@supabase/supabase-js';

const USER = '00000000-0000-4000-8000-000000000001';
const mockResolve = jest.fn();
const mockWarmShell = jest.fn();
const mockWarmProfile = jest.fn();
const mockWarmSnapshot = jest.fn();

const mockBackend: { current: object | null } = {
  current: { auth: { getSession: async () => ({ data: { session: null }, error: null }) } },
};
jest.mock('@/lib/supabase', () => ({
  authStorageKey: 'sb-key',
  get supabase() {
    return mockBackend.current;
  },
}));

jest.mock('@/lib/auth-storage', () => ({ authStorage: { getItem: async () => null } }));
jest.mock('@/features/auth/session-actions', () => ({ deviceAdmits: async () => true }));
jest.mock('@/shell/access-prefetch', () => ({
  prefetchShellAccess: (...args: unknown[]) => mockWarmShell(...args),
}));
jest.mock('@/features/auth/snapshot-prefetch', () => ({
  prefetchAccountSnapshot: (...args: unknown[]) => mockWarmSnapshot(...args),
  identityOf: (s: { user: { id: string } }) => ({ userId: s.user.id, emailVerified: true }),
}));
jest.mock('../profile-prefetch', () => ({
  prefetchProfile: (...args: unknown[]) => mockWarmProfile(...args),
}));
jest.mock('../cold-start', () => ({
  resolveColdStart: (...args: unknown[]) => mockResolve(...args),
}));

const session = { user: { id: USER } } as unknown as Session;

beforeEach(() => {
  mockResolve.mockReset();
  mockWarmShell.mockReset();
  mockWarmProfile.mockReset();
  mockWarmSnapshot.mockReset();
  void takeColdStart();
});

/** QA-3.cold: who is signed in is asked when the app's code loads, not when its first screen mounts. */
describe('the cold start begun early', () => {
  it('asks once, hands the answer to the first screen that takes it, and not to a second', async () => {
    mockResolve.mockResolvedValue({ kind: 'signed_out' });
    beginColdStart();
    beginColdStart();
    expect(mockResolve).toHaveBeenCalledTimes(1);
    await expect(takeColdStart()).resolves.toEqual({ kind: 'signed_out' });
    expect(takeColdStart()).toBeNull();
  });

  it('hands a refusal over however long the first screen takes to mount: a refused account outranks the cache (D17)', async () => {
    jest.useFakeTimers();
    try {
      mockResolve.mockResolvedValue({ kind: 'refused', userId: USER });
      beginColdStart();
      await Promise.resolve();
      jest.setSystemTime(Date.now() + 10 * 60_000);
      await expect(takeColdStart()).resolves.toEqual({ kind: 'refused', userId: USER });
    } finally {
      jest.useRealTimers();
    }
  });

  it('warms the account check, the gym roles and the profile the moment a signed-in start is known', async () => {
    mockResolve.mockResolvedValue({ kind: 'online', session });
    beginColdStart();
    await takeColdStart();
    expect(mockWarmShell).toHaveBeenCalledWith(USER);
    expect(mockWarmProfile).toHaveBeenCalledWith(USER);
    expect(mockWarmSnapshot).toHaveBeenCalledWith({ userId: USER, emailVerified: true });
  });

  it.each([
    [{ kind: 'signed_out' }],
    [{ kind: 'refused', userId: USER }],
    [{ kind: 'not_admitted', userId: USER }],
    [{ kind: 'offline', userId: USER, settled: new Promise(() => undefined) }],
  ])('warms nothing when the start ends as %j', async (result) => {
    mockResolve.mockResolvedValue(result);
    beginColdStart();
    await takeColdStart();
    expect(mockWarmShell).not.toHaveBeenCalled();
    expect(mockWarmProfile).not.toHaveBeenCalled();
    expect(mockWarmSnapshot).not.toHaveBeenCalled();
  });

  it('hands a failure of the start to the screen that takes it', async () => {
    mockResolve.mockRejectedValue(new Error('storage unreadable'));
    beginColdStart();
    await expect(takeColdStart()).rejects.toThrow('storage unreadable');
  });

  it('warmOnline asks all three reads for the member', () => {
    warmOnline(session);
    expect(mockWarmShell).toHaveBeenCalledWith(USER);
    expect(mockWarmProfile).toHaveBeenCalledWith(USER);
    expect(mockWarmSnapshot).toHaveBeenCalledWith({ userId: USER, emailVerified: true });
  });

  it('startColdStart gives resolveColdStart the device storage, the auth client and the admission check', async () => {
    mockResolve.mockResolvedValue({ kind: 'signed_out' });
    await startColdStart();
    const deps = mockResolve.mock.calls[0][0];
    expect(await deps.readStored()).toBeNull();
    expect(await deps.admits(USER)).toBe(true);
    expect(await deps.getSession()).toEqual({ data: { session: null }, error: null });
    expect(typeof deps.now()).toBe('number');
  });

  it('begins nothing, and takes nothing, in a build with no backend', () => {
    const backend = mockBackend.current;
    mockBackend.current = null;
    try {
      beginColdStart();
      expect(mockResolve).not.toHaveBeenCalled();
      expect(takeColdStart()).toBeNull();
    } finally {
      mockBackend.current = backend;
    }
  });
});
