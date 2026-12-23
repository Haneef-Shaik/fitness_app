import * as Crypto from 'expo-crypto';
import { createMemberStore } from '../member-store';
import { emptyMemberData, type LocalCache, type Profile } from '../types';
import { gymCheckin } from '../gym-visits-api';
import {
  CheckinPosterError,
  checkinEntries,
  dismissCheckin,
  queueCheckin,
  syncCheckins,
} from '../gym-checkin-outbox';
import { saveCachedCard, loadCachedCard } from '../gym-card-cache';
import { loadLinkedGyms, saveLinkedGyms } from '../gym-linked-cache';

// G19.app: a member's own check-in is a durable local record first (PRD 15.1: scan, durable local record, success or sync status),
// then sent. The original time survives any delay; a final refusal becomes Needs attention with a stable reason; and no
// coordinate exists anywhere in what is stored or sent (only a band chosen on the device).
jest.mock('../gym-visits-api', () => ({ gymCheckin: jest.fn() }));

const USER = '00000000-0000-4000-8000-000000000001';
const OTHER_USER = '00000000-0000-4000-8000-0000000000ff';
const GYM = '00000000-0000-4000-8000-000000000002';
const OTHER_GYM = '00000000-0000-4000-8000-000000000009';
const CMD = '00000000-0000-4000-8000-000000000003';
const VISIT = '00000000-0000-4000-8000-000000000004';
const MAC = '0123456789abcdef0123456789abcdef';
const POSTER = `FLP1.${GYM}.3.${MAC}`;
const T0 = '2026-12-21T05:00:00.000Z';
const profile: Profile = {
  id: USER,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};

function fixture(options: { signedIn?: () => Promise<void>; id?: string } = {}) {
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: async () => saved,
    write: jest.fn(async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    }),
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
    close: async () => {},
  };
  return {
    store: createMemberStore(
      options.id ? { ...profile, id: options.id } : profile,
      cache,
      {
        load: async () => emptyMemberData(),
        send: async () => ({}),
        assertOwner: options.signedIn ?? (async () => {}),
      },
      () => CMD,
    ),
    stored: () => JSON.stringify(saved),
  };
}

const answer = (over: Record<string, unknown> = {}) =>
  ({
    eventId: VISIT,
    visitId: VISIT,
    occurredAt: T0,
    localDate: '2026-12-21',
    verification: 'unverified',
    eligible: false,
    reasons: ['unverified'],
    eligibilityVersion: 1,
    counted: true,
    duplicate: false,
    ...over,
  }) as never;
const refusal = (code: string, hint?: string) =>
  Object.assign(new Error('the server says no, and says it in words'), { code, hint });
const queueOne = (store: ReturnType<typeof fixture>['store'], over = {}) =>
  queueCheckin(store, {
    gymId: GYM,
    poster: POSTER,
    now: () => Date.parse(T0),
    id: CMD,
    visitId: VISIT,
    // The tests below send by hand so each pass is theirs; the one that checks the automatic send says so.
    autoSync: false,
    ...over,
  });

beforeEach(() => jest.mocked(gymCheckin).mockReset());

describe('the durable local record comes first', () => {
  test('queueing finishes without the network, and the entry is already stored as pending', async () => {
    const { store, stored } = fixture();
    jest.mocked(gymCheckin).mockReturnValue(new Promise(() => {}));
    const entry = await queueOne(store, { autoSync: true });
    expect(entry).toMatchObject({ id: CMD, visitId: VISIT, gymId: GYM, status: 'pending' });
    expect(checkinEntries(store)).toHaveLength(1);
    expect(stored()).toContain(VISIT);
  });

  test('the same command id queued twice is one entry (a double tap is one check-in)', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockReturnValue(new Promise(() => {}));
    await queueOne(store);
    await queueOne(store);
    expect(checkinEntries(store)).toHaveLength(1);
  });

  test('a check-in without a scan is allowed and carries no poster (PRD 15.1: manual, unverified)', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockReturnValue(new Promise(() => {}));
    const { poster } = await queueOne(store, { poster: undefined });
    expect(poster).toBeUndefined();
  });
});

describe('sending starts by itself', () => {
  test('queueing starts a send, and a check-in queued while a send is running is still sent', async () => {
    const { store } = fixture();
    const second = '00000000-0000-4000-8000-0000000000a2';
    jest.mocked(gymCheckin).mockResolvedValue(answer());
    await queueOne(store, { autoSync: true });
    await queueOne(store, { autoSync: true, id: second, visitId: second });
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(checkinEntries(store).map((e) => e.status)).toEqual(['synced', 'synced']);
  });
});

