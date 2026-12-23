import type { MemberStore } from '../member-store';
import { startGymSync } from '../gym-sync-loop';

// G19.app: queued gym work (staff commands and a member's own check-ins) is sent at start, on a timer, and when the app comes to the
// front, and a failing send never stops the loop or reaches the member.
const store = {} as MemberStore;
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function fixture(overrides: { checkins?: jest.Mock; outbox?: jest.Mock } = {}) {
  let foreground: (() => void) | null = null;
  const removed = jest.fn();
  const outbox = overrides.outbox ?? jest.fn(async () => {});
  const checkins = overrides.checkins ?? jest.fn(async () => {});
  const stop = startGymSync(store, {
    outbox,
    checkins,
    onForeground: (listener) => {
      foreground = listener;
      return removed;
    },
  });
  return { outbox, checkins, stop, removed, foreground: () => foreground?.() };
}

test('sends at once when the store opens, so a check-in left from last time goes out', () => {
  const { outbox, checkins } = fixture();
  expect(outbox).toHaveBeenCalledTimes(1);
  expect(checkins).toHaveBeenCalledTimes(1);
});

test('sends again every 15 seconds and whenever the app comes to the front', () => {
  const { checkins, foreground } = fixture();
  jest.advanceTimersByTime(15_000);
  expect(checkins).toHaveBeenCalledTimes(2);
  foreground();
  expect(checkins).toHaveBeenCalledTimes(3);
});

test('a failing send is swallowed and the next one still happens, and one queue failing does not stop the other', async () => {
  const checkins = jest.fn(async () => {
    throw new Error('boom');
  });
  const { outbox } = fixture({ checkins });
  await Promise.resolve();
  jest.advanceTimersByTime(15_000);
  expect(outbox).toHaveBeenCalledTimes(2);
  expect(checkins).toHaveBeenCalledTimes(2);
});

test('a send that throws at once is swallowed too', () => {
  const checkins = jest.fn(() => {
    throw new Error('sync throw');
  });
  expect(() => fixture({ checkins })).not.toThrow();
});

test('stopping ends the timer and removes the listener', () => {
  const { checkins, stop, removed } = fixture();
  stop();
  jest.advanceTimersByTime(60_000);
  expect(checkins).toHaveBeenCalledTimes(1);
  expect(removed).toHaveBeenCalled();
});

// AP-6, PRD 20.1.1: a roster 72 hours old is deleted even when no staff screen is ever opened again, from the same beat.
test('drops an expired roster when the store opens, on the timer and at the foreground', async () => {
  const drafts: Record<string, unknown> = {};
  const member = {
    profile: { id: '00000000-0000-4000-8000-000000000001' },
    getSnapshot: () => ({ drafts }),
    mutateDraft: jest.fn(async (key: string) => void (drafts[key] = null)),
  } as unknown as MemberStore;
  const roster = (hoursOld: number) => ({
    userId: '00000000-0000-4000-8000-000000000001',
    gymId: 'gym-a',
    role: 'owner',
    syncedAt: new Date(Date.now() - hoursOld * 3_600_000).toISOString(),
    rows: [],
  });
  drafts['gym-roster:v1:gym-a'] = roster(71);
  let foreground = () => {};
  const stop = startGymSync(member, {
    outbox: async () => {},
    checkins: async () => {},
    onForeground: (listener) => {
      foreground = listener;
      return () => {};
    },
  });
  await jest.advanceTimersByTimeAsync(0);
  expect(drafts['gym-roster:v1:gym-a']).not.toBeNull();
  drafts['gym-roster:v1:gym-a'] = roster(73);
  await jest.advanceTimersByTimeAsync(15_000);
  expect(drafts['gym-roster:v1:gym-a']).toBeNull();
  drafts['gym-roster:v1:gym-a'] = roster(73);
  foreground();
  await jest.advanceTimersByTimeAsync(0);
  expect(drafts['gym-roster:v1:gym-a']).toBeNull();
  stop();
});

test('an expired roster already on the phone goes as soon as the store opens', async () => {
  const drafts: Record<string, unknown> = {
    'gym-roster:v1:gym-b': {
      userId: '00000000-0000-4000-8000-000000000001',
      gymId: 'gym-b',
      role: 'manager',
      syncedAt: '2020-01-01T00:00:00.000Z',
      rows: [],
    },
  };
  const member = {
    profile: { id: '00000000-0000-4000-8000-000000000001' },
    getSnapshot: () => ({ drafts }),
    mutateDraft: async (key: string) => void (drafts[key] = null),
  } as unknown as MemberStore;
  const stop = startGymSync(member, {
    outbox: async () => {},
    checkins: async () => {},
    onForeground: () => () => {},
  });
  await jest.advanceTimersByTimeAsync(0);
  expect(drafts['gym-roster:v1:gym-b']).toBeNull();
  stop();
});
