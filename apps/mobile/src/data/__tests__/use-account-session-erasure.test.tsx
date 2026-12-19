import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { Session } from '@supabase/supabase-js';
import { useAccountSession } from '../use-account-session';

/**
 * QA-3 (D17, AC30): the signal that an account was erased (the server says user_not_found) reaches forgetAccount from every
 * way a refusal arrives, so the parked sets of an erased account are cleared, and those of any other refused account are kept.
 */
const USER = '00000000-0000-4000-8000-000000000001';
const mockForget = jest.fn(async () => {});
const mockResolve = jest.fn();
const mockDetail = jest.fn();
let mockAuthHandler: ((event: string, session: Session | null) => void) | null = null;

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
jest.mock('@/lib/sign-out-intent', () => ({ signOutIsDeliberate: () => false }));
jest.mock('@/lib/refusal-evidence', () => ({ takeRefusalDetail: () => mockDetail() }));
jest.mock('@/features/auth/onboarding-api', () => ({ loadAccountSnapshot: jest.fn() }));
jest.mock('@/features/auth/session-actions', () => ({
  deviceAdmits: async () => true,
  forgetAccount: (...args: unknown[]) => mockForget(...(args as [])),
}));
jest.mock('../cold-start', () => ({
  resolveColdStart: (...args: unknown[]) => mockResolve(...args),
}));

const session = { user: { id: USER } } as unknown as Session;
const online = { kind: 'online', session };

beforeEach(() => {
  mockForget.mockClear();
  mockResolve.mockReset();
  mockDetail.mockReset();
  mockDetail.mockReturnValue({ refused: false, erased: false });
  mockAuthHandler = null;
});

const start = () => renderHook(() => useAccountSession(jest.fn()));
const forgotten = () => expect(mockForget).toHaveBeenCalledTimes(1);

describe('every way a refusal arrives tells forgetAccount whether the account was erased', () => {
  it.each([
    [true, { erased: true }],
    [false, { erased: false }],
  ])('a refusal found at a cold start (erased %s)', async (erased, expected) => {
    mockResolve.mockResolvedValue({ kind: 'refused', userId: USER, erased });
    start();
    await waitFor(forgotten);
    expect(mockForget).toHaveBeenCalledWith(USER, expected);
  });

  it.each([
    [true, { erased: true }],
    [false, { erased: false }],
  ])('a sign-out that follows a refused renewal (erased %s)', async (erased, expected) => {
    mockResolve.mockResolvedValue(online);
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('online'));
    mockDetail.mockReturnValue({ refused: true, erased });
    act(() => mockAuthHandler?.('SIGNED_OUT', null));
    await waitFor(forgotten);
    expect(mockForget).toHaveBeenCalledWith(USER, expected);
  });

  it.each([
    [true, { erased: true }],
    [false, { erased: false }],
  ])('a refusal reported by the open workspace (erased %s)', async (erased, expected) => {
    mockResolve.mockResolvedValue(online);
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('online'));
    act(() => view.result.current.refuse(USER, erased));
    await waitFor(forgotten);
    expect(mockForget).toHaveBeenCalledWith(USER, expected);
  });

  it('a refusal reported with no erasure word is not an erasure', async () => {
    mockResolve.mockResolvedValue(online);
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('online'));
    act(() => view.result.current.refuse(USER));
    await waitFor(forgotten);
    expect(mockForget).toHaveBeenCalledWith(USER, { erased: false });
  });
});
