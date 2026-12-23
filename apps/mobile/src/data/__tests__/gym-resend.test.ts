import { createMemberStore } from '../member-store';
import { emptyMemberData, type LocalCache, type Profile } from '../types';
import { gymCommand } from '../gym-api';
import { gymCheckin } from '../gym-visits-api';
import {
  canResendVisit,
  gymOperations,
  queueGymCommand,
  resendVisit,
  syncGymOutbox,
  type GymOperation,
} from '../gym-outbox';
import {
  canResendCheckin,
  checkinEntries,
  queueCheckin,
  resendCheckin,
  syncCheckins,
  type CheckinEntry,
} from '../gym-checkin-outbox';

// A send that runs after an account is banned but before the app learns of it is refused with no reason (PT404 for a staff visit
// mark, 42501 for a check-in). The visit mark or check-in is kept (and parked and restored), and the same account can send it again: the same command, which the server judges
// afresh. A refusal that named its reason, another account's entry and anything not refused can not be sent this way.
jest.mock('../gym-api', () => ({ gymCommand: jest.fn() }));
jest.mock('../gym-visits-api', () => ({ gymCheckin: jest.fn() }));

const USER = '00000000-0000-4000-8000-000000000001';
const OTHER_USER = '00000000-0000-4000-8000-0000000000ff';
const GYM = '00000000-0000-4000-8000-000000000002';
const CMD = '00000000-0000-4000-8000-000000000003';
const VISIT = '00000000-0000-4000-8000-000000000004';
const MEMBER = '00000000-0000-4000-8000-000000000005';
const AT = '2026-12-21T05:00:00.000Z';
const OUTBOX = 'gym-outbox:v1';
const CHECKINS = 'gym-checkin:v1';
const profile: Profile = {
  id: USER,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
function newStore() {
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
    () => CMD,
  );
}
const refusal = (code: string, hint?: string) =>
  Object.assign(new Error('words from the server'), { code, hint });
const bannedMark = () => refusal('PT404');
const bannedCheckin = () => refusal('42501');
const payload = { memberId: MEMBER, visitId: VISIT, occurredAt: AT };
const checkinAnswer = {
  eventId: VISIT,
  visitId: VISIT,
  occurredAt: AT,
  localDate: '2026-12-21',
  verification: 'unverified',
  eligible: false,
  reasons: ['unverified'],
  eligibilityVersion: 1,
  counted: true,
  duplicate: false,
} as never;

const operation = (over: Partial<GymOperation> = {}): GymOperation => ({
  id: CMD,
  gymId: GYM,
  ownerId: USER,
  kind: 'visit.record',
  payload,
  createdAt: AT,
  status: 'rejected',
  result: null,
  error: 'refused',
  ...over,
});
const entry = (over: Partial<CheckinEntry> = {}): CheckinEntry => ({
  id: CMD,
  visitId: VISIT,
  gymId: GYM,
  ownerId: USER,
  occurredAt: AT,
  locationBand: 'unknown',
  createdAt: AT,
  status: 'needs_attention',
  hint: 'other',
  result: null,
  ...over,
});

beforeEach(() => jest.resetAllMocks());

