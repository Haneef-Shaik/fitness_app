import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeMember,
  addDays,
  adminRows,
  apply,
  applyOk,
  applyRefused,
  code,
  exerciseDraft,
  GLOBAL_BENCH,
  localDate,
  message,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';

// MB-6, server side (PRD 11.1, 11.2; AC05 Today sources, AC19, AC42). Real rows written through apply_operation_v1 and read
// back through body_trend_v1 and goal_progress_v1. Every read is compared with a value recomputed here, independently, from
// the rows the service role sees, after each create, edit and delete. The rules themselves are checked by the shared fixture
// (scripts/backend/sql/body-goals-fixtures.sql); this suite proves the commands store what the rules need and that the reads
// call them on the caller's own rows only. Every account is synthetic and removed afterwards.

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
/** Canonical decimal text, as the reads return derived values (003 4.9). */
const dec = (value) => {
  const fixed = Number(value).toFixed(6);
  const trimmed = fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
  return trimmed === '-0' ? '0' : trimmed;
};

export async function suite({ h, check, ids }) {
  let members = 0;
  const fresh = (label) => activeMember(h, `body-${label}-${members++}`, ids);
  const rpc = (member, name, args = {}) => h.rpc(name, args, member.token);
  const rpcOk = async (member, name, args = {}) => {
    const out = await rpc(member, name, args);
    assert.equal(out.ok, true, `${name}: ${brief(out)} ${message(out)}`);
    return out.data;
  };
  const ago = (days, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000);
  const at = (member, date, hour) => {
    // `hour` o'clock local time on `date` in Asia/Kolkata (+05:30), the fixture members' zone.
    assert.equal(member.timezone, 'Asia/Kolkata');
    return new Date(
      Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00+05:30`),
    ).toISOString();
  };
  const entryPayload = (member, measuredAt, values) => ({
    measuredAt,
    timezone: member.timezone,
    weightKg: null,
    bodyFat: null,
    measurements: {},
    notes: '',
    ...values,
  });
  /** Logs a body entry; returns {id, revision}. */
  async function logBody(member, measuredAt, values) {
    const id = randomUUID();
    const out = await applyOk(
      h,
      member,
      operation(member, 'body.save', id, 0, entryPayload(member, measuredAt, values)),
    );
    return { id, revision: out.revision };
  }
  const trend = (member, metric = 'weight', date = null) =>
    rpcOk(member, 'body_trend_v1', { p_metric: metric, p_date: date });
  const goals = (member) => rpcOk(member, 'goal_progress_v1');

  /** The trend recomputed here from the service role's rows: latest per day by instant then id, means of measured days. */
  async function expectedTrend(member, date, column = 'weight_kg') {
    const rows = (await adminRows(h, 'body_entries', `owner_id=eq.${member.id}`)).filter(
      (r) => r.deleted_at === null && r[column] !== null,
    );
    const days = new Map();
    for (const r of rows) {
      const old = days.get(r.local_date);
      const t = Date.parse(r.measured_at);
      if (
        !old ||
        t > Date.parse(old.measured_at) ||
        (t === Date.parse(old.measured_at) && r.id > old.id)
      )
        days.set(r.local_date, r);
    }
    const daily = [...days.values()].sort((a, b) => (a.local_date < b.local_date ? -1 : 1));
    const span = (from, to) => {
      const inside = daily.filter((d) => d.local_date >= from && d.local_date <= to);
      return inside.length
        ? {
            value: dec(inside.reduce((s, d) => s + Number(d[column]), 0) / inside.length),
            count: inside.length,
            from,
            to,
          }
        : null;
    };
    const dow = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const latest = daily.at(-1);
    return {
      latest: latest
        ? { localDate: latest.local_date, value: dec(latest[column]), entryId: latest.id }
        : null,
      sevenDay: span(addDays(date, -6), date),
      week: span(addDays(date, -dow), addDays(date, 6 - dow)),
    };
  }
  const trendShape = (t) => ({
    latest: t.latest && {
      localDate: t.latest.localDate,
      value: t.latest.value,
      entryId: t.latest.entryId,
    },
    sevenDay: t.sevenDay,
    week: t.week,
  });

  /** A completed workout of bench sets at given instants; returns the set ids in order. */
  async function workout(member, startedAt, sets, exercises = [bench]) {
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
      name: 'MB-6 workout',
      programmeId: null,
      dayId: null,
      occurrenceId: null,
      status: 'in_progress',
      startedAt: startedAt.toISOString(),
      localDate: localDate(member.timezone, startedAt),
      timezone: member.timezone,
      sets: [],
      instances,
      pauses: [],
    };
    let revision = (
      await applyOk(h, member, operation(member, 'session.create', id, 0, { session }))
    ).revision;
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
    revision = (
      await applyOk(
        h,
        member,
        operation(member, 'session.finish', id, revision, {
          status: 'completed',
          endedAt: new Date(startedAt.getTime() + 60 * 60_000).toISOString(),
          notes: '',
        }),
      )
    ).revision;
    return { id, setIds, revision };
  }
  const setRow = async (id) => (await adminRows(h, 'performed_sets', `id=eq.${id}`))[0];
  const goalPayload = (values) => ({
    name: 'MB-6 goal',
    type: 'loss',
    metric: 'weight',
    exerciseId: null,
    exerciseVersion: null,
    loadBasis: null,
    fixedLoadKg: null,
    baseline: 80,
    baselineSetId: null,
    baselineCutoff: new Date().toISOString(),
    startDate: localDate('Asia/Kolkata', ago(20)),
    deadline: null,
    target: 75,
    rangeMin: null,
    rangeMax: null,
    status: 'active',
    notes: '',
    ...values,
  });

  // ---------------------------------------------------------------- AC19 on the server
  await check(
    'AC19: two weights on one day give the later one, gaps are not filled, and the seven-day and weekly means count measured days only',
    async () => {
      const a = await fresh('ac19');
      const today = localDate(a.timezone);
      const d = (n) => addDays(today, -n);
      await logBody(a, at(a, d(5), 7), { weightKg: 80 });
      const later = await logBody(a, at(a, d(5), 21), { weightKg: 80.6 });
      await logBody(a, at(a, d(5), 22), { bodyFat: 20 });
      await logBody(a, at(a, d(5), 23), { notes: 'After dinner' });
      await logBody(a, at(a, d(3), 7), { weightKg: 79 });
      await logBody(a, at(a, d(1), 7), { weightKg: 78 });
      const t = await trend(a, 'weight', today);
      assert.deepEqual(trendShape(t), await expectedTrend(a, today));
      assert.equal(t.sevenDay.count, 3, 'three measured days, never seven');
      assert.equal(t.sevenDay.value, '79.2');
      assert.equal(t.latest.value, '78');
      assert.deepEqual(
        t.daily.map((x) => [x.localDate, x.value]),
        [
          [d(5), '80.6'],
          [d(3), '79'],
          [d(1), '78'],
        ],
        'the day with two weights shows the later one; the body-fat and note entries add no weight',
      );
      assert.equal(t.daily[0].entryId, later.id);
      const fat = await trend(a, 'bodyFat', today);
      assert.equal(fat.latest.value, '20');
      assert.deepEqual(trendShape(fat), await expectedTrend(a, today, 'body_fat'));
      const empty = await trend(a, 'weight', addDays(today, -20));
      assert.equal(
        empty.sevenDay,
        null,
        'nothing measured in the window is null, not a carried value',
      );
    },
  );

  await check(
    'AC19 and AC05: editing and deleting entries recompute the trend and the goal; history keeps the old versions',
    async () => {
      const a = await fresh('edit');
      const today = localDate(a.timezone);
      const first = await logBody(a, at(a, addDays(today, -2), 7), { weightKg: 79 });
      const second = await logBody(a, at(a, addDays(today, -1), 7), { weightKg: 78 });
      const goalId = randomUUID();
      await applyOk(
        h,
        a,
        operation(a, 'goal.save', goalId, 0, goalPayload({ baseline: 80, target: 75 })),
      );
      const progressOf = async () => (await goals(a)).find((g) => g.id === goalId).progress;
      assert.deepEqual(await progressOf(), {
        state: 'progress',
        current: (await trend(a, 'weight', today)).latest,
        progress: '0.4',
        reached: false,
      });
      // Edit the latest weight: 78 -> 77.5 (50 %).
      const edited = await applyOk(
        h,
        a,
        operation(
          a,
          'body.save',
          second.id,
          second.revision,
          entryPayload(a, at(a, addDays(today, -1), 7), { weightKg: 77.5 }),
        ),
      );
      assert.equal(edited.revision, 2);
      assert.deepEqual(trendShape(await trend(a, 'weight', today)), await expectedTrend(a, today));
      assert.equal((await progressOf()).progress, '0.5');
      const history = await adminRows(h, 'body_entry_revisions', `body_entry_id=eq.${second.id}`);
      assert.deepEqual(
        history.map((r) => [r.revision, Number(r.snapshot.weight_kg)]),
        [[1, 78]],
        'the replaced version is kept',
      );
      // Delete it: the earlier 79 is the latest again (20 %).
      await applyOk(h, a, operation(a, 'body.delete', second.id, 2, {}));
      const after = await trend(a, 'weight', today);
      assert.deepEqual(trendShape(after), await expectedTrend(a, today));
      assert.equal(after.latest.entryId, first.id);
      assert.equal((await progressOf()).progress, '0.2');
      // Delete the last one: Not measured, never 0 %.
      await applyOk(h, a, operation(a, 'body.delete', first.id, 1, {}));
      assert.deepEqual(await progressOf(), { state: 'not_measured' });
      assert.equal((await trend(a, 'weight', today)).latest, null);
    },
  );

  await check(
    'body.save replays its first result, refuses a changed replay, a stale base and an edit of a deleted entry',
    async () => {
      const a = await fresh('replay');
      const id = randomUUID();
      const op = operation(
        a,
        'body.save',
        id,
        0,
        entryPayload(a, ago(1).toISOString(), { weightKg: 81 }),
      );
      const first = await applyOk(h, a, op);
      assert.deepEqual(await applyOk(h, a, op), first, 'a replay returns the first result');
      assert.equal(
        (await adminRows(h, 'body_entries', `owner_id=eq.${a.id}`)).length,
        1,
        'and writes nothing more',
      );
      await applyRefused(
        h,
        a,
        { ...op, payload: { ...op.payload, weightKg: 82 } },
        '22023',
        'changed replay input',
      );
      await applyRefused(
        h,
        a,
        operation(a, 'body.save', id, 0, op.payload),
        '40001',
        'a second create of the same id',
      );
      await applyOk(
        h,
        a,
        operation(a, 'body.save', id, 1, entryPayload(a, ago(1).toISOString(), { weightKg: 80 })),
      );
      await applyRefused(
        h,
        a,
        operation(a, 'body.save', id, 1, op.payload),
        '40001',
        'a stale base revision',
      );
      await applyOk(h, a, operation(a, 'body.delete', id, 2, {}));
      await applyRefused(
        h,
        a,
        operation(a, 'body.save', id, 3, op.payload),
        '40001',
        'editing a deleted entry',
      );
      await applyRefused(h, a, operation(a, 'body.delete', id, 3, {}), '40001', 'deleting twice');
      await applyRefused(
        h,
        a,
        operation(a, 'body.delete', id, 0, {}),
        '22023',
        'a delete without a base',
      );
    },
  );

  await check(
    'body.save enforces the PRD 11.1 ranges, a metric or note, ISO times and known fields',
    async () => {
      const a = await fresh('ranges');
      const t = ago(1).toISOString();
      for (const [values, why] of [
        [{ weightKg: 0 }, 'weight 0'],
        [{ weightKg: 500.01 }, 'weight above 500'],
        [{ weightKg: '80' }, 'weight as text'],
        [{ bodyFat: -1 }, 'body fat below 0'],
        [{ bodyFat: 100.5 }, 'body fat above 100'],
        [{ measurements: { waist: 0 } }, 'a zero length'],
        [{ measurements: { waist: 501 } }, 'a length above 500'],
        [{ measurements: { 'Waist line': 80 } }, 'a measurement key that is not a plain name'],
        [{ notes: '   ' }, 'nothing but blank notes'],
        [{}, 'nothing at all'],
        [{ notes: 'x'.repeat(2001) }, 'notes over 2,000 characters'],
        [{ weightKg: 80, extra: 1 }, 'an unknown field'],
        [{ weightKg: 80, timezone: 'Mars/Base' }, 'an unknown time zone'],
        [{ weightKg: 80, measuredAt: 'yesterday' }, 'a time that is a word'],
        [{ weightKg: 80, measuredAt: new Date(Date.now() + DAY).toISOString() }, 'a future time'],
      ])
        await applyRefused(
          h,
          a,
          operation(a, 'body.save', randomUUID(), 0, entryPayload(a, t, values)),
          '22023',
          why,
        );
      for (const [values, why] of [
        [{ weightKg: 500 }, 'weight 500'],
        [{ bodyFat: 0 }, 'body fat 0'],
        [{ bodyFat: 100 }, 'body fat 100'],
        [{ measurements: { waist: 500, left_arm: 0.1 } }, 'lengths at the bounds'],
        [{ notes: 'Only a note' }, 'a note only'],
      ])
        await applyOk(
          h,
          a,
          operation(a, 'body.save', randomUUID(), 0, entryPayload(a, t, values)),
          why,
        );
      const [row] = await adminRows(
        h,
        'body_entries',
        `owner_id=eq.${a.id}&notes=eq.Only%20a%20note`,
      );
      assert.equal(
        row.local_date,
        localDate(a.timezone, new Date(t)),
        'the local date comes from the time and zone',
      );
    },
  );

  await check(
    'direct writes to body_entries and goals are refused; another member can neither read nor change them',
    async () => {
      const a = await fresh('owner');
      const b = await fresh('other');
      const entry = await logBody(a, ago(1).toISOString(), { weightKg: 80 });
      const goalId = randomUUID();
      await applyOk(h, a, operation(a, 'goal.save', goalId, 0, goalPayload()));
      for (const [table, body] of [
        [
          'body_entries',
          {
            id: randomUUID(),
            owner_id: a.id,
            measured_at: new Date().toISOString(),
            local_date: localDate(a.timezone),
            timezone: a.timezone,
            weight_kg: 70,
          },
        ],
        [
          'goals',
          {
            id: randomUUID(),
            owner_id: a.id,
            name: 'x',
            goal_type: 'loss',
            metric: 'weight',
            baseline: 80,
            baseline_cutoff: new Date().toISOString(),
            start_date: localDate(a.timezone),
            target: 70,
          },
        ],
      ]) {
        const out = await h.call(`/rest/v1/${table}`, { method: 'POST', token: a.token, body });
        assert.equal(out.ok, false, `a direct insert into ${table} must fail`);
      }
      const patch = await h.call(`/rest/v1/body_entries?id=eq.${entry.id}`, {
        method: 'PATCH',
        token: a.token,
        body: { weight_kg: 60 },
      });
      assert.equal(
        patch.ok && patch.data?.length > 0,
        false,
        'a direct update must change nothing',
      );
      assert.equal(
        Number((await adminRows(h, 'body_entries', `id=eq.${entry.id}`))[0].weight_kg),
        80,
      );
      const theirs = await h.call(`/rest/v1/body_entries?id=eq.${entry.id}`, { token: b.token });
      assert.deepEqual(theirs.data, [], 'another member reads nothing');
      assert.deepEqual(
        (await h.call(`/rest/v1/goals?id=eq.${goalId}`, { token: b.token })).data,
        [],
      );
      await applyRefused(
        h,
        b,
        operation(
          b,
          'body.save',
          entry.id,
          1,
          entryPayload(b, ago(1).toISOString(), { weightKg: 60 }),
        ),
        '42501',
        'another member edits',
      );
      await applyRefused(
        h,
        b,
        operation(b, 'body.delete', entry.id, 1, {}),
        '42501',
        'another member deletes',
      );
      await applyRefused(
        h,
        b,
        operation(b, 'goal.delete', goalId, 1, {}),
        '42501',
        'another member deletes a goal',
      );
      await applyRefused(
        h,
        b,
        {
          ...operation(
            b,
            'body.save',
            randomUUID(),
            0,
            entryPayload(b, ago(1).toISOString(), { weightKg: 60 }),
          ),
          ownerId: a.id,
        },
        '42501',
        'a body that names another owner',
      );
      assert.deepEqual(await goals(b), [], "another member's goal list is empty");
      assert.equal((await trend(b, 'weight')).latest, null, "another member's trend is empty");
      const anonymous = await h.rpc('goal_progress_v1', {});
      assert.equal(anonymous.ok, false, 'anonymous is refused');
      const anonymousTrend = await h.rpc('body_trend_v1', { p_metric: 'weight' });
      assert.equal(anonymousTrend.ok, false, 'anonymous is refused');
      const badMetric = await rpc(a, 'body_trend_v1', { p_metric: 'weight; drop' });
      assert.equal(code(badMetric), '22023');
    },
  );

  await check(
    'goal.save: a target edit keeps a revision and never rewrites the baseline; delete leaves the measurements',
    async () => {
      const a = await fresh('goal-edit');
      await logBody(a, ago(1).toISOString(), { weightKg: 78 });
      const id = randomUUID();
      await applyOk(
        h,
        a,
        operation(a, 'goal.save', id, 0, goalPayload({ baseline: 80, target: 75 })),
      );
      await applyOk(
        h,
        a,
        operation(a, 'goal.save', id, 1, goalPayload({ baseline: 80, target: 76 })),
      );
      const [g] = await goals(a);
      assert.equal(g.revision, 2);
      assert.equal(g.target, '76');
      assert.equal(g.baseline, '80');
      assert.equal(g.progress.progress, '0.5');
      const revs = await adminRows(h, 'goal_revisions', `goal_id=eq.${id}`);
      assert.deepEqual(
        revs.map((r) => [r.revision, Number(r.snapshot.target), Number(r.snapshot.baseline)]),
        [[1, 75, 80]],
      );
      await applyOk(
        h,
        a,
        operation(
          a,
          'goal.save',
          id,
          2,
          goalPayload({ baseline: 80, target: 76, status: 'paused' }),
        ),
      );
      assert.equal((await goals(a))[0].status, 'paused', 'a paused goal keeps its progress');
      assert.equal((await goals(a))[0].progress.progress, '0.5');
      await applyOk(h, a, operation(a, 'goal.delete', id, 3, {}));
      assert.deepEqual(await goals(a), []);
      assert.equal(
        (await adminRows(h, 'body_entries', `owner_id=eq.${a.id}`)).length,
        1,
        'the measurement stays',
      );
      await applyRefused(
        h,
        a,
        operation(a, 'goal.save', id, 4, goalPayload()),
        '40001',
        'editing a deleted goal',
      );
    },
  );

  await check(
    'goal.save: maintenance and custom goals, and the type, range, date and metric checks',
    async () => {
      const a = await fresh('goal-kinds');
      await logBody(a, ago(1).toISOString(), { weightKg: 78 });
      const maintain = randomUUID();
      await applyOk(
        h,
        a,
        operation(
          a,
          'goal.save',
          maintain,
          0,
          goalPayload({
            type: 'maintenance',
            baseline: 78,
            target: 78,
            rangeMin: 77.5,
            rangeMax: 78,
          }),
        ),
      );
      const custom = randomUUID();
      await applyOk(
        h,
        a,
        operation(
          a,
          'goal.save',
          custom,
          0,
          goalPayload({ type: 'custom', metric: 'manual', baseline: 0, target: 1 }),
        ),
      );
      const list = await goals(a);
      assert.equal(
        list.find((g) => g.id === maintain).progress.state,
        'in_range',
        'the bound is inclusive',
      );
      assert.deepEqual(list.find((g) => g.id === custom).progress, { state: 'manual' });
      const start = localDate(a.timezone);
      for (const [values, why] of [
        [{ type: 'loss', target: 81 }, 'a loss target above the baseline'],
        [{ type: 'gain', target: 79 }, 'a gain target below the baseline'],
        [{ type: 'maintenance', rangeMin: null, rangeMax: null }, 'maintenance without a range'],
        [{ type: 'maintenance', rangeMin: 79, rangeMax: 78 }, 'a reversed range'],
        [{ rangeMin: 70, rangeMax: 80 }, 'a range on a loss goal'],
        [{ metric: 'max_load' }, 'a set metric on a body goal'],
        [{ type: 'custom' }, 'a custom goal with a numeric metric'],
        [{ type: 'strength', metric: 'weight' }, 'a strength goal on weight'],
        [{ startDate: start, deadline: addDays(start, -1) }, 'a target date before the start'],
        [{ name: ' ' }, 'a blank name'],
        [{ baseline: 0 }, 'a weight baseline of 0'],
        [{ exerciseId: GLOBAL_BENCH, exerciseVersion: 1 }, 'an exercise on a body goal'],
        [{ status: 'done' }, 'an unknown status'],
        [{ baselineCutoff: 'now' }, 'a cutoff that is a word'],
        [{ owner: 'x' }, 'an unknown field'],
      ])
        await applyRefused(
          h,
          a,
          operation(a, 'goal.save', randomUUID(), 0, goalPayload(values)),
          '22023',
          why,
        );
    },
  );

  // ---------------------------------------------------------------- AC42 on the server
  await check(
    'AC42: only post-baseline sets inside the window count, the 1 November set is outside the window, and a deleted or corrected baseline needs review',
    async () => {
      const a = await fresh('ac42');
      const today = localDate(a.timezone);
      // Baseline 80 x 6 eleven days ago; start ten days ago; deadline three days ago (PRD 11.2 fixture, moved to now).
      const pre = await workout(a, ago(12), [{ reps: 3, loadKg: 100 }]);
      const base = await workout(a, ago(11), [{ reps: 6, loadKg: 80 }]);
      const inWindow = await workout(a, ago(9), [
        { reps: 1, loadKg: 95, type: 'warmup' },
        { reps: 5, loadKg: 90 },
      ]);
      const late = await workout(a, ago(2), [{ reps: 2, loadKg: 100 }]);
      const baselineSet = await setRow(base.setIds[0]);
      const id = randomUUID();
      const goal = {
        type: 'strength',
        metric: 'max_load',
        exerciseId: GLOBAL_BENCH,
        exerciseVersion: 1,
        loadBasis: 'total',
        baseline: 80,
        baselineSetId: baselineSet.id,
        baselineCutoff: baselineSet.performed_at,
        startDate: addDays(today, -10),
        deadline: addDays(today, -3),
        target: 100,
      };
      await applyOk(h, a, operation(a, 'goal.save', id, 0, goalPayload(goal)));
      const progress = async () => (await goals(a)).find((g) => g.id === id).progress;
      const p = await progress();
      assert.equal(p.state, 'progress');
      assert.equal(
        p.current.value,
        '90',
        'the 100 kg before the baseline and the warm-up are ignored',
      );
      assert.equal(p.current.setId, inWindow.setIds[1]);
      assert.equal(p.progress, '0.5');
      assert.equal(p.reached, false, 'the later 100 kg does not reach the goal');
      assert.equal(p.outsideWindow.value, '100');
      assert.equal(p.outsideWindow.setId, late.setIds[0]);
      assert.notEqual(pre.setIds[0], p.current.setId);
      // Wrong load basis: refused at save, never silently counted.
      await applyRefused(
        h,
        a,
        operation(a, 'goal.save', randomUUID(), 0, goalPayload({ ...goal, loadBasis: 'per_hand' })),
        '22023',
        'a per-hand goal on a total-bar exercise',
      );
      // A baseline that does not match its set is refused.
      await applyRefused(
        h,
        a,
        operation(a, 'goal.save', randomUUID(), 0, goalPayload({ ...goal, baseline: 85 })),
        '22023',
        'a baseline that is not the set',
      );
      // Delete the baseline set: Baseline needs review, numeric progress suspended.
      const baseSession = (await adminRows(h, 'workout_sessions', `id=eq.${base.id}`))[0];
      await applyOk(
        h,
        a,
        operation(a, 'set.delete', base.id, baseSession.revision, {
          setId: baselineSet.id,
          setRevision: baselineSet.revision,
        }),
      );
      assert.deepEqual(await progress(), { state: 'baseline_needs_review' });
      // The member confirms a revised (reference) baseline: progress returns, against the denominator they chose.
      await applyOk(
        h,
        a,
        operation(
          a,
          'goal.save',
          id,
          1,
          goalPayload({ ...goal, baselineSetId: null, baseline: 85 }),
        ),
      );
      assert.equal((await progress()).progress, '0.333333');
      // Delete the in-window set: no new measurement.
      const winSession = (await adminRows(h, 'workout_sessions', `id=eq.${inWindow.id}`))[0];
      await applyOk(
        h,
        a,
        operation(a, 'set.delete', inWindow.id, winSession.revision, {
          setId: inWindow.setIds[1],
          setRevision: (await setRow(inWindow.setIds[1])).revision,
        }),
      );
      const none = await progress();
      assert.equal(none.state, 'baseline_only');
      assert.equal(none.outsideWindow.value, '100');
    },
  );

  await check(
    "AC42: a corrected baseline set needs review; a strength goal refuses assistance, another member's set and a zero load on a loaded exercise",
    async () => {
      const a = await fresh('ac42-edit');
      const b = await fresh('ac42-other');
      const base = await workout(a, ago(5), [{ reps: 6, loadKg: 80 }]);
      const baselineSet = await setRow(base.setIds[0]);
      const today = localDate(a.timezone);
      const goal = {
        type: 'strength',
        metric: 'reps',
        exerciseId: GLOBAL_BENCH,
        exerciseVersion: 1,
        loadBasis: 'total',
        fixedLoadKg: 80,
        baseline: 6,
        baselineSetId: baselineSet.id,
        baselineCutoff: baselineSet.performed_at,
        startDate: addDays(today, -4),
        target: 10,
      };
      const id = randomUUID();
      await applyOk(h, a, operation(a, 'goal.save', id, 0, goalPayload(goal)));
      assert.deepEqual((await goals(a))[0].progress, {
        state: 'baseline_only',
        outsideWindow: null,
      });
      const session = (await adminRows(h, 'workout_sessions', `id=eq.${base.id}`))[0];
      await applyOk(
        h,
        a,
        operation(a, 'set.edit', base.id, session.revision, {
          set: {
            id: baselineSet.id,
            instanceId: baselineSet.instance_id,
            reps: 7,
            loadKg: 80,
            durationSeconds: null,
            distanceMetres: null,
            rpe: null,
            rir: null,
            type: 'working',
            notes: '',
          },
          setRevision: baselineSet.revision,
        }),
      );
      assert.deepEqual(
        (await goals(a))[0].progress,
        { state: 'baseline_needs_review' },
        'the denominator never moves silently',
      );
      await applyRefused(
        h,
        b,
        operation(b, 'goal.save', randomUUID(), 0, goalPayload({ ...goal, baseline: 7 })),
        '22023',
        "another member's set as a baseline",
      );
      await applyRefused(
        h,
        a,
        operation(
          a,
          'goal.save',
          randomUUID(),
          0,
          goalPayload({ ...goal, fixedLoadKg: 0, baselineSetId: null }),
        ),
        '22023',
        'a zero fixed load on a loaded exercise',
      );
      await applyRefused(
        h,
        a,
        operation(
          a,
          'goal.save',
          randomUUID(),
          0,
          goalPayload({ ...goal, metric: 'max_load', baselineSetId: null }),
        ),
        '22023',
        'a fixed load on a max-load goal',
      );
      const assisted = randomUUID();
      await applyOk(
        h,
        a,
        operation(a, 'exercise.save', assisted, 0, {
          exercise: exerciseDraft(assisted, {
            type: 'bodyweight',
            loadBasis: 'assistance',
            name: 'MB-6 assisted dip',
          }),
        }),
      );
      await applyRefused(
        h,
        a,
        operation(
          a,
          'goal.save',
          randomUUID(),
          0,
          goalPayload({
            ...goal,
            exerciseId: assisted,
            exerciseVersion: 1,
            loadBasis: 'assistance',
            metric: 'max_load',
            fixedLoadKg: null,
            baselineSetId: null,
          }),
        ),
        '22023',
        'an assistance target',
      );
      const theirs = randomUUID();
      await applyOk(
        h,
        b,
        operation(b, 'exercise.save', theirs, 0, { exercise: exerciseDraft(theirs) }),
      );
      await applyRefused(
        h,
        a,
        operation(
          a,
          'goal.save',
          randomUUID(),
          0,
          goalPayload({ ...goal, exerciseId: theirs, exerciseVersion: 1, baselineSetId: null }),
        ),
        '22023',
        "another member's exercise",
      );
      const out = await apply(
        h,
        a,
        operation(
          a,
          'goal.save',
          randomUUID(),
          0,
          goalPayload({ ...goal, exerciseId: 'not-a-uuid', baselineSetId: null }),
        ),
      );
      assert.equal(code(out), '22023');
    },
  );
}

export const main = (options) => runPlanSuite('body', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
