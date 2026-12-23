import { createMemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '@/data/types';
import { gymCommand } from '@/data/gym-api';
import { gymOperations, syncGymOutbox } from '@/data/gym-outbox';
import { ROSTER_MUTATION_STOP_MS } from '../../roster/roster-policy';
import { loadRoster, refreshRoster, RosterStaleError } from '../../roster/roster-store';
import { markVisit } from '../mark-visit';

// G19.app: a staff visit mark made offline. Box 3: a stale cache cannot grant staff writes; the original time is the moment of the
// mark, not of the sync; a revoked role at sync ends the work and removes the cached list.
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn() }));
let mockCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockCounter).padStart(12, '1')}`,
}));

const USER = '00000000-0000-4000-8000-000000000001';
const GYM = '00000000-0000-4000-8000-000000000002';
const MEMBER = '00000000-0000-4000-8000-000000000105';
const OP = '00000000-0000-4000-8000-000000000003';
const VISIT = '00000000-0000-4000-8000-000000000004';
const T0 = Date.parse('2026-12-21T08:00:00.000Z');
const profile: Profile = {
  id: USER,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};

function fixture() {
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: async () => saved,
    write: async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    },
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
    close: async () => {},
  };
  return createMemberStore(
    profile,
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}), assertOwner: async () => {} },
    () => OP,
  );
}
type Store = ReturnType<typeof fixture>;
async function withRoster(store: Store) {
  await refreshRoster({
    store,
    userId: USER,
    gymId: GYM,
    role: 'front_desk',
    now: () => T0,
    load: async () => ({
      rows: [
        {
          id: MEMBER,
          number: 5,
          name: 'Asha',
          ageStatus: 'adult',
          archived: false,
          linkState: 'unlinked',
          revision: 3,
          status: 'active',
          validThrough: '2026-12-31',
          dueAmountPaise: 0,
          overdueAmountPaise: 0,
          creditAmountPaise: 0,
          pendingRequest: false,
          phone: null,
          email: null,
          joinedOn: '2026-01-01',
          tags: [],
          externalId: null,
        },
      ],
      limit: 100,
      nextCursor: null,
      today: '2026-12-21',
    }),
  });
}
const fail = (code: string, hint?: string) => Object.assign(new Error('words'), { code, hint });
const first = (store: Store) => gymOperations(store)[0]!;

beforeEach(() => jest.mocked(gymCommand).mockReset());

describe('a stale cache cannot grant a staff write', () => {
  test('a roster 24 hours and one millisecond old queues nothing and sends nothing', async () => {
    const store = fixture();
    await withRoster(store);
    await expect(
      markVisit(store, {
        gymId: GYM,
        memberId: MEMBER,
        authority: { source: 'roster', userId: USER },
        now: () => T0 + ROSTER_MUTATION_STOP_MS + 1,
        visitId: VISIT,
      }),
    ).rejects.toBeInstanceOf(RosterStaleError);
    expect(gymOperations(store)).toEqual([]);
    expect(gymCommand).not.toHaveBeenCalled();
  });

  test('no roster at all queues nothing', async () => {
    const store = fixture();
    await expect(
      markVisit(store, {
        gymId: GYM,
        memberId: MEMBER,
        authority: { source: 'roster', userId: USER },
        now: () => T0,
        visitId: VISIT,
      }),
    ).rejects.toBeInstanceOf(RosterStaleError);
    expect(gymOperations(store)).toEqual([]);
  });

  test('a roster of exactly 24 hours still works, and the payload names when that roster was synced', async () => {
    const store = fixture();
    await withRoster(store);
    jest.mocked(gymCommand).mockReturnValue(new Promise(() => {}));
    await markVisit(store, {
      gymId: GYM,
      memberId: MEMBER,
      authority: { source: 'roster', userId: USER },
      now: () => T0 + ROSTER_MUTATION_STOP_MS,
      visitId: VISIT,
    });
    expect(first(store).payload).toEqual({
      memberId: MEMBER,
      visitId: VISIT,
      occurredAt: new Date(T0 + ROSTER_MUTATION_STOP_MS).toISOString(),
      rosterSyncedAt: new Date(T0).toISOString(),
    });
  });

  test('a mark made with the server as the proof of the role carries no roster time', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockReturnValue(new Promise(() => {}));
    await markVisit(store, {
      gymId: GYM,
      memberId: MEMBER,
      authority: { source: 'server' },
      now: () => T0,
      visitId: VISIT,
    });
    expect(first(store).payload).toEqual({
      memberId: MEMBER,
      visitId: VISIT,
      occurredAt: new Date(T0).toISOString(),
    });
  });

  test('a role revoked since the roster was cached: the server refuses, the mark ends as refused for that reason, and the cached list is removed', async () => {
    const store = fixture();
    await withRoster(store);
    jest.mocked(gymCommand).mockRejectedValue(fail('PT404', 'role_revoked'));
    await markVisit(store, {
      gymId: GYM,
      memberId: MEMBER,
      authority: { source: 'roster', userId: USER },
      now: () => T0,
      visitId: VISIT,
    });
    await syncGymOutbox(store);
    expect(first(store)).toMatchObject({ status: 'rejected', reason: 'role_revoked' });
    expect(loadRoster(store, { userId: USER, gymId: GYM }, T0).roster).toBeNull();
  });
});

describe('the original time (PRD 15.1, 20.1.1)', () => {
  test('the time is stamped when the mark is made and is the time the server receives, whatever the delay', async () => {
    const store = fixture();
    await withRoster(store);
    jest.mocked(gymCommand).mockRejectedValueOnce(new Error('Network request failed'));
    await markVisit(store, {
      gymId: GYM,
      memberId: MEMBER,
      authority: { source: 'roster', userId: USER },
      now: () => T0 + 1000,
      visitId: VISIT,
    });
    await syncGymOutbox(store);
    jest.mocked(gymCommand).mockResolvedValue({ id: VISIT });
    await syncGymOutbox(store);
    const sent = jest.mocked(gymCommand).mock.calls.at(-1)!;
    expect((sent[2] as { occurredAt: string }).occurredAt).toBe(new Date(T0 + 1000).toISOString());
    expect(first(store)).toMatchObject({ status: 'confirmed' });
  });
});

describe('why a queued mark was refused is kept as a reason, never as the server words', () => {
  test.each([
    ['PT422', 'roster_stale'],
    ['PT422', 'future_time'],
    ['42501', 'link_revoked'],
    ['PT404', 'role_revoked'],
  ] as const)('%s %s', async (code, hint) => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValue(fail(code, hint));
    await markVisit(store, {
      gymId: GYM,
      memberId: MEMBER,
      authority: { source: 'server' },
      now: () => T0,
      visitId: VISIT,
    });
    await syncGymOutbox(store);
    expect(first(store)).toMatchObject({ status: 'rejected', reason: hint });
  });

  test('a hint the app does not know is dropped', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValue(fail('PT422', 'brand_new'));
    await markVisit(store, {
      gymId: GYM,
      memberId: MEMBER,
      authority: { source: 'server' },
      now: () => T0,
      visitId: VISIT,
    });
    await syncGymOutbox(store);
    expect(first(store).status).toBe('rejected');
    expect(first(store).reason).toBeUndefined();
  });
});
