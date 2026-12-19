import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brief } from './identity-harness.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';
import {
  activeMember,
  addDays,
  adminRows,
  apply,
  applyOk,
  applyRefused,
  buildProgramme,
  code,
  GLOBAL_BENCH,
  localDate,
  message,
  operation,
  prescriptionDraft,
  runPlanSuite,
} from './plans-harness.mjs';
import { assertRefusal, relinkNow, weekHolding } from './relink-harness.mjs';

// MB-2 box 2 and the schedule half of box 1 (PRD 6.2, 6.3, AC38): the shared fixture packages/domain/fixtures/
// ac38-occurrences.v1.json run against the real commands (missed Monday vs Tuesday vs unscheduled, completion up to seven
// days late, one session per occurrence, deletion resets the occurrence), then the database-only rules: concurrent
// starts and finishes, the cancelled-stays-cancelled guard, the rolling one-year horizon, archive and restore, recurrence
// edits, and the occurrence options for a start. Every account is synthetic and removed afterwards.

export const FIXTURE = join(REPO_ROOT, 'packages/domain/fixtures/ac38-occurrences.v1.json');
const DAY_MS = 86_400_000;

/** 'today', 'today-N', 'today+N' or an ISO date, as a date in `zone`. */
export function resolveDate(token, zone, now = new Date()) {
  const match = /^today(?:([+-])(\d+))?$/.exec(token);
  if (!match) return token;
  const base = localDate(zone, now);
  return match[1] ? addDays(base, (match[1] === '-' ? -1 : 1) * Number(match[2])) : base;
}
const instantOf = ({ date, time, offset }, zone) =>
  new Date(`${resolveDate(date, zone)}T${time}:00${offset}`);

