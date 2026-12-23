import { createMemberStore } from '../member-store';
import { emptyMemberData, type LocalCache, type Profile } from '../types';
import { gymCommand } from '../gym-api';
import { gymOperations, queueGymCommand, syncGymOutbox } from '../gym-outbox';
import { ownerBoundTransport } from '../owner-guard';
jest.mock('../gym-api', () => ({ gymCommand: jest.fn() }));
const profile: Profile = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const gym = '00000000-0000-4000-8000-000000000002';
const mutation = '00000000-0000-4000-8000-000000000003';
function fixture() {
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
  const store = createMemberStore(
    profile,
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}), assertOwner: async () => {} },
    () => mutation,
  );
  return { store, cache };
}
beforeEach(() => jest.resetAllMocks());
test('a payment is not acknowledged or sent when local persistence fails', async () => {
  const { store, cache } = fixture();
  jest.mocked(cache.write).mockRejectedValueOnce(new Error('Storage full'));
  await expect(
    queueGymCommand(store, gym, 'payment.record', { amountPaise: 10000 }, mutation),
  ).rejects.toThrow('Storage full');
  expect(gymOperations(store)).toEqual([]);
  expect(gymCommand).not.toHaveBeenCalled();
});
test('offline provisional payment restores and retries the same operation without a receipt', async () => {
  const { store, cache } = fixture();
  jest.mocked(gymCommand).mockRejectedValue(new Error('Offline'));
  const payload = { amountPaise: 10000, expectedRevision: 7, receivedAt: '2026-10-19T10:00:00Z' };
  await queueGymCommand(store, gym, 'payment.record', payload, mutation);
  await syncGymOutbox(store);
  expect(gymOperations(store)[0]).toMatchObject({ status: 'pending', result: null, payload });
  const restored = createMemberStore(
    profile,
    cache,
    {
      load: async () => {
        throw new Error('Offline');
      },
      send: async () => ({}),
      assertOwner: async () => {},
    },
    () => mutation,
  );
  await restored.initialize();
  jest.mocked(gymCommand).mockResolvedValue({ receipt: 'TEST/2026/000001' });
  await syncGymOutbox(restored);
  expect(gymOperations(restored)[0]).toMatchObject({
    id: mutation,
    status: 'confirmed',
    result: { receipt: 'TEST/2026/000001' },
  });
  expect(gymCommand).toHaveBeenLastCalledWith(gym, 'payment.record', payload, mutation, profile.id);
});
test('permission loss and conflicts stop automatic replay while retaining the original operation', async () => {
  const { store } = fixture();
  jest.mocked(gymCommand).mockRejectedValue({ code: '40001', message: 'Review current balance' });
  await queueGymCommand(store, gym, 'payment.record', { expectedRevision: 1 }, mutation);
  await syncGymOutbox(store);
  expect(gymOperations(store)[0]).toMatchObject({
    id: mutation,
    status: 'conflict',
    error: 'Review current balance',
  });
  const calls = jest.mocked(gymCommand).mock.calls.length;
  await syncGymOutbox(store);
  expect(gymCommand).toHaveBeenCalledTimes(calls);
});
function guardedStore(cache: LocalCache, user: { id: string | null }) {
  const guarded = ownerBoundTransport(profile.id, {
    userId: async () => user.id,
    load: async () => emptyMemberData(),
    send: async () => ({}),
  });
  return createMemberStore(profile, cache, guarded, () => mutation);
}
test('a gym operation queued under one account is not sent while another account is signed in (AC29)', async () => {
  const { cache } = fixture();
  const user: { id: string | null } = { id: profile.id };
  const store = guardedStore(cache, user);
  jest.mocked(gymCommand).mockRejectedValue(new Error('Offline'));
  await queueGymCommand(store, gym, 'payment.record', { amountPaise: 10000 }, mutation);
  await syncGymOutbox(store);
  jest.mocked(gymCommand).mockReset();
  jest.mocked(gymCommand).mockResolvedValue({ receipt: 'TEST/2026/000002' });
  user.id = '00000000-0000-4000-8000-0000000000ff';
  await syncGymOutbox(store);
  expect(gymCommand).not.toHaveBeenCalled();
  expect(gymOperations(store)[0]).toMatchObject({ status: 'pending', result: null, error: null });
  user.id = profile.id;
  await syncGymOutbox(store);
  expect(gymCommand).toHaveBeenCalledTimes(1);
  expect(gymOperations(store)[0]).toMatchObject({ status: 'confirmed' });
});
test('a refusal while the account changed is not recorded against the operation', async () => {
  const { cache } = fixture();
  const user: { id: string | null } = { id: profile.id };
  const store = guardedStore(cache, user);
  jest.mocked(gymCommand).mockRejectedValue(new Error('Offline'));
  await queueGymCommand(store, gym, 'payment.record', { amountPaise: 10000 }, mutation);
  await syncGymOutbox(store);
  jest.mocked(gymCommand).mockReset();
  jest.mocked(gymCommand).mockImplementationOnce(async () => {
    user.id = '00000000-0000-4000-8000-0000000000ff';
    throw Object.assign(new Error('Not a staff member of this gym'), { code: '42501' });
  });
  await syncGymOutbox(store);
  expect(gymOperations(store)[0]).toMatchObject({ status: 'pending', error: null });
});

