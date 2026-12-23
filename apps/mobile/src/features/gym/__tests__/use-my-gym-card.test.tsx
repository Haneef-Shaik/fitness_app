import { act, renderHook } from '@testing-library/react-native';
import { noteRemoval } from '@/data/copy-removals';
import { loadMyGymCard, type MyGymCard } from '@/data/gym-link-api';
import type { MemberStore } from '@/data/member-store';
import { useMyGymCard } from '../use-my-gym-card';

// The card keeps what it last read through a failed refresh, never shows one gym's card for another, and a late answer to an
// old request never overwrites a newer one.
jest.mock('expo-crypto', () => ({ randomUUID: () => 'fixed-reference-id' }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]) };
});
jest.mock('@/data/gym-link-api', () => ({ loadMyGymCard: jest.fn() }));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const cardOf = (id: string): MyGymCard => ({
  gym: { id, name: `Gym ${id.slice(0, 1)}`, timezone: 'Asia/Kolkata' },
  memberNumber: 1,
  memberName: 'Asha',
  permissions: { linkedSince: null, utilityMessages: true },
  memberships: [],
  receipts: [],
  visits: [],
  freezes: [],
  balance: { duePaise: 0, creditPaise: 0 },
});
const flush = () => act(async () => {});

beforeEach(() => jest.mocked(loadMyGymCard).mockReset());

describe('useMyGymCard', () => {
  it('reads nothing without a gym', async () => {
    const { result } = renderHook(() => useMyGymCard(null));
    await flush();
    expect(loadMyGymCard).not.toHaveBeenCalled();
    expect(result.current.card).toBeNull();
  });

  it('keeps the card on screen through a failed refresh, with a support reference and no error text', async () => {
    jest.mocked(loadMyGymCard).mockResolvedValueOnce(cardOf(A));
    const { result } = renderHook(() => useMyGymCard(A));
    await flush();
    expect(result.current.card?.gym.id).toBe(A);
    jest.mocked(loadMyGymCard).mockRejectedValueOnce(new Error('internal detail'));
    await act(async () => result.current.reload());
    expect(result.current.card?.gym.id).toBe(A);
    expect(result.current.failure).toEqual({
      error: expect.any(Error),
      referenceId: 'fixed-reference-id',
    });
    jest.mocked(loadMyGymCard).mockResolvedValueOnce(cardOf(A));
    await act(async () => result.current.reload());
    expect(result.current.failure).toBeNull();
  });

  it('never shows one gym’s card for another gym', async () => {
    jest.mocked(loadMyGymCard).mockResolvedValue(cardOf(A));
    const { result, rerender } = renderHook(({ id }: { id: string }) => useMyGymCard(id), {
      initialProps: { id: A },
    });
    await flush();
    jest.mocked(loadMyGymCard).mockReturnValue(new Promise(() => {}));
    rerender({ id: B });
    expect(result.current.card).toBeNull();
  });

  it('a late answer to an old read never overwrites a newer one', async () => {
    let releaseOld: (card: MyGymCard) => void = () => undefined;
    jest
      .mocked(loadMyGymCard)
      .mockReturnValueOnce(new Promise((resolve) => (releaseOld = resolve)));
    const { result } = renderHook(() => useMyGymCard(A));
    await flush();
    jest.mocked(loadMyGymCard).mockResolvedValueOnce({ ...cardOf(A), memberNumber: 2 });
    await act(async () => result.current.reload());
    expect(result.current.card?.memberNumber).toBe(2);
    await act(async () => releaseOld({ ...cardOf(A), memberNumber: 99 }));
    expect(result.current.card?.memberNumber).toBe(2);
  });
});

it('does not keep a card whose answer arrives after the account’s copies were removed (G19.cold)', async () => {
  const saveDraft = jest.fn(async () => {});
  const store = {
    profile: { id: B },
    getSnapshot: () => ({ drafts: {} }),
    saveDraft,
  } as unknown as MemberStore;
  let answer: (card: MyGymCard) => void = () => undefined;
  jest.mocked(loadMyGymCard).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  renderHook(() => useMyGymCard(A, store));
  await flush();
  noteRemoval(B);
  await act(async () => answer(cardOf(A)));
  expect(saveDraft).not.toHaveBeenCalled();
});