export async function suite({ h, check, ids }) {
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  const a = await activeMember(h, 'schedule-a', ids);
  const b = await activeMember(h, 'schedule-b', ids);
  const read = (member, path) => h.call(path, { token: member.token });
  const schedule = async (member, from, to) => {
    const out = await h.rpc('schedule_v1', { p_from: from, p_to: to }, member.token);
    assert.equal(out.ok, true, `schedule_v1: ${brief(out)} ${message(out)}`);
    return out.data;
  };
  const sessionRow = async (id) =>
    (await adminRows(h, 'workout_sessions', `id=eq.${id}`))[0] ?? assert.fail(`no session ${id}`);
  const occurrenceRow = async (id) =>
    (await adminRows(h, 'schedule_occurrences', `id=eq.${id}`))[0] ??
    assert.fail(`no occurrence ${id}`);

  /** A programme with one day, whose first prescription supplies the exercise snapshot a session needs. */
  const planFor = async (member, options) => {
    const plan = await buildProgramme(h, member, options);
    const row = (await read(member, `/rest/v1/programmes?id=eq.${plan.programmeId}`)).data[0];
    const rx = row.days.find((d) => d.id === plan.dayId).exercises[0];
    return {
      ...plan,
      instance: { id: randomUUID(), exercise: rx.exercise, prescription: rx, skipped: false },
    };
  };
  const seedOccurrence = async (member, plan, { date, zone, status, dayId = plan.dayId }) => {
    const id = randomUUID();
    const out = await h.call('/rest/v1/schedule_occurrences', {
      method: 'POST',
      admin: true,
      body: {
        id,
        owner_id: member.id,
        programme_id: plan.programmeId,
        day_id: dayId,
        local_date: date,
        timezone: zone,
        status,
      },
    });
    assert.equal(out.ok, true, `seeding an occurrence: ${brief(out)}`);
    return id;
  };
  const startOp = (member, plan, { sessionId, startedAt, zone, occurrenceId }) => {
    const session = {
      id: sessionId,
      ownerId: member.id,
      name: 'Chest day',
      programmeId: plan.programmeId,
      dayId: plan.dayId,
      occurrenceId: occurrenceId ?? null,
      status: 'in_progress',
      startedAt: startedAt.toISOString(),
      localDate: localDate(zone, startedAt),
      timezone: zone,
      sets: [],
      instances: [plan.instance],
      pauses: [],
    };
    const payload = { session };
    return { session, payload, occurrenceId };
  };
  const startSession = async (member, plan, args) => {
    const { payload } = startOp(member, plan, args);
    if (args.occurrenceId)
      payload.occurrenceRevision = (await occurrenceRow(args.occurrenceId)).revision;
    return apply(h, member, operation(member, 'session.create', args.sessionId, 0, payload));
  };
  const finishSession = async (member, plan, sessionId, status = 'completed') => {
    let row = await sessionRow(sessionId);
    if (status === 'completed') {
      const performedAt = new Date(Date.parse(row.started_at) + 5 * 60_000).toISOString();
      const op = operation(member, 'set.commit', sessionId, row.revision, {});
      op.payload = {
        set: {
          id: randomUUID(),
          mutationId: op.id,
          instanceId: plan.instance.id,
          reps: 8,
          loadKg: 60,
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          rir: null,
          type: 'working',
          notes: '',
          performedAt,
          deletedAt: null,
        },
      };
      await applyOk(h, member, op);
      row = await sessionRow(sessionId);
    }
    const endedAt = new Date(Date.parse(row.started_at) + 30 * 60_000).toISOString();
    return apply(
      h,
      member,
      operation(member, 'session.finish', sessionId, row.revision, { status, endedAt, notes: '' }),
    );
  };
  const simpleOp = async (member, kind, sessionId) => {
    const row = await sessionRow(sessionId);
    return apply(h, member, operation(member, kind, sessionId, row.revision, {}));
  };

  // ---------------------------------------------------------- the shared AC38 fixture
  for (const scenario of fixture.scenarios) {
    await check(`AC38 fixture: ${scenario.id}`, async () => {
      const zone = scenario.zone;
      // Adherence counts every occurrence of the member, so a relink scenario (which asserts week counts) gets a member of its own.
      const m = scenario.id.startsWith('relink-')
        ? await activeMember(h, `relink-${scenario.id}`.slice(0, 40), ids)
        : a;
      const plan = await planFor(m);
      const occurrences = new Map();
      for (const o of scenario.occurrences)
        occurrences.set(
          o.key,
          await seedOccurrence(m, plan, {
            date: resolveDate(o.date, zone),
            zone,
            status: o.status,
          }),
        );
      const sessions = new Map();
      const sessionId = (key) => {
        if (!sessions.has(key)) sessions.set(key, randomUUID());
        return sessions.get(key);
      };
      const dates = scenario.occurrences.map((o) => resolveDate(o.date, zone)).sort();
      for (const [index, step] of scenario.steps.entries()) {
        const where = `${scenario.id} step ${index + 1} (${step.do} ${step.session})`;
        let out;
        if (step.do === 'start') {
          const occurrenceId = step.occurrence === null ? null : occurrences.get(step.occurrence);
          out = await startSession(m, plan, {
            sessionId: sessionId(step.session),
            startedAt: instantOf(step.at, zone),
            zone,
            occurrenceId,
          });
        } else if (step.do === 'finish')
          out = await finishSession(m, plan, sessionId(step.session));
        else if (step.do === 'discard')
          out = await finishSession(m, plan, sessionId(step.session), 'discarded');
        else if (step.do === 'delete')
          out = await simpleOp(m, 'session.delete', sessionId(step.session));
        else if (step.do === 'restore')
          out = await simpleOp(m, 'session.restore', sessionId(step.session));
        else if (step.do === 'relink')
          out = await relinkNow(h, m, sessionId(step.session), occurrences.get(step.to));
        else assert.fail(`unknown step ${step.do}`);
        assert.equal(
          out.ok,
          step.expect === 'ok',
          `${where}: expected ${step.expect}, got ${brief(out)} ${message(out)}`,
        );
        if (step.do === 'relink') {
          // AP-2.relink: a conflict is 40001 (HTTP 409), a refusal 22023 or 42501; the weeks are the server's own recomputation.
          if (step.expect === 'conflict') assertRefusal(out, '40001', 'occurrence-occupied', where);
          if (step.expect === 'refused')
            assert.ok(['22023', '42501'].includes(code(out)), `${where}: ${code(out)}`);
          for (const want of step.weeks ?? []) {
            const day = resolveDate(scenario.occurrences.find((o) => o.key === want.of).date, zone);
            const week = weekHolding(out.data, day);
            assert.deepEqual(
              { completed: week.adherence?.completed ?? 0, due: week.adherence?.due ?? 0 },
              { completed: want.completed, due: want.due },
              `${where}: week of ${want.of} (${JSON.stringify(week)})`,
            );
          }
        }
        if (!out.ok && step.do !== 'relink') {
          assert.ok(['40001', '22023', '42501'].includes(code(out)), `${where}: ${code(out)}`);
          if (step.do === 'restore')
            assert.match(message(out), /no longer available|window/i, where);
        }
        if (step.after) {
          const from = addDays(dates[0], -1);
          const to = addDays(dates.at(-1), 1);
          const rows = await schedule(m, from, to);
          for (const [key, want] of Object.entries(step.after)) {
            const row =
              rows.find((r) => r.id === occurrences.get(key)) ??
              assert.fail(`${where}: ${key} missing from schedule_v1`);
            if ('status' in want) assert.equal(row.status, want.status, `${where}: ${key} status`);
            if ('completed' in want)
              assert.equal(
                row.status === 'completed',
                want.completed,
                `${where}: ${key} completed`,
              );
            if ('late' in want) assert.equal(row.completedLate, want.late, `${where}: ${key} late`);
            if ('session' in want)
              assert.equal(
                row.sessionId,
                want.session === null ? null : sessionId(want.session),
                `${where}: ${key} session`,
              );
          }
        }
      }
    });
  }

  // ------------------------------------------------------------ database-only rules
  await check(
    'one session per occurrence under concurrency: exactly one of two simultaneous starts wins',
    async () => {
      const plan = await planFor(a);
      const zone = 'Asia/Kolkata';
      const occ = await seedOccurrence(a, plan, {
        date: addDays(localDate(zone), -1),
        zone,
        status: 'missed',
      });
      const now = new Date(Date.now() - 60_000);
      const tries = await Promise.all(
        [randomUUID(), randomUUID(), randomUUID()].map((sessionId) =>
          startSession(a, plan, { sessionId, startedAt: now, zone, occurrenceId: occ }),
        ),
      );
      assert.equal(tries.filter((t) => t.ok).length, 1, tries.map((t) => brief(t)).join(' | '));
      for (const t of tries.filter((x) => !x.ok)) assert.equal(code(t), '40001');
      const holders = (await adminRows(h, 'workout_sessions', `occurrence_id=eq.${occ}`)).filter(
        (s) => s.status === 'in_progress',
      );
      assert.equal(holders.length, 1);
      assert.equal((await occurrenceRow(occ)).session_id, holders[0].id);
      await finishSession(a, plan, holders[0].id, 'discarded');
    },
  );
  await check(
    'simultaneous finishes of one session: one wins, the other conflicts, the occurrence completes once',
    async () => {
      const plan = await planFor(a);
      const zone = 'Asia/Kolkata';
      const occ = await seedOccurrence(a, plan, { date: localDate(zone), zone, status: 'pending' });
      const sessionId = randomUUID();
      assert.equal(
        (
          await startSession(a, plan, {
            sessionId,
            startedAt: new Date(Date.now() - 120_000),
            zone,
            occurrenceId: occ,
          })
        ).ok,
        true,
      );
      const row = await sessionRow(sessionId);
      const op = operation(a, 'set.commit', sessionId, row.revision, {});
      op.payload = {
        set: {
          id: randomUUID(),
          mutationId: op.id,
          instanceId: plan.instance.id,
          reps: 5,
          loadKg: 50,
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          rir: null,
          type: 'working',
          notes: '',
          performedAt: new Date(Date.now() - 60_000).toISOString(),
          deletedAt: null,
        },
      };
      await applyOk(h, a, op);
      const revision = (await sessionRow(sessionId)).revision;
      const finish = () =>
        apply(
          h,
          a,
          operation(a, 'session.finish', sessionId, revision, {
            status: 'completed',
            endedAt: new Date().toISOString(),
            notes: '',
          }),
        );
      const results = await Promise.all([finish(), finish(), finish()]);
      assert.equal(results.filter((r) => r.ok).length, 1, results.map((r) => brief(r)).join(' | '));
      for (const r of results.filter((x) => !x.ok)) assert.equal(code(r), '40001');
      const occurrence = await occurrenceRow(occ);
      assert.deepEqual([occurrence.status, occurrence.session_id], ['completed', sessionId]);
      const completed = (await adminRows(h, 'workout_sessions', `occurrence_id=eq.${occ}`)).filter(
        (s) => s.status === 'completed' && !s.deleted_at,
      );
      assert.equal(completed.length, 1);
    },
  );
  await check(
    'a second completed session cannot link to a completed occurrence even if written directly',
    async () => {
      const plan = await planFor(a);
      const zone = 'Asia/Kolkata';
      const occ = await seedOccurrence(a, plan, { date: localDate(zone), zone, status: 'pending' });
      const first = randomUUID();
      await startSession(a, plan, {
        sessionId: first,
        startedAt: new Date(Date.now() - 120_000),
        zone,
        occurrenceId: occ,
      });
      assert.equal((await finishSession(a, plan, first)).ok, true);
      const second = randomUUID();
      const clash = await h.call('/rest/v1/workout_sessions', {
        method: 'POST',
        admin: true,
        body: {
          id: second,
          owner_id: a.id,
          name: 'Clash',
          programme_id: plan.programmeId,
          day_id: plan.dayId,
          occurrence_id: occ,
          started_at: new Date().toISOString(),
          local_date: localDate(zone),
          timezone: zone,
          status: 'completed',
          ended_at: new Date().toISOString(),
          instances: [plan.instance],
        },
      });
      assert.equal(
        clash.ok,
        false,
        'the unique index refuses two completed sessions for one occurrence',
      );
    },
  );
  await check(
    'a cancelled occurrence cannot be revived or completed, even by a service-role write',
    async () => {
      const plan = await planFor(a);
      const zone = 'Asia/Kolkata';
      const occ = await seedOccurrence(a, plan, {
        date: localDate(zone),
        zone,
        status: 'cancelled',
      });
      for (const status of ['pending', 'missed', 'completed']) {
        const out = await h.call(`/rest/v1/schedule_occurrences?id=eq.${occ}`, {
          method: 'PATCH',
          admin: true,
          body: { status },
        });
        assert.equal(out.ok, false, `cancelled -> ${status} is refused`);
      }
      assert.equal((await occurrenceRow(occ)).status, 'cancelled');
      const live = await seedOccurrence(a, plan, {
        date: addDays(localDate(zone), 3),
        zone,
        status: 'pending',
      });
      const bad = await h.call(`/rest/v1/schedule_occurrences?id=eq.${live}`, {
        method: 'PATCH',
        admin: true,
        body: { status: 'completed' },
      });
      assert.equal(bad.ok, false, 'completed needs a session');
      const ok = await h.call(`/rest/v1/schedule_occurrences?id=eq.${live}`, {
        method: 'PATCH',
        admin: true,
        body: { status: 'cancelled' },
      });
      assert.equal(ok.ok, true, 'pending -> cancelled is allowed');
      // an occurrence a running workout holds cannot be cancelled underneath it
      const held = await seedOccurrence(a, plan, {
        date: addDays(localDate(zone), -1),
        zone,
        status: 'missed',
      });
      const sessionId = randomUUID();
      const started = await startSession(a, plan, {
        sessionId,
        startedAt: new Date(Date.now() - 60_000),
        zone,
        occurrenceId: held,
      });
      assert.equal(started.ok, true, `${brief(started)} ${message(started)}`);
      const cancelHeld = await h.call(`/rest/v1/schedule_occurrences?id=eq.${held}`, {
        method: 'PATCH',
        admin: true,
        body: { status: 'cancelled' },
      });
      assert.equal(cancelHeld.ok, false, 'a held occurrence is not cancelled');
      assert.equal((await occurrenceRow(held)).session_id, sessionId);
      await finishSession(a, plan, sessionId, 'discarded');
    },
  );
  await check(
    'another member cannot start against, read or schedule the first member occurrences',
    async () => {
      const plan = await planFor(a);
      const zone = 'Asia/Kolkata';
      const occ = await seedOccurrence(a, plan, { date: localDate(zone), zone, status: 'pending' });
      const bPlan = await planFor(b);
      const out = await startSession(b, bPlan, {
        sessionId: randomUUID(),
        startedAt: new Date(Date.now() - 60_000),
        zone,
        occurrenceId: occ,
      });
      assert.equal(out.ok, false);
      assert.equal(code(out), '40001');
      assert.equal((await occurrenceRow(occ)).session_id, null, "A's occurrence is untouched");
      assert.deepEqual(
        (await schedule(b, addDays(localDate(zone), -2), addDays(localDate(zone), 2))).filter(
          (r) => r.id === occ,
        ),
        [],
      );
      assert.equal((await read(b, `/rest/v1/schedule_occurrences?id=eq.${occ}`)).data.length, 0);
      const scheduled = await h.rpc(
        'schedule_programme_v1',
        {
          p_id: plan.programmeId,
          p_version: plan.revision,
          p_effective: localDate(zone),
          p_timezone: zone,
        },
        b.token,
      );
      assert.equal(scheduled.ok, false);
      assert.equal(code(scheduled), '42501');
      assert.equal(
        (await h.rpc('occurrence_options_v1', {}, b.token)).data.filter((r) => r.id === occ).length,
        0,
      );
    },
  );
  await check('a start in the future is refused whatever the occurrence', async () => {
    const plan = await planFor(a);
    const out = await startSession(a, plan, {
      sessionId: randomUUID(),
      startedAt: new Date(Date.now() + 3 * DAY_MS),
      zone: 'Asia/Kolkata',
      occurrenceId: null,
    });
    assert.equal(out.ok, false);
    assert.equal(code(out), '22023');
    assert.match(message(out), /future/i);
  });
  await check(
    'the options for a start are today and missed occurrences up to seven days overdue, never future, cancelled or taken',
    async () => {
      const plan = await planFor(a);
      const zone = 'Asia/Kolkata';
      const today = localDate(zone);
      const seeded = {};
      for (const [key, offset, status] of [
        ['d8', -8, 'missed'],
        ['d7', -7, 'missed'],
        ['d2', -2, 'missed'],
        ['d0', 0, 'pending'],
        ['dp1', 1, 'pending'],
        ['dc', -3, 'cancelled'],
      ])
        seeded[key] = await seedOccurrence(a, plan, { date: addDays(today, offset), zone, status });
      const taken = await seedOccurrence(a, plan, {
        date: addDays(today, -4),
        zone,
        status: 'missed',
      });
      const sessionId = randomUUID();
      assert.equal(
        (
          await startSession(a, plan, {
            sessionId,
            startedAt: new Date(Date.now() - 60_000),
            zone,
            occurrenceId: taken,
          })
        ).ok,
        true,
      );
      const options = await h.rpc('occurrence_options_v1', {}, a.token);
      assert.equal(options.ok, true, brief(options));
      const offered = options.data
        .filter((r) => Object.values(seeded).includes(r.id) || r.id === taken)
        .map((r) => r.id);
      assert.deepEqual(new Set(offered), new Set([seeded.d7, seeded.d2, seeded.d0]));
      const byId = new Map(options.data.map((r) => [r.id, r]));
      assert.equal(byId.get(seeded.d0).offer, 'today');
      assert.equal(byId.get(seeded.d2).offer, 'missed');
      const yesterday = await h.rpc(
        'occurrence_options_v1',
        { p_at: new Date(Date.now() - 2 * DAY_MS).toISOString() },
        a.token,
      );
      assert.ok(
        yesterday.data.some((r) => r.id === seeded.d8),
        'an earlier start time offers earlier occurrences',
      );
      await finishSession(a, plan, sessionId, 'discarded');
    },
  );
  await check(
    'a pending occurrence in the past reads as missed, and the missed day keeps its place',
    async () => {
      const plan = await planFor(a);
      const zone = 'Asia/Kolkata';
      const date = addDays(localDate(zone), -2);
      const occ = await seedOccurrence(a, plan, { date, zone, status: 'pending' });
      const row = (await schedule(a, date, date)).find((r) => r.id === occ);
      assert.equal(row.status, 'missed');
      assert.equal(row.sessionId, null);
    },
  );
  await check(
    'scheduling covers a rolling year, is idempotent, and archiving cancels the future but not history or a reservation',
    async () => {
      const zone = 'Asia/Kolkata';
      const today = localDate(zone);
      const plan = await planFor(a, { day: { weekdays: [0, 1, 2, 3, 4, 5, 6] } });
      const scheduled = await h.rpc(
        'schedule_programme_v1',
        { p_id: plan.programmeId, p_version: plan.revision, p_effective: today, p_timezone: zone },
        a.token,
      );
      assert.equal(scheduled.ok, true, brief(scheduled));
      const all = () =>
        adminRows(
          h,
          'schedule_occurrences',
          `programme_id=eq.${plan.programmeId}&order=local_date`,
        );
      let rows = await all();
      assert.equal(rows.length, 367, 'today through today + 366');
      assert.equal(rows[0].local_date, today);
      assert.equal(rows.at(-1).local_date, addDays(today, 366));
      assert.ok(rows.every((r) => r.status === 'pending' && r.timezone === zone));
      assert.equal((await h.rpc('refresh_schedules_v1', {}, a.token)).ok, true);
      assert.equal((await all()).length, 367, 'a second refresh adds nothing');
      // reserve tomorrow's occurrence with an active session, and complete none
      const reserved = rows.find((r) => r.local_date === addDays(today, 1));
      assert.equal(
        (
          await startSession(a, plan, {
            sessionId: randomUUID(),
            startedAt: new Date(Date.now() - 60_000),
            zone,
            occurrenceId: reserved.id,
          })
        ).ok,
        false,
        'tomorrow is not yet eligible',
      );
      const todays = rows.find((r) => r.local_date === today);
      const sessionId = randomUUID();
      assert.equal(
        (
          await startSession(a, plan, {
            sessionId,
            startedAt: new Date(Date.now() - 60_000),
            zone,
            occurrenceId: todays.id,
          })
        ).ok,
        true,
      );
      const archived = await applyOk(
        h,
        a,
        operation(a, 'programme.archive', plan.programmeId, plan.revision, {}),
      );
      rows = await all();
      const byDate = new Map(rows.map((r) => [r.local_date, r]));
      assert.equal(
        byDate.get(today).status,
        'pending',
        "today's reserved occurrence is not cancelled",
      );
      assert.equal(byDate.get(today).session_id, sessionId);
      assert.ok(
        rows.filter((r) => r.local_date > today).every((r) => r.status === 'cancelled'),
        'every later occurrence is cancelled',
      );
      assert.equal(rows.length, 367, 'nothing is deleted');
      assert.equal((await h.rpc('refresh_schedules_v1', {}, a.token)).ok, true);
      assert.equal(
        (await all()).filter((r) => r.status === 'pending').length,
        1,
        'a refresh does not bring an archived programme back',
      );
      const restored = await applyOk(
        h,
        a,
        operation(a, 'programme.restore', plan.programmeId, archived.revision, {}),
      );
      assert.equal((await h.rpc('refresh_schedules_v1', {}, a.token)).ok, true);
      rows = await all();
      assert.equal(
        rows.filter((r) => r.status === 'pending').length,
        1,
        'restore does not silently recreate cancelled schedules',
      );
      assert.equal(
        rows.filter((r) => r.local_date > today && r.status === 'cancelled').length,
        366,
      );
      assert.equal(
        (await adminRows(h, 'programme_schedules', `programme_id=eq.${plan.programmeId}`)).length,
        0,
        'the schedule must be set again',
      );
      const again = await h.rpc(
        'schedule_programme_v1',
        {
          p_id: plan.programmeId,
          p_version: restored.revision,
          p_effective: addDays(today, 1),
          p_timezone: zone,
        },
        a.token,
      );
      assert.equal(again.ok, true, brief(again));
      assert.equal(
        (await all()).filter((r) => r.status === 'pending' && r.local_date > today).length,
        366,
        'scheduling again creates fresh occurrences',
      );
      const finished = await finishSession(a, plan, sessionId);
      assert.equal(finished.ok, true, `${brief(finished)} ${message(finished)}`);
      const today2 = await occurrenceRow(todays.id);
      assert.deepEqual(
        [today2.status, today2.session_id],
        ['completed', sessionId],
        'the workout started before the archive still completes its occurrence',
      );
    },
  );
  await check(
    'recurrence edits change only future pending occurrences, and a removed day still resolves in the schedule',
    async () => {
      const zone = 'Asia/Kolkata';
      const today = localDate(zone);
      const plan = await planFor(a, { day: { weekdays: [0, 1, 2, 3, 4, 5, 6] } });
      let revision = plan.revision;
      assert.equal(
        (
          await h.rpc(
            'schedule_programme_v1',
            { p_id: plan.programmeId, p_version: revision, p_effective: today, p_timezone: zone },
            a.token,
          )
        ).ok,
        true,
      );
      const all = () =>
        adminRows(
          h,
          'schedule_occurrences',
          `programme_id=eq.${plan.programmeId}&day_id=eq.${plan.dayId}&order=local_date`,
        );
      const past = await seedOccurrence(a, plan, {
        date: addDays(today, -3),
        zone,
        status: 'missed',
      });
      const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
      // an overdue pending occurrence on a weekday the edits below drop: history, so it must stay as it is
      const overdueDate = [4, 5, 6, 7]
        .map((back) => addDays(today, -back))
        .find((date) => ![1, 3].includes(weekday(date)));
      const overdue = await seedOccurrence(a, plan, {
        date: overdueDate,
        zone,
        status: 'pending',
      });
      const edit = async (kind, payload) => {
        const out = await applyOk(h, a, operation(a, kind, plan.programmeId, revision, payload));
        revision = out.revision;
      };
      await edit('day.save', {
        day: { id: plan.dayId, name: 'Chest day', notes: '', weekdays: [1] },
      });
      let rows = await all();
      const live = rows.filter((r) => r.status !== 'cancelled' && r.local_date >= today);
      assert.ok(
        live.length >= 52 && live.every((r) => weekday(r.local_date) === 1),
        'only Mondays stay pending',
      );
      assert.equal((await occurrenceRow(past)).status, 'missed', 'history is untouched');
      assert.equal(
        (await occurrenceRow(overdue)).status,
        'missed',
        'an overdue pending occurrence on a dropped weekday is history (the refresh marks it missed), not cancelled',
      );
      await edit('day.save', {
        day: { id: plan.dayId, name: 'Chest day', notes: '', weekdays: [1, 3] },
      });
      rows = await all();
      const live2 = rows.filter((r) => r.status !== 'cancelled' && r.local_date >= today);
      assert.ok(
        live2.every((r) => [1, 3].includes(weekday(r.local_date))) && live2.length > live.length,
        'Wednesdays are added back',
      );
      assert.equal(
        new Set(live2.map((r) => r.local_date)).size,
        live2.length,
        'no duplicate occurrence for a date',
      );
      await edit('day.remove', { dayId: plan.dayId });
      rows = await all();
      assert.equal(
        rows.filter((r) => r.status !== 'cancelled' && r.local_date >= today).length,
        0,
        'a removed day has no future pending occurrences',
      );
      const view = (await schedule(a, addDays(today, -3), addDays(today, -3))).find(
        (r) => r.id === past,
      );
      assert.equal(view.dayRemoved, true);
      assert.equal(
        view.dayName,
        'Chest day',
        'the removed day is named from the programme history',
      );
      assert.equal(view.status, 'missed');
    },
  );
  await check(
    'the legacy whole-programme save also reconciles future occurrences with the changed days',
    async () => {
      const zone = 'Asia/Kolkata';
      const today = localDate(zone);
      const plan = await planFor(a, { day: { weekdays: [0, 1, 2, 3, 4, 5, 6] } });
      assert.equal(
        (
          await h.rpc(
            'schedule_programme_v1',
            {
              p_id: plan.programmeId,
              p_version: plan.revision,
              p_effective: today,
              p_timezone: zone,
            },
            a.token,
          )
        ).ok,
        true,
      );
      const row = (await read(a, `/rest/v1/programmes?id=eq.${plan.programmeId}`)).data[0];
      const days = row.days.map((d) => ({ ...d, weekdays: [5] }));
      await applyOk(
        h,
        a,
        operation(a, 'programme.save', plan.programmeId, row.version, {
          programme: {
            id: plan.programmeId,
            name: row.name,
            description: '',
            days,
            archived: false,
            current: false,
            createdAt: row.created_at,
          },
        }),
      );
      const live = (
        await adminRows(
          h,
          'schedule_occurrences',
          `programme_id=eq.${plan.programmeId}&order=local_date`,
        )
      ).filter((r) => r.status !== 'cancelled');
      assert.ok(
        live.length > 40 &&
          live.every((r) => new Date(`${r.local_date}T00:00:00Z`).getUTCDay() === 5),
      );
    },
  );
  await check(
    'an archived programme offers no occurrence to start, and restoring it offers its recent missed days again',
    async () => {
      const zone = 'Asia/Kolkata';
      const today = localDate(zone);
      const plan = await planFor(a);
      const missed = await seedOccurrence(a, plan, {
        date: addDays(today, -2),
        zone,
        status: 'missed',
      });
      const overdue = await seedOccurrence(a, plan, {
        date: addDays(today, -3),
        zone,
        status: 'pending',
      });
      const offered = async () =>
        (await h.rpc('occurrence_options_v1', {}, a.token)).data.some((r) => r.id === missed);
      assert.equal(await offered(), true, 'a live programme offers its missed occurrence');
      const archived = await applyOk(
        h,
        a,
        operation(a, 'programme.archive', plan.programmeId, plan.revision, {}),
      );
      assert.equal(await offered(), false, 'an archived programme offers nothing');
      assert.equal(
        (await occurrenceRow(overdue)).status,
        'pending',
        'archiving cancels future occurrences only, not an overdue one that is history',
      );
      await applyOk(
        h,
        a,
        operation(a, 'programme.restore', plan.programmeId, archived.revision, {}),
      );
      assert.equal(await offered(), true, 'restoring the plan brings its recent missed day back');
    },
  );
  await check(
    'a day emptied of exercises stops being scheduled, and its first exercise schedules it again',
    async () => {
      const zone = 'Asia/Kolkata';
      const today = localDate(zone);
      const plan = await planFor(a, { day: { weekdays: [0, 1, 2, 3, 4, 5, 6] } });
      assert.equal(
        (
          await h.rpc(
            'schedule_programme_v1',
            {
              p_id: plan.programmeId,
              p_version: plan.revision,
              p_effective: today,
              p_timezone: zone,
            },
            a.token,
          )
        ).ok,
        true,
      );
      const live = async () =>
        (
          await adminRows(
            h,
            'schedule_occurrences',
            `programme_id=eq.${plan.programmeId}&status=eq.pending`,
          )
        ).length;
      assert.equal(await live(), 367);
      const removed = await applyOk(
        h,
        a,
        operation(a, 'prescription.remove', plan.programmeId, plan.revision, {
          dayId: plan.dayId,
          prescriptionId: plan.prescriptionIds[0],
        }),
      );
      assert.equal(await live(), 0, 'no workout to do, so nothing is scheduled');
      await applyOk(
        h,
        a,
        operation(a, 'prescription.save', plan.programmeId, removed.revision, {
          dayId: plan.dayId,
          prescription: prescriptionDraft(randomUUID(), GLOBAL_BENCH),
        }),
      );
      assert.equal(await live(), 367, 'the day is scheduled again');
    },
  );
  await check(
    'a late completion is judged on the start date in the occurrence zone, not the zone the session recorded',
    async () => {
      const plan = await planFor(a);
      const occurrenceZone = 'Asia/Kolkata';
      const sessionZone = 'Pacific/Honolulu';
      const planned = addDays(localDate(occurrenceZone), -4);
      const occ = await seedOccurrence(a, plan, {
        date: planned,
        zone: occurrenceZone,
        status: 'missed',
      });
      // 02:00 the day after in Kolkata is 10:30 on the planned day in Honolulu
      const startedAt = new Date(`${addDays(planned, 1)}T02:00:00+05:30`);
      const sessionId = randomUUID();
      const started = await startSession(a, plan, {
        sessionId,
        startedAt,
        zone: sessionZone,
        occurrenceId: occ,
      });
      assert.equal(started.ok, true, `${brief(started)} ${message(started)}`);
      const finished = await finishSession(a, plan, sessionId);
      assert.equal(finished.ok, true, `${brief(finished)} ${message(finished)}`);
      const view = (await schedule(a, planned, planned)).find((r) => r.id === occ);
      assert.equal(view.status, 'completed');
      assert.equal(view.completedLate, true);
      assert.equal(view.sessionLocalDate, addDays(planned, 1));
    },
  );
  await check('the schedule read returns the member own range only and is bounded', async () => {
    const zone = 'Asia/Kolkata';
    const today = localDate(zone);
    assert.equal(
      (await h.rpc('schedule_v1', { p_from: addDays(today, 5), p_to: addDays(today, 1) }, a.token))
        .ok,
      false,
      'from after to',
    );
    assert.equal(
      (await h.rpc('schedule_v1', { p_from: today, p_to: addDays(today, 800) }, a.token)).ok,
      false,
      'more than 400 days',
    );
    assert.equal(
      (await h.rpc('schedule_v1', { p_from: today, p_to: addDays(today, 3) }, undefined)).ok,
      false,
      'anonymous',
    );
    const mine = await schedule(a, addDays(today, -400), addDays(today, 0));
    const theirs = await schedule(b, addDays(today, -400), addDays(today, 0));
    assert.ok(mine.length > 0);
    assert.equal(mine.filter((r) => theirs.some((t) => t.id === r.id)).length, 0);
    assert.deepEqual(Object.keys(mine[0]).sort(), [
      'completedLate',
      'date',
      'dayId',
      'dayName',
      'dayRemoved',
      'id',
      'programmeId',
      'programmeName',
      'revision',
      'sessionId',
      'sessionLocalDate',
      'status',
      'timezone',
    ]);
  });
}

export const main = (options) => runPlanSuite('schedule', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
