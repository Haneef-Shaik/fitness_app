import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { Session } from '@supabase/supabase-js';
import { useAccountSession } from '../use-account-session';
import { discardProfile } from '../profile-prefetch';
import { discardShellAccess } from '@/shell/access-prefetch';
import { discardAccountSnapshot } from '@/features/auth/snapshot-prefetch';
import { takeColdStart, warmOnline } from '../cold-start-session';

/**
 * QA-3.cold: the cold start may already be under way when the first screen mounts. The screen takes it instead of asking again,
 * a retry asks afresh, and what a signed-in start asked early is dropped when the member leaves.
 */
const USER = '00000000-0000-4000-8000-000000000001';
const mockStartCold = jest.fn();
const mockDetail = jest.fn();
const emitters: ((event: string, session: Session | null) => void)[] = [];

jest.mock('@/lib/supabase', () => ({
  authStorageKey: null,
  supabase: {
    auth: {
      onAuthStateChange: (listener: (event: string, session: Session | null) => void) => {
        emitters.push(listener);
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
      signOut: jest.fn(async () => ({ error: null })),
    },
  },
}));
jest.mock('@/lib/sign-out-intent', () => ({ signOutIsDeliberate: () => false }));
jest.mock('@/lib/refusal-evidence', () => ({ takeRefusalDetail: () => mockDetail() }));
jest.mock('@/features/auth/onboarding-api', () => ({ loadAccountSnapshot: jest.fn() }));
jest.mock('@/features/auth/session-actions', () => ({ forgetAccount: jest.fn(async () => {}) }));
jest.mock('@/shell/access-prefetch', () => ({ discardShellAccess: jest.fn() }));
jest.mock('../profile-prefetch', () => ({ discardProfile: jest.fn() }));
jest.mock('@/features/auth/snapshot-prefetch', () => ({ discardAccountSnapshot: jest.fn() }));
jest.mock('../cold-start-session', () => ({
  startColdStart: () => mockStartCold(),
  takeColdStart: jest.fn(),
  warmOnline: jest.fn(),
}));

const session = { user: { id: USER } } as unknown as Session;
const onRecovery = jest.fn();
const start = () => renderHook(() => useAccountSession(onRecovery));

beforeEach(() => {
  mockStartCold.mockReset();
  mockDetail.mockReturnValue({ refused: false, erased: false });
  jest.mocked(takeColdStart).mockReset();
  jest.mocked(warmOnline).mockClear();
  jest.mocked(discardProfile).mockClear();
  jest.mocked(discardAccountSnapshot).mockClear();
  emitters.length = 0;
});

describe('the first screen and the early cold start', () => {
  it('takes the start already under way and does not ask again', async () => {
    jest.mocked(takeColdStart).mockReturnValue(Promise.resolve({ kind: 'online', session }));
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('online'));
    expect(mockStartCold).not.toHaveBeenCalled();
    expect(warmOnline).toHaveBeenCalledWith(session);
  });

  it('asks itself when no start was begun early', async () => {
    jest.mocked(takeColdStart).mockReturnValue(null);
    mockStartCold.mockResolvedValue({ kind: 'signed_out' });
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('signed_out'));
    expect(mockStartCold).toHaveBeenCalledTimes(1);
  });

  it('shows the welcome screen, nothing wiped, when the early start itself failed', async () => {
    jest.mocked(takeColdStart).mockReturnValue(Promise.reject(new Error('storage unreadable')));
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('signed_out'));
  });

  it('a retry after "not admitted" asks afresh, never the early start again', async () => {
    jest
      .mocked(takeColdStart)
      .mockReturnValueOnce(Promise.resolve({ kind: 'not_admitted', userId: USER }))
      .mockReturnValue(null);
    mockStartCold.mockResolvedValue({ kind: 'online', session });
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('not_admitted'));
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.state.phase).toBe('online'));
    expect(mockStartCold).toHaveBeenCalledTimes(1);
    expect(takeColdStart).toHaveBeenCalledTimes(1);
  });
});

describe('what was asked early is dropped when the member leaves', () => {
  it('a refusal drops the early profile', async () => {
    jest.mocked(takeColdStart).mockReturnValue(Promise.resolve({ kind: 'refused', userId: USER }));
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('refused'));
    expect(discardProfile).toHaveBeenCalled();
    expect(discardAccountSnapshot).toHaveBeenCalled();
    expect(warmOnline).not.toHaveBeenCalled();
  });

  it('a sign-out drops the early profile', async () => {
    jest.mocked(takeColdStart).mockReturnValue(Promise.resolve({ kind: 'online', session }));
    const view = start();
    await waitFor(() => expect(view.result.current.state.phase).toBe('online'));
    jest.mocked(discardProfile).mockClear();
    jest.mocked(discardAccountSnapshot).mockClear();
    jest.mocked(discardShellAccess).mockClear();
    act(() => emitters.forEach((emit) => emit('SIGNED_OUT', null)));
    await waitFor(() => expect(view.result.current.state.phase).toBe('signed_out'));
    expect(discardProfile).toHaveBeenCalled();
    expect(discardAccountSnapshot).toHaveBeenCalled();
    expect(discardShellAccess).toHaveBeenCalled();
  });
});
