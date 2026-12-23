import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { Session } from '@supabase/supabase-js';
import { useAccountSession } from '../use-account-session';
import { startColdStart } from '../cold-start-session';
import { removalMark, removedSince } from '../copy-removals';

/**
 * G19.cold: every way a session ends removes what the next start could open from this phone without the server, whichever
 * screen asked: a sign-out, a session the client lost with no word from the server, and another account taking its place.
 */
const USER = '00000000-0000-4000-8000-000000000001';
const NEXT = '00000000-0000-4000-8000-000000000002';
const mockDrop = jest.fn(async (_id: string) => {});
const mockResolve = jest.fn();
const mockDetail = jest.fn();
const mockDeliberate = jest.fn(() => false);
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
jest.mock('@/lib/sign-out-intent', () => ({ signOutIsDeliberate: () => mockDeliberate() }));
jest.mock('@/lib/refusal-evidence', () => ({ takeRefusalDetail: () => mockDetail() }));
jest.mock('@/features/auth/onboarding-api', () => ({ loadAccountSnapshot: jest.fn() }));
jest.mock('@/features/auth/session-actions', () => ({
  deviceAdmits: async () => true,
  forgetAccount: async () => {},
}));
jest.mock('../phone-copies', () => ({ dropPhoneCopies: (id: string) => mockDrop(id) }));
jest.mock('../cold-start', () => ({
  resolveColdStart: (...args: unknown[]) => mockResolve(...args),
}));

const session = (id: string) => ({ user: { id } }) as unknown as Session;

beforeEach(() => {
  mockDrop.mockClear();
  mockResolve.mockReset();
  mockResolve.mockResolvedValue({ kind: 'online', session: session(USER) });
  mockDetail.mockReturnValue({ refused: false, erased: false });
  mockDeliberate.mockReturnValue(false);
  mockAuthHandler = null;
});

// One function for every render, as the app's state setter is: a new one would start the sign-in again.
const onRecovery = jest.fn();
async function signedIn() {
  const view = renderHook(() => useAccountSession(onRecovery));
  await waitFor(() => expect(view.result.current.state.phase).toBe('online'));
  return view;
}

it.each([
  ['a sign-out the member asked for', true],
  ['a session lost without a refusal', false],
])('%s removes that account’s copies', async (_name, deliberate) => {
  await signedIn();
  mockDeliberate.mockReturnValue(deliberate);
  const mark = removalMark();
  act(() => mockAuthHandler?.('SIGNED_OUT', null));
  // At the event itself, so a save already under way writes nothing.
  expect(removedSince(mark, USER)).toBe(true);
  await waitFor(() => expect(mockDrop).toHaveBeenCalledWith(USER));
});

it('another account taking the session removes the first account’s copies, never its own', async () => {
  await signedIn();
  act(() => mockAuthHandler?.('SIGNED_IN', session(NEXT)));
  await waitFor(() => expect(mockDrop).toHaveBeenCalledWith(USER));
  expect(mockDrop).not.toHaveBeenCalledWith(NEXT);
});

it('a renewed token removes nothing', async () => {
  await signedIn();
  act(() => mockAuthHandler?.('TOKEN_REFRESHED', session(USER)));
  await act(async () => {});
  expect(mockDrop).not.toHaveBeenCalled();
});

it('a cold start that finds the stored sign-in gone removes that account’s copies', async () => {
  mockResolve.mockImplementation(async (deps: { lost?: (id: string) => void }) => {
    deps.lost?.(USER);
    return { kind: 'signed_out' };
  });
  await startColdStart();
  expect(mockDrop).toHaveBeenCalledWith(USER);
});
