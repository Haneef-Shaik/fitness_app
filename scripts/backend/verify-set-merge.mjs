import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { setOp, startedWorkout } from './logging-harness.mjs';
import {
  activeMember,
  adminRows,
  apply,
  applyOk,
  applyRefused,
  message,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';

// MB-3.merge (PRD 20.3; AC14, AC29): two devices of one member log against the same workout. A set.commit with a new set id
// merges whatever revision the workout has reached, a same-set edit or delete and the workout's own state changes still need
// the current revision, and everything else about a commit (replay, dependencies, owner, finished workouts, valid values)
// is as before. A "device" here is an independent chain of operations from the same revision, as the phone's outbox sends it.
// Every account is synthetic and removed afterwards.

export async function suite({ h, check, ids }) {
  let a = await activeMember(h, 'merge-a', ids);
  let members = 0;
  /** Each check gets a fresh member: a started workout stays active, and a second start is refused. */
  const test = (name, fn) =>
    check(name, async () => {
      a = await activeMember(h, `merge-a${members++}`, ids);
      await fn();
    });
  const b = await activeMember(h, 'merge-b', ids);
  const session = async (id) => (await adminRows(h, 'workout_sessions', `id=eq.${id}`))[0];
  const setRows = (id) => adminRows(h, 'performed_sets', `session_id=eq.${id}&order=performed_at`);
  const outcomes = (id) => adminRows(h, 'mutation_outcomes', `id=eq.${id}`);
  const snapshots = (id) => adminRows(h, 'workout_revisions', `session_id=eq.${id}&order=revision`);
  const finishOp = (member, id, base, dependencies = []) =>
    operation(
      member,
      'session.finish',
      id,
      base,
      { status: 'completed', endedAt: new Date().toISOString(), notes: '' },
      dependencies,
    );

  await test('AC29: two devices log new sets from the same revision; both sets merge with no conflict', async () => {
    const s = await startedWorkout(h, a);
    const fromB = setOp(a, s.id, s.instanceId, 1, { reps: 5 });
    const fromA = setOp(a, s.id, s.instanceId, 1, { reps: 9 });
    assert.deepEqual(await applyOk(h, a, fromB), { id: s.id, revision: 2 });
    // Device A's base is stale (the workout is at revision 2): the set still merges, and the outcome says where it landed.
    assert.deepEqual(await applyOk(h, a, fromA), { id: s.id, revision: 3 });
    const rows = await setRows(s.id);
    assert.deepEqual(
      rows.map((r) => r.id).sort(),
      [fromA.payload.set.id, fromB.payload.set.id].sort(),
    );
    assert.deepEqual(rows.map((r) => r.reps).sort(), [5, 9]);
    assert.equal((await session(s.id)).revision, 3);
    assert.equal((await session(s.id)).status, 'in_progress');
  });

  await test('AC14: a merged set committed twice returns its original outcome and writes nothing twice', async () => {
    const s = await startedWorkout(h, a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 2));
    const merged = setOp(a, s.id, s.instanceId, 1, { reps: 11 });
    const first = await applyOk(h, a, merged);
    assert.deepEqual(first, { id: s.id, revision: 4 });
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 4));
    assert.deepEqual(
      await applyOk(h, a, merged),
      first,
      'the stored outcome, though the workout moved on',
    );
    assert.equal((await setRows(s.id)).length, 4);
    assert.equal((await session(s.id)).revision, 5);
    assert.equal((await outcomes(merged.id)).length, 1);
    const results = await Promise.all(Array.from({ length: 4 }, () => apply(h, a, merged)));
    assert.ok(results.every((r) => r.ok && JSON.stringify(r.data) === JSON.stringify(first)));
    assert.equal((await setRows(s.id)).length, 4);
  });

  await test('AC29: a queue of new sets from a device that fell behind merges in order, one revision each', async () => {
    const s = await startedWorkout(h, a);
    for (let n = 0; n < 3; n += 1)
      await applyOk(h, a, setOp(a, s.id, s.instanceId, 1 + n, { reps: 20 + n }));
    // Device A went offline at revision 1 and queued two sets, the second behind the first.
    const first = setOp(a, s.id, s.instanceId, 1, { reps: 1 });
    const second = setOp(a, s.id, s.instanceId, 2, { reps: 2 }, [first.id]);
    assert.deepEqual(await applyOk(h, a, first), { id: s.id, revision: 5 });
    assert.deepEqual(await applyOk(h, a, second), { id: s.id, revision: 6 });
    assert.equal((await setRows(s.id)).length, 5);
  });

  await test('AC29: the merged commit keeps the history snapshot of the revision it landed on', async () => {
    const s = await startedWorkout(h, a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    const merged = setOp(a, s.id, s.instanceId, 1, { reps: 7 });
    await applyOk(h, a, merged);
    const rows = await snapshots(s.id);
    const landed = rows.find((r) => r.operation_id === merged.id);
    assert.ok(landed, 'a snapshot is kept for the merged operation');
    assert.equal(landed.revision, 2, 'the revision the workout was at when it merged');
    assert.equal(landed.snapshot.sets.length, 1, 'it holds the sets as they were before the merge');
  });

  await test('AC29: a merged set that the server already holds under another operation id is a conflict, not a second set', async () => {
    const s = await startedWorkout(h, a);
    const original = setOp(a, s.id, s.instanceId, 1);
    await applyOk(h, a, original);
    const again = setOp(a, s.id, s.instanceId, 1, { id: original.payload.set.id, reps: 2 });
    const out = await apply(h, a, again);
    assert.equal(out.ok, false);
    assert.equal(out.data?.code, '23505');
    assert.equal((await setRows(s.id)).length, 1);
    assert.equal((await outcomes(again.id)).length, 0);
  });

  await test('AC29: a stale set commit on a finished workout is still refused, and nothing is written', async () => {
    const s = await startedWorkout(h, a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    await applyOk(h, a, finishOp(a, s.id, 2));
    const late = setOp(a, s.id, s.instanceId, 1);
    const out = await applyRefused(h, a, late, '40001', 'a set from a device that fell behind');
    assert.ok(message(out).includes('Workout is no longer active'), message(out));
    assert.equal((await setRows(s.id)).length, 1);
    assert.equal((await session(s.id)).revision, 3);
  });

  await test('AC29: a commit written against a revision the workout never reached is refused', async () => {
    const s = await startedWorkout(h, a);
    const ahead = setOp(a, s.id, s.instanceId, 9);
    const out = await applyRefused(h, a, ahead, '40001', 'a base ahead of the server');
    assert.ok(message(out).includes('Workout changed'), message(out));
    assert.equal((await setRows(s.id)).length, 0);
    const zero = setOp(a, s.id, s.instanceId, 0);
    await applyRefused(h, a, zero, '22023', 'a base below 1');
  });

  await test('AC29: a merged set for an exercise the other device removed is refused as invalid, not stored', async () => {
    const s = await startedWorkout(h, a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    const orphan = setOp(a, s.id, randomUUID(), 1);
    const out = await applyRefused(h, a, orphan, '22023', 'a set for an unknown exercise');
    assert.ok(message(out).includes('Exercise instance not found'), message(out));
    const noReps = setOp(a, s.id, s.instanceId, 1, { reps: null });
    await applyRefused(h, a, noReps, '22023', 'a merged set with no reps');
    assert.equal((await setRows(s.id)).length, 1);
  });

  await test('AC29: a commit written one revision ahead of the workout is refused too', async () => {
    const s = await startedWorkout(h, a);
    const out = await applyRefused(
      h,
      a,
      setOp(a, s.id, s.instanceId, 2),
      '40001',
      'base ahead by one',
    );
    assert.ok(message(out).includes('Workout changed'), message(out));
    assert.equal((await setRows(s.id)).length, 0);
  });

  await test('a merged set must carry its own operation id, a live state and well-formed values', async () => {
    const s = await startedWorkout(h, a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    const other = setOp(a, s.id, s.instanceId, 1, { mutationId: randomUUID() });
    await applyRefused(h, a, other, '22023', 'a set naming another operation id');
    const deleted = setOp(a, s.id, s.instanceId, 1, { deletedAt: new Date().toISOString() });
    await applyRefused(h, a, deleted, '22023', 'a set that arrives deleted');
    const badTime = setOp(a, s.id, s.instanceId, 1, { performedAt: 'yesterday-ish' });
    await applyRefused(h, a, badTime, '22023', 'a set with a malformed time');
    const badNumber = setOp(a, s.id, s.instanceId, 1, { reps: 'many' });
    await applyRefused(h, a, badNumber, '22023', 'a set with a malformed number');
    const noLoad = setOp(a, s.id, s.instanceId, 1, { loadKg: null });
    const out = await applyRefused(h, a, noLoad, '22023', 'a resistance set with no load');
    assert.ok(message(out).includes('Required set values missing'), message(out));
    assert.equal((await setRows(s.id)).length, 1);
    for (const refused of [other, deleted, badTime, badNumber, noLoad])
      assert.equal((await outcomes(refused.id)).length, 0);
  });

  await test('AC29: a commit for a workout that does not exist, or from an account that is not active, is refused', async () => {
    const s = await startedWorkout(h, a);
    const ghost = setOp(a, randomUUID(), s.instanceId, 1);
    await applyRefused(h, a, ghost, '42501', 'a workout that does not exist');
    const account = await h.confirmedAccount('merge-inactive');
    ids.push(account.id);
    const inactive = { ...account, token: await h.token(account) };
    const out = await applyRefused(
      h,
      inactive,
      setOp(inactive, s.id, s.instanceId, 1),
      '42501',
      'an account that has not finished onboarding',
    );
    assert.ok(message(out).includes('Active account required'), message(out));
    assert.equal((await setRows(s.id)).length, 0);
  });

  await test('AC29: B replaying A’s applied merged commit gets neither A’s outcome nor a second set', async () => {
    const s = await startedWorkout(h, a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    const merged = setOp(a, s.id, s.instanceId, 1, { reps: 4 });
    const first = await applyOk(h, a, merged);
    for (const envelope of [merged, { ...merged, ownerId: b.id }]) {
      const out = await applyRefused(
        h,
        b,
        envelope,
        envelope === merged ? '42501' : '22023',
        'B replaying an applied commit',
      );
      assert.notDeepEqual(out.data, first);
    }
    assert.equal((await setRows(s.id)).length, 2);
    assert.equal((await outcomes(merged.id))[0].owner_id, a.id);
  });

  await test('AC29: after sets merge, the device’s queued finish is stale and conflicts; the reviewed correction on the current revision applies', async () => {
    const s = await startedWorkout(h, a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1, { reps: 5 }));
    // Device A queued [set at base 1, finish at base 2]; the other device's set landed first.
    const mine = setOp(a, s.id, s.instanceId, 1, { reps: 9 });
    const finish = finishOp(a, s.id, 2, [mine.id]);
    assert.deepEqual(await applyOk(h, a, mine), { id: s.id, revision: 3 });
    const out = await applyRefused(h, a, finish, '40001', 'a finish written before the merge');
    assert.ok(message(out).includes('Workout changed'), message(out));
    assert.equal((await session(s.id)).status, 'in_progress', 'nothing finished on its own');
    assert.equal((await outcomes(finish.id)).length, 0);
    // Keep mine, reviewed: the same decision as a new operation on the server's revision.
    const corrected = finishOp(a, s.id, 3, [mine.id]);
    await applyOk(h, a, corrected);
    assert.equal((await session(s.id)).status, 'completed');
    assert.equal((await setRows(s.id)).length, 2, 'both devices’ sets are in the finished workout');
  });

  await test('AC29: a same-set edit and delete need both revisions: a changed set conflicts even on the right workout revision', async () => {
    const s = await startedWorkout(h, a);
    const set = setOp(a, s.id, s.instanceId, 1);
    await applyOk(h, a, set);
    const edit = (base, setRevision, reps) =>
      operation(a, 'set.edit', s.id, base, {
        set: { ...set.payload.set, reps, revision: setRevision + 1 },
        setRevision,
      });
    await applyOk(h, a, edit(2, 1, 6));
    const stale = await applyRefused(
      h,
      a,
      edit(3, 1, 4),
      '40001',
      'a set edit on an old set revision',
    );
    assert.ok(message(stale).includes('Set changed'), message(stale));
    const del = operation(a, 'set.delete', s.id, 3, { setId: set.payload.set.id, setRevision: 1 });
    await applyRefused(h, a, del, '40001', 'a set delete on an old set revision');
    assert.equal((await setRows(s.id))[0].reps, 6);
    assert.equal((await setRows(s.id))[0].deleted_at, null);
  });

  await test('AC29: a merged commit never crosses accounts: B cannot apply or replay A’s stale-base commit', async () => {
    const s = await startedWorkout(h, a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    const queued = setOp(a, s.id, s.instanceId, 1, { reps: 12 });
    await applyRefused(h, b, queued, '42501', 'A’s stale-base commit under B');
    assert.equal((await setRows(s.id)).length, 1);
    assert.equal((await outcomes(queued.id)).length, 0);
    const forged = { ...queued, ownerId: b.id };
    const out = await apply(h, b, forged);
    assert.equal(out.ok, false, 'B’s own envelope for A’s workout is refused too');
    assert.equal((await setRows(s.id)).length, 1);
    await applyOk(h, a, queued);
    assert.equal((await setRows(s.id)).length, 2);
  });
}

export const main = (options) => runPlanSuite('set-merge', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
