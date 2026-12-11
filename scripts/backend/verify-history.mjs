import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeMember,
  adminRows,
  apply,
  applyOk,
  applyRefused,
  buildProgramme,
  code,
  GLOBAL_BENCH,
  GLOBAL_SQUAT,
  localDate,
  message,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';

// MB-4, server side (PRD 8.1, 8.2; AC02, AC03, AC17). The real reads over real rows written through apply_operation_v1: the
// previous occurrence never returns the current draft (AC02); AC03's numbers come back from training_summary_v1 and
// training_records_v1, the same after a second read; deleting or editing the strongest set of a session three days old
// recomputes the next-best record and the summaries while the session keeps its times (AC17), and only session.correct changes
// them. The formula rules themselves are checked by the shared fixture (scripts/backend/sql/training-fixtures.sql); this suite
// proves the reads call them on the caller's own rows only. Every account is synthetic and removed afterwards.

const DAY = 86_400_000;
const bench = {
  id: GLOBAL_BENCH,
  version: 1,
  name: 'Barbell bench press',
  type: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'Barbell',
  primaryMuscles: ['Chest'],
  secondaryMuscles: [],
  instructions: '',
  aliases: [],
  ownerId: null,
  archived: false,
};
const squat = {
  ...bench,
  id: GLOBAL_SQUAT,
  name: 'Barbell back squat',
  primaryMuscles: ['Quadriceps'],
};