describe('a refused visit mark', () => {
  async function refusedMark() {
    const store = newStore();
    jest.mocked(gymCommand).mockRejectedValueOnce(bannedMark());
    await queueGymCommand(store, GYM, 'visit.record', payload, CMD);
    await syncGymOutbox(store);
    expect(gymOperations(store)[0]).toMatchObject({ status: 'rejected' });
    return store;
  }

  it('is sent again as the same command of the same account, and ends confirmed', async () => {
    const store = await refusedMark();
    jest.mocked(gymCommand).mockResolvedValue({ ok: true });
    await resendVisit(store, CMD);
    await syncGymOutbox(store);
    expect(gymOperations(store)).toHaveLength(1);
    expect(gymOperations(store)[0]).toMatchObject({ status: 'confirmed', error: null });
    expect(gymCommand).toHaveBeenCalledTimes(2);
    expect(gymCommand).toHaveBeenLastCalledWith(GYM, 'visit.record', payload, CMD, USER);
  });

  it('is sent without waiting for the next sync', async () => {
    const store = await refusedMark();
    jest.mocked(gymCommand).mockResolvedValue({ ok: true });
    await resendVisit(store, CMD);
    await new Promise((resolve) => setImmediate(resolve));
    expect(gymCommand).toHaveBeenCalledTimes(2);
  });

  it('is the only entry put back in the queue', async () => {
    const other = (n: string, over: Partial<GymOperation>) =>
      operation({ id: `00000000-0000-4000-8000-0000000000${n}`, ...over });
    const rest = [
      other('c1', { kind: 'payment.record' }),
      other('c2', { reason: 'role_revoked' }),
      other('c3', { status: 'conflict' }),
    ];
    const store = newStore();
    await store.saveDraft(OUTBOX, [...rest, operation()]);
    jest.mocked(gymCommand).mockResolvedValue({ ok: true });
    await resendVisit(store, CMD);
    await syncGymOutbox(store);
    expect(gymOperations(store).slice(0, 3)).toEqual(rest);
    expect(gymCommand).toHaveBeenCalledTimes(1);
  });

  it('goes back to Needs attention when refused again, and is not sent on its own', async () => {
    const store = await refusedMark();
    jest.mocked(gymCommand).mockRejectedValue(bannedMark());
    await resendVisit(store, CMD);
    await syncGymOutbox(store);
    await syncGymOutbox(store);
    expect(gymOperations(store)[0]).toMatchObject({ status: 'rejected' });
    expect(gymCommand).toHaveBeenCalledTimes(2);
  });

  it('sent again twice in a row is one command', async () => {
    const store = await refusedMark();
    jest.mocked(gymCommand).mockReturnValue(new Promise(() => {}));
    await resendVisit(store, CMD);
    await expect(resendVisit(store, CMD)).rejects.toThrow();
    expect(gymOperations(store)).toHaveLength(1);
  });

  it.each([
    ['a named reason: role revoked', operation({ reason: 'role_revoked' })],
    ['a named reason: link revoked', operation({ reason: 'link_revoked' })],
    ['a named reason: old roster', operation({ reason: 'roster_stale' })],
    ['a named reason: future time', operation({ reason: 'future_time' })],
    ['a named reason: unreadable', operation({ reason: 'invalid_input' })],
    ['a conflict', operation({ status: 'conflict' })],
    ['one still waiting', operation({ status: 'pending' })],
    ['one the server holds', operation({ status: 'confirmed' })],
    ['another account’s', operation({ ownerId: OTHER_USER })],
    ['a payment', operation({ kind: 'payment.record' })],
  ])('can not be sent again: %s', async (_name, stored) => {
    const store = newStore();
    await store.saveDraft(OUTBOX, [stored]);
    expect(canResendVisit(stored, USER)).toBe(false);
    await expect(resendVisit(store, CMD)).rejects.toThrow();
    expect(gymOperations(store)[0]).toEqual(stored);
    expect(gymCommand).not.toHaveBeenCalled();
  });

  it('an entry an earlier build stored with no owner belongs to the store that holds it', async () => {
    const { ownerId: _ownerId, ...old } = operation();
    const store = newStore();
    await store.saveDraft(OUTBOX, [old]);
    jest.mocked(gymCommand).mockResolvedValue({ ok: true });
    await resendVisit(store, CMD);
    await syncGymOutbox(store);
    expect(gymCommand).toHaveBeenCalledWith(GYM, 'visit.record', payload, CMD, USER);
  });

  it('an id that is not on the phone is refused', async () => {
    await expect(resendVisit(newStore(), CMD)).rejects.toThrow();
  });
});

