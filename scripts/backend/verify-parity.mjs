import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brief } from './identity-harness.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';
import {
  activeMember,
  addDays,
  adminRows,
  applyOk,
  applyRefused,
  buildProgramme,
  code,
  GLOBAL_BENCH,
  localDate,
  message,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';

// AP-5 on the server: e1RM formula v2 (PRD 8.2, 24) and the one-off reschedule (PRD 24). The shared e1RM vectors run through
// private.epley_e1rm; a set keeps the version it was logged under; and a planned workout moves without the recurrence changing.

const VECTORS = join(REPO_ROOT, 'packages/domain/fixtures/e1rm-v2.v1.json');
const E1RM_MIGRATION = join(REPO_ROOT, 'supabase/migrations/20270105090000_ap5_e1rm_v2.sql');
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();

export async function suite({ h, check, ids, options }) {
  const db = localDatabase(
    options.projectDir
      ? { projectDir: options.projectDir, expectedApiUrl: options.expectedApiUrl }
      : {},
  );
  const sql = (text) => {
    const out = db.psql(['-q', '-At', '-f', '-'], text);
    if (out.status !== 0) throw new Error(psqlFailure(out));
    return out.stdout.trim();
  };
  const rpc = async (member, name, args = {}) => {
    const out = await h.rpc(name, args, member.token);
    assert.equal(out.ok, true, `${name}: ${brief(out)} ${message(out)}`);
    return out.data;
  };
  const refused = async (member, name, args, sqlstate) => {
    const out = await h.rpc(name, args, member.token);
    assert.equal(out.ok, false, `${name} should be refused`);
    assert.equal(code(out), sqlstate, `${name}: ${brief(out)} ${message(out)}`);
    return out;
  };

  // ---------------------------------------------------------------- e1RM formula versions
  const { vectors } = JSON.parse(readFileSync(VECTORS, 'utf8'));
  const quoted = JSON.stringify(vectors);
  assert.ok(!quoted.includes('$vectors$'));
  const answers = JSON.parse(
    sql(
      `select jsonb_agg(private.training_decimal_v1(private.epley_e1rm(v ->> 'formula', v ->> 'loggingType', v ->> 'loadBasis',
         v ->> 'setType', (v ->> 'reps')::integer, (v ->> 'loadKg')::numeric, (v ->> 'deleted')::boolean)) order by ord)
       from jsonb_array_elements($vectors$${quoted}$vectors$::jsonb) with ordinality as x(v, ord);`,
    ),
  );
  for (const [i, v] of vectors.entries())
    await check(`e1RM SQL vector ${v.id}`, async () =>
      assert.equal(
        answers[i] === null ? null : Number(answers[i]),
        v.expected === null ? null : Number(v.expected),
      ),
    );

  await check(
    'e1RM: the migration stamps every existing set v1 and every later set v2',
    async () => {
      const migration = readFileSync(E1RM_MIGRATION, 'utf8');
      const alters = migration.match(/^alter table public\.performed_sets[\s\S]*?;/gm);
      assert.equal(alters?.length, 2);
      const out = sql(`begin;
      create temp table performed_sets (id integer);
      insert into performed_sets values (1);
      ${alters.join('\n').replaceAll('public.performed_sets', 'performed_sets')}
      insert into performed_sets (id) values (2);
      select string_agg(e1rm_formula, ',' order by id) from performed_sets;
      rollback;`);
      assert.equal(out.split('\n').at(-1), 'epley.v1,epley.v2');
    },
  );

  const exerciseRow = (await adminRows(h, 'exercises', `id=eq.${GLOBAL_BENCH}&version=eq.1`))[0];
  const snapshot = {
    id: exerciseRow.id,
    version: 1,
    name: exerciseRow.name,
    type: exerciseRow.logging_type,
    loadBasis: exerciseRow.load_basis,
    multiplier: exerciseRow.multiplier,
    equipment: exerciseRow.equipment,
    primaryMuscles: exerciseRow.primary_muscles,
    secondaryMuscles: exerciseRow.secondary_muscles,
    instructions: exerciseRow.instructions,
    aliases: exerciseRow.aliases,
    ownerId: null,
    archived: false,
  };
  const insert = async (table, body) => {
    const out = await h.call(`/rest/v1/${table}`, { method: 'POST', admin: true, body });
    assert.equal(out.ok, true, `seeding ${table}: ${brief(out)} ${message(out)}`);
  };
  /** A completed bench workout `daysAgo` days back; a set with no formula takes the database default. */
  const workout = async (member, daysAgo, sets) => {
    const id = randomUUID();
    const instance = randomUUID();
    const startedAt = new Date(Date.now() - daysAgo * 86_400_000);
    await insert('workout_sessions', {
      id,
      owner_id: member.id,
      name: 'Bench day',
      started_at: startedAt.toISOString(),
      ended_at: new Date(startedAt.getTime() + 3_600_000).toISOString(),
      local_date: localDate(member.timezone, startedAt),
      timezone: member.timezone,
      status: 'completed',
      instances: [{ id: instance, exercise: snapshot, prescription: null, skipped: false }],
    });
    const rows = sets.map((set, i) => ({
      id: randomUUID(),
      owner_id: member.id,
      session_id: id,
      instance_id: instance,
      mutation_id: randomUUID(),
      reps: set.reps,
      load_kg: set.loadKg,
      set_type: 'working',
      performed_at: new Date(startedAt.getTime() + (i + 1) * 60_000).toISOString(),
      ...(set.formula ? { e1rm_formula: set.formula } : {}),
    }));
    for (const row of rows) await insert('performed_sets', row);
    return { id, sets: rows };
  };

  await check(
    'e1RM: records keep a v1 estimate from 20 reps and give a v2 set of 20 reps none',
    async () => {
      const a = await activeMember(h, 'parity-records', ids);
      const old = await workout(a, 5, [{ reps: 20, loadKg: 100, formula: 'epley.v1' }]);
      await workout(a, 2, [{ reps: 20, loadKg: 120 }]);
      const [record] = await rpc(a, 'training_records_v1');
      assert.equal(record.e1rm.setId, old.sets[0].id);
      assert.equal(record.e1rmFormula, 'epley.v1');
      assert.equal(Number(record.maxLoad.loadKg), 120);
    },
  );

  await check(
    'e1RM: a new record from 10 reps names v2, and a correction keeps a set on its own version',
    async () => {
      const a = await activeMember(h, 'parity-v2', ids);
      const logged = await workout(a, 3, [{ reps: 10, loadKg: 100 }]);
      assert.equal((await rpc(a, 'training_records_v1'))[0].e1rmFormula, 'epley.v2');
      await h.call(`/rest/v1/performed_sets?id=eq.${logged.sets[0].id}`, {
        method: 'PATCH',
        admin: true,
        body: { reps: 15 },
      });
      const [after] = await rpc(a, 'training_records_v1');
      assert.equal(after.e1rm, null);
      assert.equal(after.e1rmFormula, 'epley.v2');
    },
  );

  await check(
    'e1RM: an e1RM goal whose v1 baseline came from 20 reps does not ask for a new baseline',
    async () => {
      const a = await activeMember(h, 'parity-goal', ids);
      const old = await workout(a, 10, [{ reps: 20, loadKg: 60, formula: 'epley.v1' }]);
      const goalId = randomUUID();
      await applyOk(
        h,
        a,
        operation(a, 'goal.save', goalId, 0, {
          name: 'Bench e1RM',
          type: 'strength',
          metric: 'e1rm',
          exerciseId: GLOBAL_BENCH,
          exerciseVersion: 1,
          loadBasis: exerciseRow.load_basis,
          fixedLoadKg: null,
          baseline: 100,
          baselineSetId: old.sets[0].id,
          baselineCutoff: old.sets[0].performed_at,
          startDate: localDate(a.timezone, new Date(Date.now() - 10 * 86_400_000)),
          deadline: null,
          target: 140,
          rangeMin: null,
          rangeMax: null,
          status: 'active',
          notes: '',
        }),
      );
      await workout(a, 4, [{ reps: 20, loadKg: 90 }]);
      await workout(a, 3, [{ reps: 10, loadKg: 90 }]);
      const goal = (await rpc(a, 'goal_progress_v1')).find((g) => g.id === goalId);
      assert.ok(goal, 'the saved goal is read back');
      // Not baseline_needs_review, and the best value is the v2 set of 10 reps (120), not the
      // 20-rep set made under v2 (150).
      assert.equal(goal.progress.state, 'progress', JSON.stringify(goal.progress));
      assert.equal(Number(goal.progress.current.value), 120);
    },
  );

  await check('e1RM: the previous-occurrence read says which version each set is', async () => {
    const a = await activeMember(h, 'parity-previous', ids);
    await workout(a, 3, [
      { reps: 8, loadKg: 80, formula: 'epley.v1' },
      { reps: 8, loadKg: 82.5 },
    ]);
    const found = await rpc(a, 'previous_session_v1', {
      p_before: new Date().toISOString(),
      p_exercise_id: GLOBAL_BENCH,
    });
    assert.deepEqual(
      found.sets.map((s) => s.e1rmFormula),
      ['epley.v1', 'epley.v2'],
    );
  });

  // ---------------------------------------------------------------- one-off reschedule
  const zone = 'Asia/Kolkata';
  const today = localDate(zone);
  // Two recurrence weekdays, and a free day to move to that neither of them falls on.
  const first = addDays(today, 2);
  const second = addDays(today, 4);
  const free = addDays(today, 3);

  const scheduled = async (label) => {
    const a = await activeMember(h, label, ids);
    const plan = await buildProgramme(h, a, {
      day: { weekdays: [weekday(first), weekday(second)] },
    });
    await rpc(a, 'schedule_programme_v1', {
      p_id: plan.programmeId,
      p_version: plan.revision,
      p_effective: today,
      p_timezone: zone,
    });
    const rows = async () =>
      (await adminRows(h, 'schedule_occurrences', `owner_id=eq.${a.id}&order=local_date`)).filter(
        (r) => r.status !== 'cancelled',
      );
    const on = async (date) => (await rows()).filter((r) => r.local_date === date);
    return { a, plan, rows, on };
  };
  const move = (member, row, date, revision = row.revision) =>
    rpc(member, 'reschedule_occurrence_v1', { p_id: row.id, p_revision: revision, p_date: date });

  await check(
    'reschedule: a moved workout is not generated again, and every other date is unchanged',
    async () => {
      const { a, rows, on } = await scheduled('move');
      const before = (await rows()).map((r) => r.local_date);
      const [row] = await on(first);
      const out = await move(a, row, free);
      assert.equal(out.date, free);
      await rpc(a, 'refresh_schedules_v1');
      await rpc(a, 'refresh_schedules_v1');
      const after = (await rows()).map((r) => r.local_date);
      assert.deepEqual(after, before.map((d) => (d === first ? free : d)).sort());
      const [moved] = await on(free);
      assert.equal(moved.id, row.id);
      assert.equal(moved.original_date, first);
    },
  );

  await check(
    'reschedule: the same request again changes nothing; a stale revision is refused',
    async () => {
      const { a, on } = await scheduled('stale');
      const [row] = await on(first);
      await move(a, row, free);
      const again = await move(a, row, free);
      assert.equal(again.revision, row.revision + 1);
      await refused(
        a,
        'reschedule_occurrence_v1',
        { p_id: row.id, p_revision: row.revision, p_date: second },
        '40001',
      );
      assert.equal((await on(free))[0].revision, row.revision + 1);
    },
  );

  await check('reschedule: two moves of one workout sent at once, exactly one wins', async () => {
    const { a, rows, on } = await scheduled('race');
    const count = (await rows()).length;
    const [row] = await on(first);
    const send = (date) =>
      h.rpc(
        'reschedule_occurrence_v1',
        { p_id: row.id, p_revision: row.revision, p_date: date },
        a.token,
      );
    const both = await Promise.all([send(free), send(addDays(today, 5))]);
    assert.equal(both.filter((r) => r.ok).length, 1, both.map(brief).join(' '));
    assert.equal(code(both.find((r) => !r.ok)), '40001');
    const after = await rows();
    assert.equal(after.length, count);
    assert.equal(after.filter((r) => r.original_date === first).length, 1);
  });

  await check('reschedule: moving back to its own date clears the move', async () => {
    const { a, rows, on } = await scheduled('back');
    const count = (await rows()).length;
    const [row] = await on(first);
    await move(a, row, free);
    const [moved] = await on(free);
    await move(a, moved, first);
    const [back] = await on(first);
    assert.equal(back.original_date, null);
    await rpc(a, 'refresh_schedules_v1');
    assert.equal((await rows()).length, count);
  });

  await check(
    'reschedule: refused for the past, too far ahead, another member, no sign-in and a held workout',
    async () => {
      const { a, on } = await scheduled('refusals');
      const [row] = await on(first);
      const args = { p_id: row.id, p_revision: row.revision };
      await refused(
        a,
        'reschedule_occurrence_v1',
        { ...args, p_date: addDays(today, -1) },
        '22023',
      );
      await refused(
        a,
        'reschedule_occurrence_v1',
        { ...args, p_date: addDays(today, 367) },
        '22023',
      );
      await refused(a, 'reschedule_occurrence_v1', { ...args, p_date: null }, '22023');
      const b = await activeMember(h, 'move-other', ids);
      await refused(b, 'reschedule_occurrence_v1', { ...args, p_date: free }, '42501');
      const anon = await h.rpc('reschedule_occurrence_v1', { ...args, p_date: free });
      assert.equal(anon.ok, false);
      const held = await workout(a, 0, [{ reps: 5, loadKg: 60 }]);
      const patched = await h.call(`/rest/v1/schedule_occurrences?id=eq.${row.id}`, {
        method: 'PATCH',
        admin: true,
        body: { status: 'completed', session_id: held.id },
      });
      assert.equal(patched.ok, true, brief(patched));
      await refused(a, 'reschedule_occurrence_v1', { ...args, p_date: free }, '22023');
      assert.equal((await on(first)).length, 1);
    },
  );

  await check(
    'reschedule: saving the schedule again keeps the move; dropping its weekday cancels it',
    async () => {
      const { a, plan, rows, on } = await scheduled('edit');
      const count = (await rows()).length;
      const [row] = await on(first);
      await move(a, row, free);
      await rpc(a, 'schedule_programme_v1', {
        p_id: plan.programmeId,
        p_version: plan.revision,
        p_effective: today,
        p_timezone: zone,
      });
      assert.equal((await on(free))[0]?.id, row.id);
      assert.equal((await on(first)).length, 0);
      assert.equal((await rows()).length, count);
      // A programme edit that keeps the weekday keeps the move, although the day it moved to does not recur.
      const save = (revision, weekdays) =>
        applyOk(
          h,
          a,
          operation(a, 'day.save', plan.programmeId, revision, {
            day: { id: plan.dayId, name: 'Chest day', notes: '', weekdays },
          }),
        );
      const kept = await save(plan.revision, [weekday(first), weekday(second)]);
      assert.equal((await on(free))[0]?.id, row.id);
      await save(kept.revision, [weekday(second)]);
      assert.equal((await on(free)).length, 0);
      assert.equal((await on(first)).length, 0);
      assert.ok((await on(second)).length === 1);
    },
  );

  // ---------------------------------------------------------------- imports
  const bench = 'Imported bench';
  const importedSet = (over = {}) => ({
    reps: 8,
    loadKg: 60,
    durationSeconds: null,
    distanceMetres: null,
    rpe: null,
    type: 'working',
    notes: '',
    ...over,
  });
  const daysAgo = (n) =>
    new Date(Math.floor(Date.now() / 1000) * 1000 - n * 86_400_000).toISOString();
  const importedWorkout = (at, sets, over = {}) => ({
    key: `${at}|Push`,
    name: 'Push',
    startedAt: at,
    endedAt: new Date(Date.parse(at) + 3_600_000).toISOString(),
    timezone: zone,
    notes: '',
    replaceRevision: null,
    exercises: [{ ref: bench, sets }],
    ...over,
  });
  const request = (workouts, exercises) => ({
    source: 'strong',
    exercises: exercises ?? [
      {
        ref: bench,
        exerciseId: null,
        create: { type: 'resistance', loadBasis: 'total', primaryMuscles: ['chest'] },
      },
    ],
    workouts,
    meals: [],
  });
  const run = (member, body, apply) =>
    rpc(member, 'import_history_v1', { p_import: body, p_apply: apply });
  const owned = (table, member, query = '') =>
    adminRows(h, table, `owner_id=eq.${member.id}${query}`);

  await check(
    'import: a preview writes nothing; applying it saves completed workouts once, however often',
    async () => {
      const a = await activeMember(h, 'import-once', ids);
      const body = request([
        importedWorkout(daysAgo(9), [importedSet(), importedSet({ reps: 6 })]),
      ]);
      const preview = await run(a, body, false);
      assert.deepEqual(
        preview.items.map((i) => [i.state, i.current]),
        [['new', null]],
      );
      assert.equal(preview.exercisesCreated, 1);
      assert.equal((await owned('workout_sessions', a)).length, 0);
      assert.equal((await owned('exercises', a)).length, 0);

      const applied = await run(a, body, true);
      assert.deepEqual(
        [applied.created, applied.replaced, applied.skipped, applied.exercisesCreated],
        [1, 0, 0, 1],
      );
      const [session] = await owned('workout_sessions', a);
      assert.equal(session.status, 'completed');
      assert.equal(session.occurrence_id, null);
      assert.equal(session.instances[0].exercise.ownerId, a.id);
      const sets = await owned('performed_sets', a, '&order=performed_at');
      assert.deepEqual(
        sets.map((x) => [x.reps, Number(x.load_kg), x.e1rm_formula]),
        [
          [8, 60, 'epley.v2'],
          [6, 60, 'epley.v2'],
        ],
      );
      assert.match(session.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-/);

      const again = await run(a, body, true);
      assert.deepEqual(
        again.items.map((i) => i.state),
        ['same'],
      );
      assert.deepEqual([again.created, again.skipped, again.exercisesCreated], [0, 1, 0]);
      assert.equal((await owned('workout_sessions', a)).length, 1);
      assert.equal((await owned('performed_sets', a)).length, 2);
      assert.equal((await owned('exercises', a)).length, 1);
    },
  );

  await check(
    'import: a changed workout is shown, never overwritten without the revision the member saw',
    async () => {
      const a = await activeMember(h, 'import-changed', ids);
      const at = daysAgo(8);
      await run(a, request([importedWorkout(at, [importedSet()])]), true);
      const edited = request([importedWorkout(at, [importedSet({ reps: 10 })])]);
      const preview = await run(a, edited, false);
      assert.equal(preview.items[0].state, 'changed');
      assert.deepEqual(
        preview.items[0].current.sets.map((x) => [x.name, x.reps]),
        [[bench, 8]],
      );
      const kept = await run(a, edited, true);
      assert.deepEqual([kept.replaced, kept.skipped], [0, 1]);
      assert.deepEqual(
        (await owned('performed_sets', a)).map((x) => x.reps),
        [8],
      );
      const withRevision = (revision) =>
        request([importedWorkout(at, [importedSet({ reps: 10 })], { replaceRevision: revision })]);
      await refused(a, 'import_history_v1', { p_import: withRevision(7), p_apply: true }, '40001');
      const replaced = await run(a, withRevision(preview.items[0].revision), true);
      assert.equal(replaced.replaced, 1);
      const sets = await owned('performed_sets', a, '&order=reps');
      assert.deepEqual(
        sets.map((x) => [x.reps, x.deleted_at === null]),
        [
          [8, false],
          [10, true],
        ],
      );
      const [session] = await owned('workout_sessions', a);
      assert.equal(session.revision, 2);
      assert.equal((await owned('workout_revisions', a)).length, 1);
    },
  );

  await check(
    'import: a workout the member deleted stays deleted, and one at the same time is only offered',
    async () => {
      const a = await activeMember(h, 'import-deleted', ids);
      const body = request([importedWorkout(daysAgo(7), [importedSet()])]);
      await run(a, body, true);
      const [session] = await owned('workout_sessions', a);
      await h.call(`/rest/v1/workout_sessions?id=eq.${session.id}`, {
        method: 'PATCH',
        admin: true,
        body: { deleted_at: new Date().toISOString() },
      });
      const preview = await run(a, body, false);
      assert.equal(preview.items[0].state, 'deleted');
      const applied = await run(a, body, true);
      assert.deepEqual([applied.created, applied.skipped], [0, 1]);
      const logged = await workout(a, 3, [{ reps: 5, loadKg: 50 }]);
      const [row] = await owned('workout_sessions', a, `&id=eq.${logged.id}`);
      const overlapping = request([
        importedWorkout(row.started_at, [importedSet()], { key: 'other' }),
      ]);
      assert.equal((await run(a, overlapping, false)).items[0].state, 'overlap');
    },
  );

  await check(
    'import: only the caller’s own or the catalogue’s exercises, and each member gets their own records',
    async () => {
      const a = await activeMember(h, 'import-owner', ids);
      const b = await activeMember(h, 'import-intruder', ids);
      const body = request([importedWorkout(daysAgo(6), [importedSet()])]);
      await run(a, body, true);
      const [mine] = await owned('exercises', a);
      const stolen = request(
        [importedWorkout(daysAgo(6), [importedSet()])],
        [{ ref: bench, exerciseId: mine.id, create: null }],
      );
      await refused(b, 'import_history_v1', { p_import: stolen, p_apply: true }, '42501');
      assert.equal((await run(b, body, true)).created, 1);
      assert.notEqual(
        (await owned('workout_sessions', b))[0].id,
        (await owned('workout_sessions', a))[0].id,
      );
      const catalogue = request(
        [importedWorkout(daysAgo(5), [importedSet()])],
        [{ ref: bench, exerciseId: GLOBAL_BENCH, create: null }],
      );
      assert.equal((await run(b, catalogue, true)).created, 1);
      const anon = await h.rpc('import_history_v1', { p_import: body, p_apply: false });
      assert.equal(anon.ok, false);
    },
  );

  await check(
    'import: a file imported a second time shows as already imported, whichever app made it',
    async () => {
      for (const source of ['hevy', 'fitnotes', 'strong']) {
        const a = await activeMember(h, `import-again-${source}`, ids);
        const body = { ...request([importedWorkout(daysAgo(6), [importedSet()])]), source };
        await run(a, body, true);
        const again = await run(a, body, false);
        assert.deepEqual(
          again.items.map((i) => i.state),
          ['same'],
          source,
        );
        assert.equal((await run(a, body, true)).created, 0, source);
        assert.equal((await owned('workout_sessions', a)).length, 1, source);
      }
    },
  );

  await check('import: the same save sent twice at once writes one set of records', async () => {
    const a = await activeMember(h, 'import-race', ids);
    const sets = [importedSet(), importedSet({ reps: 6 })];
    const body = request([importedWorkout(daysAgo(6), sets)]);
    const both = await Promise.all([run(a, body, true), run(a, body, true)]);
    assert.deepEqual(both.map((r) => r.created).sort(), [0, 1]);
    assert.equal((await owned('workout_sessions', a)).length, 1);
    assert.equal((await owned('performed_sets', a)).length, 2);
    assert.equal((await owned('exercises', a)).length, 1);
  });

  await check('import: a bad item refuses the whole request and saves nothing', async () => {
    const a = await activeMember(h, 'import-bad', ids);
    const good = importedWorkout(daysAgo(4), [importedSet()]);
    for (const [why, bad] of [
      [
        'a future workout',
        importedWorkout(new Date(Date.now() + 86_400_000).toISOString(), [importedSet()]),
      ],
      ['reps out of range', importedWorkout(daysAgo(3), [importedSet({ reps: 5000 })])],
      ['a missing load', importedWorkout(daysAgo(3), [importedSet({ loadKg: null })])],
      [
        'an unknown exercise',
        importedWorkout(daysAgo(3), [importedSet()], {
          exercises: [{ ref: 'x', sets: [importedSet()] }],
        }),
      ],
      [
        'a bad time',
        importedWorkout(daysAgo(3), [importedSet()], { startedAt: 'yesterday-ish', key: 'k' }),
      ],
      [
        'an end before the start',
        importedWorkout(daysAgo(3), [importedSet()], { endedAt: daysAgo(4) }),
      ],
    ]) {
      await refused(
        a,
        'import_history_v1',
        { p_import: request([good, bad]), p_apply: true },
        '22023',
      );
      assert.equal((await owned('workout_sessions', a)).length, 0, why);
      assert.equal((await owned('exercises', a)).length, 0, why);
    }
    // 2,001 sets, spread so that no single workout is over its own limit.
    const many = request(
      [2, 3, 4].map((ago) =>
        importedWorkout(
          daysAgo(ago),
          Array.from({ length: 667 }, () => importedSet()),
        ),
      ),
    );
    const out = await refused(a, 'import_history_v1', { p_import: many, p_apply: false }, '22023');
    assert.match(message(out), /at most 2,000 rows/);
  });

  const meal = (over = {}) => ({
    key: '2026-11-02t08:30|breakfast|idli',
    label: 'Idli',
    category: 'Breakfast',
    quantity: 3,
    unit: 'piece',
    consumedAt: daysAgo(3),
    timezone: zone,
    nutrients: { kcal: 210, protein: 6, carbs: null, fat: null, fibre: null },
    replaceRevision: null,
    ...over,
  });
  const foodRequest = (meals) => ({ source: 'food_csv', exercises: [], workouts: [], meals });

  await check(
    'import food: once, with unknown values unknown; a change needs the revision; a delete stays',
    async () => {
      const a = await activeMember(h, 'import-food', ids);
      const at = daysAgo(3);
      const body = foodRequest([meal({ consumedAt: at })]);
      assert.equal((await run(a, body, false)).items[0].state, 'new');
      assert.equal((await owned('meal_items', a)).length, 0);
      assert.equal((await run(a, body, true)).created, 1);
      const [row] = await owned('meal_items', a);
      assert.deepEqual(
        [
          row.quantity,
          row.unit,
          Number(row.kcal),
          row.carbs,
          row.fat,
          row.source,
          row.estimate,
          row.category,
        ],
        [3, 'piece', 210, null, null, 'import:food_csv:v1', true, 'Breakfast'],
      );
      assert.equal(row.local_date, localDate(zone, new Date(at)));
      assert.equal((await run(a, body, true)).items[0].state, 'same');
      const edited = (revision) =>
        foodRequest([meal({ consumedAt: at, quantity: 4, replaceRevision: revision })]);
      const preview = await run(a, edited(null), false);
      assert.equal(preview.items[0].state, 'changed');
      assert.equal(Number(preview.items[0].current.meal.quantity), 3);
      await run(a, edited(null), true);
      assert.equal(Number((await owned('meal_items', a))[0].quantity), 3);
      await refused(a, 'import_history_v1', { p_import: edited(9), p_apply: true }, '40001');
      assert.equal((await run(a, edited(1), true)).replaced, 1);
      assert.equal(Number((await owned('meal_items', a))[0].quantity), 4);
      const other = foodRequest([meal({ consumedAt: at, key: 'same-moment' })]);
      assert.equal((await run(a, other, false)).items[0].state, 'overlap');
      await h.call(`/rest/v1/meal_items?id=eq.${row.id}`, {
        method: 'PATCH',
        admin: true,
        body: { deleted_at: new Date().toISOString() },
      });
      assert.equal((await run(a, edited(2), true)).items[0].state, 'deleted');
      assert.equal((await owned('meal_items', a)).length, 1);
    },
  );

  await check('import food: a row with no nutrition or an unknown zone is refused', async () => {
    const a = await activeMember(h, 'import-food-bad', ids);
    const none = { kcal: null, protein: null, carbs: null, fat: null, fibre: null };
    // The table's own constraint would also refuse this; the command says why.
    const empty = await refused(
      a,
      'import_history_v1',
      { p_import: foodRequest([meal({ nutrients: none })]), p_apply: true },
      '22023',
    );
    assert.equal(message(empty), 'Give at least one value');
    for (const bad of [meal({ timezone: 'Mars/Olympus' }), meal({ quantity: 0 })])
      await refused(
        a,
        'import_history_v1',
        { p_import: foodRequest([bad]), p_apply: true },
        '22023',
      );
    assert.equal((await owned('meal_items', a)).length, 0);
  });

  // ---------------------------------------------------------------- versions of queued and edited sets
  await check(
    'e1RM: a set queued by an older app stays v1, the current app’s is v2, and an edit keeps either',
    async () => {
      const a = await activeMember(h, 'parity-queued', ids);
      const id = randomUUID();
      const instance = randomUUID();
      const startedAt = new Date(Date.now() - 3_600_000);
      const session = {
        id,
        ownerId: a.id,
        name: 'Bench day',
        status: 'in_progress',
        startedAt: startedAt.toISOString(),
        endedAt: null,
        localDate: localDate(a.timezone, startedAt),
        timezone: a.timezone,
        instances: [{ id: instance, exercise: snapshot, prescription: null, skipped: false }],
        sets: [],
        pauses: [],
        notes: '',
        programmeId: null,
        dayId: null,
        occurrenceId: null,
        revision: 1,
        deletedAt: null,
      };
      let revision = (await applyOk(h, a, operation(a, 'session.create', id, 0, { session })))
        .revision;
      const commit = async (n, extra) => {
        const op = operation(a, 'set.commit', id, revision, {});
        op.payload = {
          set: {
            id: randomUUID(),
            mutationId: op.id,
            instanceId: instance,
            reps: 15,
            loadKg: 60,
            durationSeconds: null,
            distanceMetres: null,
            rpe: null,
            rir: null,
            type: 'working',
            notes: '',
            performedAt: new Date(startedAt.getTime() + n * 60_000).toISOString(),
            deletedAt: null,
            ...extra,
          },
        };
        revision = (await applyOk(h, a, op)).revision;
        return op.payload.set;
      };
      const old = await commit(1, {});
      const v1 = await commit(2, { e1rmFormula: 'epley.v1' });
      const v2 = await commit(3, { e1rmFormula: 'epley.v2' });
      const versions = async () => {
        const rows = await adminRows(h, 'performed_sets', `session_id=eq.${id}`);
        return [old, v1, v2].map((set) => rows.find((r) => r.id === set.id).e1rm_formula);
      };
      assert.deepEqual(await versions(), ['epley.v1', 'epley.v1', 'epley.v2']);
      const unknown = operation(a, 'set.commit', id, revision, {});
      unknown.payload = {
        set: { ...v2, id: randomUUID(), mutationId: unknown.id, e1rmFormula: 'epley.v3' },
      };
      await applyRefused(h, a, unknown, '22023');
      const [row] = await adminRows(h, 'performed_sets', `id=eq.${old.id}`);
      const { e1rmFormula: _none, id: setId, mutationId, performedAt, deletedAt, ...values } = old;
      await applyOk(
        h,
        a,
        operation(a, 'set.edit', id, revision, {
          set: { ...values, id: setId, mutationId, performedAt, deletedAt, reps: 14 },
          setRevision: row.revision,
        }),
      );
      assert.deepEqual(await versions(), ['epley.v1', 'epley.v1', 'epley.v2']);
    },
  );

  // ---------------------------------------------------------------- import hardening
  await check('import: a record id cannot be computed from the member and the file', async () => {
    const a = await activeMember(h, 'import-ids', ids);
    const at = daysAgo(11);
    await run(a, request([importedWorkout(at, [importedSet()])]), true);
    const [session] = await owned('workout_sessions', a);
    const [exercise] = await owned('exercises', a);
    const guess = (seed) => sql(`select private.derived_uuid('${seed}');`);
    assert.notEqual(session.id, guess(`${a.id}:strong:w:${at}|Push`));
    assert.notEqual(exercise.id, guess(`${a.id}:strong:x:${bench.toLowerCase()}`));
  });

  await check(
    'import: a FitNotes day already logged at another time is offered, not new, and stays one record',
    async () => {
      const a = await activeMember(h, 'import-fitnotes', ids);
      const logged = await workout(a, 3, [{ reps: 5, loadKg: 60 }]);
      const [row] = await owned('workout_sessions', a, `&id=eq.${logged.id}`);
      const noon = (date) => new Date(`${date}T06:30:00Z`).toISOString();
      const fitnotes = (at) => ({
        ...request([importedWorkout(at, [importedSet()], { key: row.local_date })]),
        source: 'fitnotes',
      });
      const same = noon(row.local_date);
      assert.equal((await run(a, fitnotes(same), false)).items[0].state, 'overlap');
      await run(a, fitnotes(same), true);
      const later = new Date(Date.parse(same) - 3_600_000).toISOString();
      assert.equal((await run(a, fitnotes(later), false)).items[0].state, 'same');
    },
  );

  await check('import: a replacement cannot move a workout into the future', async () => {
    const a = await activeMember(h, 'import-future', ids);
    const at = daysAgo(8);
    await run(a, request([importedWorkout(at, [importedSet()])]), true);
    const ahead = new Date(Date.now() + 86_400_000).toISOString();
    const moved = importedWorkout(ahead, [importedSet()], {
      key: `${at}|Push`,
      replaceRevision: 1,
    });
    await refused(a, 'import_history_v1', { p_import: request([moved]), p_apply: true }, '22023');
    const [session] = await owned('workout_sessions', a);
    assert.equal(Date.parse(session.started_at), Date.parse(at));
  });

  await check('import: a zone in any letter case is stored under its own name', async () => {
    const a = await activeMember(h, 'import-zone', ids);
    await run(a, foodRequest([meal({ timezone: 'asia/kolkata' })]), true);
    const lower = importedWorkout(daysAgo(5), [importedSet()], { timezone: 'ASIA/KOLKATA' });
    await run(a, request([lower]), true);
    assert.equal((await owned('meal_items', a))[0].timezone, 'Asia/Kolkata');
    assert.equal((await owned('workout_sessions', a))[0].timezone, 'Asia/Kolkata');
  });

  await check('import: unused, repeated or too many exercises and sets are refused', async () => {
    const a = await activeMember(h, 'import-bounds', ids);
    const made = (ref) => ({
      ref,
      exerciseId: null,
      create: { type: 'resistance', loadBasis: 'total', primaryMuscles: ['chest'] },
    });
    const one = importedWorkout(daysAgo(4), [importedSet()]);
    const muscles = made(bench);
    muscles.create.primaryMuscles = Array.from({ length: 11 }, (_, i) => `m${i}`);
    for (const [why, body] of [
      ['unused', request([one], [made(bench), made('Never used')])],
      ['repeated', request([one], [made(bench), made(bench)])],
      ['muscles', request([one], [muscles])],
      [
        'sets',
        request([
          importedWorkout(
            daysAgo(4),
            Array.from({ length: 1001 }, () => importedSet()),
          ),
        ]),
      ],
    ]) {
      const out = await h.rpc('import_history_v1', { p_import: body, p_apply: false }, a.token);
      assert.equal(out.ok, false, `${why} should be refused`);
      assert.equal(code(out), '22023', why);
    }
  });

  // The API role has an 8 s statement timeout; a file at the row limit has to fit inside it. A request is held to half of
  // that here, so that one which only just fits on this machine fails before it fails on a slower server.
  const REQUEST_BUDGET_MS = 4000;
  const timed = async (label, work, budget = Infinity) => {
    const start = performance.now();
    const out = await work();
    const took = Math.round(performance.now() - start);
    process.stdout.write(`    ${label}: ${took} ms\n`);
    assert.ok(took < budget, `${label} took ${took} ms; it must take under ${budget} ms`);
    return out;
  };

  await check('import: a food file of 2,000 rows is checked and saved in time', async () => {
    const a = await activeMember(h, 'import-full-food', ids);
    const meals = Array.from({ length: 2000 }, (_, i) =>
      meal({ key: `row-${i}`, label: `Food ${i}`, consumedAt: daysAgo(2 + (i % 300)) }),
    );
    const preview = await timed('check 2,000 meals', () => run(a, foodRequest(meals), false));
    assert.equal(preview.items.length, 2000);
    for (let at = 0; at < meals.length; at += 400) {
      const saved = await timed(
        `save meals ${at + 1} to ${at + 400}`,
        () => run(a, foodRequest(meals.slice(at, at + 400)), true),
        REQUEST_BUDGET_MS,
      );
      assert.equal(saved.created, 400);
    }
    assert.equal((await owned('meal_items', a, '&select=id&limit=3000')).length >= 1000, true);
  });

  await check('import: a workout file of 2,000 sets is checked and saved in time', async () => {
    const a = await activeMember(h, 'import-full-sets', ids);
    const workouts = Array.from({ length: 200 }, (_, i) =>
      importedWorkout(
        daysAgo(2 + i),
        Array.from({ length: 10 }, () => importedSet()),
      ),
    );
    const preview = await timed('check 2,000 sets', () => run(a, request(workouts), false));
    assert.equal(preview.items.length, 200);
    for (let at = 0; at < workouts.length; at += 50) {
      const saved = await timed(
        `save workouts ${at + 1} to ${at + 50}`,
        () => run(a, request(workouts.slice(at, at + 50)), true),
        REQUEST_BUDGET_MS,
      );
      assert.equal(saved.created, 50);
    }
  });

  // Every new row is compared with what the member already holds, so a long diary must not slow the check down.
  await check('import: a food file is checked in time against years of meals', async () => {
    const a = await activeMember(h, 'import-long-diary', ids);
    // Seeded with triggers off: these rows only have to be there to be searched.
    sql(`set session_replication_role = replica;
         insert into public.meal_items (id, owner_id, label, quantity, unit, kcal, category, consumed_at, local_date, timezone,
           source, confirmed, estimate, revision)
         select gen_random_uuid(), '${a.id}', 'Held ' || g, 1, 'piece', 1, 'Lunch', t, (t at time zone 'UTC')::date, 'UTC',
           'manual', true, true, 1
         from (select g, now() - make_interval(hours => g) as t from generate_series(1, 60000) g) held;
         analyze public.meal_items;`);
    const meals = Array.from({ length: 2000 }, (_, i) =>
      meal({ key: `long-${i}`, label: `Food ${i}`, consumedAt: daysAgo(2 + (i % 300)) }),
    );
    const preview = await timed(
      'check 2,000 meals against 60,000 held',
      () => run(a, foodRequest(meals), false),
      REQUEST_BUDGET_MS,
    );
    assert.equal(preview.items.length, 2000);
  });

  // importBatches fills a request with up to 500 sets, so one-set workouts are the most rows one request can write.
  await check('import: a request of 500 one-set workouts is saved in time', async () => {
    const a = await activeMember(h, 'import-many-workouts', ids);
    const workouts = Array.from({ length: 500 }, (_, i) =>
      importedWorkout(daysAgo(2 + i), [importedSet()]),
    );
    const saved = await timed(
      'save 500 one-set workouts',
      () => run(a, request(workouts), true),
      REQUEST_BUDGET_MS,
    );
    assert.equal(saved.created, 500);
  });

  // ---------------------------------------------------------------- the zone check behind every saved row
  await check(
    'time zones: an unknown or miswritten zone is still refused on a saved row',
    async () => {
      const a = await activeMember(h, 'zone-refused', ids);
      await run(a, foodRequest([meal()]), true);
      await run(a, request([importedWorkout(daysAgo(3), [importedSet()])]), true);
      for (const table of ['meal_items', 'workout_sessions']) {
        const [row] = await owned(table, a);
        const moveTo = (name) =>
          h.call(`/rest/v1/${table}?id=eq.${row.id}`, {
            method: 'PATCH',
            admin: true,
            body: { timezone: name },
          });
        // PostgreSQL itself would read the last three as zones.
        for (const bad of ['Mars/Olympus', '', 'asia/kolkata', 'IST', 'Foo+3']) {
          const out = await moveTo(bad);
          assert.equal(out.ok, false, `${table} accepted ${JSON.stringify(bad)}`);
          assert.equal(code(out), '22023', `${table} ${JSON.stringify(bad)}: ${message(out)}`);
        }
        // The same offset under another name, so the row's local date still holds.
        assert.equal((await moveTo('Asia/Colombo')).ok, true, table);
      }
    },
  );

  // Each saved row's zone is checked. Reading the server's zone list for each one takes about 6 ms a row.
  await check('time zones: 1,000 saved rows do not each read the zone files', async () => {
    const a = await activeMember(h, 'zone-speed', ids);
    const took = Number(
      sql(`begin;
        create temp table started as select clock_timestamp() as at;
        insert into public.meal_items (id, owner_id, label, quantity, unit, kcal, category, consumed_at, local_date, timezone,
            source, confirmed, estimate, revision)
          select gen_random_uuid(), '${a.id}', 'Row ' || g, 1, 'piece', 1, 'Lunch', now(), (now() at time zone 'UTC')::date,
            'UTC', 'manual', true, true, 1
          from generate_series(1, 1000) g;
        select round(extract(epoch from clock_timestamp() - at) * 1000) from started;
        rollback;`),
    );
    process.stdout.write(`    1,000 rows inserted: ${took} ms\n`);
    assert.ok(took < 1500, `1,000 rows took ${took} ms; they must take under 1500 ms`);
  });

  await check(
    'time zones: the lookup holds every zone the server knows, and one gained since is still accepted',
    async () => {
      assert.equal(
        sql(`select count(*) from pg_catalog.pg_timezone_names z
             where not exists (select 1 from private.time_zone_names c where c.name = z.name);`),
        '0',
      );
      // Rolled back: the lookup is left as it was.
      const out = sql(`begin;
        delete from private.time_zone_names where name = 'Asia/Colombo';
        select private.is_time_zone('Asia/Colombo');
        rollback;`);
      assert.equal(out, 't');
    },
  );

  await check('time zones: the lookup table is closed to the API roles', async () => {
    const open = sql(
      `select count(*) from unnest(array['anon','authenticated']) as r(role)
       where has_table_privilege(r.role, 'private.time_zone_names', 'select, insert, update, delete, truncate')
          or not (select relrowsecurity from pg_class where oid = 'private.time_zone_names'::regclass);`,
    );
    assert.equal(open, '0');
  });

  // The restore drill (verify-erasure) dumps these four schemas and no other, so a table that needs one outside them
  // cannot be restored from the backup. That drill is not in the hosted chain; this is.
  await check('backup: no table needs a schema the backup leaves out', async () => {
    const needs = sql(
      `select coalesce(string_agg(distinct (pg_identify_object(d.classid, d.objid, d.objsubid)).identity, ', '), '')
       from pg_depend d
       where d.classid in ('pg_attrdef'::regclass, 'pg_constraint'::regclass, 'pg_class'::regclass, 'pg_type'::regclass)
         and (pg_identify_object(d.classid, d.objid, d.objsubid)).identity ~ '(^| )(public|private)[.]'
         and (pg_identify_object(d.refclassid, d.refobjid, d.refobjsubid)).schema
             not in ('public', 'private', 'auth', 'storage', 'pg_catalog', 'information_schema');`,
    );
    assert.equal(needs, '', `a backup cannot restore: ${needs}`);
  });

  await check('reschedule: the private functions are closed to the API roles', async () => {
    const open = sql(
      `select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       cross join unnest(array['anon','authenticated']) as r(role)
       where n.nspname = 'private' and p.proname in ('slot_recurs','epley_e1rm','refresh_schedule','reconcile_schedule','import_exercises','import_workout','import_meal','exercise_snapshot','import_uuid','is_time_zone')
         and has_function_privilege(r.role, p.oid, 'execute');`,
    );
    assert.equal(open, '0');
  });
}

export const main = (options = {}) => runPlanSuite('parity', suite, options);

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
