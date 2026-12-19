import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { quickMeal, logMeal, nutrients } from './food-harness.mjs';
import { startOp, setOp } from './logging-harness.mjs';
import {
  activeMember,
  adminRows,
  applyOk,
  localDate,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';

// QA-3.rest, AC16 (time-zone half; PRD 5.3, 6.1): a member who changes their time zone keeps every stored instant and every
// start-local date. A workout, a set, a body entry and a meal are saved near a day boundary in Asia/Kolkata (+05:30), where
// the date differs from the dates in Auckland (+13) and Los Angeles (-8). The member's zone is changed twice. Every row's
// instant, local date and zone are read back from the service role's tables and through the member's own reads (the workout
// list, the diary summary), and they must be identical; a row saved after the change takes the new zone and its own date.

const AT = '2026-12-10T20:00:00Z'; // 01:30 on 11 Dec in Kolkata, 09:00 on 11 Dec in Auckland, 12:00 on 10 Dec in Los Angeles
const ZONES = ['Pacific/Auckland', 'America/Los_Angeles'];

export async function suite({ h, check, ids }) {
  const a = await activeMember(h, 'tz-a', ids);
  const b = await activeMember(h, 'tz-b', ids);
  const at = new Date(AT);
  const kolkataDate = localDate('Asia/Kolkata', at);
  assert.equal(kolkataDate, '2026-12-11');
  assert.equal(
    localDate('America/Los_Angeles', at),
    '2026-12-10',
    'the fixture must differ across zones',
  );

  const saveWorkout = async (member, when) => {
    const s = startOp(member, when);
    await applyOk(h, member, s.op);
    await applyOk(
      h,
      member,
      setOp(member, s.id, s.instanceId, 1, { performedAt: when.toISOString() }),
    );
    return s.id;
  };
  const saveBody = async (member, when) => {
    const id = randomUUID();
    await applyOk(
      h,
      member,
      operation(member, 'body.save', id, 0, {
        measuredAt: when.toISOString(),
        timezone: member.timezone,
        weightKg: 80,
        bodyFat: null,
        measurements: {},
        notes: '',
      }),
    );
    return id;
  };
  const saveMeal = async (member, when) => {
    const meal = quickMeal(
      localDate(member.timezone, when),
      'tz lunch',
      nutrients(500, 20, 60, 10, 5),
      {
        consumedAt: when.toISOString(),
        timezone: member.timezone,
      },
    );
    await logMeal(h, member, meal);
    return meal.id;
  };
  const snapshot = async (member, sessionId, bodyId, mealId) => ({
    session: (await adminRows(h, 'workout_sessions', `id=eq.${sessionId}`)).map((r) => [
      r.started_at,
      r.local_date,
      r.timezone,
    ]),
    sets: (await adminRows(h, 'performed_sets', `session_id=eq.${sessionId}`)).map((r) => [
      r.performed_at,
    ]),
    body: (await adminRows(h, 'body_entries', `id=eq.${bodyId}`)).map((r) => [
      r.measured_at,
      r.local_date,
      r.timezone,
      r.weight_kg,
    ]),
    meal: (await adminRows(h, 'meal_items', `id=eq.${mealId}`)).map((r) => [
      r.consumed_at,
      r.local_date,
      r.timezone,
      r.kcal,
    ]),
  });
  const setZone = async (member, timezone) => {
    const out = await h.rpc('update_preferences_v1', { p: { timezone } }, member.token);
    assert.equal(out.ok, true, `changing the zone to ${timezone}: ${brief(out)}`);
  };

  const sessionId = await saveWorkout(a, at);
  const bodyId = await saveBody(a, at);
  const mealId = await saveMeal(a, at);
  // Another member's rows, to show a change of one member's zone touches nobody else's.
  const otherSession = await saveWorkout(b, at);
  const otherBody = await saveBody(b, at);
  const otherMeal = await saveMeal(b, at);

  const before = await snapshot(a, sessionId, bodyId, mealId);
  const otherBefore = await snapshot(b, otherSession, otherBody, otherMeal);

  await check(
    'the rows start on the Kolkata date, with their instants and the zone they were saved in',
    async () => {
      assert.equal(before.session[0][1], kolkataDate);
      assert.equal(before.body[0][1], kolkataDate);
      assert.equal(before.meal[0][1], kolkataDate);
      assert.equal(before.session[0][2], 'Asia/Kolkata');
      assert.equal(Date.parse(before.session[0][0]), at.getTime());
      assert.equal(Date.parse(before.body[0][0]), at.getTime());
      assert.equal(Date.parse(before.meal[0][0]), at.getTime());
    },
  );

  for (const zone of ZONES) {
    await check(
      `after the member's zone is changed to ${zone}, every stored instant, local date and zone is unchanged`,
      async () => {
        await setZone(a, zone);
        const profile = (await adminRows(h, 'profiles', `id=eq.${a.id}`))[0];
        assert.equal(profile.timezone, zone, 'the profile holds the new zone');
        assert.deepEqual(await snapshot(a, sessionId, bodyId, mealId), before);
      },
    );
    await check(
      `through the member's own reads in ${zone}, history and the diary still show the Kolkata date`,
      async () => {
        const own = (path) => h.call(path, { token: a.token });
        const day = await own(`/rest/v1/workout_sessions?local_date=eq.${kolkataDate}&select=id`);
        assert.deepEqual(
          day.data.map((r) => r.id),
          [sessionId],
        );
        const previous = await own(
          `/rest/v1/workout_sessions?local_date=eq.${localDate(zone, at)}&select=id`,
        );
        if (localDate(zone, at) !== kolkataDate) assert.deepEqual(previous.data, []);
        const summary = await h.rpc(
          'diary_summary_v1',
          { p_from: kolkataDate, p_to: kolkataDate },
          a.token,
        );
        assert.equal(summary.ok, true, brief(summary));
        console.log('DIARY', JSON.stringify(summary.data).slice(0, 600));
        assert.match(JSON.stringify(summary.data), new RegExp(kolkataDate));
        assert.match(JSON.stringify(summary.data), /500/);
      },
    );
  }

  await check(
    'a row saved after the change takes the new zone and its own date, and the old rows still do not move',
    async () => {
      const later = new Date('2026-12-12T03:00:00Z');
      const moved = { ...a, timezone: ZONES[1] };
      const newBody = await saveBody(moved, later);
      const row = (await adminRows(h, 'body_entries', `id=eq.${newBody}`))[0];
      assert.equal(row.timezone, ZONES[1]);
      assert.equal(Date.parse(row.measured_at), later.getTime());
      assert.deepEqual(await snapshot(a, sessionId, bodyId, mealId), before);
    },
  );

  await check("one member's zone change leaves another member's rows and zone alone", async () => {
    assert.deepEqual(await snapshot(b, otherSession, otherBody, otherMeal), otherBefore);
    assert.equal((await adminRows(h, 'profiles', `id=eq.${b.id}`))[0].timezone, 'Asia/Kolkata');
  });
}

export const main = (options) => runPlanSuite('timezone', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
