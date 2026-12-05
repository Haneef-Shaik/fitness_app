import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeMember,
  addDays,
  adminRows,
  applyOk,
  buildProgramme,
  exerciseDraft,
  GLOBAL_BENCH,
  localDate,
  message,
  operation,
  prescriptionDraft,
  runPlanSuite,
} from './plans-harness.mjs';

// MB-2 box 3 (AC15, training part) and the planned half of AC01 (PRD 4.1 rule 3, 6.1, 6.2): once a session has started,
// editing or archiving the exercise, the prescription, the day or the programme leaves the session's snapshot, its sets and
// the exercise version it used exactly as they were, and delete and restore of that session still work afterwards.

export async function suite({ h, check, ids }) {
  const a = await activeMember(h, 'snapshots-a', ids);
  const zone = 'Asia/Kolkata';
  const read = (path) => h.call(path, { token: a.token });
  const session = async (id) => (await read(`/rest/v1/workout_sessions?id=eq.${id}`)).data[0];
  const sets = async (id) =>
    (await read(`/rest/v1/performed_sets?session_id=eq.${id}&order=performed_at`)).data;
  const exerciseRows = async (id) =>
    (await read(`/rest/v1/exercises?id=eq.${id}&order=version`)).data;
  const programme = async (id) => (await read(`/rest/v1/programmes?id=eq.${id}`)).data[0];

  const customId = randomUUID();
  await applyOk(
    h,
    a,
    operation(a, 'exercise.save', customId, 0, {
      exercise: exerciseDraft(customId, {
        name: 'MB-2 snapshot press',
        primaryMuscles: ['Chest'],
        secondaryMuscles: ['Triceps'],
      }),
    }),
  );
  const rxCustom = randomUUID();
  const rxBench = randomUUID();
  const plan = await buildProgramme(h, a, {
    name: 'MB-2 chest programme',
    day: { name: 'Chest day', weekdays: [1] },
    prescriptions: [
      prescriptionDraft(rxCustom, customId, 1, { sets: 3, repsMin: 8, repsMax: 10, loadKg: 20 }),
      prescriptionDraft(rxBench, GLOBAL_BENCH, 1, { sets: 3, repsMin: 5, repsMax: 5, loadKg: 60 }),
    ],
  });
  const planned = await programme(plan.programmeId);

  /** Starts a session from the programme's day: one instance per prescription, with the stored snapshots. */
  const instancesFor = (row) =>
    row.days
      .find((d) => d.id === plan.dayId)
      .exercises.map((rx) => ({
        id: randomUUID(),
        exercise: rx.exercise,
        prescription: rx,
        skipped: false,
      }));
  const start = async (startedAt, instances) => {
    const id = randomUUID();
    const row = {
      id,
      ownerId: a.id,
      name: 'Chest day',
      programmeId: plan.programmeId,
      dayId: plan.dayId,
      occurrenceId: null,
      status: 'in_progress',
      startedAt: startedAt.toISOString(),
      localDate: localDate(zone, startedAt),
      timezone: zone,
      sets: [],
      instances,
      pauses: [],
    };
    await applyOk(h, a, operation(a, 'session.create', id, 0, { session: row }));
    return id;
  };
  const commit = async (sessionId, instanceId, performedAt, reps, loadKg) => {
    const base = (await session(sessionId)).revision;
    const op = operation(a, 'set.commit', sessionId, base, {});
    op.payload = {
      set: {
        id: randomUUID(),
        mutationId: op.id,
        instanceId,
        reps,
        loadKg,
        durationSeconds: null,
        distanceMetres: null,
        rpe: null,
        rir: null,
        type: 'working',
        notes: '',
        performedAt: performedAt.toISOString(),
        deletedAt: null,
      },
    };
    await applyOk(h, a, op);
  };
  const finish = async (sessionId, endedAt) =>
    applyOk(
      h,
      a,
      operation(a, 'session.finish', sessionId, (await session(sessionId)).revision, {
        status: 'completed',
        endedAt: endedAt.toISOString(),
        notes: '',
      }),
    );

  // The start is 23:50 on the evening before yesterday (IST), so the work crosses midnight into yesterday.
  const startDate = addDays(localDate(zone), -2);
  const startedAt = new Date(`${startDate}T23:50:00+05:30`);
  const at = (minutes) => new Date(startedAt.getTime() + minutes * 60_000);
  let sessionId;
  let instances;
  await check(
    'AC01 planned: a Chest day with two exercises is saved in order and started from its prescriptions',
    async () => {
      const day = planned.days.find((d) => d.id === plan.dayId);
      assert.deepEqual(
        day.exercises.map((p) => [p.id, p.exercise.name, p.exercise.primaryMuscles[0], p.loadKg]),
        [
          [rxCustom, 'MB-2 snapshot press', 'Chest', 20],
          [rxBench, 'Barbell bench press', 'Chest', 60],
        ],
      );
      instances = instancesFor(planned);
      sessionId = await start(startedAt, instances);
      assert.equal((await session(sessionId)).status, 'in_progress');
    },
  );
  await check(
    'AC01 logged, finished and reloaded: every set persists and the session sits on its start-local date',
    async () => {
      const plannedSets = [
        [instances[0].id, 5, 8, 20],
        [instances[0].id, 12, 8, 20],
        [instances[0].id, 20, 7, 20],
        [instances[1].id, 30, 5, 60],
        [instances[1].id, 40, 5, 60],
      ];
      for (const [instance, minutes, reps, load] of plannedSets)
        await commit(sessionId, instance, at(minutes), reps, load);
      await finish(sessionId, at(55));
      const row = await session(sessionId);
      assert.equal(row.status, 'completed');
      assert.equal(
        row.local_date,
        startDate,
        'a workout that crosses midnight stays on its start date',
      );
      assert.equal(
        localDate(zone, new Date(row.ended_at)),
        addDays(startDate, 1),
        'it ended after local midnight',
      );
      const reloaded = await sets(sessionId);
      assert.equal(
        reloaded.length,
        plannedSets.length,
        'every logged set persists and no pending set is invented',
      );
      assert.deepEqual(
        reloaded.map((s) => [s.instance_id, s.reps, Number(s.load_kg)]),
        plannedSets.map(([i, , reps, load]) => [i, reps, load]),
      );
      const listed = await read(`/rest/v1/workout_sessions?local_date=eq.${startDate}&select=id`);
      assert.ok(
        listed.data.some((s) => s.id === sessionId),
        'it is found by its start-local date',
      );
      const otherDay = await read(
        `/rest/v1/workout_sessions?local_date=eq.${addDays(startDate, 1)}&select=id`,
      );
      assert.equal(
        otherDay.data.some((s) => s.id === sessionId),
        false,
        'and not by the day it ended',
      );
    },
  );

  await check(
    'AC15 training part: editing and archiving exercises, prescriptions, days and programmes leaves the completed session unchanged',
    async () => {
      const before = {
        session: await session(sessionId),
        sets: await sets(sessionId),
        exercise: await exerciseRows(customId),
      };
      const bench = await exerciseRows(GLOBAL_BENCH);
      // a new exercise version with different muscles and a different logging basis
      const v2 = await applyOk(
        h,
        a,
        operation(a, 'exercise.save', customId, 1, {
          exercise: exerciseDraft(customId, {
            name: 'MB-2 snapshot press (v2)',
            type: 'timed',
            loadBasis: 'none',
            primaryMuscles: ['Back'],
            secondaryMuscles: [],
          }),
        }),
      );
      assert.equal(v2.revision, 2);
      // the prescription now points at version 2 with other numbers, the bench prescription goes, then the whole day
      let revision = plan.revision;
      revision = (
        await applyOk(
          h,
          a,
          operation(a, 'prescription.save', plan.programmeId, revision, {
            dayId: plan.dayId,
            prescription: prescriptionDraft(rxCustom, customId, 2, {
              sets: 6,
              repsMin: 1,
              repsMax: 2,
              loadKg: null,
              durationSeconds: 60,
            }),
          }),
        )
      ).revision;
      revision = (
        await applyOk(
          h,
          a,
          operation(a, 'prescription.remove', plan.programmeId, revision, {
            dayId: plan.dayId,
            prescriptionId: rxBench,
          }),
        )
      ).revision;
      revision = (
        await applyOk(
          h,
          a,
          operation(a, 'programme.update', plan.programmeId, revision, {
            name: 'Renamed programme',
          }),
        )
      ).revision;
      const mid = await session(sessionId);
      assert.deepEqual(
        mid.instances,
        before.session.instances,
        'instances after the prescription and exercise edits',
      );
      revision = (
        await applyOk(
          h,
          a,
          operation(a, 'day.remove', plan.programmeId, revision, { dayId: plan.dayId }),
        )
      ).revision;
      await applyOk(h, a, operation(a, 'exercise.archive', customId, 2, { archived: true }));
      await applyOk(h, a, operation(a, 'programme.archive', plan.programmeId, revision, {}));
      const after = {
        session: await session(sessionId),
        sets: await sets(sessionId),
        exercise: await exerciseRows(customId),
      };
      assert.deepEqual(
        after.session.instances,
        before.session.instances,
        'instances (exercise snapshot, muscles, load, prescription) are unchanged',
      );
      for (const key of [
        'name',
        'programme_id',
        'day_id',
        'local_date',
        'timezone',
        'started_at',
        'ended_at',
        'status',
        'revision',
        'deleted_at',
      ])
        assert.deepEqual(after.session[key], before.session[key], `session.${key}`);
      assert.deepEqual(after.sets, before.sets, 'performed sets are unchanged');
      assert.deepEqual(
        after.exercise[0],
        { ...before.exercise[0], archived: true },
        'exercise version 1 is unchanged but archived with its id',
      );
      assert.equal(after.exercise.length, 2);
      assert.deepEqual(
        await exerciseRows(GLOBAL_BENCH),
        bench,
        'the catalogue exercise is unchanged',
      );
      const first = after.session.instances[0];
      assert.deepEqual(
        [
          first.exercise.version,
          first.exercise.primaryMuscles,
          first.prescription.loadKg,
          first.prescription.sets,
        ],
        [1, ['Chest'], 20, 3],
      );
      assert.equal((await programme(plan.programmeId)).archived, true);
      const history = await read(
        `/rest/v1/programme_revisions?programme_id=eq.${plan.programmeId}&order=version`,
      );
      const used = history.data.find((r) => r.version === plan.revision);
      assert.equal(
        used.snapshot.days[0].exercises.length,
        2,
        'the programme as it was when the session started is still findable',
      );
    },
  );
  await check(
    'delete and restore of the old session still work after its exercise and programme changed',
    async () => {
      const row = await session(sessionId);
      const deleted = await applyOk(
        h,
        a,
        operation(a, 'session.delete', sessionId, row.revision, {}),
      );
      assert.ok((await session(sessionId)).deleted_at);
      await applyOk(h, a, operation(a, 'session.restore', sessionId, deleted.revision, {}));
      const restored = await session(sessionId);
      assert.equal(restored.deleted_at, null);
      assert.deepEqual(
        restored.instances,
        row.instances,
        'the snapshot survives delete and restore',
      );
      assert.equal((await sets(sessionId)).length, 5);
    },
  );
  await check(
    'AC15: a running session keeps the prescription it started with when the plan changes underneath it',
    async () => {
      const live = await buildProgramme(h, a, {
        name: 'MB-2 live programme',
        prescriptions: [prescriptionDraft(randomUUID(), GLOBAL_BENCH, 1, { sets: 3, loadKg: 50 })],
      });
      const row = await programme(live.programmeId);
      const rx = row.days[0].exercises[0];
      const id = randomUUID();
      const inst = { id: randomUUID(), exercise: rx.exercise, prescription: rx, skipped: false };
      const startAt = new Date(Date.now() - 20 * 60_000);
      await applyOk(
        h,
        a,
        operation(a, 'session.create', id, 0, {
          session: {
            id,
            ownerId: a.id,
            name: 'Live',
            programmeId: live.programmeId,
            dayId: live.dayId,
            occurrenceId: null,
            status: 'in_progress',
            startedAt: startAt.toISOString(),
            localDate: localDate(zone, startAt),
            timezone: zone,
            sets: [],
            instances: [inst],
            pauses: [],
          },
        }),
      );
      await applyOk(
        h,
        a,
        operation(a, 'prescription.save', live.programmeId, live.revision, {
          dayId: live.dayId,
          prescription: prescriptionDraft(rx.id, GLOBAL_BENCH, 1, { sets: 1, loadKg: 999 }),
        }),
      );
      await applyOk(
        h,
        a,
        operation(a, 'programme.archive', live.programmeId, live.revision + 1, {}),
      );
      await commit(id, inst.id, new Date(Date.now() - 10 * 60_000), 5, 50);
      await finish(id, new Date());
      const done = await session(id);
      assert.deepEqual(done.instances, [inst]);
      assert.equal(done.instances[0].prescription.loadKg, 50);
      assert.equal(done.status, 'completed');
    },
  );
  await check(
    'new records after the edits use the new version, and history still names the old one',
    async () => {
      const out = await h.rpc(
        'search_exercises_v1',
        { p_query: 'snapshot press', p_archived: 'include' },
        a.token,
      );
      assert.equal(out.ok, true, `${brief(out)} ${message(out)}`);
      assert.equal(out.data.length, 1);
      assert.deepEqual(
        [out.data[0].version, out.data[0].type, out.data[0].primaryMuscles, out.data[0].archived],
        [2, 'timed', ['Back'], true],
      );
      assert.equal((await session(sessionId)).instances[0].exercise.version, 1);
      assert.equal((await adminRows(h, 'exercises', `id=eq.${customId}`)).length, 2);
    },
  );
}

export const main = (options) => runPlanSuite('snapshots', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
