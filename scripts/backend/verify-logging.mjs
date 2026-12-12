import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { invokedDirectly } from './local-stack.mjs';
import { startedWorkout, startOp, setOp } from './logging-harness.mjs';
import {
  activeMember,
  adminRows,
  apply,
  applyOk,
  applyRefused,
  code,
  message,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';

// MB-3 boxes 1 and 2, server side (AC14, AC29 member part; PRD 7.2, 20.2, 20.3): what the durable outbox relies on when it
// replays. A replay returns the original outcome and writes nothing twice, changed input under a used operation id and a stale
// base revision are refused (the phone sends both to conflict review), operations queued behind each other replay in order, a
// second device cannot start a second active workout, and one member's queue cannot be applied by another. The refusals the
// phone classifies are the exact codes and messages in packages/domain/fixtures/live-logging.v1.json: a change on either side
// fails here or in packages/domain/src/logging.test.ts. Every account is synthetic and removed afterwards.

const fixture = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/live-logging.v1.json', import.meta.url),
    'utf8',
  ),
);
const failureFixture = (name) => {
  const found = fixture.failures.find((f) => f.name === name);
  assert.ok(found, `the fixture has no failure named "${name}"`);
  return found;
};
/** The server refused with the fixture's code and message: the phone's classification then holds for the real database. */
function assertFixtureRefusal(name, out) {
  const expected = failureFixture(name);
  assert.equal(out.ok, false, `${name}: should be refused`);
  assert.equal(code(out), expected.code, `${name}: SQLSTATE`);
  assert.ok(
    message(out).includes(expected.message),
    `${name}: server said "${message(out)}", the fixture says "${expected.message}"`,
  );
}