describe('a refused check-in', () => {
  async function refusedCheckin() {
    const store = newStore();
    jest.mocked(gymCheckin).mockRejectedValueOnce(bannedCheckin());
    await queueCheckin(store, {
      gymId: GYM,
      id: CMD,
      visitId: VISIT,
      now: () => Date.parse(AT),
      autoSync: false,
    });
    await syncCheckins(store);
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'needs_attention', hint: 'other' });
    return store;
  }

  it('is sent again with the same command, visit and time, and ends synced', async () => {
    const store = await refusedCheckin();
    jest.mocked(gymCheckin).mockResolvedValue(checkinAnswer);
    await resendCheckin(store, CMD);
    await syncCheckins(store);
    expect(checkinEntries(store)).toHaveLength(1);
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'synced', ownerId: USER });
    expect(checkinEntries(store)[0]?.hint).toBeUndefined();
    expect(gymCheckin).toHaveBeenCalledTimes(2);
    expect(jest.mocked(gymCheckin).mock.calls[1]?.[0]).toMatchObject({
      id: CMD,
      gymId: GYM,
      payload: { visitId: VISIT, occurredAt: AT },
    });
  });

  it('goes back to Needs attention when refused again, and is not sent on its own', async () => {
    const store = await refusedCheckin();
    jest.mocked(gymCheckin).mockRejectedValue(bannedCheckin());
    await resendCheckin(store, CMD);
    await syncCheckins(store);
    await syncCheckins(store);
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'needs_attention' });
    expect(gymCheckin).toHaveBeenCalledTimes(2);
  });

  it('is sent without waiting for the next sync', async () => {
    const store = await refusedCheckin();
    jest.mocked(gymCheckin).mockResolvedValue(checkinAnswer);
    await resendCheckin(store, CMD);
    await new Promise((resolve) => setImmediate(resolve));
    expect(gymCheckin).toHaveBeenCalledTimes(2);
  });

  it('is the only entry put back in the queue', async () => {
    const other = (n: string, over: Partial<CheckinEntry>) =>
      entry({ id: `00000000-0000-4000-8000-0000000000${n}`, ...over });
    const rest = [other('c1', { hint: 'link_revoked' }), other('c2', { ownerId: OTHER_USER })];
    const store = newStore();
    await store.saveDraft(CHECKINS, [...rest, entry()]);
    jest.mocked(gymCheckin).mockResolvedValue(checkinAnswer);
    await resendCheckin(store, CMD);
    await syncCheckins(store);
    expect(checkinEntries(store).slice(0, 2)).toEqual(rest);
    expect(gymCheckin).toHaveBeenCalledTimes(1);
  });

  it('that had used all its new command ids gets them again', async () => {
    const store = newStore();
    const retryId = '00000000-0000-4000-8000-0000000000b1';
    await store.saveDraft(CHECKINS, [entry({ retries: 3, retryId })]);
    jest
      .mocked(gymCheckin)
      .mockRejectedValueOnce(refusal('22023'))
      .mockResolvedValue(checkinAnswer);
    await resendCheckin(store, CMD);
    await syncCheckins(store);
    expect(checkinEntries(store)[0]).toMatchObject({ status: 'synced', retries: 1 });
    expect(jest.mocked(gymCheckin).mock.calls[0]?.[0]).toMatchObject({ id: retryId });
  });

  it.each([
    ['a withdrawn poster', entry({ hint: 'poster_revoked' })],
    ['an invalid poster', entry({ hint: 'poster_invalid' })],
    ['an ended link', entry({ hint: 'link_revoked' })],
    ['too many', entry({ hint: 'too_many_checkins' })],
    ['a future time', entry({ hint: 'future_time' })],
    ['unreadable', entry({ hint: 'invalid_input' })],
    ['one still waiting', entry({ status: 'pending', hint: undefined })],
    ['one the server holds', entry({ status: 'synced', hint: undefined })],
    ['another account’s', entry({ ownerId: OTHER_USER })],
  ])('can not be sent again: %s', async (_name, stored) => {
    const store = newStore();
    await store.saveDraft(CHECKINS, [stored]);
    expect(canResendCheckin(stored, USER)).toBe(false);
    await expect(resendCheckin(store, CMD)).rejects.toThrow();
    expect(checkinEntries(store)[0]).toEqual(stored);
    expect(gymCheckin).not.toHaveBeenCalled();
  });

  it('an id that is not on the phone is refused', async () => {
    await expect(resendCheckin(newStore(), CMD)).rejects.toThrow();
  });
});
