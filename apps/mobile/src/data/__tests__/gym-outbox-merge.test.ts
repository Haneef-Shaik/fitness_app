import type { Operation } from '@fitlog/domain';
import { createMemberStore, type MemberStore, type MemberTransport } from '../member-store';
import { ownerBoundTransport } from '../owner-guard';
import { emptyMemberData, type Profile } from '../types';
import { gymCommand } from '../gym-api';
import {
  gymOperations,
  queueGymCommand,
  resubmitOperation,
  syncGymOutbox,
  type GymOperation,
} from '../gym-outbox';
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
  const gymServer = async (
    _gym: string,
    _kind: string,
    _payload: Record<string, unknown>,
    id?: string,
  ) => {
    gymRequests.push({ as: state.user, id: id ?? '' });
    if (!receipts.has(id ?? ''))
      receipts.set(id ?? '', `R/2026/${String(receipts.size + 1).padStart(6, '0')}`);
    return { receipt: receipts.get(id ?? '') };
  };
  return { state, memberRequests, gymRequests, receipts, deps, gymServer };
}

function openStore(
  id: string,
  disk: Disk,
  b: ReturnType<typeof backend>,
  transport?: MemberTransport,
) {
  let n = 500;
  return createMemberStore(
    profileOf(id),
    diskCache(disk),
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

  test('B has its own store and file: A’s payment is not in it, and B’s sync does not send it', async () => {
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
