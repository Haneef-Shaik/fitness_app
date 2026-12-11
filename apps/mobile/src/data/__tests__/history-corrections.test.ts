import { sessionSummary, trainingRecords } from '@fitlog/domain';
import { setInput, world } from './outbox-world';

/**
 * MB-4 on the phone (PRD 8.1, AC17): set corrections on a past workout keep its times and duration, records recompute from what
 * is left, and only the explicit time correction moves the times. scripts/backend/verify-history.mjs proves the server side.
 */
async function pastWorkout() {
  const w = world();
  const store = w.open();
  const { sessionId, instanceId } = await w.started(store);
  for (const [reps, loadKg] of [
    [5, 100],
    [10, 90],
    [8, 80],
  ]) {
    await store.logSet(sessionId, setInput(instanceId, { reps, loadKg }), 90, w.uuid());
    w.clock.now += 5_000;
  }
  w.clock.now += 40 * 60_000;
  await store.finishWorkout(sessionId);
  w.clock.now += 3 * 86_400_000; // three days later
  const session = () => {
    const found = store.getSnapshot().data.sessions.find((s) => s.id === sessionId);
    if (!found) throw new Error('no session');
    return found;
  };
  return { w, store, sessionId, session };
}
const times = (s: {
  startedAt: string;
  endedAt: string | null;
  localDate: string;
  pauses: unknown;
}) => ({
  startedAt: s.startedAt,
  endedAt: s.endedAt,
  localDate: s.localDate,
  pauses: s.pauses,
});

describe('AC17 on the phone: corrections to a past workout', () => {
  it('deleting the strongest set reveals the next-best record and keeps the times and duration', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const before = session();
    const strongest = before.sets[1];
    if (!strongest) throw new Error('no set');
    expect(trainingRecords([before])[0]?.e1rm?.setId).toBe(strongest.id);
    await store.deleteSet(sessionId, strongest.id);
    const after = session();
    expect(trainingRecords([after])[0]?.e1rm).toMatchObject({ setId: before.sets[0]?.id });
    expect(trainingRecords([after])[0]?.e1rm?.e1rmKg).toBeCloseTo(116.666667, 6);
    expect(sessionSummary(after).volume).toBe(500 + 640);
    expect(times(after)).toEqual(times(before));
    expect(sessionSummary(after).durationSeconds).toBe(sessionSummary(before).durationSeconds);
  });
  it('editing a set keeps the times and duration and recomputes the summary', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const before = session();
    const set = before.sets[1];
    if (!set) throw new Error('no set');
    await store.editSet(sessionId, { ...set, reps: 5 });
    const after = session();
    expect(sessionSummary(after).volume).toBe(500 + 450 + 640);
    expect(times(after)).toEqual(times(before));
    expect(sessionSummary(after).durationSeconds).toBe(sessionSummary(before).durationSeconds);
  });
});

