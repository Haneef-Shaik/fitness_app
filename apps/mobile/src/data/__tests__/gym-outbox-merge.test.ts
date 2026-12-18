import type { Operation } from '@fitlog/domain';
import { createMemberStore, type MemberStore, type MemberTransport } from '../member-store';
import { ownerBoundTransport } from '../owner-guard';
import { emptyMemberData, type LocalCache, type Profile } from '../types';
import { gymCommand } from '../gym-api';
import {
  gymOperations,
  queueGymCommand,
  resubmitOperation,
  syncGymOutbox,
  type GymOperation,
} from '../gym-outbox';
import { refreshRoster } from '@/features/gym/roster/roster-store';
import { diskCache, exercise, setInput, type Disk } from './outbox-world';

/**
 * Where the gym queue (G17.app: offline payment, one receipt) meets the owner-bound transport and the durable outbox
 * (MB-3): a gym operation rides the same store as the member's own, so the same account rule holds for it.
 * "Not sent" is asserted on `gymCommand`, the call that leaves the phone, never on a server refusal.
 */
jest.mock('../gym-api', () => ({ gymCommand: jest.fn() }));

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const GYM = '00000000-0000-4000-8000-000000000002';
const MEMBER = '00000000-0000-4000-8000-000000000105';
const PAYMENT_OP = '00000000-0000-4000-8000-000000000a01';
const PAYMENT_ID = '00000000-0000-4000-8000-000000000a02';
const VISIT_OP = '00000000-0000-4000-8000-000000000a03';
const profileOf = (id: string): Profile => ({
  id,
  displayName: id.slice(-1),
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
});
const payment = {
  memberId: MEMBER,
  expectedRevision: 3,
  paymentId: PAYMENT_ID,
  amountPaise: 50000,
  method: 'cash',
  receivedAt: '2026-12-06T07:00:00.000Z',
};
const failWith = (code: string) => Object.assign(new Error(`server said ${code}`), { code });
const offline = () => new Error('Network request failed');

/** A backend whose signed-in user can change, and a gym server that issues one receipt per operation id. */
function backend() {
  const state = { user: A as string | null };
  const memberRequests: { as: string | null; operation: Operation }[] = [];
  const gymRequests: { as: string | null; id: string }[] = [];
  const receipts = new Map<string, string>();
  const deps = {
    userId: jest.fn(async () => state.user),
    load: jest.fn(async () => emptyMemberData()),
    send: jest.fn(async (op: Operation): Promise<unknown> => {
      memberRequests.push({ as: state.user, operation: op });
      return {};
    }),
  };
  const refused: { as: string | null; id: string; ownerId: string | undefined; hint: string }[] =
    [];
  // The gym server's rule (migration 20261219090000): the owner id must be there and must be the signed-in account. A refusal
  // applies nothing and stores nothing; an accepted command gets one receipt per operation id.
  const gymServer = async (
    _gym: string,
    _kind: string,
    _payload: Record<string, unknown>,
    id?: string,
    ownerId?: string,
  ) => {
    gymRequests.push({ as: state.user, id: id ?? '' });
    if (ownerId === undefined || ownerId !== state.user) {
      const hint = ownerId === undefined ? 'owner_missing' : 'owner_mismatch';
      refused.push({ as: state.user, id: id ?? '', ownerId, hint });
      throw Object.assign(new Error('This command was queued by another account'), {
        code: 'PT412',
        hint,
      });
    }
    if (!receipts.has(id ?? ''))
      receipts.set(id ?? '', `R/2026/${String(receipts.size + 1).padStart(6, '0')}`);
    return { receipt: receipts.get(id ?? '') };
  };
  return { state, memberRequests, gymRequests, refused, receipts, deps, gymServer };
}

