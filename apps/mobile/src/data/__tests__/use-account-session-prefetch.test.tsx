import { renderHook, waitFor } from '@testing-library/react-native';
import type { Session } from '@supabase/supabase-js';
import { useAccountSession } from '../use-account-session';
import { discardShellAccess, prefetchShellAccess } from '@/shell/access-prefetch';

/**
 * QA-3.rest cold start: a start that finds the account signed in asks the gym roles and consent at once, beside the account
 * check, so the navigator's wait for the roles is not on Today's path. A start with no sign-in, or one the server refused, asks nothing.
 */
const USER = '00000000-0000-4000-8000-000000000001';
const mockForget = jest.fn(async () => {});
const mockResolve = jest.fn();
const mockDetail = jest.fn();

jest.mock('@/lib/supabase', () => ({
  authStorageKey: null,
  supabase: {
    auth: {
      onAuthStateChange: () => {
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
      getSession: async () => ({ data: { session: null }, error: null }),
      signOut: jest.fn(async () => ({ error: null })),
    },
  },
}));
jest.mock('@/lib/auth-storage', () => ({ authStorage: {} }));
jest.mock('@/lib/sign-out-intent', () => ({ signOutIsDeliberate: () => false }));
jest.mock('@/lib/refusal-evidence', () => ({ takeRefusalDetail: () => mockDetail() }));
jest.mock('@/features/auth/onboarding-api', () => ({ loadAccountSnapshot: jest.fn() }));
jest.mock('@/features/auth/session-actions', () => ({
  deviceAdmits: async () => true,
  forgetAccount: (...args: unknown[]) => mockForget(...(args as [])),
}));
jest.mock('@/shell/access-prefetch', () => ({
  prefetchShellAccess: jest.fn(),
  discardShellAccess: jest.fn(),
}));
jest.mock('../cold-start', () => ({
  resolveColdStart: (...args: unknown[]) => mockResolve(...args),
}));

const session = { user: { id: USER } } as unknown as Session;

beforeEach(() => {
  jest.mocked(prefetchShellAccess).mockClear();
  jest.mocked(discardShellAccess).mockClear();
  mockResolve.mockReset();
  mockDetail.mockReturnValue({ refused: false, erased: false });
});

const start = () => renderHook(() => useAccountSession(jest.fn()));

describe('the early gym roles and consent read', () => {
  it('is asked for the signed-in member as soon as the start finds the session', async () => {
    mockResolve.mockResolvedValue({ kind: 'online', session });
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('online'));
    expect(prefetchShellAccess).toHaveBeenCalledWith(USER);
  });

  it.each([
    [{ kind: 'signed_out' }],
    [{ kind: 'refused', userId: USER }],
    [{ kind: 'not_admitted', userId: USER }],
  ])('is not asked when the start ends as %j', async (result) => {
    mockResolve.mockResolvedValue(result);
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).not.toBe('starting'));
    expect(prefetchShellAccess).not.toHaveBeenCalled();
  });
});

describe('what was asked early is dropped when the member leaves', () => {
  it('a refusal drops it, and a start that finds nobody signed in asks for nothing', async () => {
    for (const result of [{ kind: 'signed_out' }, { kind: 'refused', userId: USER }]) {
      jest.mocked(discardShellAccess).mockClear();
      jest.mocked(prefetchShellAccess).mockClear();
      mockResolve.mockResolvedValue(result);
      const view = start();
      await waitFor(() => expect(view.result.current.state.phase).not.toBe('starting'));
      if (result.kind === 'refused') expect(discardShellAccess).toHaveBeenCalled();
      expect(prefetchShellAccess).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it('is not asked for an account opened offline (the server cannot be asked)', async () => {
    mockResolve.mockResolvedValue({
      kind: 'offline',
      userId: USER,
      settled: new Promise(() => undefined),
    });
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).not.toBe('starting'));
    expect(prefetchShellAccess).not.toHaveBeenCalled();
    view.unmount();
  });
});
