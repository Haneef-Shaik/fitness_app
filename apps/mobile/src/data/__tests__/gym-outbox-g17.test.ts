import { createMemberStore } from '../member-store';
import { emptyMemberData, type LocalCache, type Profile } from '../types';
import { gymCommand } from '../gym-api';
import {
  gymOperations,
  queueGymCommand,
  resubmitOperation,
  discardOperation,
  syncGymOutbox,
  type GymOperation,
} from '../gym-outbox';
import { refreshRoster, RosterStaleError } from '@/features/gym/roster/roster-store';
import { ROSTER_MUTATION_STOP_MS } from '@/features/gym/roster/roster-policy';

jest.mock('../gym-api', () => ({ gymCommand: jest.fn() }));

const USER = '00000000-0000-4000-8000-000000000001';
const GYM = '00000000-0000-4000-8000-000000000002';
const OP = '00000000-0000-4000-8000-000000000003';
const OP2 = '00000000-0000-4000-8000-000000000004';
const MEMBER = '00000000-0000-4000-8000-000000000105';
const T0 = Date.parse('2026-12-06T08:00:00.000Z');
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
    write: jest.fn(async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    }),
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

const payload = {
  memberId: MEMBER,
  expectedRevision: 3,
  paymentId: OP2,
  amountPaise: 50000,
  method: 'cash',
  receivedAt: '2026-12-06T07:00:00.000Z',
};
const failWith = (code: string) => Object.assign(new Error(`server said ${code}`), { code });
const first = (store: ReturnType<typeof fixture>): GymOperation => gymOperations(store)[0]!;

async function withRoster(store: ReturnType<typeof fixture>) {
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
      ],
      limit: 100,
      nextCursor: null,
      today: '2026-12-06',
    }),
  });
}

describe('which server answers end a queued operation (AC21: a revoked queued payment is Needs attention)', () => {
  test.each([
    ['PT403', 'rejected'],
    ['PT404', 'rejected'],
    ['42501', 'rejected'],
    ['PT422', 'rejected'],
    ['23503', 'rejected'],
    ['23514', 'rejected'],
    ['PT423', 'rejected'],
    ['22023', 'rejected'],
    ['PT409', 'conflict'],
    ['40001', 'conflict'],
    ['23505', 'conflict'],
  ] as const)('%s becomes %s and keeps the operation', async (code, status) => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValue(failWith(code));
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await syncGymOutbox(store);
    expect(first(store)).toMatchObject({ id: OP, status, result: null, payload });
    expect(first(store).error).toBeTruthy();
  });

  test('a network failure and a server error stay pending for the next try', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(new Error('Network request failed'));
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await syncGymOutbox(store);
    expect(first(store).status).toBe('pending');
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('PGRST301'));
    await syncGymOutbox(store);
    expect(first(store).status).toBe('pending');
  });
});

describe('the roster gates a mutation created from the cache (PRD 20.1.1)', () => {
  const roster = (now: number) => ({ source: 'roster' as const, userId: USER, now: () => now });

  test('a fresh roster lets the operation be queued, and nothing is final until the server answers', async () => {
    const store = fixture();
    await withRoster(store);
    jest.mocked(gymCommand).mockRejectedValue(new Error('Offline'));
    await queueGymCommand(
      store,
      GYM,
      'payment.record',
      payload,
      OP,
      roster(T0 + ROSTER_MUTATION_STOP_MS),
    );
    expect(first(store)).toMatchObject({ status: 'pending', result: null });
    expect(JSON.stringify(first(store))).not.toContain('receipt');
  });

  test('a roster older than 24 hours queues nothing and sends nothing', async () => {
    const store = fixture();
    await withRoster(store);
    await expect(
      queueGymCommand(
        store,
        GYM,
        'payment.record',
        payload,
        OP,
        roster(T0 + ROSTER_MUTATION_STOP_MS + 1),
      ),
    ).rejects.toBeInstanceOf(RosterStaleError);
    expect(gymOperations(store)).toEqual([]);
    expect(gymCommand).not.toHaveBeenCalled();
  });

  test('no roster at all queues nothing', async () => {
    const store = fixture();
    await expect(
      queueGymCommand(store, GYM, 'payment.record', payload, OP, roster(T0)),
    ).rejects.toBeInstanceOf(RosterStaleError);
    expect(gymOperations(store)).toEqual([]);
  });

  test('an operation queued while online does not need a roster', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockResolvedValue({ receipt: 'G/2026/000001' });
    await queueGymCommand(store, GYM, 'payment.record', payload, OP, { source: 'server' });
    await syncGymOutbox(store);
    expect(first(store).status).toBe('confirmed');
  });
});