export async function suite({ h, check, ids }) {
  let members = 0;
  const fresh = (label) => activeMember(h, `history-${label}-${members++}`, ids);
  const rpc = async (member, name, args) => h.rpc(name, args, member.token);
  const rpcOk = async (member, name, args) => {
    const out = await rpc(member, name, args);
    assert.equal(out.ok, true, `${name}: ${brief(out)} ${message(out)}`);
    return out.data;
  };
  const sessionRow = async (id) =>
    (await adminRows(h, 'workout_sessions', `id=eq.${id}`))[0] ?? assert.fail(`no session ${id}`);
  const setRows = (id) => adminRows(h, 'performed_sets', `session_id=eq.${id}&order=performed_at`);

  /**
   * A workout written as the phone writes it: session.create, one set.commit per set (a minute apart from the start), then
   * session.finish (or left in progress, or discarded). Returns its id, set ids in order and the instance ids by exercise id.
   */
  async function workout(
    member,
    {
      startedAt,
      sets,
      finish = 'completed',
      exercises = [bench],
      minutes = 45,
      plan = null,
      occurrenceId = null,
    },
  ) {
    const id = randomUUID();
    const instances = exercises.map((exercise) => ({
      id: randomUUID(),
      exercise,
      prescription: null,
      skipped: false,
    }));
    const session = {
      id,
      ownerId: member.id,
      name: 'MB-4 workout',
      programmeId: plan?.programmeId ?? null,
      dayId: plan?.dayId ?? null,
      occurrenceId,
      status: 'in_progress',
      startedAt: startedAt.toISOString(),
      localDate: localDate(member.timezone, startedAt),
      timezone: member.timezone,
      sets: [],
      instances,
      pauses: [],
    };
    const payload = { session };
    if (occurrenceId)
      payload.occurrenceRevision = (
        await adminRows(h, 'schedule_occurrences', `id=eq.${occurrenceId}`)
      )[0].revision;
    let revision = (await applyOk(h, member, operation(member, 'session.create', id, 0, payload)))
      .revision;
    const setIds = [];
    for (const [n, s] of sets.entries()) {
      const op = operation(member, 'set.commit', id, revision, {});
      const instance = instances.find((i) => i.exercise.id === (s.exercise ?? bench).id);
      op.payload = {
        set: {
          id: randomUUID(),
          mutationId: op.id,
          instanceId: instance.id,
          reps: s.reps,
          loadKg: s.loadKg,
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          rir: null,
          type: s.type ?? 'working',
          notes: '',
          performedAt: new Date(startedAt.getTime() + (n + 1) * 60_000).toISOString(),
          deletedAt: null,
        },
      };
      revision = (await applyOk(h, member, op)).revision;
      setIds.push(op.payload.set.id);
    }
    if (finish) {
      const endedAt = new Date(startedAt.getTime() + minutes * 60_000).toISOString();
      revision = (
        await applyOk(
          h,
          member,
          operation(member, 'session.finish', id, revision, { status: finish, endedAt, notes: '' }),
        )
      ).revision;
    }
    return { id, setIds, revision };
  }
  const ago = (days, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000);
  const benchRecord = async (member) =>
    (await rpcOk(member, 'training_records_v1', { p_exercise_id: GLOBAL_BENCH }))[0];
  const summaryOf = (member, from, to) =>
    rpcOk(member, 'training_summary_v1', { p_from: from, p_to: to });
  const previous = (member, args) => rpcOk(member, 'previous_session_v1', args);
  /** A 22023 refusal that also names the problem, with the phone's message (timeCorrectionProblem). */
  const refusedWith = async (harness, member, op, why, pattern) => {
    const out = await applyRefused(harness, member, op, '22023', why);
    assert.match(message(out), pattern, `${why}: ${message(out)}`);
    return out;
  };
  const correctOp = (member, row, payload) =>
    operation(member, 'session.correct', row.id, row.revision, payload);
  /** The session fields AC17 says a set correction must leave alone. */
  const times = (row) => ({
    started_at: row.started_at,
    ended_at: row.ended_at,
    local_date: row.local_date,
    pauses: row.pauses,
  });

  // ---------------------------------------------------------------- AC03
  await check(
    'AC03: 3 x 80 x 8 and a 40 x 10 warm-up read back as 1,920 kg.reps, e1RM 101.333333, frequency one, the same on a second read',
    async () => {
      const a = await fresh('ac03');
      const startedAt = ago(1);
      const w = await workout(a, {
        startedAt,
        sets: [
          { reps: 10, loadKg: 40, type: 'warmup' },
          { reps: 8, loadKg: 80 },
          { reps: 8, loadKg: 80 },
          { reps: 8, loadKg: 80 },
        ],
      });
      const day = localDate(a.timezone, startedAt);
      const summary = await summaryOf(a, day, day);
      assert.equal(summary.volumeKgReps, '1920');
      assert.equal(summary.sessions, 1, 'frequency one');
      assert.equal(summary.workingSets, 3, 'the warm-up is not a working set');
      assert.deepEqual(summary.exercises, [
        {
          exerciseId: GLOBAL_BENCH,
          exerciseVersion: 1,
          name: bench.name,
          sessions: 1,
          workingSets: 3,
          volumeKgReps: '1920',
        },
      ]);
      assert.deepEqual(summary.muscles, [
        { muscle: 'Chest', sessions: 1, workingSets: 3, volumeKgReps: '1920' },
      ]);
      assert.equal(summary.adherence, null, 'nothing scheduled: Not scheduled');
      const record = await benchRecord(a);
      assert.equal(record.e1rmFormula, 'epley.v1');
      assert.deepEqual(
        record.e1rm && {
          e1rmKg: record.e1rm.e1rmKg,
          setId: record.e1rm.setId,
          sessionId: record.e1rm.sessionId,
        },
        { e1rmKg: '101.333333', setId: w.setIds[1], sessionId: w.id },
        'First record: the first 80 x 8',
      );
      assert.deepEqual(record.maxLoad && [record.maxLoad.loadKg, record.maxLoad.setId], [
        '80',
        w.setIds[1],
      ]);
      assert.deepEqual(record.volume && [record.volume.volumeKgReps, record.volume.sessionId], [
        '1920',
        w.id,
      ]);
      assert.deepEqual(
        record.repsAtLoad.map((r) => [r.loadKg, r.reps, r.setId]),
        [['80', 8, w.setIds[1]]],
        'the 40 kg warm-up sets no rep record',
      );
      assert.deepEqual(await summaryOf(a, day, day), summary, 'same calculation on a second read');
      assert.deepEqual(await benchRecord(a), record, 'same records on a second read');
    },
  );

  // ---------------------------------------------------------------- AC02
  await check(
    'AC02: the previous chest session is found without its date; the draft, a discarded and a deleted session are never it',
    async () => {
      const a = await fresh('ac02');
      const mixed = await workout(a, {
        startedAt: ago(6),
        sets: [
          { reps: 8, loadKg: 70 },
          { reps: 5, loadKg: 100, exercise: squat },
        ],
        exercises: [bench, squat],
      });
      const older = await workout(a, { startedAt: ago(5), sets: [{ reps: 8, loadKg: 70 }] });
      const latest = await workout(a, {
        startedAt: ago(2),
        sets: [
          { reps: 8, loadKg: 75 },
          { reps: 6, loadKg: 77.5 },
        ],
      });
      await workout(a, {
        startedAt: ago(1, 3),
        sets: [{ reps: 8, loadKg: 90 }],
        finish: 'discarded',
      });
      const gone = await workout(a, { startedAt: ago(1), sets: [{ reps: 8, loadKg: 95 }] });
      await applyOk(h, a, operation(a, 'session.delete', gone.id, gone.revision, {}));
      await workout(a, {
        startedAt: ago(0, 5),
        sets: [{ reps: 5, loadKg: 60, exercise: squat }],
        exercises: [squat],
      });
      const draftStart = ago(0, 1);
      const draft = await workout(a, {
        startedAt: draftStart,
        sets: [{ reps: 1, loadKg: 200 }],
        finish: null,
      });

      const found = await previous(a, {
        p_before: draftStart.toISOString(),
        p_exclude_session: draft.id,
        p_muscle: 'chest',
      });
      assert.equal(found?.id, latest.id, 'the latest earlier completed chest work');
      assert.deepEqual(
        found.sets.map((s) => [s.id, s.reps, Number(s.loadKg)]),
        [
          [latest.setIds[0], 8, 75],
          [latest.setIds[1], 6, 77.5],
        ],
        'with its sets, for per-set comparison',
      );
      assert.equal(
        (
          await previous(a, {
            p_before: draftStart.toISOString(),
            p_exclude_session: draft.id,
            p_exercise_id: GLOBAL_BENCH,
          })
        )?.id,
        latest.id,
        'by exercise',
      );
      assert.equal(
        (
          await previous(a, {
            p_before: new Date(Date.now() + 60_000).toISOString(),
            p_muscle: 'Chest',
          })
        )?.id,
        latest.id,
        'the in-progress draft never qualifies, even unnamed',
      );
      assert.equal(
        await previous(a, {
          p_before: draftStart.toISOString(),
          p_exclude_session: draft.id,
          p_muscle: 'Calves',
        }),
        null,
        'no match says so',
      );
      const strictly = (await sessionRow(latest.id)).started_at;
      assert.equal(
        (await previous(a, { p_before: strictly, p_muscle: 'chest' }))?.id,
        older.id,
        'strictly before: a session at the query instant is not previous',
      );
      assert.equal(
        (
          await previous(a, {
            p_before: draftStart.toISOString(),
            p_exercise_id: GLOBAL_BENCH,
            p_muscle: ' quadriceps ',
          })
        )?.id,
        mixed.id,
        'every criterion at once: the muscle may come from another exercise of the session, as on the phone',
      );
    },
  );
  await check('AC02: the plan-day lineage finds the last session of that day', async () => {
    const a = await fresh('ac02-day');
    const plan = await buildProgramme(h, a);
    const other = await buildProgramme(h, a, { name: 'MB-4 other programme' });
    const dayWork = await workout(a, { startedAt: ago(4), sets: [{ reps: 8, loadKg: 60 }], plan });
    await workout(a, { startedAt: ago(2), sets: [{ reps: 8, loadKg: 60 }], plan: other });
    assert.equal(
      (await previous(a, { p_before: new Date().toISOString(), p_day_id: plan.dayId }))?.id,
      dayWork.id,
    );
  });
  await check(
    'previous_session_v1 needs a criterion and a start, and refuses an over-long muscle',
    async () => {
      const a = await fresh('previous-input');
      for (const [args, why] of [
        [{ p_before: new Date().toISOString() }, 'no criterion'],
        [{ p_before: null, p_muscle: 'Chest' }, 'no start'],
        [
          { p_before: new Date().toISOString(), p_muscle: 'x'.repeat(101) },
          'muscle over 100 characters',
        ],
      ]) {
        const out = await rpc(a, 'previous_session_v1', args);
        assert.equal(out.ok, false, `${why} should be refused`);
        assert.equal(code(out), '22023', `${why}: ${brief(out)} ${message(out)}`);
      }
    },
  );

  // ---------------------------------------------------------------- AC17
  await check(
    'AC17: deleting, then editing, the strongest set of a session three days old recomputes the next-best record and the summaries; its times do not move',
    async () => {
      const a = await fresh('ac17');
      const startedAt = ago(3);
      const w = await workout(a, {
        startedAt,
        sets: [
          { reps: 5, loadKg: 100 },
          { reps: 10, loadKg: 90 },
          { reps: 8, loadKg: 80 },
        ],
        minutes: 50,
      });
      const day = localDate(a.timezone, startedAt);
      const before = await sessionRow(w.id);
      assert.equal((await benchRecord(a)).e1rm.e1rmKg, '120', '90 x 10 is the strongest e1RM');
      assert.equal((await summaryOf(a, day, day)).volumeKgReps, '2040');

      // Delete the strongest set: the next best (100 x 5, 116.666667) becomes the record, the summary drops by 900.
      const [strongest] = (await setRows(w.id)).filter((s) => s.id === w.setIds[1]);
      await applyOk(
        h,
        a,
        operation(a, 'set.delete', w.id, before.revision, {
          setId: strongest.id,
          setRevision: strongest.revision,
        }),
      );
      let record = await benchRecord(a);
      assert.deepEqual(
        [record.e1rm.e1rmKg, record.e1rm.setId],
        ['116.666667', w.setIds[0]],
        'the next-best e1RM; the stale record is gone',
      );
      assert.deepEqual([record.maxLoad.loadKg, record.maxLoad.setId], ['100', w.setIds[0]]);
      assert.deepEqual(
        record.repsAtLoad.map((r) => r.loadKg),
        ['80', '100'],
        'no rep record at 90 kg is left',
      );
      let summary = await summaryOf(a, day, day);
      assert.deepEqual([summary.volumeKgReps, summary.workingSets], ['1140', 2]);
      let row = await sessionRow(w.id);
      assert.deepEqual(
        times(row),
        times(before),
        'a set deletion leaves the start, end, local date and pauses as they were',
      );

      // Edit the new strongest set down: the record moves again (80 x 8, 101.333333), and the times still do not.
      const [next] = (await setRows(w.id)).filter((s) => s.id === w.setIds[0]);
      const edited = {
        id: next.id,
        instanceId: next.instance_id,
        reps: 3,
        loadKg: 70,
        durationSeconds: null,
        distanceMetres: null,
        rpe: null,
        rir: null,
        type: 'working',
        notes: '',
      };
      await applyOk(
        h,
        a,
        operation(a, 'set.edit', w.id, row.revision, { set: edited, setRevision: next.revision }),
      );
      record = await benchRecord(a);
      assert.deepEqual([record.e1rm.e1rmKg, record.e1rm.setId], ['101.333333', w.setIds[2]]);
      assert.deepEqual([record.maxLoad.loadKg, record.maxLoad.setId], ['80', w.setIds[2]]);
      summary = await summaryOf(a, day, day);
      assert.deepEqual([summary.volumeKgReps, summary.workingSets], ['850', 2]);
      row = await sessionRow(w.id);
      assert.deepEqual(times(row), times(before), 'a set edit leaves the times as they were');
      assert.equal(
        Date.parse(row.ended_at) - Date.parse(row.started_at),
        50 * 60_000,
        'duration unchanged',
      );
    },
  );
  await check(
    "AC17: session.correct is the explicit change of a past session's times; it recomputes the local date and keeps a session-only history row",
    async () => {
      const a = await fresh('correct');
      const startedAt = ago(3);
      const w = await workout(a, { startedAt, sets: [{ reps: 8, loadKg: 80 }] });
      const before = await sessionRow(w.id);
      const setsBefore = await setRows(w.id);
      const newStart = ago(4, 2);
      const newEnd = new Date(newStart.getTime() + 75 * 60_000);
      const pause = {
        startedAt: new Date(newStart.getTime() + 10 * 60_000).toISOString(),
        endedAt: new Date(newStart.getTime() + 15 * 60_000).toISOString(),
      };
      const op = correctOp(a, before, {
        startedAt: newStart.toISOString(),
        endedAt: newEnd.toISOString(),
        pauses: [pause],
      });
      const out = await applyOk(h, a, op);
      assert.deepEqual(out, { id: w.id, revision: before.revision + 1 });
      const after = await sessionRow(w.id);
      assert.equal(Date.parse(after.started_at), newStart.getTime());
      assert.equal(Date.parse(after.ended_at), newEnd.getTime());
      assert.equal(
        after.local_date,
        localDate(a.timezone, newStart),
        'the local date follows the corrected start',
      );
      assert.deepEqual(after.pauses, [pause]);
      assert.deepEqual(
        await setRows(w.id),
        setsBefore,
        'the sets, their values and their times are untouched',
      );
      const history = await adminRows(
        h,
        'workout_revisions',
        `session_id=eq.${w.id}&operation_id=eq.${op.id}`,
      );
      assert.equal(history.length, 1, 'one history row for the correction');
      assert.equal(history[0].revision, before.revision);
      assert.equal(
        history[0].snapshot.started_at,
        before.started_at,
        'it holds the session as it was',
      );
      assert.equal(
        'sets' in history[0].snapshot,
        false,
        'session fields only, never the sets (003 4.7)',
      );
      assert.deepEqual(await applyOk(h, a, op), out, 'a replay returns the original outcome');
      const b = await fresh('correct-replay');
      const theirs = await applyRefused(
        h,
        b,
        { ...op, ownerId: b.id },
        '22023',
        "another member replaying A's operation id",
      );
      assert.equal(JSON.stringify(theirs).includes(w.id), false, "B never sees A's outcome");
      await applyRefused(
        h,
        a,
        {
          ...op,
          payload: { ...op.payload, endedAt: new Date(newEnd.getTime() + 60_000).toISOString() },
        },
        '22023',
        'the same operation id with other input',
      );
    },
  );
  await check(
    'session.correct refuses a stale base, an active or deleted workout, bad or future times, pauses outside, and another member',
    async () => {
      const a = await fresh('correct-guards');
      const b = await fresh('correct-other');
      const w = await workout(a, { startedAt: ago(2), sets: [{ reps: 8, loadKg: 80 }] });
      const row = await sessionRow(w.id);
      const start = ago(2, 1);
      const end = new Date(start.getTime() + 60 * 60_000);
      const good = { startedAt: start.toISOString(), endedAt: end.toISOString() };
      await applyRefused(
        h,
        a,
        operation(a, 'session.correct', w.id, row.revision - 1, good),
        '40001',
        'a stale base revision',
      );
      await refusedWith(
        h,
        a,
        correctOp(a, row, { ...good, endedAt: start.toISOString() }),
        'an end at the start',
        /The end must be after the start/,
      );
      await refusedWith(
        h,
        a,
        correctOp(a, row, { ...good, endedAt: new Date(start.getTime() - 60_000).toISOString() }),
        'an end before the start',
        /The end must be after the start/,
      );
      await refusedWith(
        h,
        a,
        correctOp(a, row, {
          startedAt: new Date(Date.now() - 60_000).toISOString(),
          endedAt: new Date(Date.now() + 3_600_000).toISOString(),
        }),
        'an end in the future',
        /in the future/,
      );
      await refusedWith(
        h,
        a,
        correctOp(a, row, { ...good, startedAt: 'yesterday' }),
        'a start that is not a time',
        /Invalid corrected time/,
      );
      await applyRefused(h, a, correctOp(a, row, { endedAt: good.endedAt }), '22023', 'no start');
      await refusedWith(
        h,
        a,
        correctOp(a, row, { ...good, startedAt: '-infinity' }),
        'a start at minus infinity',
        /Invalid corrected time/,
      );
      await refusedWith(
        h,
        a,
        correctOp(a, row, {
          ...good,
          pauses: [
            {
              startedAt: new Date(start.getTime() - 60_000).toISOString(),
              endedAt: new Date(start.getTime() + 60_000).toISOString(),
            },
          ],
        }),
        'a pause that starts before the start',
        /Pauses must lie inside the corrected time/,
      );
      await refusedWith(
        h,
        a,
        correctOp(a, row, {
          ...good,
          pauses: [
            {
              startedAt: new Date(end.getTime() - 60_000).toISOString(),
              endedAt: new Date(end.getTime() + 60_000).toISOString(),
            },
          ],
        }),
        'a pause that ends after the end',
        /Pauses must lie inside the corrected time/,
      );
      await refusedWith(
        h,
        a,
        correctOp(a, row, { ...good, pauses: [{ startedAt: start.toISOString(), endedAt: null }] }),
        'an open pause',
        /Pauses must lie inside the corrected time/,
      );
      await refusedWith(
        h,
        a,
        correctOp(a, row, { ...good, pauses: {} }),
        'pauses that are not a list',
        /Invalid corrected time/,
      );
      const stranger = await applyRefused(
        h,
        b,
        { ...correctOp(a, row, good), ownerId: b.id },
        '42501',
        "another member correcting A's workout",
      );
      assert.match(message(stranger), /not found/i);
      assert.deepEqual(
        times(await sessionRow(w.id)),
        times(row),
        'nothing refused moved the times',
      );
      assert.equal((await sessionRow(w.id)).revision, row.revision);

      const live = await workout(a, {
        startedAt: ago(0, 1),
        sets: [{ reps: 8, loadKg: 80 }],
        finish: null,
      });
      await applyRefused(
        h,
        a,
        correctOp(a, await sessionRow(live.id), good),
        '22023',
        'a workout still in progress',
      );
      const finished = await workout(b, { startedAt: ago(1), sets: [{ reps: 8, loadKg: 80 }] });
      await applyOk(h, b, operation(b, 'session.delete', finished.id, finished.revision, {}));
      await applyRefused(
        h,
        b,
        correctOp(b, await sessionRow(finished.id), good),
        '22023',
        'a deleted workout',
      );
    },
  );
  await check(
    'session.correct keeps a scheduled session inside its occurrence window: the planned day to seven days late',
    async () => {
      const a = await fresh('correct-occurrence');
      const plan = await buildProgramme(h, a);
      const planned = ago(9);
      const occurrenceId = randomUUID();
      const seeded = await h.call('/rest/v1/schedule_occurrences', {
        method: 'POST',
        admin: true,
        body: {
          id: occurrenceId,
          owner_id: a.id,
          programme_id: plan.programmeId,
          day_id: plan.dayId,
          local_date: localDate(a.timezone, planned),
          timezone: a.timezone,
          status: 'pending',
        },
      });
      assert.equal(seeded.ok, true, `seeding an occurrence: ${brief(seeded)}`);
      const w = await workout(a, {
        startedAt: ago(5),
        sets: [{ reps: 8, loadKg: 80 }],
        minutes: 40,
        plan,
        occurrenceId,
      });
      const row = await sessionRow(w.id);
      const hour = (start) => ({
        startedAt: start.toISOString(),
        endedAt: new Date(start.getTime() + 3_600_000).toISOString(),
      });
      const window = /outside the planned day's window/;
      await refusedWith(
        h,
        a,
        correctOp(a, row, hour(ago(10))),
        'a start before the planned day',
        window,
      );
      await refusedWith(h, a, correctOp(a, row, hour(ago(1))), 'a start eight days late', window);
      await applyOk(h, a, correctOp(a, row, hour(ago(6))));
    },
  );

  // ---------------------------------------------------------------- isolation and input
  await check(
    "the history reads see only the caller's own rows, and an anonymous caller none",
    async () => {
      const a = await fresh('own-a');
      const b = await fresh('own-b');
      const startedAt = ago(1);
      const w = await workout(a, { startedAt, sets: [{ reps: 8, loadKg: 80 }] });
      const day = localDate(a.timezone, startedAt);
      assert.equal((await rpcOk(a, 'training_records_v1', {})).length, 1);
      assert.deepEqual(await rpcOk(b, 'training_records_v1', {}), [], 'B sees no record of A');
      assert.deepEqual(await rpcOk(b, 'training_records_v1', { p_exercise_id: GLOBAL_BENCH }), []);
      const theirs = await summaryOf(b, day, day);
      assert.deepEqual(
        [
          theirs.sessions,
          theirs.workingSets,
          theirs.volumeKgReps,
          theirs.exercises,
          theirs.muscles,
        ],
        [0, 0, null, [], []],
      );
      assert.equal(
        await previous(b, { p_before: new Date().toISOString(), p_muscle: 'Chest' }),
        null,
        "B never gets A's session",
      );
      assert.equal(
        await previous(b, {
          p_before: new Date().toISOString(),
          p_exclude_session: w.id,
          p_exercise_id: GLOBAL_BENCH,
        }),
        null,
      );
      for (const [name, args] of [
        ['training_records_v1', {}],
        ['training_summary_v1', { p_from: day, p_to: day }],
        ['previous_session_v1', { p_before: new Date().toISOString(), p_muscle: 'Chest' }],
      ]) {
        const anonymous = await h.rpc(name, args);
        assert.equal(anonymous.ok, false, `${name} is closed to an anonymous caller`);
        assert.equal(
          code(anonymous),
          '42501',
          `${name}: ${brief(anonymous)} ${message(anonymous)}`,
        );
      }
    },
  );
  await check('training_summary_v1 refuses a missing, reversed or over-long range', async () => {
    const a = await fresh('summary-input');
    for (const [args, why] of [
      [{ p_from: null, p_to: '2026-10-01' }, 'no start'],
      [{ p_from: '2026-10-02', p_to: '2026-10-01' }, 'reversed'],
      [{ p_from: '2025-01-01', p_to: '2026-10-01' }, 'over 400 days'],
    ]) {
      const out = await rpc(a, 'training_summary_v1', args);
      assert.equal(out.ok, false, `${why} should be refused`);
      assert.equal(code(out), '22023', `${why}: ${brief(out)} ${message(out)}`);
    }
    assert.equal(
      (await rpc(a, 'training_summary_v1', { p_from: '2025-09-01', p_to: '2026-10-06' })).ok,
      true,
      'exactly 400 days is allowed',
    );
  });
  await check("adherence through today: ended days count, today's pending does not", async () => {
    const a = await fresh('adherence');
    const plan = await buildProgramme(h, a);
    const today = localDate(a.timezone);
    const day = (n) => localDate(a.timezone, ago(n));
    for (const [date, status] of [
      [day(3), 'missed'],
      [day(2), 'pending'],
      [day(1), 'cancelled'],
      [today, 'pending'],
    ]) {
      const out = await h.call('/rest/v1/schedule_occurrences', {
        method: 'POST',
        admin: true,
        body: {
          id: randomUUID(),
          owner_id: a.id,
          programme_id: plan.programmeId,
          day_id: plan.dayId,
          local_date: date,
          timezone: a.timezone,
          status,
        },
      });
      assert.equal(out.ok, true, `seeding ${status} on ${date}: ${brief(out)}`);
    }
    assert.deepEqual((await summaryOf(a, day(10), today)).adherence, {
      completed: 0,
      due: 2,
      percent: '0',
    });
  });
}

export const main = (options) => runPlanSuite('history', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
