import {
  ROSTER_FIELDS,
  ROSTER_MUTATION_STOP_MS,
  ROSTER_PURGE_MS,
  buildRoster,
  rosterAge,
  rosterFreshness,
  toRosterEntry,
  type RosterCache,
} from '../roster-policy';

const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER_GYM = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const OTHER_USER = '44444444-4444-4444-8444-444444444444';
const SYNCED = Date.parse('2026-12-06T08:00:00.000Z');
const HOUR = 3_600_000;

/** A register row with every column the register read can return, sensitive ones included. */
const FULL_ROW = {
  id: '55555555-5555-4555-8555-555555555555',
  number: 7,
  name: 'Asha Rao',
  phone: '+91 98765 43210',
  email: 'asha@example.invalid',
  ageStatus: 'adult',
  joinedOn: '2026-01-02',
  tags: ['vip', 'owes'],
  archived: false,
  linkState: 'linked',
  externalId: 'EXT-9',
  revision: 4,
  status: 'active',
  validThrough: '2026-12-31',
  dueAmountPaise: 150000,
  overdueAmountPaise: 50000,
  creditAmountPaise: 2000,
  pendingRequest: true,
  notes: 'pays late',
  address: '1 Test Road',
  paymentReference: 'UTR123',
  linked_user_id: '66666666-6666-4666-8666-666666666666',
};

function cache(syncedAtMs: number, overrides: Partial<RosterCache> = {}): RosterCache {
  return {
    ...buildRoster({
      userId: USER,
      gymId: GYM,
      role: 'front_desk',
      rows: [FULL_ROW],
      now: syncedAtMs,
    }),
    ...overrides,
  };
}

describe('the roster holds only the PRD 20.1.1 operational fields', () => {
  test('an entry has exactly the allow-listed keys, whatever the row carried', () => {
    const entry = toRosterEntry(FULL_ROW);
    expect(Object.keys(entry).sort()).toEqual([...ROSTER_FIELDS].sort());
  });

  test.each([
    'phone',
    'email',
    'tags',
    'notes',
    'externalId',
    'external_id',
    'address',
    'paymentReference',
    'linked_user_id',
    'joinedOn',
    'pendingRequest',
    'overdueAmountPaise',
  ])('%s is never cached', (field) => {
    const roster = cache(SYNCED);
    expect(JSON.stringify(roster)).not.toContain(field);
    expect(Object.keys(roster.rows[0] ?? {})).not.toContain(field);
  });

  test('no sensitive value survives anywhere in the serialised roster', () => {
    const text = JSON.stringify(cache(SYNCED));
    for (const secret of [
      '98765',
      'asha@example',
      'EXT-9',
      'pays late',
      'UTR123',
      '1 Test Road',
      'vip',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  test('a row that lacks an operational field is refused, never padded', () => {
    const { revision: _revision, ...incomplete } = FULL_ROW;
    expect(() => toRosterEntry(incomplete)).toThrow();
  });

  test('the cache belongs to one account and one gym', () => {
    const roster = cache(SYNCED);
    expect(roster.userId).toBe(USER);
    expect(roster.gymId).toBe(GYM);
    expect(roster.role).toBe('front_desk');
  });
});

describe('roster freshness (PRD 20.1.1)', () => {
  const at = (ms: number) => SYNCED + ms;

  test('mutations are allowed while the cache is at most 24 hours old, and stop after', () => {
    const roster = cache(SYNCED);
    expect(rosterFreshness(roster, at(0), { userId: USER, gymId: GYM })).toBe('fresh');
    expect(
      rosterFreshness(roster, at(ROSTER_MUTATION_STOP_MS - 1), { userId: USER, gymId: GYM }),
    ).toBe('fresh');
    expect(rosterFreshness(roster, at(ROSTER_MUTATION_STOP_MS), { userId: USER, gymId: GYM })).toBe(
      'fresh',
    );
    expect(
      rosterFreshness(roster, at(ROSTER_MUTATION_STOP_MS + 1), { userId: USER, gymId: GYM }),
    ).toBe('stale');
  });

  test('the roster is purged at 72 hours and one millisecond earlier it is only stale', () => {
    const roster = cache(SYNCED);
    expect(rosterFreshness(roster, at(ROSTER_PURGE_MS - 1), { userId: USER, gymId: GYM })).toBe(
      'stale',
    );
    expect(rosterFreshness(roster, at(ROSTER_PURGE_MS), { userId: USER, gymId: GYM })).toBe(
      'purge',
    );
    expect(rosterFreshness(roster, at(100 * HOUR), { userId: USER, gymId: GYM })).toBe('purge');
  });

  test('the limits are 24 and 72 hours exactly', () => {
    expect(ROSTER_MUTATION_STOP_MS).toBe(24 * HOUR);
    expect(ROSTER_PURGE_MS).toBe(72 * HOUR);
  });

  test('a clock set before the sync time is treated as stale, never fresh', () => {
    expect(rosterFreshness(cache(SYNCED), SYNCED - 1, { userId: USER, gymId: GYM })).toBe('stale');
  });

  test('a cache for another account or another gym is purged, not used', () => {
    expect(rosterFreshness(cache(SYNCED), SYNCED, { userId: OTHER_USER, gymId: GYM })).toBe(
      'purge',
    );
    expect(rosterFreshness(cache(SYNCED), SYNCED, { userId: USER, gymId: OTHER_GYM })).toBe(
      'purge',
    );
  });

  test('an unreadable sync time is purged', () => {
    expect(
      rosterFreshness(cache(SYNCED, { syncedAt: 'not a date' }), SYNCED, {
        userId: USER,
        gymId: GYM,
      }),
    ).toBe('purge');
  });

  test('age is read from the sync time', () => {
    expect(rosterAge(cache(SYNCED), SYNCED + 5 * HOUR)).toBe(5 * HOUR);
  });
});