describe('reconciliation issues exactly one receipt (AC37)', () => {
  test('replaying the same operation twice sends the same operation ID and payment ID', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(new Error('Offline'));
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await syncGymOutbox(store);
    jest.mocked(gymCommand).mockResolvedValue({ id: OP2, receipt: 'G/2026/000001' });
    await syncGymOutbox(store);
    await syncGymOutbox(store);
    const calls = jest.mocked(gymCommand).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual([GYM, 'payment.record', payload, OP, USER]);
    expect(first(store)).toMatchObject({
      status: 'confirmed',
      result: { receipt: 'G/2026/000001' },
    });
  });

  test('a confirmed operation is never sent again, even when sync runs concurrently', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockResolvedValue({ receipt: 'G/2026/000001' });
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await Promise.all([syncGymOutbox(store), syncGymOutbox(store), syncGymOutbox(store)]);
    expect(jest.mocked(gymCommand)).toHaveBeenCalledTimes(1);
  });

  test('a conflict is resubmitted with the current revision, as the same payment and operation', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('40001'));
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await syncGymOutbox(store);
    expect(first(store).status).toBe('conflict');
    jest.mocked(gymCommand).mockResolvedValue({ receipt: 'G/2026/000002' });
    await resubmitOperation(store, OP, { role: 'owner', expectedRevision: 9 });
    await syncGymOutbox(store);
    expect(jest.mocked(gymCommand).mock.calls[1]).toEqual([
      GYM,
      'payment.record',
      { ...payload, expectedRevision: 9 },
      OP,
      USER,
    ]);
    expect(first(store)).toMatchObject({
      status: 'confirmed',
      result: { receipt: 'G/2026/000002' },
    });
  });

  test('a reviewed duplicate reference is resubmitted with the review flag as a real boolean', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('40001'));
    await queueGymCommand(store, GYM, 'payment.record', { ...payload, reference: 'UTR1' }, OP);
    await syncGymOutbox(store);
    jest.mocked(gymCommand).mockResolvedValue({ receipt: 'G/2026/000003' });
    await resubmitOperation(store, OP, {
      role: 'owner',
      expectedRevision: 3,
      reviewDuplicateReference: true,
    });
    await syncGymOutbox(store);
    expect(jest.mocked(gymCommand).mock.calls[1]?.[2]).toMatchObject({
      reference: 'UTR1',
      reviewDuplicateReference: true,
    });
  });

  test('without a review the payload never gains the flag (front desk may not send it in any spelling)', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('40001'));
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await syncGymOutbox(store);
    await resubmitOperation(store, OP, { role: 'owner', expectedRevision: 4 });
    expect(Object.keys(first(store).payload)).not.toContain('reviewDuplicateReference');
  });

  test('an explicit false review is not sent either: the key appears only for a real true', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('40001'));
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await syncGymOutbox(store);
    await resubmitOperation(store, OP, {
      role: 'owner',
      expectedRevision: 4,
      reviewDuplicateReference: false,
    });
    expect(Object.keys(first(store).payload)).not.toContain('reviewDuplicateReference');
  });

  test('only a conflict or a rejection can be resubmitted; a pending or confirmed one cannot', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockResolvedValue({ receipt: 'G/2026/000001' });
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await syncGymOutbox(store);
    await expect(
      resubmitOperation(store, OP, { role: 'owner', expectedRevision: 9 }),
    ).rejects.toThrow();
    await expect(
      resubmitOperation(store, 'missing', { role: 'owner', expectedRevision: 9 }),
    ).rejects.toThrow();
    expect(jest.mocked(gymCommand)).toHaveBeenCalledTimes(1);
  });
});

test('a queue written by the earlier build still parses', async () => {
  const store = fixture();
  await store.saveDraft('gym-outbox:v1', [
    {
      id: OP,
      gymId: GYM,
      kind: 'visit.record',
      payload: {},
      createdAt: '2026-10-19T10:00:00.000Z',
      status: 'pending',
      result: null,
      error: null,
    },
  ]);
  expect(gymOperations(store)).toHaveLength(1);
});

