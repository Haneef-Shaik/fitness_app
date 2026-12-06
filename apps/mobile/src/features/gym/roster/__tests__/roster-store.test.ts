import type { GymRegisterPage } from '@fitlog/domain';
import { createMemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '@/data/types';
import {
  assertRosterFresh,
  loadRoster,
  purgeRoster,
  sweepRoster,
  refreshRoster,
  RosterStaleError,
} from '../roster-store';
import { ROSTER_MUTATION_STOP_MS, ROSTER_PURGE_MS } from '../roster-policy';

const USER = '00000000-0000-4000-8000-000000000001';
const GYM = '00000000-0000-4000-8000-000000000002';
const OTHER_GYM = '00000000-0000-4000-8000-000000000009';
const profile: Profile = {
  id: USER,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const NOW = Date.parse('2026-12-06T08:00:00.000Z');
const who = { userId: USER, gymId: GYM };

function row(n: number, extra: Record<string, unknown> = {}) {
  return {
    id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
    number: n,
    name: `Member ${n}`,
    phone: '+919876543210',
    email: 'x@example.invalid',
    ageStatus: 'adult',
    joinedOn: '2026-01-01',
    tags: ['t'],
    archived: false,
    linkState: 'unlinked',
    externalId: `EXT-${n}`,
    revision: 1,
    status: 'active',
    validThrough: '2026-12-31',
    dueAmountPaise: 0,
    overdueAmountPaise: 0,
    creditAmountPaise: 0,
    pendingRequest: false,
    ...extra,
  };
}

function fixture() {
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: async () => saved,
    write: jest.fn(async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    }),
    clear: async () => {},
    close: async () => {},
  };
  const store = createMemberStore(
    profile,
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}) },
    () => '00000000-0000-4000-8000-000000000003',
  );
  return { store, persisted: () => JSON.stringify(saved) };
}

const page = (rows: unknown[], nextCursor: number | null) => ({
  rows: rows as GymRegisterPage['rows'],
  limit: 100,
  nextCursor,
  today: '2026-12-06',
});

describe('refreshRoster', () => {
  test('pages through the whole register and stores only the allow-listed fields', async () => {
    const { store, persisted } = fixture();
    const load = jest
      .fn()
      .mockResolvedValueOnce(page([row(1), row(2)], 2))
      .mockResolvedValueOnce(page([row(3)], null));
    await refreshRoster({ store, ...who, role: 'front_desk', load, now: () => NOW });
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenNthCalledWith(1, GYM, { archived: 'all', limit: 100 });
    expect(load).toHaveBeenNthCalledWith(2, GYM, { archived: 'all', limit: 100, after: 2 });
    const { roster } = loadRoster(store, who, NOW);
    expect(roster?.rows.map((r) => r.number)).toEqual([1, 2, 3]);
    const text = persisted();
    for (const secret of [
      '+919876543210',
      'x@example.invalid',
      'EXT-1',
      'phone',
      'email',
      'externalId',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  test('a failed read leaves the earlier roster as it was', async () => {
    const { store } = fixture();
    await refreshRoster({
      store,
      ...who,
      role: 'owner',
      load: async () => page([row(1)], null),
      now: () => NOW,
    });
    await expect(
      refreshRoster({
        store,
        ...who,
        role: 'owner',
        load: async () => {
          throw new Error('Offline');
        },
        now: () => NOW + 1000,
      }),
    ).rejects.toThrow('Offline');
    expect(loadRoster(store, who, NOW + 1000).roster?.syncedAt).toBe(new Date(NOW).toISOString());
  });

  test.each(['PT404', '42501'])(
    'a revoked or missing role (%s) purges the roster',
    async (code) => {
      const { store, persisted } = fixture();
      await refreshRoster({
        store,
        ...who,
        role: 'owner',
        load: async () => page([row(1)], null),
        now: () => NOW,
      });
      await expect(
        refreshRoster({
          store,
          ...who,
          role: 'owner',
          load: async () => {
            throw Object.assign(new Error('no'), { code });
          },
          now: () => NOW + 1000,
        }),
      ).rejects.toMatchObject({ code });
      expect(loadRoster(store, who, NOW + 1000).roster).toBeNull();
      expect(persisted()).not.toContain('Member 1');
    },
  );
});

describe('loadRoster', () => {
  async function seeded() {
    const f = fixture();
    await refreshRoster({
      store: f.store,
      ...who,
      role: 'front_desk',
      load: async () => page([row(1)], null),
      now: () => NOW,
    });
    return f;
  }

  test('a fresh roster is returned as fresh', async () => {
    const { store } = await seeded();
    const result = loadRoster(store, who, NOW + 1000);
    expect(result.freshness).toBe('fresh');
    expect(result.roster?.rows).toHaveLength(1);
  });

  test('after 24 hours the names are kept but the roster is stale', async () => {
    const { store } = await seeded();
    const result = loadRoster(store, who, NOW + ROSTER_MUTATION_STOP_MS + 1);
    expect(result.freshness).toBe('stale');
    expect(result.roster?.rows[0]?.name).toBe('Member 1');
  });

  test('at 72 hours the roster is gone from the store itself, not only from view', async () => {
    const { store, persisted } = await seeded();
    expect(persisted()).toContain('Member 1');
    expect(loadRoster(store, who, NOW + ROSTER_PURGE_MS)).toEqual({
      roster: null,
      freshness: 'purge',
    });
    const result = await sweepRoster(store, who, NOW + ROSTER_PURGE_MS);
    expect(result).toEqual({ roster: null, freshness: 'purge' });
    expect(persisted()).not.toContain('Member 1');
    expect(loadRoster(store, who, NOW).roster).toBeNull();
  });

  test('a sweep keeps a stale roster and deletes one that belongs to another account', async () => {
    const { store, persisted } = await seeded();
    await sweepRoster(store, who, NOW + ROSTER_MUTATION_STOP_MS + 1);
    expect(persisted()).toContain('Member 1');
    await sweepRoster(store, { userId: 'someone-else', gymId: GYM }, NOW);
    expect(persisted()).not.toContain('Member 1');
    await purgeRoster(store, GYM);
  });

  test('a roster belongs to its gym: another gym reads nothing', async () => {
    const { store } = await seeded();
    expect(loadRoster(store, { userId: USER, gymId: OTHER_GYM }, NOW).roster).toBeNull();
  });

  test('a corrupt stored value is read as no roster', async () => {
    const { store } = fixture();
    await store.saveDraft(`gym-roster:v1:${GYM}`, { rows: 'nope' });
    expect(loadRoster(store, who, NOW)).toEqual({ roster: null, freshness: 'purge' });
  });
});

describe('assertRosterFresh', () => {
  test('refuses when there is no roster, a stale one, and passes a fresh one', async () => {
    const { store } = fixture();
    expect(() => assertRosterFresh(store, who, NOW)).toThrow(RosterStaleError);
    await refreshRoster({
      store,
      ...who,
      role: 'front_desk',
      load: async () => page([row(1)], null),
      now: () => NOW,
    });
    expect(() => assertRosterFresh(store, who, NOW + ROSTER_MUTATION_STOP_MS)).not.toThrow();
    expect(() => assertRosterFresh(store, who, NOW + ROSTER_MUTATION_STOP_MS + 1)).toThrow(
      RosterStaleError,
    );
  });
});