export async function suite({ h, check, ids }) {
  let a = await activeMember(h, 'logging-a', ids);
  let members = 0;
  /** Each check gets a fresh member: a started workout stays active, and a second start is refused (as it should be). */
  const test = (name, fn) =>
    check(name, async () => {
      a = await activeMember(h, `logging-a${members++}`, ids);
      await fn();
    });
  const b = await activeMember(h, 'logging-b', ids);
  const read = (member, path) => h.call(path, { token: member.token });
  const session = async (id) => (await adminRows(h, 'workout_sessions', `id=eq.${id}`))[0];
  const setRows = (id) => adminRows(h, 'performed_sets', `session_id=eq.${id}&order=performed_at`);
  const outcomes = (id) => adminRows(h, 'mutation_outcomes', `id=eq.${id}`);

  const started = (member) => startedWorkout(h, member);

  // ---------------------------------------------------------------- AC14: replay, lost response, concurrent delivery
  await test('AC14: a set commit sent twice returns the original outcome and makes one set', async () => {
    const s = await started(a);
    const op = setOp(a, s.id, s.instanceId, 1);
    const first = await applyOk(h, a, op);
    assert.deepEqual(first, { id: s.id, revision: 2 });
    const second = await applyOk(h, a, op);
    assert.deepEqual(second, first, 'the replay returns the stored outcome');
    assert.equal((await setRows(s.id)).length, 1, 'one set row');
    assert.equal((await session(s.id)).revision, 2, 'the session moved on once');
    assert.equal((await outcomes(op.id)).length, 1, 'one stored outcome');
  });
  await test('AC14: a response lost, other work applied since: the replay still returns the original outcome, not a conflict', async () => {
    const s = await started(a);
    const lost = setOp(a, s.id, s.instanceId, 1);
    const first = await applyOk(h, a, lost);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 2, { reps: 6 }));
    assert.deepEqual(
      await applyOk(h, a, lost),
      first,
      'the original outcome, though the session is now at revision 3',
    );
    assert.equal((await setRows(s.id)).length, 2);
    assert.equal((await session(s.id)).revision, 3);
  });
  await test('AC14: one operation delivered five times at once makes one set', async () => {
    const s = await started(a);
    const op = setOp(a, s.id, s.instanceId, 1);
    const results = await Promise.all(Array.from({ length: 5 }, () => apply(h, a, op)));
    assert.ok(
      results.every((r) => r.ok),
      results.map((r) => `${r.status} ${message(r)}`).join('; '),
    );
    assert.equal(
      new Set(results.map((r) => JSON.stringify(r.data))).size,
      1,
      'every delivery got the same outcome',
    );
    assert.equal((await setRows(s.id)).length, 1);
    assert.equal((await outcomes(op.id)).length, 1);
  });
  await test('AC14: the whole queue replayed after a kill (create, update, sets, finish) changes nothing and returns every original outcome', async () => {
    const s = startOp(a);
    const queue = [s.op];
    const sent = [];
    sent.push(await applyOk(h, a, s.op));
    let base = 1;
    let previous = s.op.id;
    for (let n = 0; n < 6; n += 1) {
      const op = setOp(a, s.id, s.instanceId, base, { reps: 5 + n }, [previous]);
      queue.push(op);
      sent.push(await applyOk(h, a, op));
      base += 1;
      previous = op.id;
    }
    const finish = operation(
      a,
      'session.finish',
      s.id,
      base,
      { status: 'completed', endedAt: new Date().toISOString(), notes: '' },
      [previous],
    );
    queue.push(finish);
    sent.push(await applyOk(h, a, finish));
    const before = (await setRows(s.id)).length;
    for (const [i, op] of queue.entries())
      assert.deepEqual(await applyOk(h, a, op), sent[i], `replay of ${op.kind} #${i}`);
    assert.equal((await setRows(s.id)).length, before);
    assert.equal(before, 6);
    assert.equal((await session(s.id)).status, 'completed');
    assert.equal((await session(s.id)).revision, 8);
  });
  await test('AC14: the set keeps the time the phone recorded, not the time it was synced', async () => {
    const s = await started(a);
    const performedAt = new Date(Date.now() - 20 * 60_000).toISOString();
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1, { performedAt }));
    assert.equal(new Date((await setRows(s.id))[0].performed_at).toISOString(), performedAt);
  });

  // ---------------------------------------------------------------- conflicts: changed replay, stale base, second device
  await test('AC14: changed input under a used operation id is refused and writes nothing', async () => {
    const s = await started(a);
    const op = setOp(a, s.id, s.instanceId, 1);
    await applyOk(h, a, op);
    const changed = { ...op, payload: { set: { ...op.payload.set, reps: 9 } } };
    const out = await applyRefused(h, a, changed, '22023', 'changed replay input');
    assertFixtureRefusal('changed input under a used operation id goes to conflict review', out);
    const rows = await setRows(s.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].reps, 8, 'the first input stands');
    const rebased = { ...op, baseRevision: 5 };
    await applyRefused(h, a, rebased, '22023', 'the same id with another base revision');
    // The same holds for the workout's own state changes, which are checked in the older command layers.
    const finish = operation(a, 'session.finish', s.id, 2, {
      status: 'completed',
      endedAt: new Date().toISOString(),
      notes: '',
    });
    await applyOk(h, a, finish);
    const discarded = { ...finish, payload: { ...finish.payload, status: 'discarded' } };
    const finishOut = await applyRefused(h, a, discarded, '22023', 'changed finish input');
    assertFixtureRefusal(
      'changed input under a used operation id goes to conflict review',
      finishOut,
    );
    assert.equal((await session(s.id)).status, 'completed', 'the first input stands');
  });
  // PRD 20.3: a new set (a new id) merges into a workout that moved on (verify-set-merge.mjs); a same-set edit or delete, and the
  // workout's own state changes, still need the current revision, so a stale base is refused for each of them.
  await test('AC29: a stale base revision is refused for a workout finish, a set edit and a set delete, writes nothing and leaves the session as it was', async () => {
    const s = await started(a);
    const first = setOp(a, s.id, s.instanceId, 1);
    await applyOk(h, a, first);
    const stale = operation(a, 'session.finish', s.id, 1, {
      status: 'completed',
      endedAt: new Date().toISOString(),
      notes: '',
    });
    const out = await applyRefused(h, a, stale, '40001', 'a stale finish');
    assertFixtureRefusal('a stale base revision goes to conflict review', out);
    const edit = operation(a, 'set.edit', s.id, 1, {
      set: { ...first.payload.set, reps: 3, revision: 2 },
      setRevision: 1,
    });
    const editOut = await applyRefused(h, a, edit, '40001', 'a stale set edit');
    assert.ok(message(editOut).includes('Workout changed'), message(editOut));
    const del = operation(a, 'set.delete', s.id, 1, {
      setId: first.payload.set.id,
      setRevision: 1,
    });
    const delOut = await applyRefused(h, a, del, '40001', 'a stale set delete');
    assert.ok(message(delOut).includes('Workout changed'), message(delOut));
    const rows = await setRows(s.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].reps, 8, 'the edit did not apply');
    assert.equal(rows[0].deleted_at, null, 'the delete did not apply');
    assert.equal((await session(s.id)).revision, 2);
    assert.equal((await session(s.id)).status, 'in_progress');
    for (const refused of [stale, edit, del])
      assert.equal((await outcomes(refused.id)).length, 0, 'a refused operation leaves no outcome');
    // The conflict is cleared by sending the edit again on the current revision, as a new operation (the reviewed correction).
    const rebased = operation(a, 'set.edit', s.id, 2, {
      set: { ...first.payload.set, reps: 3, revision: 2 },
      setRevision: 1,
    });
    await applyOk(h, a, rebased);
    assert.equal((await setRows(s.id))[0].reps, 3);
  });
  await test('AC29: two devices start offline workouts: the first accepted is active, the second is refused and can be sent once the first is finished', async () => {
    const first = await started(a);
    const second = startOp(a);
    const out = await applyRefused(h, a, second.op, '40001', 'a second active workout');
    assertFixtureRefusal('a second device starting a workout goes to conflict review', out);
    assert.equal(
      (await adminRows(h, 'workout_sessions', `owner_id=eq.${a.id}&status=eq.in_progress`))
        .length >= 1,
      true,
    );
    assert.equal(
      (await adminRows(h, 'workout_sessions', `id=eq.${second.id}`)).length,
      0,
      'the second session was not stored',
    );
    // The member finishes the other workout, then the very same operation goes through.
    await applyOk(
      h,
      a,
      operation(a, 'session.finish', first.id, 1, {
        status: 'discarded',
        endedAt: new Date().toISOString(),
        notes: '',
      }),
    );
    await applyOk(h, a, second.op);
    assert.equal((await adminRows(h, 'workout_sessions', `id=eq.${second.id}`)).length, 1);
    assert.equal(
      (
        await adminRows(
          h,
          'workout_sessions',
          `owner_id=eq.${a.id}&status=eq.in_progress&deleted_at=is.null`,
        )
      ).length,
      1,
      'never two active workouts',
    );
    await applyOk(
      h,
      a,
      operation(a, 'session.finish', second.id, 1, {
        status: 'discarded',
        endedAt: new Date().toISOString(),
        notes: '',
      }),
    );
  });
  await test('AC29: a finished workout takes no more sets', async () => {
    const s = await started(a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    await applyOk(
      h,
      a,
      operation(a, 'session.finish', s.id, 2, {
        status: 'completed',
        endedAt: new Date().toISOString(),
        notes: '',
      }),
    );
    const out = await applyRefused(
      h,
      a,
      setOp(a, s.id, s.instanceId, 3),
      '40001',
      'a set on a finished workout',
    );
    assertFixtureRefusal('a finished workout takes no more sets: conflict review', out);
    assert.equal((await setRows(s.id)).length, 1);
    // Nor does it take a second finish or an edit of its exercises.
    const again = operation(a, 'session.finish', s.id, 3, {
      status: 'discarded',
      endedAt: new Date().toISOString(),
      notes: '',
    });
    const againOut = await applyRefused(h, a, again, '40001', 'a second finish');
    assertFixtureRefusal('a finished workout takes no more sets: conflict review', againOut);
    assert.equal((await session(s.id)).status, 'completed');
  });
  await test('invalid set values are refused as a client error that is not retried', async () => {
    const s = await started(a);
    const out = await applyRefused(
      h,
      a,
      setOp(a, s.id, s.instanceId, 1, { reps: null }),
      '22023',
      'a set with no reps',
    );
    assertFixtureRefusal('invalid set values need attention and are not retried', out);
    assert.equal((await setRows(s.id)).length, 0);
  });

  // ---------------------------------------------------------------- order: dependencies
  await test('operations replay in order: a set waits for its session, and the retry then succeeds', async () => {
    const s = startOp(a);
    const set = setOp(a, s.id, s.instanceId, 1, {}, [s.op.id]);
    const out = await applyRefused(h, a, set, '40001', 'a set before its session was applied');
    assertFixtureRefusal('an earlier operation not yet applied is a retry, not a conflict', out);
    assert.equal((await adminRows(h, 'workout_sessions', `id=eq.${s.id}`)).length, 0);
    await applyOk(h, a, s.op);
    await applyOk(h, a, set);
    assert.equal((await setRows(s.id)).length, 1);
    // A workout state change waits for the operation it depends on, too.
    const later = setOp(a, s.id, s.instanceId, 2);
    const finish = operation(
      a,
      'session.finish',
      s.id,
      3,
      { status: 'completed', endedAt: new Date().toISOString(), notes: '' },
      [later.id],
    );
    const finishOut = await applyRefused(h, a, finish, '40001', 'a finish before its set');
    assertFixtureRefusal(
      'an earlier operation not yet applied is a retry, not a conflict',
      finishOut,
    );
    assert.equal((await session(s.id)).status, 'in_progress');
  });
  await test('an offline backlog of 30 sets applies in order and a second delivery of all of it changes nothing', async () => {
    const s = startOp(a);
    await applyOk(h, a, s.op);
    const queue = [];
    let previous = s.op.id;
    for (let n = 0; n < 30; n += 1) {
      const op = setOp(
        a,
        s.id,
        s.instanceId,
        1 + n,
        { reps: 1 + (n % 12), performedAt: new Date(Date.now() - (30 - n) * 60_000).toISOString() },
        [previous],
      );
      queue.push(op);
      previous = op.id;
    }
    for (const op of queue) await applyOk(h, a, op);
    const rows = await setRows(s.id);
    assert.equal(rows.length, 30);
    assert.deepEqual(
      rows.map((r) => r.reps),
      queue.map((op) => op.payload.set.reps),
      'in the order they were performed',
    );
    for (const op of queue) await applyOk(h, a, op);
    assert.equal((await setRows(s.id)).length, 30);
    assert.equal((await session(s.id)).revision, 31);
    await applyOk(
      h,
      a,
      operation(a, 'session.finish', s.id, 31, {
        status: 'completed',
        endedAt: new Date().toISOString(),
        notes: '',
      }),
    );
  });

  // ---------------------------------------------------------------- AC29: a queue never crosses accounts
  await test('AC29: A’s queued operation sent under B’s session is refused and changes nothing for either member', async () => {
    const s = await started(a);
    const queued = setOp(a, s.id, s.instanceId, 1);
    const out = await applyRefused(h, b, queued, '42501', 'A’s operation under B');
    assertFixtureRefusal('an account that is not active is not retried', out);
    assert.equal((await setRows(s.id)).length, 0);
    assert.equal((await outcomes(queued.id)).length, 0);
    assert.equal((await adminRows(h, 'workout_sessions', `owner_id=eq.${b.id}`)).length, 0);
    // The same holds for a queued workout start: it is never created under the account that happens to be signed in.
    const queuedStart = startOp(a);
    await applyRefused(h, b, queuedStart.op, '42501', 'A’s workout start under B');
    assert.equal((await adminRows(h, 'workout_sessions', `id=eq.${queuedStart.id}`)).length, 0);
    assert.equal((await adminRows(h, 'workout_sessions', `owner_id=eq.${b.id}`)).length, 0);
    // The same operation under A's own session applies normally afterwards.
    await applyOk(h, a, queued);
    assert.equal((await setRows(s.id)).length, 1);
  });
  await test('AC29: B cannot replay A’s operation id to read A’s outcome or to change it', async () => {
    const s = await started(a);
    const op = setOp(a, s.id, s.instanceId, 1);
    const first = await applyOk(h, a, op);
    const sneaky = { ...op, ownerId: b.id };
    const out = await applyRefused(h, b, sneaky, '22023', 'B replaying A’s operation id');
    assert.notDeepEqual(out.data, first, 'the stored outcome of A is not returned to B');
    assert.equal((await setRows(s.id)).length, 1);
    assert.equal((await outcomes(op.id))[0].owner_id, a.id);
    // And for the workout's own state changes (the older command layers).
    const finish = operation(a, 'session.finish', s.id, 2, {
      status: 'completed',
      endedAt: new Date().toISOString(),
      notes: '',
    });
    const finished = await applyOk(h, a, finish);
    const sneakyFinish = { ...finish, ownerId: b.id };
    const finishOut = await applyRefused(h, b, sneakyFinish, '22023', 'B replaying A’s finish id');
    assert.notDeepEqual(finishOut.data, finished, 'the stored outcome of A is not returned to B');
    assert.equal((await session(s.id)).status, 'completed');
  });
  await test('AC29: another member reads none of the sets, sessions or outcomes', async () => {
    const s = await started(a);
    await applyOk(h, a, setOp(a, s.id, s.instanceId, 1));
    for (const table of [
      'workout_sessions',
      'performed_sets',
      'mutation_outcomes',
      'workout_revisions',
    ]) {
      const out = await read(b, `/rest/v1/${table}?select=*&owner_id=eq.${a.id}`);
      assert.equal(out.ok, true, `${table}: ${out.status}`);
      assert.deepEqual(out.data, [], `${table} is private to its owner`);
    }
    const anonymous = await h.call(`/rest/v1/performed_sets?select=*&owner_id=eq.${a.id}`, {});
    assert.ok(!anonymous.ok || anonymous.data.length === 0, 'an anonymous caller reads no sets');
  });
}

export const main = (options) => runPlanSuite('logging', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
