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
  code,
  localDate,
  message,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';
import {
  assertRefusal,
  relinkNow,
  relinkOperation,
  weekHolding,
  workoutKit,
} from './relink-harness.mjs';

// AP-2.relink (PRD 6.3, 20.3, AC38): session.relink on the real command. A valid move, an ineligible day, an occupied day (a 40001
// conflict with review choices), stale revisions, concurrent commands, another member's rows, a replayed command and malformed
// payloads. The shared AC38 fixture's relink scenarios run in verify-schedule.mjs. Every account is synthetic and removed afterwards.

const ZONE = 'Asia/Kolkata';
// Monday 12 and Tuesday 13 October 2026 and the week before: all in the past, so every day is due.
const D = {
  pmon: '2026-10-05',
  ptue: '2026-10-06',
  mon: '2026-10-12',
  tue: '2026-10-13',
  wed: '2026-10-14',
};
const at = (date, time = '07:30') => new Date(`${date}T${time}:00+05:30`);

export async function suite({ h, check, ids }) {
  const a = await activeMember(h, 'relink-a', ids);
  const b = await activeMember(h, 'relink-b', ids);
  const freshKit = async (label) => {
    const member = await activeMember(h, label, ids);
    return { member, ...workoutKit(h, member) };
  };
  const unchanged = async (kit, sessionIds, occurrenceIds, before) => {
    const now = {
      sessions: await Promise.all(sessionIds.map(kit.sessionRow)),
      occurrences: await Promise.all(occurrenceIds.map(kit.occurrenceRow)),
    };
    assert.deepEqual(now, before, 'a refused command changes nothing');
  };
  const snapshot = async (kit, sessionIds, occurrenceIds) => ({
    sessions: await Promise.all(sessionIds.map(kit.sessionRow)),
    occurrences: await Promise.all(occurrenceIds.map(kit.occurrenceRow)),
  });

  await check(
    'a valid relink moves the workout, resets the old day, completes the new one and returns both weeks',
    async () => {
      const k = await freshKit('relink-valid');
      const plan = await k.planFor();
      const pmon = await k.seedOccurrence(plan, { date: D.pmon });
      const ptue = await k.seedOccurrence(plan, { date: D.ptue });
      const mon = await k.seedOccurrence(plan, { date: D.mon });
      const tue = await k.seedOccurrence(plan, { date: D.tue });
      const s1 = await k.finished(plan, { startedAt: at(D.tue), occurrenceId: ptue });
      const before = await k.sessionRow(s1);
      const oldRev = (await k.occurrenceRow(ptue)).revision;
      const newRev = (await k.occurrenceRow(tue)).revision;
      const out = await relinkNow(h, k.member, s1, tue);
      assert.equal(out.ok, true, `${brief(out)} ${message(out)}`);
      assert.deepEqual(Object.keys(out.data).sort(), [
        'fromOccurrenceId',
        'id',
        'revision',
        'toOccurrenceId',
        'weeks',
      ]);
      assert.equal(out.data.id, s1);
      assert.equal(out.data.revision, before.revision + 1);
      assert.equal(out.data.fromOccurrenceId, ptue);
      assert.equal(out.data.toOccurrenceId, tue);
      // Both weeks, Monday to Sunday, recomputed: last week lost its completion, this week gained one.
      assert.equal(out.data.weeks.length, 2);
      assert.deepEqual(weekHolding(out.data, D.ptue), {
        from: D.pmon,
        to: addDays(D.pmon, 6),
        adherence: { completed: 0, due: 2, percent: '0' },
      });
      assert.deepEqual(weekHolding(out.data, D.tue), {
        from: D.mon,
        to: addDays(D.mon, 6),
        adherence: { completed: 1, due: 2, percent: '50' },
      });
      const [oldRow, newRow, session] = await Promise.all([
        k.occurrenceRow(ptue),
        k.occurrenceRow(tue),
        k.sessionRow(s1),
      ]);
      assert.deepEqual(
        [oldRow.status, oldRow.session_id, oldRow.revision],
        ['missed', null, oldRev + 1],
      );
      assert.deepEqual(
        [newRow.status, newRow.session_id, newRow.revision],
        ['completed', s1, newRev + 1],
      );
      assert.equal(session.occurrence_id, tue);
      assert.equal(session.revision, before.revision + 1);
      // The workout follows the day it now counts toward, and nothing else about it moves.
      assert.equal(session.day_id, newRow.day_id);
      assert.equal(session.programme_id, newRow.programme_id);
      for (const field of ['started_at', 'ended_at', 'local_date', 'status', 'name', 'deleted_at'])
        assert.deepEqual(session[field], before[field], field);
      assert.equal(
        (await adminRows(h, 'performed_sets', `session_id=eq.${s1}&deleted_at=is.null`)).length,
        1,
        'the sets are untouched',
      );
      const revisions = await adminRows(
        h,
        'workout_revisions',
        `session_id=eq.${s1}&revision=eq.${before.revision}`,
      );
      assert.equal(revisions.length, 1, 'the revision before the move is kept');
      assert.equal(revisions[0].snapshot.occurrence_id, ptue);
      // The members' own reads agree with the server's recomputation.
      const summary = await h.rpc(
        'training_summary_v1',
        { p_from: D.mon, p_to: addDays(D.mon, 6) },
        k.member.token,
      );
      assert.equal(summary.ok, true, brief(summary));
      assert.deepEqual(summary.data.adherence, { completed: 1, due: 2, percent: '50' });
      // Untouched days stay untouched.
      for (const untouched of [pmon, mon])
        assert.equal((await k.occurrenceRow(untouched)).session_id, null);
      // Moved to a day of another programme, the workout follows that programme and day (session.create requires them to match).
      const plan2 = await k.planFor({ name: 'second programme' });
      const other = await k.seedOccurrence(plan2, { date: D.tue });
      const hop = await relinkNow(h, k.member, s1, other);
      assert.equal(hop.ok, true, `${brief(hop)} ${message(hop)}`);
      const followed = await k.sessionRow(s1);
      assert.deepEqual(
        [followed.programme_id, followed.day_id, followed.occurrence_id],
        [plan2.programmeId, plan2.dayId, other],
      );
    },
  );

  await check(
    'moving within one week returns that week once; a workout with no day can be given one',
    async () => {
      const k = await freshKit('relink-oneweek');
      const plan = await k.planFor();
      const mon = await k.seedOccurrence(plan, { date: D.mon });
      const tue = await k.seedOccurrence(plan, { date: D.tue });
      const s1 = await k.finished(plan, { startedAt: at(D.tue), occurrenceId: mon });
      const moved = await relinkNow(h, k.member, s1, tue);
      assert.equal(moved.ok, true, `${brief(moved)} ${message(moved)}`);
      assert.equal(moved.data.weeks.length, 1);
      assert.deepEqual(moved.data.weeks[0].adherence, { completed: 1, due: 2, percent: '50' });
      const s2 = await k.finished(plan, { startedAt: at(D.tue, '18:00') });
      assert.equal((await k.sessionRow(s2)).occurrence_id, null);
      const given = await relinkNow(h, k.member, s2, mon);
      assert.equal(given.ok, true, `${brief(given)} ${message(given)}`);
      assert.equal(given.data.fromOccurrenceId, null);
      assert.equal(given.data.weeks.length, 1);
      assert.deepEqual(given.data.weeks[0].adherence, { completed: 2, due: 2, percent: '100' });
      assert.equal((await k.occurrenceRow(mon)).session_id, s2);
    },
  );

  await check(
    'the old day returns to Pending when due today or later, otherwise Missed; Cancelled stays Cancelled',
    async () => {
      const k = await freshKit('relink-reset');
      const plan = await k.planFor();
      const today = localDate(ZONE);
      const todayOcc = await k.seedOccurrence(plan, { date: today, status: 'pending' });
      const yesterday = await k.seedOccurrence(plan, { date: addDays(today, -1) });
      const s1 = await k.finished(plan, {
        startedAt: new Date(Date.now() - 90_000),
        occurrenceId: todayOcc,
      });
      assert.equal((await k.occurrenceRow(todayOcc)).status, 'completed');
      const out = await relinkNow(h, k.member, s1, yesterday);
      assert.equal(out.ok, true, `${brief(out)} ${message(out)}`);
      const reset = await k.occurrenceRow(todayOcc);
      assert.deepEqual([reset.status, reset.session_id], ['pending', null], 'due today: pending');
      // Back again: yesterday is now the old day and is in the past: missed.
      const back = await relinkNow(h, k.member, s1, todayOcc);
      assert.equal(back.ok, true, `${brief(back)} ${message(back)}`);
      assert.equal((await k.occurrenceRow(yesterday)).status, 'missed', 'past: missed');
    },
  );

  await check('an ineligible day is refused with a hint and changes nothing', async () => {
    const k = await freshKit('relink-ineligible');
    const plan = await k.planFor();
    const home = await k.seedOccurrence(plan, { date: D.tue });
    const cancelled = await k.seedOccurrence(plan, { date: D.mon, status: 'cancelled' });
    const tooOld = await k.seedOccurrence(plan, { date: D.pmon });
    const later = await k.seedOccurrence(plan, { date: D.wed });
    const edge = await k.seedOccurrence(plan, { date: D.ptue });
    const s1 = await k.finished(plan, { startedAt: at(D.tue), occurrenceId: home });
    const all = [home, cancelled, tooOld, later, edge];
    const before = await snapshot(k, [s1], all);
    assertRefusal(
      await relinkNow(h, k.member, s1, cancelled),
      '22023',
      'occurrence-cancelled',
      'cancelled',
    );
    assertRefusal(
      await relinkNow(h, k.member, s1, tooOld),
      '22023',
      'outside-window',
      'eight days late',
    );
    assertRefusal(
      await relinkNow(h, k.member, s1, later),
      '22023',
      'outside-window',
      'a day after the workout',
    );
    assertRefusal(
      await relinkNow(h, k.member, s1, home),
      '22023',
      'same-occurrence',
      'the day it is already on',
    );
    await unchanged(k, [s1], all, before);
    // Seven days late is the last day that counts, and a relink there is allowed.
    const ok = await relinkNow(h, k.member, s1, edge);
    assert.equal(ok.ok, true, `${brief(ok)} ${message(ok)}`);
  });

  await check('the window follows the occurrence zone and the workout, never today', async () => {
    const k = await freshKit('relink-zone');
    const plan = await k.planFor();
    // 23:30 UTC on 12 October is 05:00 on 13 October in Kolkata, and still the 12th in Honolulu.
    const startedAt = new Date('2026-10-12T23:30:00Z');
    const s1 = await k.finished(plan, { startedAt });
    const kolkata = await k.seedOccurrence(plan, { date: D.tue, zone: ZONE });
    assert.equal((await relinkNow(h, k.member, s1, kolkata)).ok, true);
    const plan2 = await k.planFor({ name: 'second' });
    const honolulu = await k.seedOccurrence(plan2, { date: D.tue, zone: 'Pacific/Honolulu' });
    assertRefusal(
      await relinkNow(h, k.member, s1, honolulu),
      '22023',
      'outside-window',
      'the 12th in Honolulu',
    );
  });

  await check('only a finished, undeleted workout can be moved', async () => {
    const k = await freshKit('relink-state');
    const plan = await k.planFor();
    const target = await k.seedOccurrence(plan, { date: D.mon });
    const { out, sessionId: active } = await k.start(plan, { startedAt: at(D.tue) });
    assert.equal(out.ok, true);
    assertRefusal(
      await relinkNow(h, k.member, active, target),
      '22023',
      'workout-not-completed',
      'in progress',
    );
    assert.equal((await k.finish(plan, active, 'completed')).ok, true);
    const del = operation(
      k.member,
      'session.delete',
      active,
      (await k.sessionRow(active)).revision,
      {},
    );
    await applyOk(h, k.member, del);
    assertRefusal(
      await relinkNow(h, k.member, active, target),
      '22023',
      'workout-not-completed',
      'deleted',
    );
    const { out: second, sessionId: discarded } = await k.start(plan, {
      startedAt: at(D.tue, '08:30'),
    });
    assert.equal(second.ok, true);
    assert.equal((await k.finish(plan, discarded, 'discarded')).ok, true);
    assertRefusal(
      await relinkNow(h, k.member, discarded, target),
      '22023',
      'workout-not-completed',
      'discarded',
    );
    assert.equal((await k.occurrenceRow(target)).session_id, null);
  });

  await check(
    'an occupied day is a 40001 conflict with review choices: nothing is overwritten, finished or active holder alike',
    async () => {
      const k = await freshKit('relink-occupied');
      const plan = await k.planFor();
      const mon = await k.seedOccurrence(plan, { date: D.mon });
      const tue = await k.seedOccurrence(plan, { date: D.tue });
      const plan2 = await k.planFor({ name: 'second programme' });
      const wed = await k.seedOccurrence(plan2, { date: D.tue });
      const s1 = await k.finished(plan, { startedAt: at(D.tue), occurrenceId: mon });
      const s2 = await k.finished(plan, { startedAt: at(D.tue, '18:00'), occurrenceId: tue });
      const all = [mon, tue, wed];
      const before = await snapshot(k, [s1, s2], all);
      const out = await relinkNow(h, k.member, s2, mon);
      assertRefusal(out, '40001', 'occurrence-occupied', 'finished holder');
      assert.match(message(out), /review the choices/i);
      await unchanged(k, [s1, s2], all, before);
      // An active workout's reservation holds its day too.
      const { out: started, sessionId: s3 } = await k.start(plan2, {
        startedAt: at(D.tue, '09:00'),
        occurrenceId: wed,
      });
      assert.equal(started.ok, true, `${brief(started)} ${message(started)}`);
      assertRefusal(
        await relinkNow(h, k.member, s2, wed),
        '40001',
        'occurrence-occupied',
        'active holder',
      );
      assert.equal((await k.occurrenceRow(wed)).session_id, s3);
      // The review choice "choose another day" is simply another relink: once the holder lets go, the day is free.
      assert.equal((await k.finish(plan2, s3, 'discarded')).ok, true);
      assert.equal((await relinkNow(h, k.member, s2, wed)).ok, true);
    },
  );

  await check(
    'a stale workout revision or a stale day revision is a conflict and changes nothing',
    async () => {
      const k = await freshKit('relink-stale');
      const plan = await k.planFor();
      const mon = await k.seedOccurrence(plan, { date: D.mon });
      const tue = await k.seedOccurrence(plan, { date: D.tue });
      const s1 = await k.finished(plan, { startedAt: at(D.tue), occurrenceId: mon });
      const session = await k.sessionRow(s1);
      const target = await k.occurrenceRow(tue);
      const before = await snapshot(k, [s1], [mon, tue]);
      assertRefusal(
        await apply(
          h,
          k.member,
          relinkOperation(k.member, s1, session.revision - 1, tue, target.revision),
        ),
        '40001',
        'workout-changed',
        'stale workout',
      );
      assertRefusal(
        await apply(
          h,
          k.member,
          relinkOperation(k.member, s1, session.revision + 1, tue, target.revision),
        ),
        '40001',
        'workout-changed',
        'future workout revision',
      );
      assertRefusal(
        await apply(
          h,
          k.member,
          relinkOperation(
            k.member,
            s1,
            session.revision,
            tue,
            target.revision - 1 || target.revision + 1,
          ),
        ),
        '40001',
        'occurrence-changed',
        'stale day',
      );
      await unchanged(k, [s1], [mon, tue], before);
      // A concurrent correction moves the workout's revision on: the old base is now stale.
      const startedAt = new Date(Date.parse(session.started_at) + 60_000).toISOString();
      const endedAt = new Date(Date.parse(session.ended_at) + 60_000).toISOString();
      await applyOk(
        h,
        k.member,
        operation(k.member, 'session.correct', s1, session.revision, {
          startedAt,
          endedAt,
          pauses: [],
        }),
      );
      assertRefusal(
        await apply(
          h,
          k.member,
          relinkOperation(k.member, s1, session.revision, tue, target.revision),
        ),
        '40001',
        'workout-changed',
        'after a correction',
      );
      assert.equal(
        (await relinkNow(h, k.member, s1, tue)).ok,
        true,
        'with the fresh revisions it goes through',
      );
    },
  );

  await check(
    'concurrency: two workouts racing for one free day, and a finish racing a relink',
    async () => {
      const k = await freshKit('relink-race');
      const plan = await k.planFor();
      const plan2 = await k.planFor({ name: 'second programme' });
      const home1 = await k.seedOccurrence(plan, { date: D.ptue });
      const home2 = await k.seedOccurrence(plan, { date: D.mon });
      const free = await k.seedOccurrence(plan, { date: D.tue });
      const s1 = await k.finished(plan, { startedAt: at(D.tue), occurrenceId: home1 });
      const s2 = await k.finished(plan, { startedAt: at(D.tue, '18:00'), occurrenceId: home2 });
      const freeRev = (await k.occurrenceRow(free)).revision;
      const rev = async (id) => (await k.sessionRow(id)).revision;
      const [r1, r2] = await Promise.all([
        apply(h, k.member, relinkOperation(k.member, s1, await rev(s1), free, freeRev)),
        apply(h, k.member, relinkOperation(k.member, s2, await rev(s2), free, freeRev)),
      ]);
      assert.equal([r1, r2].filter((r) => r.ok).length, 1, `${brief(r1)} | ${brief(r2)}`);
      const loser = [r1, r2].find((r) => !r.ok);
      assert.equal(code(loser), '40001', brief(loser));
      const winner = r1.ok ? s1 : s2;
      const lost = r1.ok ? s2 : s1;
      assert.equal((await k.occurrenceRow(free)).session_id, winner);
      assert.equal(
        (await k.sessionRow(lost)).occurrence_id,
        lost === s1 ? home1 : home2,
        'the loser stays where it was',
      );
      const holders = await adminRows(
        h,
        'workout_sessions',
        `occurrence_id=eq.${free}&status=eq.completed&deleted_at=is.null`,
      );
      assert.equal(holders.length, 1, 'one non-deleted completed workout holds the day');

      // The loser's own day is still held by the loser (never double-held), and the other relink ran once.
      // A finish racing a relink to the day the finishing workout reserved: the day ends up with the finisher, the relink conflicts.
      const reserved = await k.seedOccurrence(plan2, { date: D.tue });
      const { out, sessionId: active } = await k.start(plan2, {
        startedAt: at(D.tue, '19:00'),
        occurrenceId: reserved,
      });
      assert.equal(out.ok, true, `${brief(out)} ${message(out)}`);
      const act = await k.sessionRow(active);
      const setOp = operation(k.member, 'set.commit', active, act.revision, {});
      setOp.payload = {
        set: {
          id: randomUUID(),
          mutationId: setOp.id,
          instanceId: plan2.instance.id,
          reps: 8,
          loadKg: 60,
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          rir: null,
          type: 'working',
          notes: '',
          performedAt: new Date(Date.parse(act.started_at) + 60_000).toISOString(),
          deletedAt: null,
        },
      };
      await applyOk(h, k.member, setOp);
      const finishAt = await k.sessionRow(active);
      const finishOp = operation(k.member, 'session.finish', active, finishAt.revision, {
        status: 'completed',
        endedAt: new Date(Date.parse(finishAt.started_at) + 30 * 60_000).toISOString(),
        notes: '',
      });
      const [fin, mv] = await Promise.all([
        apply(h, k.member, finishOp),
        apply(
          h,
          k.member,
          relinkOperation(
            k.member,
            winner,
            await rev(winner),
            reserved,
            (await k.occurrenceRow(reserved)).revision,
          ),
        ),
      ]);
      assert.equal(fin.ok, true, `${brief(fin)} ${message(fin)}`);
      // Whichever ran first, the relink is a conflict: held (occupied), or the day moved on under the revision it was sent with.
      assertRefusal(mv, '40001', null, 'the day was reserved by the finishing workout');
      assert.ok(
        ['occurrence-occupied', 'occurrence-changed'].includes(mv.data.hint),
        `hint ${mv.data.hint}`,
      );
      const day = await k.occurrenceRow(reserved);
      assert.deepEqual([day.status, day.session_id], ['completed', active]);
      assert.equal(
        (await k.sessionRow(winner)).occurrence_id,
        free,
        'the relink that lost did not half-apply',
      );
    },
  );

  await check(
    "another member's workout or day is refused (42501) and nothing of theirs changes",
    async () => {
      const ka = { member: a, ...workoutKit(h, a) };
      const planA = await ka.planFor();
      const monA = await ka.seedOccurrence(planA, { date: D.mon });
      const tueA = await ka.seedOccurrence(planA, { date: D.tue });
      const s1 = await ka.finished(planA, { startedAt: at(D.tue), occurrenceId: monA });
      const kb = { member: b, ...workoutKit(h, b) };
      const planB = await kb.planFor();
      const monB = await kb.seedOccurrence(planB, { date: D.mon });
      const sB = await kb.finished(planB, { startedAt: at(D.tue), occurrenceId: monB });
      const before = {
        a: await snapshot(ka, [s1], [monA, tueA]),
        b: await snapshot(kb, [sB], [monB]),
      };
      // B names A's workout, then B's own workout against A's day, then A names B's.
      const rev = async (kit, id) => (await kit.sessionRow(id)).revision;
      const occRev = async (kit, id) => (await kit.occurrenceRow(id)).revision;
      assertRefusal(
        await apply(h, b, relinkOperation(b, s1, await rev(ka, s1), tueA, await occRev(ka, tueA))),
        '42501',
        null,
        "another member's workout",
      );
      assertRefusal(
        await apply(h, b, relinkOperation(b, sB, await rev(kb, sB), tueA, await occRev(ka, tueA))),
        '42501',
        null,
        "another member's day",
      );
      assertRefusal(
        await apply(h, a, relinkOperation(a, sB, await rev(kb, sB), tueA, await occRev(ka, tueA))),
        '42501',
        null,
        'naming their workout',
      );
      assertRefusal(
        await apply(h, a, relinkOperation(b, s1, await rev(ka, s1), tueA, await occRev(ka, tueA))),
        '42501',
        null,
        'an envelope owned by someone else',
      );
      assertRefusal(
        await apply(h, a, relinkOperation(a, s1, await rev(ka, s1), monB, await occRev(kb, monB))),
        '42501',
        null,
        "A names B's day",
      );
      assert.deepEqual(
        { a: await snapshot(ka, [s1], [monA, tueA]), b: await snapshot(kb, [sB], [monB]) },
        before,
      );
      const anon = await h.rpc(
        'apply_operation_v1',
        { p_operation: relinkOperation(a, s1, await rev(ka, s1), tueA, await occRev(ka, tueA)) },
        undefined,
      );
      assert.equal(anon.ok, false, 'an anonymous caller is refused');
    },
  );

  await check(
    'a replayed command returns the original outcome and changes nothing; a reused id with other input is refused',
    async () => {
      const k = await freshKit('relink-replay');
      const plan = await k.planFor();
      const mon = await k.seedOccurrence(plan, { date: D.mon });
      const tue = await k.seedOccurrence(plan, { date: D.tue });
      const wed = await k.seedOccurrence(plan, { date: D.wed });
      const s1 = await k.finished(plan, { startedAt: at(D.wed), occurrenceId: mon });
      const op = relinkOperation(
        k.member,
        s1,
        (await k.sessionRow(s1)).revision,
        tue,
        (await k.occurrenceRow(tue)).revision,
      );
      const first = await apply(h, k.member, op);
      assert.equal(first.ok, true, `${brief(first)} ${message(first)}`);
      const settled = await snapshot(k, [s1], [mon, tue, wed]);
      const again = await apply(h, k.member, op);
      assert.equal(again.ok, true, `${brief(again)} ${message(again)}`);
      assert.deepEqual(again.data, first.data, 'the same outcome, weeks included');
      await unchanged(k, [s1], [mon, tue, wed], settled);
      // Life moves on, and the replay still answers with the original outcome.
      const moved = await relinkNow(h, k.member, s1, wed);
      assert.equal(moved.ok, true);
      assert.deepEqual((await apply(h, k.member, op)).data, first.data);
      const reused = { ...op, payload: { ...op.payload, occurrenceId: wed } };
      const refused = await apply(h, k.member, reused);
      assert.equal(refused.ok, false);
      assert.equal(code(refused), '22023');
      assert.match(message(refused), /reused with different input/i);
      // Another member cannot read the outcome by replaying the id.
      const stolen = await apply(h, b, { ...op, ownerId: b.id });
      assert.equal(stolen.ok, false, 'not replayable by someone else');
    },
  );

  await check('a malformed command is refused before it touches anything', async () => {
    const k = await freshKit('relink-malformed');
    const plan = await k.planFor();
    const mon = await k.seedOccurrence(plan, { date: D.mon });
    const tue = await k.seedOccurrence(plan, { date: D.tue });
    const s1 = await k.finished(plan, { startedAt: at(D.tue), occurrenceId: mon });
    const rev = (await k.sessionRow(s1)).revision;
    const occRev = (await k.occurrenceRow(tue)).revision;
    const before = await snapshot(k, [s1], [mon, tue]);
    const bad = [
      ['no payload keys', {}],
      ['no revision', { occurrenceId: tue }],
      ['no occurrence', { occurrenceRevision: occRev }],
      ['an extra key', { occurrenceId: tue, occurrenceRevision: occRev, force: true }],
      ['a day that is not an id', { occurrenceId: 'tue', occurrenceRevision: occRev }],
      ['a number for the day', { occurrenceId: 7, occurrenceRevision: occRev }],
      ['a fractional revision', { occurrenceId: tue, occurrenceRevision: 1.5 }],
      ['a text revision', { occurrenceId: tue, occurrenceRevision: '1' }],
      ['revision zero', { occurrenceId: tue, occurrenceRevision: 0 }],
      ['a negative revision', { occurrenceId: tue, occurrenceRevision: -1 }],
      ['a huge revision', { occurrenceId: tue, occurrenceRevision: 99999999999 }],
    ];
    for (const [why, payload] of bad)
      assertRefusal(
        await apply(h, k.member, operation(k.member, 'session.relink', s1, rev, payload)),
        '22023',
        null,
        why,
      );
    assertRefusal(
      await apply(h, k.member, relinkOperation(k.member, s1, 0, tue, occRev)),
      '22023',
      null,
      'base revision 0',
    );
    assertRefusal(
      await apply(h, k.member, {
        ...relinkOperation(k.member, s1, rev, tue, occRev),
        kind: 'session.relinks',
      }),
      '22023',
      null,
      'an unknown kind',
    );
    const waiting = {
      ...relinkOperation(k.member, s1, rev, tue, occRev),
      dependencies: [randomUUID()],
    };
    assert.equal(
      code(await apply(h, k.member, waiting)),
      '40001',
      'a command whose dependency has not arrived waits (retried by the app)',
    );
    await unchanged(k, [s1], [mon, tue], before);
  });
}

export const main = (options) => runPlanSuite('relink', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