describe('correctWorkoutTimes: the explicit correction', () => {
  it('moves the start, end, local date and pauses, queues one session.correct and survives a relaunch', async () => {
    const { w, store, sessionId, session } = await pastWorkout();
    const before = session();
    const startedAt = '2026-12-04T18:00:00.000Z'; // 23:30 on the 4th in Kolkata
    const endedAt = '2026-12-04T19:15:00.000Z';
    const pauses = [{ startedAt: '2026-12-04T18:30:00.000Z', endedAt: '2026-12-04T18:35:00.000Z' }];
    await store.correctWorkoutTimes(sessionId, { startedAt, endedAt, pauses });
    const after = session();
    expect(times(after)).toEqual({ startedAt, endedAt, localDate: '2026-12-04', pauses });
    expect(after.sets).toEqual(before.sets);
    expect(after.revision).toBe(before.revision + 1);
    expect(sessionSummary(after).durationSeconds).toBe(70 * 60);
    const queued = store.getSnapshot().operations.filter((o) => o.kind === 'session.correct');
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      entityId: sessionId,
      baseRevision: before.revision,
      payload: { startedAt, endedAt, pauses },
    });
    const again = w.open();
    await again.initialize({ awaitSync: false });
    expect(times(again.getSnapshot().data.sessions.find((s) => s.id === sessionId)!)).toEqual(
      times(after),
    );
    await store.sync();
    expect(w.server.sent.map((o) => o.kind)).toContain('session.correct');
  });
  it('keeps the pauses when none are given, and writes times in UTC', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const pause = { startedAt: '2026-12-05T09:40:00.000Z', endedAt: '2026-12-05T09:45:00.000Z' };
    await store.correctWorkoutTimes(sessionId, {
      startedAt: '2026-12-05T09:00:00.000Z',
      endedAt: '2026-12-05T10:45:00.000Z',
      pauses: [pause],
    });
    await store.correctWorkoutTimes(sessionId, {
      startedAt: '2026-12-05T15:00:00+05:30',
      endedAt: '2026-12-05T16:00:00+05:30',
    });
    expect(times(session())).toEqual({
      startedAt: '2026-12-05T09:30:00.000Z',
      endedAt: '2026-12-05T10:30:00.000Z',
      localDate: '2026-12-05',
      pauses: [pause],
    });
  });
  it.each([
    [
      'an end before the start',
      { startedAt: '2026-12-05T10:00:00Z', endedAt: '2026-12-05T09:00:00Z' },
      /end must be after/,
    ],
    [
      'an end in the future',
      { startedAt: '2026-12-05T10:00:00Z', endedAt: '2026-12-30T09:00:00Z' },
      /in the future/,
    ],
    [
      'a time that is not a time',
      { startedAt: 'soon', endedAt: '2026-12-05T09:00:00Z' },
      /Invalid corrected time/,
    ],
  ])('refuses %s and writes nothing', async (_why, change, message) => {
    const { w, store, sessionId, session } = await pastWorkout();
    const before = session();
    const writes = w.disk.writes;
    await expect(store.correctWorkoutTimes(sessionId, change)).rejects.toThrow(message);
    expect(session()).toEqual(before);
    expect(w.disk.writes).toBe(writes);
    expect(store.getSnapshot().operations.some((o) => o.kind === 'session.correct')).toBe(false);
  });
  it('refuses a workout still in progress and an unknown one', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    const change = { startedAt: '2026-12-05T09:00:00Z', endedAt: '2026-12-05T09:30:00Z' };
    await expect(store.correctWorkoutTimes(sessionId, change)).rejects.toThrow(
      /Completed workout required/,
    );
    await expect(store.correctWorkoutTimes(w.uuid(), change)).rejects.toThrow(/Workout not found/);
  });
  it("keeps a scheduled workout's start inside its occurrence window", async () => {
    const { w, sessionId } = await pastWorkout();
    const occurrence = {
      id: w.uuid(),
      programmeId: w.uuid(),
      dayId: w.uuid(),
      date: '2026-12-05',
      timezone: 'Asia/Kolkata',
      status: 'completed' as const,
      sessionId,
      revision: 2,
    };
    const disk = w.disk.saved!;
    w.disk.saved = {
      ...disk,
      data: {
        ...disk.data,
        occurrences: [occurrence],
        sessions: disk.data.sessions.map((s) =>
          s.id === sessionId ? { ...s, occurrenceId: occurrence.id } : s,
        ),
      },
    };
    const relaunched = w.open();
    await relaunched.initialize({ awaitSync: false });
    await expect(
      relaunched.correctWorkoutTimes(sessionId, {
        startedAt: '2026-12-03T10:00:00Z',
        endedAt: '2026-12-03T11:00:00Z',
      }),
    ).rejects.toThrow(/outside the planned day/);
    await relaunched.correctWorkoutTimes(sessionId, {
      startedAt: '2026-12-05T06:00:00Z',
      endedAt: '2026-12-05T07:00:00Z',
    });
  });
});