describe('the poster is judged on the phone only as far as the phone can (the MAC is the server)', () => {
  test.each([
    ['not a poster', 'FLP1.nonsense', 'invalid'],
    ['an empty scan', '', 'invalid'],
    ['a web address in a QR', 'https://example.com/?gym=1', 'invalid'],
    ['a poster of another gym', `FLP1.${OTHER_GYM}.3.${MAC}`, 'wrong_gym'],
  ] as const)('%s is refused before anything is stored', async (_name, poster, reason) => {
    const { store } = fixture();
    const attempt = queueOne(store, { poster });
    await expect(attempt).rejects.toBeInstanceOf(CheckinPosterError);
    await expect(attempt).rejects.toMatchObject({ reason });
    expect(checkinEntries(store)).toHaveLength(0);
  });

  test('a gym id in the other letter case is still this gym', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockReturnValue(new Promise(() => {}));
    await queueOne(store, { poster: POSTER, gymId: GYM.toUpperCase() });
    expect(checkinEntries(store)).toHaveLength(1);
  });
});

describe('the original time is kept (PRD 15.1)', () => {
  test('a check-in sent two hours later keeps its own occurredAt, and clientNow is the clock at the moment of sending', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockResolvedValue(answer());
    jest.mocked(gymCheckin).mockRejectedValueOnce(new Error('Network request failed'));
    await queueOne(store);
    await syncCheckins(store, { now: () => Date.parse(T0) + 1000 });
    expect(checkinEntries(store)[0]!.status).toBe('pending');
    const later = Date.parse(T0) + 2 * 3_600_000;
    await syncCheckins(store, { now: () => later });
    const sent = jest.mocked(gymCheckin).mock.calls[1]![0] as {
      payload: { occurredAt: string; clientNow: string };
    };
    expect(sent.payload.occurredAt).toBe(T0);
    expect(sent.payload.clientNow).toBe(new Date(later).toISOString());
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'synced', occurredAt: T0 });
  });
});

describe('no coordinate exists on the phone or on the wire (PRD 15.1)', () => {
  test('the stored entry and the command hold exactly these keys, and the band is the only location word', async () => {
    const { store, stored } = fixture();
    jest.mocked(gymCheckin).mockResolvedValue(answer());
    await queueOne(store);
    await syncCheckins(store, { now: () => Date.parse(T0) });
    const command = jest.mocked(gymCheckin).mock.calls[0]![0] as Record<string, unknown>;
    expect(Object.keys(command).sort()).toEqual(['gymId', 'id', 'kind', 'payload']);
    expect(Object.keys(command.payload as object).sort()).toEqual([
      'clientNow',
      'locationBand',
      'occurredAt',
      'poster',
      'visitId',
    ]);
    expect((command.payload as { locationBand: string }).locationBand).toBe('unknown');
    expect(Object.keys(checkinEntries(store)[0]!).sort()).toEqual([
      'createdAt',
      'gymId',
      'id',
      'locationBand',
      'occurredAt',
      'ownerId',
      'poster',
      'result',
      'status',
      'visitId',
    ]);
    expect(stored()).not.toMatch(/latitude|longitude|coords|"lat"|"lng"|accuracy/i);
  });

  test('a stored entry with a coordinate in it is unreadable, never carried', async () => {
    const { store } = fixture();
    await store.saveDraft('gym-checkin:v1', [
      {
        id: CMD,
        visitId: VISIT,
        gymId: GYM,
        ownerId: USER,
        occurredAt: T0,
        locationBand: 'unknown',
        latitude: 12.97,
        createdAt: T0,
        status: 'pending',
        result: null,
      },
    ]);
    expect(() => checkinEntries(store)).toThrow();
  });

  test('a band is one of three words; a number is refused', async () => {
    const { store } = fixture();
    await expect(queueOne(store, { band: 12.97 })).rejects.toThrow();
    await expect(queueOne(store, { band: 'near' })).rejects.toThrow();
    expect(checkinEntries(store)).toHaveLength(0);
  });
});