test('a staff write from the roster is refused at the queue when no downloaded roster of this account and gym is held (a stale cache cannot grant a write)', async () => {
  const { store } = fixture();
  await expect(
    queueGymCommand(store, gym, 'visit.record', { memberId: gym }, mutation, {
      source: 'roster',
      userId: profile.id,
    }),
  ).rejects.toThrow();
  expect(gymOperations(store)).toEqual([]);
  expect(gymCommand).not.toHaveBeenCalled();
});

// AP-6, PRD 20.1.1: once the server holds a payment, the phone has no reason to keep its reference or the staff note.
test('a confirmed payment keeps the amount and receipt, never the payment reference or the note', async () => {
  const { store } = fixture();
  jest.mocked(gymCommand).mockResolvedValue({ receipt: 'TEST/2026/000003' });
  const payload = { amountPaise: 10000, reference: 'UPI-SENTINEL-1', note: 'SENTINEL-NOTE' };
  await queueGymCommand(store, gym, 'payment.record', payload, mutation);
  await syncGymOutbox(store);
  expect(gymCommand).toHaveBeenCalledWith(gym, 'payment.record', payload, mutation, profile.id);
  expect(gymOperations(store)[0]).toMatchObject({
    status: 'confirmed',
    payload: { amountPaise: 10000 },
    result: { receipt: 'TEST/2026/000003' },
  });
  expect(JSON.stringify(gymOperations(store))).not.toContain('SENTINEL');
});

// AP-6, PRD 20.1.1 "detected revocation": only a visit mark is told `role_revoked`; a payment of a revoked staff member is
// refused with the codes a register read treats the same way.
const rosterKey = `gym-roster:v1:${gym}`;
const refusedWith = (code: string) => Object.assign(new Error('Refused'), { code });

test.each(['PT404', '42501'])(
  'a payment refused with %s purges the downloaded roster and stays for a person to review',
  async (code) => {
    const { store } = fixture();
    await store.saveDraft(rosterKey, { rows: [] });
    jest.mocked(gymCommand).mockRejectedValue(refusedWith(code));
    await queueGymCommand(store, gym, 'payment.record', { amountPaise: 10000 }, mutation);
    await syncGymOutbox(store);
    expect(store.getSnapshot().drafts[rosterKey]).toBeFalsy();
    expect(gymOperations(store)[0]).toMatchObject({ status: 'rejected' });
  },
);

test('a payment refused for what it says (PT422) keeps the roster', async () => {
  const { store } = fixture();
  await store.saveDraft(rosterKey, { rows: [] });
  jest.mocked(gymCommand).mockRejectedValue(refusedWith('PT422'));
  await queueGymCommand(store, gym, 'payment.record', { amountPaise: 10000 }, mutation);
  await syncGymOutbox(store);
  expect(store.getSnapshot().drafts[rosterKey]).toEqual({ rows: [] });
});

test('a switched-off gym layer keeps a payment queued and sends it once the layer is back', async () => {
  const { store } = fixture();
  jest.mocked(gymCommand).mockRejectedValue({
    code: 'PT503',
    hint: 'FEATURE_DISABLED',
    message: 'Gym features are switched off for now',
  });
  await queueGymCommand(store, gym, 'payment.record', { amountPaise: 10000 }, mutation);
  await syncGymOutbox(store);
  expect(gymOperations(store)[0]).toMatchObject({ id: mutation, status: 'pending' });
  jest.mocked(gymCommand).mockResolvedValue({ receipt: 'TEST/2026/000001' });
  await syncGymOutbox(store);
  expect(gymOperations(store)[0]).toMatchObject({ id: mutation, status: 'confirmed' });
});
