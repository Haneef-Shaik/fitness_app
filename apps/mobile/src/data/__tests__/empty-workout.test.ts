/**
 * A tester opened an empty workout, left it, and found it the next morning as "Resume workout" with a clock at 11:57:12
 * (25 Dec 2026). A start now closes such a workout and begins a new one, in one durable write.
 */
import { createMemberStore } from '../member-store';
import { diskCache, exercise, profile, setInput, world } from './outbox-world';

const HOUR = 3_600_000;
const OFFLINE = { message: 'Network request failed' };

const statuses = (store: ReturnType<ReturnType<typeof world>['open']>) =>
  store.getSnapshot().data.sessions.map((s) => s.status);

describe('starting over a workout that was opened and left empty', () => {
  it('discards the empty one and starts the clock again, on the phone and on the server', async () => {
    const w = world();
    const store = w.open();
    const left = await store.startWorkout('Empty workout');
    await store.sync();
    w.clock.now += 12 * HOUR;
    const next = await store.startWorkout('Empty workout');
    expect(next).not.toBe(left);
    expect(statuses(store)).toEqual(['discarded', 'in_progress']);
    const started = store.getSnapshot().data.sessions.find((s) => s.id === next);
    expect(Date.parse(started!.startedAt)).toBe(w.clock.now);
    await store.sync();
    expect(w.server.sessions.get(left)?.status).toBe('discarded');
    expect(w.server.sessions.get(next)?.status).toBe('in_progress');
    expect(store.reviewItems()).toEqual([]);
  });

  it('sends the discard before the new workout when both waited offline, as the server allows one active workout', async () => {
    const w = world();
    const store = w.open();
    const left = await store.startWorkout('Empty workout');
    w.clock.now += HOUR;
    const next = await store.startWorkout('Push day');
    expect(store.getSnapshot().operations.map((o) => [o.kind, o.entityId])).toEqual([
      ['session.create', left],
      ['session.finish', left],
      ['session.create', next],
    ]);
  });

  it('keeps a workout that has an exercise, however old it is', async () => {
    const w = world();
    const store = w.open();
    const { sessionId } = await w.started(store);
    w.clock.now += 12 * HOUR;
    expect(await store.startWorkout('Push day')).toBe(sessionId);
    expect(statuses(store)).toEqual(['in_progress']);
  });

  it('answers a double tap on Start with the one workout it started', async () => {
    const w = world();
    const store = w.open();
    const [first, second] = await Promise.all([
      store.startWorkout('Empty workout'),
      store.startWorkout('Empty workout'),
    ]);
    expect(second).toBe(first);
    expect(statuses(store)).toEqual(['in_progress']);
  });

  it('starts the planned day at once when an empty workout was opened a moment before', async () => {
    const w = world();
    const store = w.open();
    await store.startWorkout('Empty workout');
    const day = {
      id: w.uuid(),
      name: 'Push day',
      exercises: [
        {
          id: w.uuid(),
          exercise,
          sets: 3,
          repsMin: 8,
          repsMax: 10,
          loadKg: 60,
          durationSeconds: null,
          distanceMetres: null,
          restSeconds: 120,
          supersetId: null,
        },
      ],
    };
    const id = await store.startWorkout('Push day', day as never);
    const started = store.getSnapshot().data.sessions.find((s) => s.id === id);
    expect(started?.instances).toHaveLength(1);
    expect(statuses(store)).toEqual(['discarded', 'in_progress']);
  });

  it('changes nothing when the phone cannot save', async () => {
    const w = world();
    const cache = diskCache(w.disk);
    const store = createMemberStore(profile, cache, w.server, w.uuid, { now: () => w.clock.now });
    const left = await store.startWorkout('Empty workout');
    w.clock.now += HOUR;
    jest.mocked(cache.write).mockRejectedValueOnce(new Error('Storage full'));
    await expect(store.startWorkout('Push day')).rejects.toThrow('Storage full');
    expect(statuses(store)).toEqual(['in_progress']);
    expect(store.getSnapshot().data.sessions[0]?.id).toBe(left);
    expect(store.getSnapshot().operations).toHaveLength(1);
  });
});

