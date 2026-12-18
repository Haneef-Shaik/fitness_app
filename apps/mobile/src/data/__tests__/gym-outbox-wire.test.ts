import { createMemberStore, type MemberStore } from '../member-store';
import { ownerBoundTransport } from '../owner-guard';
import { emptyMemberData, type Profile } from '../types';
import { gymOperations, queueGymCommand, syncGymOutbox } from '../gym-outbox';
import { diskCache, type Disk } from './outbox-world';

/**
 * The outbox and `gymCommand` together, with only the network mocked (decision D16): what leaves the phone is the real
 * envelope, so the owner id the outbox stamped is the one on the wire, and a server that applies the rule of migration
 * 20261219090000 refuses a request made under another session.
 */
const mockRpc = jest.fn();
const mockGetSession = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
    auth: { getSession: () => mockGetSession() },
  }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-0000000000f0' }));

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const GYM = '00000000-0000-4000-8000-000000000002';
const OP = '00000000-0000-4000-8000-000000000a01';
const MEMBER = '00000000-0000-4000-8000-000000000105';
const profileOf = (id: string): Profile => ({
  id,
  displayName: 'x',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
});
const payload = {
  memberId: MEMBER,
  expectedRevision: 3,
  paymentId: '00000000-0000-4000-8000-000000000a02',
  amountPaise: 50000,
  method: 'cash',
  receivedAt: '2026-12-06T07:00:00.000Z',
};

function world() {
  const state = { user: A as string, applied: [] as string[] };
  const wire: { ownerId: unknown; id: string; as: string }[] = [];
  mockGetSession.mockImplementation(async () => ({
    data: { session: { user: { id: state.user } } },
    error: null,
  }));
  mockRpc.mockImplementation(
    async (_name: string, args: { p_command: { id: string; ownerId?: string } }) => {
      const command = args.p_command;
      wire.push({ ownerId: command.ownerId, id: command.id, as: state.user });
      if (command.ownerId !== state.user)
        return {
          data: null,
          error: { code: 'PT412', hint: 'owner_mismatch', message: 'queued by another account' },
        };
      state.applied.push(command.id);
      return { data: { receipt: 'R/2026/000001' }, error: null };
    },
  );
  return { state, wire };
}
function open(id: string, w: ReturnType<typeof world>): MemberStore {
  const disk: Disk = { saved: null, writes: 0 };
  return createMemberStore(
    profileOf(id),
    diskCache(disk),
    ownerBoundTransport(id, {
      userId: async () => w.state.user,
      load: async () => emptyMemberData(),
      send: async () => ({}),
    }),
    () => '00000000-0000-4000-8000-000000000500',
  );
}

beforeEach(() => jest.resetAllMocks());

test('the envelope on the wire names the account that queued the payment, and the server applies it', async () => {
  const w = world();
  const store = open(A, w);
  await queueGymCommand(store, GYM, 'payment.record', payload, OP);
  await syncGymOutbox(store);
  expect(w.wire).toEqual([{ ownerId: A, id: OP, as: A }]);
  expect(w.state.applied).toEqual([OP]);
  expect(gymOperations(store)[0]).toMatchObject({ status: 'confirmed', ownerId: A });
});

test('a session that flips after the account check: the request carries the owner id of A, the server refuses it, nothing is applied and the payment stays queued', async () => {
  const w = world();
  const store = open(A, w);
  mockRpc.mockRejectedValueOnce(new Error('Network request failed'));
  await queueGymCommand(store, GYM, 'payment.record', payload, OP);
  await syncGymOutbox(store);
  expect(gymOperations(store)[0]!.status).toBe('pending');
  // The person switches after the check, before the request: only the request sees B.
  const real = mockRpc.getMockImplementation()!;
  mockRpc.mockImplementation(async (...args: [string, never]) => {
    w.state.user = B;
    return real(...args);
  });
  await syncGymOutbox(store);
  expect(w.wire.at(-1)).toEqual({ ownerId: A, id: OP, as: B });
  expect(w.state.applied).toEqual([]);
  expect(gymOperations(store)[0]).toMatchObject({ status: 'pending', result: null, error: null });
  mockRpc.mockImplementation(real);
  w.state.user = A;
  await syncGymOutbox(store);
  expect(w.state.applied).toEqual([OP]);
});