describe('what the server answers', () => {
  test('an answer settles the entry with the server result, and a replay is not sent again', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockResolvedValue(answer({ counted: true }));
    await queueOne(store);
    await syncCheckins(store, { now: () => Date.parse(T0) });
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(gymCheckin).toHaveBeenCalledTimes(1);
    expect(checkinEntries(store)[0]).toMatchObject({
      status: 'synced',
      result: { verification: 'unverified', counted: true, duplicate: false },
    });
  });

  test('an answer that does not fit the contract is not stored as a result', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockResolvedValue({ surprise: true } as never);
    await queueOne(store);
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(checkinEntries(store)[0]!.status).toBe('pending');
    expect(checkinEntries(store)[0]!.result).toBeNull();
  });

  test.each([
    ['PT422', 'poster_invalid'],
    ['PT422', 'poster_revoked'],
    ['42501', 'link_revoked'],
    ['PT422', 'too_many_checkins'],
    ['PT422', 'future_time'],
  ] as const)(
    '%s with hint %s is Needs attention, keeps the hint, never the words',
    async (code, hint) => {
      const { store, stored } = fixture();
      jest.mocked(gymCheckin).mockRejectedValue(refusal(code, hint));
      await queueOne(store);
      await syncCheckins(store, { now: () => Date.parse(T0) });
      expect(checkinEntries(store)[0]).toMatchObject({ status: 'needs_attention', hint });
      expect(stored()).not.toContain('says it in words');
    },
  );

  test('a final refusal with a hint the app does not know is Needs attention with the generic reason', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockRejectedValue(refusal('PT404', 'something_new'));
    await queueOne(store);
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'needs_attention', hint: 'other' });
  });

  test('a dropped line or a server error stays pending and keeps the original time', async () => {
    const { store } = fixture();
    await queueOne(store);
    jest.mocked(gymCheckin).mockRejectedValueOnce(new Error('Network request failed'));
    await syncCheckins(store, { now: () => Date.parse(T0) });
    jest.mocked(gymCheckin).mockRejectedValueOnce(refusal('PGRST301'));
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'pending', occurredAt: T0 });
  });

  test('a switched-off gym layer keeps the check-in pending and sends it once the layer is back', async () => {
    const { store } = fixture();
    await queueOne(store);
    jest.mocked(gymCheckin).mockRejectedValueOnce(refusal('PT503', 'FEATURE_DISABLED'));
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'pending', occurredAt: T0 });
    jest.mocked(gymCheckin).mockResolvedValueOnce(answer());
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'synced' });
  });

  test('one refused entry does not hold back the next one', async () => {
    const { store } = fixture();
    const second = '00000000-0000-4000-8000-0000000000a2';
    await queueOne(store, { poster: undefined });
    await queueOne(store, { poster: undefined, id: second, visitId: second });
    jest.mocked(gymCheckin).mockRejectedValueOnce(refusal('PT422', 'future_time'));
    jest.mocked(gymCheckin).mockResolvedValueOnce(answer({ visitId: second, eventId: second }));
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(checkinEntries(store).map((e) => e.status)).toEqual(['needs_attention', 'synced']);
  });
});

describe('whose it is (AC29: queues never cross accounts)', () => {
  test('an entry queued by another account is never sent by this one', async () => {
    const { store } = fixture();
    await store.saveDraft('gym-checkin:v1', [
      {
        id: CMD,
        visitId: VISIT,
        gymId: GYM,
        ownerId: OTHER_USER,
        occurredAt: T0,
        locationBand: 'unknown',
        createdAt: T0,
        status: 'pending',
        result: null,
      },
    ]);
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(gymCheckin).not.toHaveBeenCalled();
    expect(checkinEntries(store)[0]!.status).toBe('needs_attention');
  });

  test('nothing is sent while the account that queued it cannot be confirmed as signed in, and nothing is recorded against it', async () => {
    const { store } = fixture({
      signedIn: async () => {
        throw new Error('signed out');
      },
    });
    await queueOne(store);
    await syncCheckins(store, { now: () => Date.parse(T0) });
    expect(gymCheckin).not.toHaveBeenCalled();
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'pending', result: null });
  });

  test('entries can be read per gym', async () => {
    const { store } = fixture();
    await queueOne(store);
    expect(checkinEntries(store, GYM)).toHaveLength(1);
    expect(checkinEntries(store, OTHER_GYM)).toHaveLength(0);
  });
});

describe('dismissing', () => {
  test('only an entry that needs attention can be dismissed', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockReturnValue(new Promise(() => {}));
    await queueOne(store);
    await expect(dismissCheckin(store, CMD)).rejects.toThrow();
    expect(checkinEntries(store)).toHaveLength(1);
  });

  test('a refused entry is removed from the phone when dismissed, poster and all', async () => {
    const { store, stored } = fixture();
    jest.mocked(gymCheckin).mockRejectedValue(refusal('PT422', 'poster_revoked'));
    await queueOne(store);
    await syncCheckins(store, { now: () => Date.parse(T0) });
    await dismissCheckin(store, CMD);
    expect(checkinEntries(store)).toHaveLength(0);
    expect(stored()).not.toContain(MAC);
  });
});