describe('sending a finish and the next start when the connection fails between them', () => {
  /** Every operation still in the queue, as kind and status. */
  const queue = (store: ReturnType<ReturnType<typeof world>['open']>) =>
    store.getSnapshot().operations.map((o) => [o.kind, o.status]);

  it('holds the new workout back until the discard has arrived, so it is never refused', async () => {
    const w = world();
    const store = w.open();
    await store.startWorkout('Empty workout');
    await store.sync();
    w.clock.now += HOUR;
    const next = await store.startWorkout('Push day');
    w.server.failNext.push(OFFLINE);
    await store.sync();
    expect(store.reviewItems()).toEqual([]);
    expect(w.server.sent.map((o) => o.kind)).toEqual(['session.create', 'session.finish']);
    await store.sync();
    expect(store.reviewItems()).toEqual([]);
    expect(w.server.sessions.get(next)?.status).toBe('in_progress');
  });

  it('does not let the timer send the new workout while the discard is still backing off', async () => {
    const w = world();
    const jitter = [0.99, 0];
    let i = 0;
    const store = createMemberStore(profile, diskCache(w.disk), w.server, w.uuid, {
      now: () => w.clock.now,
      random: () => jitter[i++ % 2]!,
    });
    await store.startWorkout('Empty workout');
    await store.sync();
    w.clock.now += HOUR;
    const next = await store.startWorkout('Push day');
    w.server.failNext.push(OFFLINE);
    await store.sync();
    w.clock.now += 100;
    await store.sync({ respectBackoff: true });
    expect(store.reviewItems()).toEqual([]);
    w.clock.now += HOUR;
    await store.sync({ respectBackoff: true });
    expect(w.server.sessions.get(next)?.status).toBe('in_progress');
    expect(store.reviewItems()).toEqual([]);
  });

  it('holds it back for a workout the member finished, too', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    await store.finishWorkout(sessionId);
    const next = await store.startWorkout('Push day');
    w.server.failNext.push(OFFLINE);
    await store.sync();
    await store.sync();
    expect(store.reviewItems()).toEqual([]);
    expect(w.server.sessions.get(sessionId)?.status).toBe('completed');
    expect(w.server.sessions.get(next)?.status).toBe('in_progress');
  });

  it('sends the new workout when the finish waits for the member, not for the network', async () => {
    const w = world();
    const store = w.open();
    const left = await store.startWorkout('Empty workout');
    await store.sync();
    // Another device closed it first: this phone's discard is refused, and nothing on the server blocks a start.
    const held = w.server.sessions.get(left)!;
    w.server.sessions.set(left, { ...held, status: 'completed', revision: held.revision + 1 });
    w.clock.now += HOUR;
    const next = await store.startWorkout('Push day');
    await store.sync();
    expect(queue(store)).toContainEqual(['session.finish', 'conflict']);
    expect(w.server.sessions.get(next)?.status).toBe('in_progress');
  });
});

describe('when another device used the workout this phone still saw as empty', () => {
  const OTHER_SET = '00000000-0000-4000-8000-0000000000f1';
  async function usedElsewhere() {
    const w = world();
    const store = w.open();
    const left = await store.startWorkout('Empty workout');
    await store.sync();
    const instanceId = w.uuid();
    const held = w.server.sessions.get(left)!;
    w.server.sessions.set(left, {
      ...held,
      revision: held.revision + 1,
      instances: [{ id: instanceId, exercise, prescription: null, skipped: false }],
    });
    w.server.addSet(left, { id: OTHER_SET, instanceId, deletedAt: null } as never);
    w.clock.now += HOUR;
    await store.startWorkout('Push day');
    await store.sync();
    return { w, store, left };
  }
  const discardOf = (store: Awaited<ReturnType<typeof usedElsewhere>>['store']) =>
    store.reviewItems().find((r) => r.kind === 'session.finish')!;

  it('never discards the sets logged there, even if the member asks to keep this phone’s version', async () => {
    const { w, store, left } = await usedElsewhere();
    await expect(store.applyAsCorrection(discardOf(store).id)).rejects.toMatchObject({
      reason: 'workout-used',
    });
    expect(w.server.sessions.get(left)?.status).toBe('in_progress');
    expect(w.server.sessions.get(left)?.sets).toHaveLength(1);
  });
});

describe('the press that opened the empty workout', () => {
  it('is not mistaken for one in the future when the clock was put back', async () => {
    const w = world();
    const store = w.open();
    const left = await store.startWorkout('Empty workout');
    w.clock.now -= HOUR;
    expect(await store.startWorkout('Empty workout')).not.toBe(left);
    // The database refuses a workout that ends before it started (member_core.sql).
    const closed = store.getSnapshot().data.sessions.find((s) => s.id === left)!;
    expect(closed.endedAt).toBe(closed.startedAt);
    const sent = store.getSnapshot().operations.find((o) => o.kind === 'session.finish')!;
    expect(sent.payload).toMatchObject({ endedAt: closed.startedAt });
  });

  it('closes an open pause no earlier than it began', async () => {
    const w = world();
    const store = w.open();
    const { sessionId } = await w.started(store);
    const pausedAt = new Date(w.clock.now + HOUR).toISOString();
    await store.updateWorkout(sessionId, (s) => ({
      ...s,
      pauses: [{ startedAt: pausedAt, endedAt: null }],
    }));
    w.clock.now -= HOUR;
    await store.finishWorkout(sessionId, true);
    expect(store.getSnapshot().data.sessions[0]?.pauses).toEqual([
      { startedAt: pausedAt, endedAt: pausedAt },
    ]);
  });

  it('is one start for a double tap on a planned day with no exercises', async () => {
    const w = world();
    const store = w.open();
    const day = { id: w.uuid(), name: 'Rest day', exercises: [] };
    const first = await store.startWorkout(day.name, day as never);
    expect(await store.startWorkout(day.name, day as never)).toBe(first);
  });
});
