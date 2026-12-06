import type { Operation } from '@fitlog/domain';
import { AccountChangedError, ownerBoundTransport } from '../owner-guard';
import { diskCache, exercise, setInput, type Disk } from './outbox-world';
import { createMemberStore } from '../member-store';
import { emptyMemberData, type Profile } from '../types';

/**
 * Logging out or switching user with queued work never sends it under another account (MB-3 box 2, AC29; PRD 20.2).
 * "No request leaves" is asserted on the transport the app would use, not on the server's refusal: a server 42501 would
 * mark the old account's operation rejected and damage its queue.
 */
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const profileOf = (id: string): Profile => ({
  id,
  displayName: id.slice(-1),
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
});
const operation = (ownerId: string, n = 1): Operation => ({
  id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
  ownerId,
  entityId: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`,
  kind: 'session.finish',
  baseRevision: 1,
  payload: {},
  createdAt: '2026-12-05T10:00:00.000Z',
  dependencies: [],
  attempts: 0,
  status: 'pending',
  error: null,
});

/** A backend with a signed-in user that can change, which records who each request was made as. */
function backend() {
  const state = { user: A as string | null };
  const requests: { as: string | null; operation: Operation }[] = [];
  const deps = {
    userId: jest.fn(async () => state.user),
    load: jest.fn(async () => emptyMemberData()),
    send: jest.fn(async (op: Operation): Promise<unknown> => {
      requests.push({ as: state.user, operation: op });
      if (op.ownerId !== state.user)
        throw Object.assign(new Error('Active verified account required'), { code: '42501' });
      return { id: op.entityId };
    }),
  };
  return { state, requests, deps };
}

describe('the transport is bound to the account that queued the work', () => {
  it('sends for the signed-in owner', async () => {
    const b = backend();
    const transport = ownerBoundTransport(A, b.deps);
    await transport.send(operation(A));
    expect(b.requests).toHaveLength(1);
  });
  it('sends nothing at all when another account is signed in', async () => {
    const b = backend();
    b.state.user = B;
    const transport = ownerBoundTransport(A, b.deps);
    await expect(transport.send(operation(A))).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' });
    expect(b.deps.send).not.toHaveBeenCalled();
  });
  it('sends nothing when nobody is signed in', async () => {
    const b = backend();
    b.state.user = null;
    const transport = ownerBoundTransport(A, b.deps);
    await expect(transport.send(operation(A))).rejects.toBeInstanceOf(AccountChangedError);
    expect(b.deps.send).not.toHaveBeenCalled();
  });
  it('refuses to send an operation that names another owner, even for the signed-in account', async () => {
    const b = backend();
    const transport = ownerBoundTransport(A, b.deps);
    await expect(transport.send(operation(B))).rejects.toThrow('Account cache mismatch');
    // Classified as a refusal that is reviewed, not retried forever.
    await expect(transport.send(operation(B))).rejects.toMatchObject({ code: '42501' });
    expect(b.deps.send).not.toHaveBeenCalled();
  });
  it('turns a server refusal into "account changed" when the user switched during the request', async () => {
    const b = backend();
    b.deps.send.mockImplementationOnce(async () => {
      b.state.user = B;
      throw Object.assign(new Error('Active verified account required'), { code: '42501' });
    });
    const transport = ownerBoundTransport(A, b.deps);
    await expect(transport.send(operation(A))).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' });
  });
  it('passes a real refusal through when the owner is still signed in', async () => {
    const b = backend();
    b.deps.send.mockImplementationOnce(async () => {
      throw Object.assign(new Error('Active verified account required'), { code: '42501' });
    });
    const transport = ownerBoundTransport(A, b.deps);
    await expect(transport.send(operation(A))).rejects.toMatchObject({ code: '42501' });
  });
  it('does not load another account’s data into this account, before or after the read', async () => {
    const b = backend();
    b.state.user = B;
    const transport = ownerBoundTransport(A, b.deps);
    await expect(transport.load()).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' });
    expect(b.deps.load).not.toHaveBeenCalled();
    b.state.user = A;
    b.deps.load.mockImplementationOnce(async () => {
      b.state.user = B;
      return emptyMemberData();
    });
    await expect(transport.load()).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' });
  });
});

describe('a queue never crosses accounts', () => {
  const clock = { now: Date.parse('2026-12-05T10:00:00Z') };
  function member(id: string, disk: Disk, b: ReturnType<typeof backend>) {
    let n = 500;
    const uuid = () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`;
    return createMemberStore(
      profileOf(id),
      diskCache(disk),
      ownerBoundTransport(id, b.deps),
      uuid,
      { now: () => clock.now, random: () => 0 },
    );
  }
  async function queued(store: ReturnType<typeof member>) {
    const sessionId = await store.startWorkout('Chest day');
    const instance = '00000000-0000-4000-8000-0000000003e1';
    await store.updateWorkout(sessionId, (s) => ({
      ...s,
      instances: [{ id: instance, exercise, prescription: null, skipped: false }],
    }));
    await store.logSet(sessionId, setInput(instance), 90, '00000000-0000-4000-8000-0000000004e1');
  }
  it('A logs offline, A signs out and B signs in: B sync sends only B work, A keeps its queue, A sync later sends it as A', async () => {
    const diskA: Disk = { saved: null, writes: 0 };
    const diskB: Disk = { saved: null, writes: 0 };
    const b = backend();
    b.deps.load.mockImplementation(async () => {
      throw new Error('Network request failed');
    });
    const a1 = member(A, diskA, b);
    await queued(a1); // queued while "offline": load fails, send is allowed to fail later
    b.deps.send.mockImplementation(async () => {
      throw new Error('Network request failed');
    });
    await a1.sync();
    const queuedForA = diskA.saved?.operations.map((o) => o.id) ?? [];
    expect(queuedForA).toHaveLength(3);
    // A signs out, B signs in; A's store is still around (the 15 s timer, a late app-state event).
    b.state.user = B;
    // Long enough for any retry delay to have passed, so only the account binding can stop A's store sending.
    clock.now += 600_000;
    b.requests.length = 0;
    b.deps.send.mockClear();
    b.deps.send.mockImplementation(async (op: Operation) => {
      b.requests.push({ as: b.state.user, operation: op });
      if (op.ownerId !== b.state.user)
        throw Object.assign(new Error('Active verified account required'), { code: '42501' });
      return {};
    });
    b.deps.load.mockImplementation(async () => emptyMemberData());
    await a1.sync();
    expect(b.deps.send).not.toHaveBeenCalled();
    expect(b.requests).toEqual([]);
    // Only the failed network try before the switch is counted; the switch itself changed nothing.
    expect(a1.getSnapshot().operations.map((o) => [o.status, o.attempts])).toEqual([
      ['pending', 1],
      ['pending', 0],
      ['pending', 0],
    ]);
    expect(a1.getSnapshot().authPaused).toBe(true);
    expect(diskA.saved?.operations.map((o) => o.status)).toEqual(['pending', 'pending', 'pending']);
    // B has its own work, in its own file, and it goes out as B.
    const b1 = member(B, diskB, b);
    await queued(b1);
    await b1.sync();
    expect(b.requests.map((r) => r.as)).toEqual([B, B, B]);
    expect(b.requests.every((r) => r.operation.ownerId === B)).toBe(true);
    expect(diskA.saved?.operations.map((o) => o.status)).toEqual(['pending', 'pending', 'pending']);
    // B signs out and A signs back in: A's work is sent once, as A.
    b.state.user = A;
    b.requests.length = 0;
    const a2 = member(A, diskA, b);
    await a2.initialize();
    expect(b.requests.map((r) => [r.as, r.operation.ownerId])).toEqual([
      [A, A],
      [A, A],
      [A, A],
    ]);
    expect(a2.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
  });
  it("a cache holding another account's operation is refused outright", async () => {
    const disk: Disk = {
      saved: { data: emptyMemberData(), operations: [operation(B)], drafts: {} },
      writes: 0,
    };
    const b = backend();
    const store = member(A, disk, b);
    await expect(store.initialize()).rejects.toThrow('Account cache mismatch');
    expect(b.deps.send).not.toHaveBeenCalled();
  });
  it('closing the store stops it sending: nothing goes out after close() resolves', async () => {
    const disk: Disk = { saved: null, writes: 0 };
    const b = backend();
    let release: () => void = () => {};
    const store = member(A, disk, b);
    await store.startWorkout('One');
    await store.finishWorkout(store.getSnapshot().data.sessions[0]!.id, true);
    b.deps.send.mockImplementationOnce(async (op: Operation) => {
      b.requests.push({ as: b.state.user, operation: op });
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return {};
    });
    const syncing = store.sync();
    await Promise.resolve();
    await Promise.resolve();
    const closing = store.close();
    release();
    await Promise.all([syncing, closing]);
    expect(b.requests).toHaveLength(1);
    await store.sync();
    expect(b.requests).toHaveLength(1);
  });
});