describe('a retry whose first answer was lost (the clock sent with it changes, so the server refuses the reused command id)', () => {
  test('22023 is answered by asking again under a new command id with the same visit, and the check-in ends synced, not Needs attention', async () => {
    const { store } = fixture();
    jest
      .mocked(gymCheckin)
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockRejectedValueOnce(refusal('22023'))
      .mockResolvedValue(answer());
    await queueOne(store);
    jest.spyOn(Crypto, 'randomUUID').mockReturnValueOnce('00000000-0000-4000-8000-000000000015');
    await syncCheckins(store, { now: () => Date.parse(T0) + 1000 });
    await syncCheckins(store, { now: () => Date.parse(T0) + 60_000 });
    const sent = jest
      .mocked(gymCheckin)
      .mock.calls.map(([c]) => c as { id: string; payload: { visitId: string } });
    expect(sent).toHaveLength(3);
    expect(sent[1]!.id).toBe(CMD);
    expect(sent[2]!.id).not.toBe(CMD);
    expect(sent[2]!.payload.visitId).toBe(VISIT);
    expect(checkinEntries(store)[0]).toMatchObject({ id: CMD, status: 'synced', retries: 1 });
  });

  test('a command id that keeps being refused as reused stops after three new ids and needs attention', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockRejectedValue(refusal('22023'));
    await queueOne(store);
    await syncCheckins(store);
    expect(jest.mocked(gymCheckin)).toHaveBeenCalledTimes(4);
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'needs_attention', hint: 'other' });
  });
});

describe('a check-in queued after a pass has ended is sent by the next pass', () => {
  test('the second check-in is sent, whichever pass picks it up', async () => {
    const { store } = fixture();
    jest.mocked(gymCheckin).mockResolvedValue(answer());
    await queueOne(store);
    const first = syncCheckins(store);
    await first;
    await queueOne(store, {
      id: '00000000-0000-4000-8000-000000000013',
      visitId: '00000000-0000-4000-8000-000000000014',
    });
    await syncCheckins(store);
    expect(checkinEntries(store).map((e) => e.status)).toEqual(['synced', 'synced']);
  });
});

describe('a stored check-in that can no longer be built is not retried for ever', () => {
  test('a command the schema refuses becomes Needs attention with invalid_input, and nothing is sent', async () => {
    const { store } = fixture();
    await queueOne(store);
    await store.mutateDraft('gym-checkin:v1', (raw) =>
      (raw as Record<string, unknown>[]).map((e) => ({ ...e, poster: 'not a poster' })),
    );
    await syncCheckins(store);
    expect(jest.mocked(gymCheckin)).not.toHaveBeenCalled();
    expect(checkinEntries(store)[0]).toMatchObject({
      status: 'needs_attention',
      hint: 'invalid_input',
    });
  });
});

// G19.app: a check-in the gym refuses because the link is gone also takes the kept link and card off the phone.
describe('a refusal that says the link is gone', () => {
  const card = {
    gym: { id: GYM, name: 'Iron Works', timezone: 'Asia/Kolkata' },
    memberNumber: 1,
    memberName: 'Fixture',
    permissions: { linkedSince: null, utilityMessages: true },
    memberships: [],
    receipts: [],
    visits: [],
    freezes: [],
    balance: { duePaise: 0, creditPaise: 0 },
  };
  async function refused(code: string, hint: string) {
    const { store } = fixture();
    await saveCachedCard(store, card);
    await saveLinkedGyms(store, new Map([[GYM, VISIT]]));
    jest.mocked(gymCheckin).mockRejectedValue(refusal(code, hint));
    await queueOne(store);
    await syncCheckins(store, { now: () => Date.parse(T0) });
    return store;
  }

  test.each([
    ['42501', 'link_revoked'],
    ['PT404', 'something_new'],
  ])('%s (%s) removes both', async (code, hint) => {
    const store = await refused(code, hint);
    expect(loadLinkedGyms(store)).toBeNull();
    expect(loadCachedCard(store, GYM)).toBeNull();
  });

  test('a refusal about the poster keeps both', async () => {
    const store = await refused('PT422', 'poster_revoked');
    expect(loadLinkedGyms(store)).not.toBeNull();
    expect(loadCachedCard(store, GYM)).not.toBeNull();
  });
});