describe('a role change after the payment was queued', () => {
  test('front desk resubmits a payment that an owner queued with the flag: the key is removed and a review is refused', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('40001'));
    await queueGymCommand(
      store,
      GYM,
      'payment.record',
      { ...payload, reviewDuplicateReference: false },
      OP,
    );
    await syncGymOutbox(store);
    await expect(
      resubmitOperation(store, OP, {
        role: 'front_desk',
        expectedRevision: 4,
        reviewDuplicateReference: true,
      }),
    ).rejects.toThrow();
    await resubmitOperation(store, OP, { role: 'front_desk', expectedRevision: 4 });
    expect(Object.keys(first(store).payload)).not.toContain('reviewDuplicateReference');
  });

  test.each(['owner', 'manager'] as const)(
    '%s keeps a real boolean on the resubmitted payload',
    async (role) => {
      const store = fixture();
      jest.mocked(gymCommand).mockRejectedValueOnce(failWith('40001'));
      await queueGymCommand(
        store,
        GYM,
        'payment.record',
        { ...payload, reviewDuplicateReference: false },
        OP,
      );
      await syncGymOutbox(store);
      await resubmitOperation(store, OP, {
        role,
        expectedRevision: 4,
        reviewDuplicateReference: true,
      });
      expect(first(store).payload.reviewDuplicateReference).toBe(true);
    },
  );
});

describe('discardOperation: a payment nobody can send is removed after review', () => {
  test('removes a rejected or conflicted operation, with its payload, from the store', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(failWith('42501'));
    await queueGymCommand(
      store,
      GYM,
      'payment.record',
      { ...payload, reference: 'UTR-SECRET', note: 'private note' },
      OP,
    );
    await syncGymOutbox(store);
    expect(first(store).status).toBe('rejected');
    await discardOperation(store, OP);
    expect(gymOperations(store)).toEqual([]);
    expect(JSON.stringify(store.getSnapshot().drafts)).not.toContain('UTR-SECRET');
  });

  test('refuses an operation that is still pending or confirmed, and one that does not exist', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValueOnce(new Error('Network request failed'));
    await queueGymCommand(store, GYM, 'payment.record', payload, OP);
    await syncGymOutbox(store);
    expect(first(store).status).toBe('pending');
    await expect(discardOperation(store, OP)).rejects.toThrow();
    await expect(discardOperation(store, 'missing')).rejects.toThrow();
    expect(gymOperations(store)).toHaveLength(1);
  });
});

describe('the 409 hint from the server is kept as the reason (security finding M4)', () => {
  const failWithHint = (
    code: string,
    hint: unknown,
    message = 'Possible duplicate payment reference',
  ) => Object.assign(new Error(message), { code, hint });

  async function queueAndFail(error: unknown) {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValue(error);
    await queueGymCommand(store, GYM, 'payment.record', payload, OP, { source: 'server' });
    await syncGymOutbox(store);
    return first(store);
  }

  test.each(['duplicate_reference', 'stale_revision'] as const)(
    'hint %s is stored with the conflict',
    async (hint) => {
      expect(await queueAndFail(failWithHint('PT409', hint))).toMatchObject({
        status: 'conflict',
        hint,
      });
    },
  );

  test('no hint is stored as none: a freeze or import conflict stays a plain stale conflict', async () => {
    const op = await queueAndFail(
      failWithHint('PT409', undefined, 'Membership changed; refresh the date preview'),
    );
    expect(op.status).toBe('conflict');
    expect(op.hint).toBeUndefined();
  });

  test('the words in the message never make a duplicate: only the hint does', async () => {
    const op = await queueAndFail(
      failWithHint('PT409', undefined, 'Possible duplicate payment reference'),
    );
    expect(op.hint).toBeUndefined();
  });

  test('a hint that is not one the app knows is dropped, not stored', async () => {
    const op = await queueAndFail(failWithHint('PT409', '<script>alert(1)</script>'));
    expect(op.hint).toBeUndefined();
  });

  test('sending it again clears the old reason', async () => {
    const store = fixture();
    jest.mocked(gymCommand).mockRejectedValue(failWithHint('PT409', 'duplicate_reference'));
    await queueGymCommand(store, GYM, 'payment.record', payload, OP, { source: 'server' });
    await syncGymOutbox(store);
    jest.mocked(gymCommand).mockRejectedValue(failWith('PT409'));
    await resubmitOperation(store, OP, {
      role: 'owner',
      expectedRevision: 4,
      reviewDuplicateReference: true,
    });
    await syncGymOutbox(store);
    expect(first(store).hint).toBeUndefined();
  });
});