function openStore(
  id: string,
  disk: Disk,
  b: ReturnType<typeof backend>,
  transport?: MemberTransport,
  cache: LocalCache = diskCache(disk),
) {
  let n = 500;
  return createMemberStore(
    profileOf(id),
    cache,
    transport ?? ownerBoundTransport(id, b.deps),
    () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`,
    { now: () => Date.parse('2026-12-06T08:00:00Z'), random: () => 0 },
  );
}

async function loggedSet(store: MemberStore) {
  const sessionId = await store.startWorkout('Chest day');
  const instance = '00000000-0000-4000-8000-0000000003e1';
  await store.updateWorkout(sessionId, (s) => ({
    ...s,
    instances: [{ id: instance, exercise, prescription: null, skipped: false }],
  }));
  await store.logSet(sessionId, setInput(instance), 90, '00000000-0000-4000-8000-0000000004e1');
}

const first = (store: MemberStore): GymOperation => gymOperations(store)[0]!;
/** An operation as an earlier build stored it: no owner id. */
const legacyOperation = () => ({
  id: PAYMENT_OP,
  gymId: GYM,
  kind: 'payment.record',
  payload: payment,
  createdAt: '2026-12-06T07:30:00.000Z',
  status: 'pending',
  result: null,
  error: null,
});
const sentCount = () => jest.mocked(gymCommand).mock.calls.length;

beforeEach(() => jest.resetAllMocks());

describe('no gym operation is sent under another account than the one that queued it', () => {
  test('queued offline as A, then B is signed in: the old store sends nothing and records nothing', async () => {
    const b = backend();
    const disk: Disk = { saved: null, writes: 0 };
    const a = openStore(A, disk, b);
    jest.mocked(gymCommand).mockRejectedValue(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    expect(first(a)).toMatchObject({
      id: PAYMENT_OP,
      status: 'pending',
      result: null,
      error: null,
    });
    const callsBeforeSwitch = sentCount();
    b.state.user = B;
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await syncGymOutbox(a);
    expect(sentCount()).toBe(callsBeforeSwitch);
    expect(b.gymRequests).toEqual([]);
    expect(first(a)).toMatchObject({ status: 'pending', result: null, error: null });
  });

  test('storage isolation: B has its own file, A’s payment is not in it, and B’s own payment goes out as B only', async () => {
    const b = backend();
    const diskA: Disk = { saved: null, writes: 0 };
    const diskB: Disk = { saved: null, writes: 0 };
    const a = openStore(A, diskA, b);
    jest.mocked(gymCommand).mockRejectedValueOnce(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    b.state.user = B;
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    const bStore = openStore(B, diskB, b);
    await bStore.initialize();
    await syncGymOutbox(bStore);
    expect(gymOperations(bStore)).toEqual([]);
    expect(b.gymRequests).toEqual([]);
    expect(JSON.stringify(diskB.saved)).not.toContain(PAYMENT_OP);
    const B_OP = '00000000-0000-4000-8000-000000000b01';
    await queueGymCommand(bStore, GYM, 'payment.record', { ...payment, paymentId: B_OP }, B_OP);
    await syncGymOutbox(bStore);
    expect(b.gymRequests).toEqual([{ as: B, id: B_OP }]);
    expect(first(a)).toMatchObject({ id: PAYMENT_OP, status: 'pending' });
  });

  test('signed out (nobody signed in): nothing is sent either', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockRejectedValueOnce(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    b.state.user = null;
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([]);
    expect(first(a).status).toBe('pending');
  });

  test('a store whose transport cannot say who is signed in never sends gym work (fails closed)', async () => {
    const b = backend();
    const blind: MemberTransport = { load: b.deps.load, send: b.deps.send };
    const a = openStore(A, { saved: null, writes: 0 }, b, blind);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    expect(sentCount()).toBe(0);
    expect(first(a)).toMatchObject({ status: 'pending', error: null });
  });

  test('a final refusal that arrives after the account changed is not recorded against the operation', async () => {
    const codes = ['42501', 'PT403', 'PT404', 'PT409', '40001', '23505', '22023'];
    for (const code of codes) {
      jest.resetAllMocks();
      const b = backend();
      const a = openStore(A, { saved: null, writes: 0 }, b);
      jest.mocked(gymCommand).mockImplementationOnce(async () => {
        b.state.user = B; // the person switches while the request is in flight
        throw failWith(code);
      });
      await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
      await syncGymOutbox(a);
      expect(first(a)).toMatchObject({ status: 'pending', result: null, error: null });
      // The same refusal with A still signed in is recorded.
      b.state.user = A;
      jest.mocked(gymCommand).mockRejectedValueOnce(failWith(code));
      await syncGymOutbox(a);
      expect(first(a).status).not.toBe('pending');
    }
  });

  test('member operations and gym operations share the store: neither leaves while B is signed in, both go out as A afterwards', async () => {
    const b = backend();
    const disk: Disk = { saved: null, writes: 0 };
    b.deps.load.mockRejectedValue(offline());
    const a = openStore(A, disk, b);
    jest.mocked(gymCommand).mockRejectedValueOnce(offline());
    await loggedSet(a);
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    b.state.user = B;
    b.deps.load.mockResolvedValue(emptyMemberData());
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await a.sync();
    await syncGymOutbox(a);
    expect(b.memberRequests).toEqual([]);
    expect(b.gymRequests).toEqual([]);
    expect(a.getSnapshot().operations.length).toBeGreaterThan(0);
    expect(a.getSnapshot().operations.every((o) => o.status === 'pending')).toBe(true);
    // A signs back in on a fresh launch of A's own file.
    b.state.user = A;
    const relaunched = openStore(A, disk, b);
    await relaunched.initialize();
    await syncGymOutbox(relaunched);
    expect(b.memberRequests.length).toBeGreaterThan(0);
    expect(b.memberRequests.every((r) => r.as === A && r.operation.ownerId === A)).toBe(true);
    expect(b.gymRequests).toEqual([{ as: A, id: PAYMENT_OP }]);
    expect(first(relaunched)).toMatchObject({ status: 'confirmed' });
  });
});

describe('AC37 offline payment on the merged outbox', () => {
  test('provisional acknowledgement only; on reconnect the same operation id is sent and exactly one receipt exists', async () => {
    const b = backend();
    const disk: Disk = { saved: null, writes: 0 };
    const a = openStore(A, disk, b);
    jest.mocked(gymCommand).mockRejectedValue(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    // Offline: saved on the phone, no receipt, nothing final.
    expect(first(a)).toMatchObject({
      id: PAYMENT_OP,
      status: 'pending',
      result: null,
      payload: payment,
    });
    expect(JSON.stringify(disk.saved?.drafts)).toContain(PAYMENT_OP);
    // The phone restarts, the network returns, and three syncs race.
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    const relaunched = openStore(A, disk, b);
    await relaunched.initialize();
    await Promise.all([
      syncGymOutbox(relaunched),
      syncGymOutbox(relaunched),
      syncGymOutbox(relaunched),
    ]);
    await syncGymOutbox(relaunched);
    expect(b.gymRequests).toEqual([{ as: A, id: PAYMENT_OP }]);
    expect(b.receipts.size).toBe(1);
    expect(first(relaunched)).toMatchObject({
      id: PAYMENT_OP,
      status: 'confirmed',
      result: { receipt: 'R/2026/000001' },
    });
  });

  test('a payment that cannot reach the server yet does not hold up the next operation in the queue', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    const OP_B = '00000000-0000-4000-8000-000000000a03';
    jest.mocked(gymCommand).mockRejectedValue(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await queueGymCommand(a, GYM, 'payment.record', { ...payment, paymentId: OP_B }, OP_B);
    await syncGymOutbox(a);
    expect(gymOperations(a).map((o) => o.status)).toEqual(['pending', 'pending']);
    // The first answers "offline" once more, the second goes through: the first stays queued.
    jest.mocked(gymCommand).mockRejectedValueOnce(offline()).mockImplementation(b.gymServer);
    await syncGymOutbox(a);
    expect(gymOperations(a).map((o) => o.status)).toEqual(['pending', 'confirmed']);
    expect(b.gymRequests).toEqual([{ as: A, id: OP_B }]);
  });

  test('queueing the same operation id twice keeps one operation', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockRejectedValue(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    expect(gymOperations(a)).toHaveLength(1);
  });

  test('a refused payment lands in Needs attention with its payload kept, and does not disturb the member queue', async () => {
    const b = backend();
    b.deps.load.mockRejectedValue(offline());
    const a = openStore(A, { saved: null, writes: 0 }, b);
    await loggedSet(a);
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('PT409'));
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    expect(first(a)).toMatchObject({ status: 'conflict', payload: payment });
    // The gym queue's review state is its own (Needs attention); the member queue's reviewItems is not touched by it.
    expect(a.reviewItems()).toEqual([]);
    expect(a.getSnapshot().operations.length).toBeGreaterThan(0);
    expect(a.getSnapshot().operations.every((o) => o.status === 'pending')).toBe(true);
    // A person resends it after reviewing: same operation id, one more request, one receipt.
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await resubmitOperation(a, PAYMENT_OP, { role: 'owner', expectedRevision: 4 });
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([{ as: A, id: PAYMENT_OP }]);
    expect(b.receipts.size).toBe(1);
    expect(first(a)).toMatchObject({ status: 'confirmed' });
  });
});

const P1 = '00000000-0000-4000-8000-000000000a11';
const P2 = '00000000-0000-4000-8000-000000000a12';
const rosterRows = [
  {
    id: MEMBER,
    number: 5,
    name: 'Asha',
    ageStatus: 'adult' as const,
    archived: false,
    linkState: 'unlinked' as const,
    revision: 3,
    status: 'active' as const,
    validThrough: '2026-12-31',
    dueAmountPaise: 50000,
    overdueAmountPaise: 0,
    creditAmountPaise: 0,
    pendingRequest: false,
    phone: null,
    email: null,
    joinedOn: '2026-01-01',
    tags: [],
    externalId: null,
  },
];

describe('the seam under failure (found by the review of the merge)', () => {
  test('an account that flips for one check stops the pass: nothing is sent and the order is kept', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockRejectedValue(offline());
    await queueGymCommand(a, GYM, 'payment.record', { ...payment, paymentId: P1 }, P1);
    await queueGymCommand(a, GYM, 'payment.record', { ...payment, paymentId: P2 }, P2);
    await syncGymOutbox(a);
    expect(gymOperations(a).map((o) => o.status)).toEqual(['pending', 'pending']);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    b.deps.userId.mockImplementationOnce(async () => B); // one check sees B, the next sees A again
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([]);
    expect(gymOperations(a).map((o) => o.status)).toEqual(['pending', 'pending']);
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([
      { as: A, id: P1 },
      { as: A, id: P2 },
    ]);
  });

  test('a refusal whose account check then fails stops the pass: the next payment is not sent ahead of it', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockRejectedValue(offline());
    await queueGymCommand(a, GYM, 'payment.record', { ...payment, paymentId: P1 }, P1);
    await queueGymCommand(a, GYM, 'payment.record', { ...payment, paymentId: P2 }, P2);
    await syncGymOutbox(a);
    jest.mocked(gymCommand).mockReset();
    jest
      .mocked(gymCommand)
      .mockRejectedValueOnce(failWith('PT409'))
      .mockImplementation(b.gymServer);
    // The check before the first send sees A, the check after its refusal sees B, then A again.
    b.deps.userId.mockResolvedValueOnce(A).mockResolvedValueOnce(B);
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([]);
    expect(gymOperations(a).map((o) => o.status)).toEqual(['pending', 'pending']);
  });

  test.each([
    ['a plain error', new Error('getSession failed')],
    ['an error that carries a final-looking code (23505)', failWith('23505')],
    ['an error that carries 42501', failWith('42501')],
  ])(
    'when asking who is signed in fails with %s, nothing is sent and the operation is not marked',
    async (_name, failure) => {
      const b = backend();
      const a = openStore(A, { saved: null, writes: 0 }, b);
      jest.mocked(gymCommand).mockRejectedValueOnce(offline());
      await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
      await syncGymOutbox(a);
      const callsBefore = sentCount();
      jest.mocked(gymCommand).mockImplementation(b.gymServer);
      b.deps.userId.mockRejectedValueOnce(failure);
      await syncGymOutbox(a);
      expect(sentCount()).toBe(callsBefore);
      expect(first(a)).toMatchObject({ status: 'pending', result: null, error: null });
      await syncGymOutbox(a); // the next pass sends it
      expect(b.gymRequests).toEqual([{ as: A, id: PAYMENT_OP }]);
      expect(first(a).status).toBe('confirmed');
    },
  );

  test('a storage failure after the server accepted the payment: it is sent again with the same ids and one receipt results', async () => {
    const b = backend();
    const disk: Disk = { saved: null, writes: 0 };
    const cache = diskCache(disk);
    const a = openStore(A, disk, b, undefined, cache);
    jest.mocked(gymCommand).mockRejectedValueOnce(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    jest.mocked(cache.write).mockRejectedValueOnce(new Error('Storage full'));
    await expect(syncGymOutbox(a)).rejects.toThrow('Storage full');
    expect(b.gymRequests).toHaveLength(1);
    const relaunched = openStore(A, disk, b);
    await relaunched.initialize();
    expect(first(relaunched).status).toBe('pending');
    await syncGymOutbox(relaunched);
    expect(b.gymRequests).toEqual([
      { as: A, id: PAYMENT_OP },
      { as: A, id: PAYMENT_OP },
    ]);
    expect(b.receipts.size).toBe(1);
    expect(first(relaunched)).toMatchObject({
      status: 'confirmed',
      result: { receipt: 'R/2026/000001' },
    });
  });

  test('a payment queued from the downloaded roster while offline is not sent under B, and goes out once as A', async () => {
    const b = backend();
    const disk: Disk = { saved: null, writes: 0 };
    const a = openStore(A, disk, b);
    await refreshRoster({
      store: a,
      userId: A,
      gymId: GYM,
      role: 'front_desk',
      now: () => Date.parse('2026-12-06T08:00:00Z'),
      load: async () => ({ rows: rosterRows, limit: 100, nextCursor: null, today: '2026-12-06' }),
    });
    jest.mocked(gymCommand).mockRejectedValueOnce(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP, {
      source: 'roster',
      userId: A,
      now: () => Date.parse('2026-12-06T09:00:00Z'),
    });
    await syncGymOutbox(a);
    b.state.user = B;
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([]);
    b.state.user = A;
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([{ as: A, id: PAYMENT_OP }]);
  });

  test('a refused payment resubmitted while B is signed in is not sent; it is sent once as A afterwards', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('PT409'));
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    expect(first(a).status).toBe('conflict');
    b.state.user = B;
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await resubmitOperation(a, PAYMENT_OP, { role: 'owner', expectedRevision: 4 });
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([]);
    expect(first(a).status).toBe('pending');
    b.state.user = A;
    await syncGymOutbox(a);
    expect(b.gymRequests).toEqual([{ as: A, id: PAYMENT_OP }]);
  });

  test('a payment queued as A whose request is made after B signed in is refused by the server and never applied; it goes out once as A afterwards (decision D16)', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockRejectedValueOnce(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    expect(first(a).ownerId).toBe(A);
    jest.mocked(gymCommand).mockImplementation(async (...args) => {
      b.state.user = B; // the person switches after the check passed, before the request is made
      return b.gymServer(...args);
    });
    await syncGymOutbox(a);
    // The request did leave, as B (the app cannot stop that), but it carried A's id and the server refused it.
    expect(b.gymRequests).toEqual([{ as: B, id: PAYMENT_OP }]);
    expect(b.refused).toEqual([{ as: B, id: PAYMENT_OP, ownerId: A, hint: 'owner_mismatch' }]);
    expect(b.receipts.size).toBe(0); // never applied
    expect(first(a)).toMatchObject({ status: 'pending', result: null, error: null });
    // B is still signed in: nothing more is sent. When A signs back in, the operation goes out once and is applied once.
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await syncGymOutbox(a);
    expect(b.gymRequests).toHaveLength(1);
    b.state.user = A;
    await syncGymOutbox(a);
    expect(b.receipts.size).toBe(1);
    expect(first(a)).toMatchObject({ status: 'confirmed', result: { receipt: 'R/2026/000001' } });
    expect(b.gymRequests.at(-1)).toEqual({ as: A, id: PAYMENT_OP });
  });

  test('the refusal is read from its code and hint, never from its words, and is never recorded against the payment', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockRejectedValueOnce(offline());
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    for (const message of ['Duplicate payment reference', 'x', '']) {
      jest
        .mocked(gymCommand)
        .mockRejectedValueOnce(
          Object.assign(new Error(message), { code: 'PT412', hint: 'owner_mismatch' }),
        );
      await syncGymOutbox(a);
      expect(first(a)).toMatchObject({ status: 'pending', error: null });
    }
    // Another 412 (no hint, or another hint) is not the owner refusal: a final rejection that goes to Needs attention.
    jest
      .mocked(gymCommand)
      .mockRejectedValueOnce(Object.assign(new Error('owner mismatch'), { code: 'PT412' }));
    await syncGymOutbox(a);
    expect(first(a).status).toBe('rejected');
  });

  test('a command that reaches the server without an owner id is a final refusal that goes to Needs attention, not a queue stuck for ever', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest
      .mocked(gymCommand)
      .mockRejectedValueOnce(
        Object.assign(new Error('missing'), { code: 'PT412', hint: 'owner_missing' }),
      );
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    expect(first(a).status).toBe('rejected');
  });

  test("a stored operation whose owner id is not the store's account is refused on the phone, never sent, and goes to Needs attention", async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    await a.mutateDraft('gym-outbox:v1', () => [
      { ...legacyOperation(), ownerId: B, id: PAYMENT_OP },
    ]);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await syncGymOutbox(a);
    expect(sentCount()).toBe(0);
    expect(first(a).status).toBe('rejected');
    expect(b.receipts.size).toBe(0);
  });

  test("an operation that is not this account's does not hold up the next one; a same-account refusal keeps the order", async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    const second = { ...legacyOperation(), id: VISIT_OP, ownerId: A };
    await a.mutateDraft('gym-outbox:v1', () => [{ ...legacyOperation(), ownerId: B }, second]);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await syncGymOutbox(a);
    expect(gymOperations(a).map((o) => [o.id, o.status])).toEqual([
      [PAYMENT_OP, 'rejected'],
      [VISIT_OP, 'confirmed'],
    ]);
    // Now the session flips for the first request: the pass stops there, so the order is kept and the second is not sent.
    const c = backend();
    const d = openStore(A, { saved: null, writes: 0 }, c);
    await d.mutateDraft('gym-outbox:v1', () => [{ ...legacyOperation(), ownerId: A }, second]);
    jest.mocked(gymCommand).mockReset();
    jest.mocked(gymCommand).mockImplementation(async (...args) => {
      c.state.user = B;
      try {
        return await c.gymServer(...args);
      } finally {
        c.state.user = A; // A is back by the time the next operation would be checked: only the stop keeps the order
      }
    });
    await syncGymOutbox(d);
    expect(jest.mocked(gymCommand)).toHaveBeenCalledTimes(1);
    expect(gymOperations(d).map((o) => o.status)).toEqual(['pending', 'pending']);
  });

  test('a PT422 owner_invalid answer is final: the operation goes to Needs attention', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest
      .mocked(gymCommand)
      .mockRejectedValueOnce(
        Object.assign(new Error('x'), { code: 'PT422', hint: 'owner_invalid' }),
      );
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    expect(first(a).status).toBe('rejected');
  });
});

describe('the owner id on every queued gym command (decision D16)', () => {
  test('every operation is stamped with the account that queued it, and every send carries it', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await queueGymCommand(
      a,
      GYM,
      'visit.record',
      { memberId: MEMBER, visitId: PAYMENT_ID, occurredAt: '2026-12-06T07:00:00.000Z' },
      VISIT_OP,
    );
    await syncGymOutbox(a);
    await syncGymOutbox(a); // the first pass may have started before the second command was queued
    expect(gymOperations(a).map((o) => o.ownerId)).toEqual([A, A]);
    const calls = jest.mocked(gymCommand).mock.calls;
    expect(calls.map((call) => [call[3], call[4]])).toEqual([
      [PAYMENT_OP, A],
      [VISIT_OP, A],
    ]);
    expect(b.receipts.size).toBe(2);
  });

  test("B queues too: B's operations carry B, and A's store never carries B's", async () => {
    const b = backend();
    b.state.user = B;
    const store = openStore(B, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await queueGymCommand(store, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(store);
    expect(first(store).ownerId).toBe(B);
    expect(jest.mocked(gymCommand).mock.calls.at(-1)![4]).toBe(B);
  });

  test('an operation queued before this change (no owner id on disk) is still read, and goes out under the account whose store holds it', async () => {
    const b = backend();
    const disk: Disk = { saved: null, writes: 0 };
    const a = openStore(A, disk, b);
    await a.mutateDraft('gym-outbox:v1', () => [legacyOperation()]);
    // A relaunch reads the stored operation back: the schema must accept it.
    await a.close();
    const relaunched = openStore(A, disk, b);
    await relaunched.initialize({ awaitSync: false });
    expect(gymOperations(relaunched)).toHaveLength(1);
    expect(first(relaunched).ownerId).toBeUndefined();
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await syncGymOutbox(relaunched);
    expect(jest.mocked(gymCommand).mock.calls.at(-1)![4]).toBe(A);
    expect(first(relaunched)).toMatchObject({
      status: 'confirmed',
      result: { receipt: 'R/2026/000001' },
    });
  });

  test('an old operation is not sent under B when B signed in; it goes out once as A', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    await a.mutateDraft('gym-outbox:v1', () => [legacyOperation()]);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    b.state.user = B;
    await syncGymOutbox(a);
    expect(sentCount()).toBe(0);
    b.state.user = A;
    await syncGymOutbox(a);
    expect(b.receipts.size).toBe(1);
    expect(b.gymRequests).toEqual([{ as: A, id: PAYMENT_OP }]);
  });

  test('a refused payment resubmitted after review keeps the account that queued it', async () => {
    const b = backend();
    const a = openStore(A, { saved: null, writes: 0 }, b);
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('PT409'));
    await queueGymCommand(a, GYM, 'payment.record', payment, PAYMENT_OP);
    await syncGymOutbox(a);
    jest.mocked(gymCommand).mockImplementation(b.gymServer);
    await resubmitOperation(a, PAYMENT_OP, { role: 'owner', expectedRevision: 4 });
    await syncGymOutbox(a);
    expect(first(a).ownerId).toBe(A);
    expect(jest.mocked(gymCommand).mock.calls.at(-1)![4]).toBe(A);
    expect(first(a).status).toBe('confirmed');
  });
});
