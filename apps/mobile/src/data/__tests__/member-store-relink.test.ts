/** AP-2.relink: move a finished workout to another planned day through the durable outbox (PRD 6.3, 20.2, 20.3). */
import { createMemberStore } from '../member-store';
import { RelinkRefusedError } from '../member-store-relink';
import { emptyMemberData, type LocalCache, type MemberData, type Profile } from '../types';
import { occurrence, session } from '@/features/progress/__tests__/member-fixtures';

const profile: Profile = {
  id: '00000000-0000-4000-8000-0000000000aa',
  displayName: 'Asha',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
// Tuesday 20 October 2026, 11:30 in Kolkata.
const NOW = new Date('2026-10-20T06:00:00Z').getTime();
const CONFLICT = {
  code: '40001',
  message: 'That planned day already has a workout; review the choices',
};

function world(data: MemberData) {
  let n = 500;
  const uuid = () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`;
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: jest.fn(async () => saved),
    write: jest.fn(async (d, o, dr) => {
      saved = structuredClone({ data: d, operations: o, drafts: dr });
    }),
    close: jest.fn(async () => {}),
    park: async () => 0,
    restoreParked: async () => 0,
    clear: jest.fn(async () => {
      saved = null;
    }),
  };
  const remote = { data };
  const transport = { load: jest.fn(async () => remote.data), send: jest.fn(async () => ({})) };
  const store = createMemberStore(profile, cache, transport, uuid, { now: () => NOW });
  return { store, transport, remote, cache };
}
// A workout finished on Tuesday 13 October, counted toward Monday 12 (late); Tuesday is free.
const mon = occurrence('2026-10-12', { status: 'completed', revision: 3 });
const tue = occurrence('2026-10-13', { status: 'missed', revision: 2 });
const workout = () =>
  session('2026-10-13', [[8, 60]], {
    occurrenceId: mon.id,
    programmeId: mon.programmeId,
    dayId: mon.dayId,
    revision: 4,
  });
const fixture = () => {
  const w = workout();
  return {
    w,
    data: { ...emptyMemberData(), sessions: [w], occurrences: [{ ...mon, sessionId: w.id }, tue] },
  };
};

describe('relinkWorkout', () => {
  it('queues session.relink at the revisions the member saw and applies it on the phone first', async () => {
    const { w, data } = fixture();
    const { store, cache } = world(data);
    await store.initialize();
    await store.relinkWorkout(w.id, tue.id);
    const [op] = store.getSnapshot().operations.filter((o) => o.kind === 'session.relink');
    expect(op).toMatchObject({
      entityId: w.id,
      baseRevision: 4,
      payload: { occurrenceId: tue.id, occurrenceRevision: 2 },
      status: 'pending',
    });
    const after = store.getSnapshot().data;
    expect(after.sessions[0]).toMatchObject({
      occurrenceId: tue.id,
      revision: 5,
      syncState: 'pending',
    });
    // Monday is released as deleting the workout would release it (it is in the past: Missed); Tuesday holds it.
    const byId = (id: string) => after.occurrences.find((o) => o.id === id)!;
    expect(byId(mon.id)).toMatchObject({ status: 'missed', sessionId: null, revision: 4 });
    expect(byId(tue.id)).toMatchObject({ status: 'completed', sessionId: w.id, revision: 3 });
    // Durable before it resolved: the last cache write holds the queued command.
    const written = (cache.write as jest.Mock).mock.calls.at(-1)!;
    expect((written[1] as { kind: string }[]).some((o) => o.kind === 'session.relink')).toBe(true);
  });

  it('follows the day it is moved to: the workout takes that programme and day', async () => {
    const { w, data } = fixture();
    const other = occurrence('2026-10-13', {
      programmeId: '30000000-0000-4000-8000-000000000002',
      dayId: '30000000-0000-4000-8000-000000000022',
      status: 'missed',
    });
    const { store } = world({ ...data, occurrences: [...data.occurrences, other] });
    await store.initialize();
    await store.relinkWorkout(w.id, other.id);
    expect(store.getSnapshot().data.sessions[0]).toMatchObject({
      programmeId: other.programmeId,
      dayId: other.dayId,
    });
  });

  it('gives an unscheduled workout a day, and gives back Pending when the old day is due today or later', async () => {
    const free = session('2026-10-20', [[5, 40]], { occurrenceId: null });
    const todays = occurrence('2026-10-20', { status: 'completed', sessionId: free.id });
    const { store } = world({
      ...emptyMemberData(),
      sessions: [{ ...free, occurrenceId: todays.id }],
      occurrences: [
        todays,
        occurrence('2026-10-19', { status: 'missed', id: '30000000-0000-4000-8000-0000000000f1' }),
      ],
    });
    await store.initialize();
    await store.relinkWorkout(free.id, '30000000-0000-4000-8000-0000000000f1');
    expect(store.getSnapshot().data.occurrences.find((o) => o.id === todays.id)).toMatchObject({
      status: 'pending',
      sessionId: null,
    });
  });

  it.each([
    [
      'not-completed',
      (d: MemberData) => ({
        ...d,
        sessions: [{ ...d.sessions[0]!, status: 'in_progress' as const, endedAt: null }],
      }),
    ],
    [
      'not-completed',
      (d: MemberData) => ({
        ...d,
        sessions: [{ ...d.sessions[0]!, deletedAt: '2026-10-14T00:00:00Z' }],
      }),
    ],
    [
      'cancelled',
      (d: MemberData) => ({
        ...d,
        occurrences: d.occurrences.map((o) =>
          o.id === tue.id ? { ...o, status: 'cancelled' as const } : o,
        ),
      }),
    ],
    [
      'occupied',
      (d: MemberData) => ({
        ...d,
        occurrences: d.occurrences.map((o) =>
          o.id === tue.id ? { ...o, status: 'completed' as const, sessionId: 'other-session' } : o,
        ),
      }),
    ],
    [
      'outside-window',
      (d: MemberData) => ({
        ...d,
        occurrences: d.occurrences.map((o) => (o.id === tue.id ? { ...o, date: '2026-10-05' } : o)),
      }),
    ],
    ['same', (d: MemberData) => d],
  ] as const)('refuses before anything is saved: %s', async (reason, change) => {
    const { w, data } = fixture();
    const { store, cache } = world(change(data));
    await store.initialize();
    const target = reason === 'same' ? mon.id : tue.id;
    const writes = (cache.write as jest.Mock).mock.calls.length;
    const refusal = await store.relinkWorkout(w.id, target).catch((e: unknown) => e);
    expect(refusal).toBeInstanceOf(RelinkRefusedError);
    expect((refusal as RelinkRefusedError).reason).toBe(reason);
    expect(store.getSnapshot().operations).toEqual([]);
    expect((cache.write as jest.Mock).mock.calls.length).toBe(writes);
  });

  it('refuses a workout or a day that is not there', async () => {
    const { w, data } = fixture();
    const { store } = world(data);
    await store.initialize();
    await expect(store.relinkWorkout('nope', tue.id)).rejects.toMatchObject({
      reason: 'not-found',
    });
    await expect(store.relinkWorkout(w.id, 'nope')).rejects.toMatchObject({ reason: 'not-found' });
  });

  it('is sent on the next sync; a conflict from the server is kept for review, not overwritten', async () => {
    const { w, data } = fixture();
    const { store, transport } = world(data);
    transport.send.mockRejectedValueOnce(CONFLICT);
    await store.initialize();
    await store.relinkWorkout(w.id, tue.id);
    await store.sync();
    const op = store.getSnapshot().operations.find((o) => o.kind === 'session.relink')!;
    expect(op).toMatchObject({ status: 'conflict', error: CONFLICT.message });
    expect(store.reviewItems()).toEqual([
      expect.objectContaining({ kind: 'session.relink', status: 'conflict' }),
    ]);
    // The workout shows the conflict, and keeping the server's copy puts the day back from the server.
    expect(store.getSnapshot().data.sessions[0]!.syncState).toBe('conflict');
    await store.discardLocal(op.id);
    expect(store.getSnapshot().operations).toEqual([]);
    expect(store.getSnapshot().data.sessions[0]).toMatchObject({
      occurrenceId: mon.id,
      revision: 4,
    });
    expect(store.getSnapshot().data.occurrences.find((o) => o.id === mon.id)).toMatchObject({
      status: 'completed',
    });
  });

  it('a refusal that cannot be retried is rejected and kept for the member, with the server words', async () => {
    const { w, data } = fixture();
    const { store, transport } = world(data);
    transport.send.mockRejectedValueOnce({
      code: '22023',
      message: 'A cancelled day cannot take a workout',
    });
    await store.initialize();
    await store.relinkWorkout(w.id, tue.id);
    await store.sync();
    expect(store.getSnapshot().operations.find((o) => o.kind === 'session.relink')).toMatchObject({
      status: 'rejected',
      error: 'A cancelled day cannot take a workout',
    });
  });

  it('offline it waits in the queue and is sent when the network is back, once', async () => {
    const { w, data } = fixture();
    const { store, transport } = world(data);
    transport.send.mockRejectedValueOnce({ message: 'Failed to fetch' });
    await store.initialize();
    await store.relinkWorkout(w.id, tue.id);
    await store.sync();
    expect(store.getSnapshot().operations.find((o) => o.kind === 'session.relink')).toMatchObject({
      status: 'pending',
    });
    expect(store.getSnapshot().offline).toBe(true);
    await store.sync();
    expect(transport.send).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().operations.find((o) => o.kind === 'session.relink')).toMatchObject({
      status: 'synced',
    });
  });

  it('a second move queued behind the first depends on it and is based on the workout as the first left it', async () => {
    const { w, data } = fixture();
    const { store } = world(data);
    await store.initialize();
    await store.relinkWorkout(w.id, tue.id);
    await store.relinkWorkout(w.id, mon.id);
    const ops = store.getSnapshot().operations.filter((o) => o.kind === 'session.relink');
    expect(ops).toHaveLength(2);
    expect(ops[1]).toMatchObject({
      baseRevision: 5,
      dependencies: [ops[0]!.id],
      payload: { occurrenceId: mon.id },
    });
  });
});
