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
  exerciseDraft,
  GLOBAL_BENCH,
  localDate,
  message,
  operation,
  prescriptionDraft,
} from './plans-harness.mjs';
import {
  asMember,
  foodDraft,
  foodMeal,
  grams,
  linkedGymStaff,
  logMeal,
  operation as foodOperation,
  runFoodSuite,
  saveFood,
} from './food-harness.mjs';

// AP-1 (PRD 4.3, 6.1, 6.2, 9.2): delete only what nothing uses (history is never deleted), and archive or restore one plan day.
// programme.delete, exercise.delete and food.delete answer 23503 with a message that points to archiving when the item is used,
// 42501 for a missing, foreign, catalogue or staff-held item, 40001 for a stale version; day.archive and day.restore flag one day of
// a programme and keep the schedule honest. Every account is synthetic and removed afterwards.

const ZONE = 'Asia/Kolkata';
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

export async function suite({ h, check, ids, catalogue, gyms }) {
  void catalogue;
  const a = await activeMember(h, 'manage-a', ids);
  const b = await activeMember(h, 'manage-b', ids);
  // One live workout per member: the workout checks that follow the programme one use a member of their own.
  const c = await activeMember(h, 'manage-c', ids);
  const rows = (member, table, query) => asMember(h, member, table, query).then((r) => r.data);
  const programmeRow = async (member, id) => (await rows(member, 'programmes', `id=eq.${id}`))[0];
  const exerciseRows = (member, id) => rows(member, 'exercises', `id=eq.${id}&order=version`);
  const del = (member, kind, entityId, base, payload = {}) =>
    operation(member, kind, entityId, base, payload);

  const schedule = (member, plan) =>
    h.rpc(
      'schedule_programme_v1',
      {
        p_id: plan.programmeId,
        p_version: plan.revision,
        p_effective: localDate(ZONE),
        p_timezone: ZONE,
      },
      member.token,
    );
  const pending = (member, programmeId) =>
    rows(
      member,
      'schedule_occurrences',
      `programme_id=eq.${programmeId}&status=eq.pending&order=local_date`,
    );

  const startWorkout = async (member, plan) => {
    const row = await programmeRow(member, plan.programmeId);
    const day = row.days.find((d) => d.id === plan.dayId);
    const id = randomUUID();
    const startedAt = new Date(Date.now() - 20 * 60_000);
    await applyOk(
      h,
      member,
      operation(member, 'session.create', id, 0, {
        session: {
          id,
          ownerId: member.id,
          name: 'Used',
          programmeId: plan.programmeId,
          dayId: plan.dayId,
          occurrenceId: null,
          status: 'in_progress',
          startedAt: startedAt.toISOString(),
          localDate: localDate(ZONE, startedAt),
          timezone: ZONE,
          sets: [],
          instances: day.exercises.map((rx) => ({
            id: randomUUID(),
            exercise: rx.exercise,
            prescription: rx,
            skipped: false,
          })),
          pauses: [],
        },
      }),
    );
    return id;
  };

  // ---------------------------------------------------------------- programme.delete
  await check(
    'programme.delete removes an unused programme with its schedule, occurrences and revisions, and replays as the same outcome',
    async () => {
      const plan = await buildProgramme(h, a, {
        name: 'AP-1 unused',
        day: { weekdays: EVERY_DAY },
      });
      const scheduled = await schedule(a, plan);
      assert.equal(scheduled.ok, true, `scheduling: ${brief(scheduled)}`);
      const programme = await programmeRow(a, plan.programmeId);
      assert.ok((await pending(a, plan.programmeId)).length > 0, 'occurrences exist before');
      const op = del(a, 'programme.delete', plan.programmeId, programme.version);
      assert.deepEqual(await applyOk(h, a, op), {
        id: plan.programmeId,
        revision: programme.version,
      });
      assert.equal(await programmeRow(a, plan.programmeId), undefined, 'the programme is gone');
      for (const [table, column] of [
        ['schedule_occurrences', 'programme_id'],
        ['programme_schedules', 'programme_id'],
        ['programme_revisions', 'programme_id'],
      ])
        assert.deepEqual(
          await adminRows(h, table, `${column}=eq.${plan.programmeId}`),
          [],
          `${table} rows go with the programme`,
        );
      assert.deepEqual(
        await applyOk(h, a, op),
        { id: plan.programmeId, revision: programme.version },
        'a replay returns the stored outcome',
      );
    },
  );
  await check(
    'programme.delete is refused for a programme a workout was started from, and archiving still works',
    async () => {
      const plan = await buildProgramme(h, a, { name: 'AP-1 used' });
      await startWorkout(a, plan);
      const programme = await programmeRow(a, plan.programmeId);
      const out = await applyRefused(
        h,
        a,
        del(a, 'programme.delete', plan.programmeId, programme.version),
        '23503',
        'a programme with history',
      );
      assert.match(message(out), /archive it instead/i);
      assert.ok(await programmeRow(a, plan.programmeId), 'the programme is still there');
      await applyOk(
        h,
        a,
        operation(a, 'programme.archive', plan.programmeId, programme.version, {}),
      );
      assert.equal((await programmeRow(a, plan.programmeId)).archived, true);
    },
  );
  await check(
    'programme.delete refuses a stale version, a foreign programme, a payload with fields and a missing programme',
    async () => {
      const plan = await buildProgramme(h, a, { name: 'AP-1 guarded' });
      const programme = await programmeRow(a, plan.programmeId);
      await applyRefused(
        h,
        a,
        del(a, 'programme.delete', plan.programmeId, 1 + programme.version),
        '40001',
        'a stale version',
      );
      await applyRefused(
        h,
        b,
        del(b, 'programme.delete', plan.programmeId, programme.version),
        '42501',
        'another member',
      );
      await applyRefused(
        h,
        a,
        del(a, 'programme.delete', plan.programmeId, programme.version, { force: true }),
        '22023',
        'a payload with fields',
      );
      await applyRefused(
        h,
        a,
        del(a, 'programme.delete', randomUUID(), 1),
        '42501',
        'a missing programme',
      );
      assert.ok(await programmeRow(a, plan.programmeId), 'nothing was deleted');
    },
  );

  // ---------------------------------------------------------------- exercise.delete
  const customExercise = async (member, overrides = {}) => {
    const id = randomUUID();
    await applyOk(
      h,
      member,
      operation(member, 'exercise.save', id, 0, { exercise: exerciseDraft(id, overrides) }),
    );
    return id;
  };
  await check('exercise.delete removes every version of an unused custom exercise', async () => {
    const id = await customExercise(a, { name: 'AP-1 spare press' });
    await applyOk(
      h,
      a,
      operation(a, 'exercise.save', id, 1, {
        exercise: exerciseDraft(id, { name: 'AP-1 spare press v2' }),
      }),
    );
    assert.equal((await exerciseRows(a, id)).length, 2);
    const op = del(a, 'exercise.delete', id, 2);
    assert.deepEqual(await applyOk(h, a, op), { id, revision: 2 });
    assert.deepEqual(await adminRows(h, 'exercises', `id=eq.${id}`), []);
    assert.deepEqual(await applyOk(h, a, op), { id, revision: 2 }, 'a replay is the same outcome');
  });
  await check(
    'exercise.delete is refused for an exercise a programme, even an archived one, or a workout uses',
    async () => {
      const id = await customExercise(c, { name: 'AP-1 planned press' });
      const plan = await buildProgramme(h, c, {
        name: 'AP-1 uses exercise',
        prescriptions: [prescriptionDraft(randomUUID(), id, 1)],
      });
      const refusal = await applyRefused(
        h,
        c,
        del(c, 'exercise.delete', id, 1),
        '23503',
        'used in a programme',
      );
      assert.match(message(refusal), /archive it instead/i);
      const programme = await programmeRow(c, plan.programmeId);
      await applyOk(
        h,
        c,
        operation(c, 'programme.archive', plan.programmeId, programme.version, {}),
      );
      await applyRefused(
        h,
        c,
        del(c, 'exercise.delete', id, 1),
        '23503',
        'used in an archived programme',
      );
      assert.equal((await exerciseRows(c, id)).length, 1, 'the exercise is still there');

      const inWorkout = await customExercise(c, { name: 'AP-1 workout press' });
      const second = await buildProgramme(h, c, {
        name: 'AP-1 workout programme',
        prescriptions: [prescriptionDraft(randomUUID(), inWorkout, 1)],
      });
      await startWorkout(c, second);
      const swap = await programmeRow(c, second.programmeId);
      // Take the exercise out of the programme: the workout alone keeps it in use.
      await applyOk(
        h,
        c,
        operation(c, 'prescription.remove', second.programmeId, swap.version, {
          dayId: second.dayId,
          prescriptionId: second.prescriptionIds[0],
        }),
      );
      await applyRefused(
        h,
        c,
        del(c, 'exercise.delete', inWorkout, 1),
        '23503',
        'used in a workout',
      );
    },
  );
  await check(
    'exercise.delete is refused for a catalogue exercise, a foreign one, a stale version and a payload with fields',
    async () => {
      const mine = await customExercise(a, { name: 'AP-1 guarded press' });
      await applyRefused(
        h,
        a,
        del(a, 'exercise.delete', GLOBAL_BENCH, 1),
        '42501',
        'a catalogue exercise',
      );
      await applyRefused(h, b, del(b, 'exercise.delete', mine, 1), '42501', 'another member');
      await applyRefused(h, a, del(a, 'exercise.delete', mine, 2), '40001', 'a stale version');
      await applyRefused(
        h,
        a,
        del(a, 'exercise.delete', mine, 1, { version: 1 }),
        '22023',
        'a payload with fields',
      );
      await applyRefused(
        h,
        a,
        del(a, 'exercise.delete', randomUUID(), 1),
        '42501',
        'a missing exercise',
      );
      assert.equal((await exerciseRows(a, mine)).length, 1);
    },
  );

  // ---------------------------------------------------------------- food.delete
  await check(
    'food.delete removes an unused custom food with its revisions and favourite',
    async () => {
      const id = await saveFood(h, a, { name: 'AP-1 spare dal' });
      await applyOk(
        h,
        a,
        foodOperation(a, 'food.save', id, 1, {
          food: foodDraft(id, { name: 'AP-1 spare dal v2' }),
        }),
      );
      await applyOk(
        h,
        a,
        foodOperation(a, 'favourite.set', id, 1, { subject: 'food', favourite: true }),
      ).catch(() => undefined);
      const op = foodOperation(a, 'food.delete', id, 2, {});
      assert.deepEqual(await applyOk(h, a, op), { id, revision: 2 });
      assert.deepEqual(await adminRows(h, 'foods', `id=eq.${id}`), []);
      assert.deepEqual(await adminRows(h, 'food_revisions', `food_id=eq.${id}`), []);
      assert.deepEqual(await adminRows(h, 'food_favourites', `subject_id=eq.${id}`), []);
      assert.deepEqual(
        await applyOk(h, a, op),
        { id, revision: 2 },
        'a replay is the same outcome',
      );
    },
  );
  await check(
    'food.delete is refused for a food in a meal or in a recipe, even an archived one',
    async () => {
      const eaten = await saveFood(h, a, { name: 'AP-1 eaten dal' });
      await logMeal(h, a, foodMeal(localDate(ZONE), eaten, grams(150)));
      const refusal = await applyRefused(
        h,
        a,
        foodOperation(a, 'food.delete', eaten, 1, {}),
        '23503',
        'a food in a meal',
      );
      assert.match(message(refusal), /archive it instead/i);
      const rice = await saveFood(h, a, { name: 'AP-1 recipe rice' });
      const recipeId = randomUUID();
      await applyOk(
        h,
        a,
        foodOperation(a, 'recipe.save', recipeId, 0, {
          recipe: {
            id: recipeId,
            name: 'AP-1 bowl',
            yieldServings: 2,
            cookedYield: null,
            ingredients: [
              { id: randomUUID(), foodId: rice, foodVersion: null, amount: grams(100) },
            ],
            notes: '',
          },
        }),
      );
      await applyRefused(
        h,
        a,
        foodOperation(a, 'food.delete', rice, 1, {}),
        '23503',
        'a food in a recipe',
      );
      await applyOk(h, a, foodOperation(a, 'recipe.archive', recipeId, 1, { archived: true }));
      await applyRefused(
        h,
        a,
        foodOperation(a, 'food.delete', rice, 1, {}),
        '23503',
        'a food in an archived recipe',
      );
      assert.equal((await adminRows(h, 'foods', `id=eq.${rice}`)).length, 1);
    },
  );
  await check(
    'food.delete is refused for a foreign food, a stale version, a missing food, a payload with fields and for gym staff',
    async () => {
      const mine = await saveFood(h, a, { name: 'AP-1 guarded dal' });
      await applyRefused(
        h,
        b,
        foodOperation(b, 'food.delete', mine, 1, {}),
        '42501',
        'another member',
      );
      await applyRefused(
        h,
        a,
        foodOperation(a, 'food.delete', mine, 2, {}),
        '40001',
        'a stale version',
      );
      await applyRefused(
        h,
        a,
        foodOperation(a, 'food.delete', mine, 1, { archived: true }),
        '22023',
        'a payload with fields',
      );
      await applyRefused(
        h,
        a,
        foodOperation(a, 'food.delete', randomUUID(), 1, {}),
        '42501',
        'a missing food',
      );
      const held = await buildProgramme(h, a, { name: 'AP-1 staff-held' });
      held.version = (await programmeRow(a, held.programmeId)).version;
      const heldExercise = randomUUID();
      await applyOk(
        h,
        a,
        operation(a, 'exercise.save', heldExercise, 0, {
          exercise: exerciseDraft(heldExercise, { name: 'AP-1 staff-held press' }),
        }),
      );
      for (const staff of await linkedGymStaff(h, a, ids, gyms)) {
        await applyRefused(
          h,
          staff,
          foodOperation(staff, 'food.delete', mine, 1, {}),
          '42501',
          'gym staff',
        );
        for (const [kind, entity, base, payload] of [
          ['programme.delete', held.programmeId, held.version, {}],
          ['exercise.delete', heldExercise, 1, {}],
          ['day.archive', held.programmeId, held.version, { dayId: held.dayId }],
          ['day.restore', held.programmeId, held.version, { dayId: held.dayId }],
        ])
          await applyRefused(
            h,
            staff,
            del(staff, kind, entity, base, payload),
            '42501',
            `gym staff ${kind} on the member's own item`,
          );
      }
      assert.equal((await adminRows(h, 'foods', `id=eq.${mine}`)).length, 1);
      assert.equal((await adminRows(h, 'programmes', `id=eq.${held.programmeId}`)).length, 1);
      assert.equal(
        (await programmeRow(a, held.programmeId)).days[0].archived,
        undefined,
        'staff changed no day',
      );
      assert.equal((await exerciseRows(a, heldExercise)).length, 1);
    },
  );

  // ---------------------------------------------------------------- deleting a day (programme.save without it)
  await check(
    'programme.save without a day removes it and cancels its future occurrences, keeps the other day planned, and a programme can be saved with no day left',
    async () => {
      const plan = await buildProgramme(h, a, {
        name: 'AP-1 day delete',
        day: { weekdays: EVERY_DAY },
      });
      const secondDay = randomUUID();
      const afterDay = await applyOk(
        h,
        a,
        operation(a, 'day.save', plan.programmeId, plan.revision, {
          day: { id: secondDay, name: 'Second', notes: '', weekdays: EVERY_DAY },
        }),
      );
      const afterRx = await applyOk(
        h,
        a,
        operation(a, 'prescription.save', plan.programmeId, afterDay.revision, {
          dayId: secondDay,
          prescription: prescriptionDraft(randomUUID(), GLOBAL_BENCH),
        }),
      );
      assert.equal((await schedule(a, { ...plan, revision: afterRx.revision })).ok, true);
      const planned = await pending(a, plan.programmeId);
      assert.ok(
        planned.some((o) => o.day_id === secondDay),
        'the second day is planned',
      );
      const row = await programmeRow(a, plan.programmeId);
      const save = (days, base) =>
        operation(a, 'programme.save', plan.programmeId, base, {
          programme: {
            id: plan.programmeId,
            name: row.name,
            description: '',
            days,
            archived: false,
            current: row.current,
            createdAt: row.created_at ?? new Date().toISOString(),
          },
        });
      const kept = row.days.filter((d) => d.id === plan.dayId);
      const saved = await applyOk(h, a, save(kept, row.version));
      const after = await programmeRow(a, plan.programmeId);
      assert.deepEqual(
        after.days.map((d) => d.id),
        [plan.dayId],
        'the second day is gone',
      );
      const left = await pending(a, plan.programmeId);
      assert.equal(
        left.some((o) => o.day_id === secondDay),
        false,
        'no future occurrence of the removed day',
      );
      assert.ok(
        left.some((o) => o.day_id === plan.dayId),
        'the other day is still planned',
      );
      await applyOk(h, a, save([], saved.revision));
      assert.deepEqual((await programmeRow(a, plan.programmeId)).days, []);
      assert.deepEqual(await pending(a, plan.programmeId), [], 'nothing planned for no day');
    },
  );

  // ---------------------------------------------------------------- the envelope
  await check(
    'an operation id reused with other input is refused, and an envelope naming another member as owner is refused',
    async () => {
      const first = await buildProgramme(h, a, { name: 'AP-1 envelope one' });
      const second = await buildProgramme(h, a, { name: 'AP-1 envelope two' });
      const one = await programmeRow(a, first.programmeId);
      const two = await programmeRow(a, second.programmeId);
      const op = del(a, 'day.archive', first.programmeId, one.version, { dayId: first.dayId });
      await applyOk(h, a, op);
      const reused = {
        ...op,
        entityId: second.programmeId,
        baseRevision: two.version,
        payload: { dayId: second.dayId },
      };
      const refusal = await applyRefused(h, a, reused, '22023', 'a reused operation id');
      assert.match(message(refusal), /reused/i);
      assert.equal(
        (await programmeRow(a, second.programmeId)).days[0].archived,
        undefined,
        'the second programme is untouched',
      );
      // The envelope's owner must be the caller even when the caller owns the entity: b's own programme, a's id on the envelope.
      const mine = await buildProgramme(h, b, { name: 'AP-1 envelope own' });
      const mineRow = await programmeRow(b, mine.programmeId);
      const forged = {
        ...del(b, 'programme.delete', mine.programmeId, mineRow.version),
        ownerId: a.id,
      };
      await applyRefused(h, b, forged, '42501', 'an envelope that names another member as owner');
      assert.ok(await programmeRow(b, mine.programmeId), 'nothing was deleted');
    },
  );

  // ---------------------------------------------------------------- day.archive and day.restore
  await check(
    'day.archive flags one day, cancels its future pending occurrences and keeps the others; day.restore brings the day back to the schedule',
    async () => {
      const plan = await buildProgramme(h, a, { name: 'AP-1 days', day: { weekdays: EVERY_DAY } });
      assert.equal((await schedule(a, plan)).ok, true);
      const before = await pending(a, plan.programmeId);
      assert.ok(before.length > 0);
      const programme = await programmeRow(a, plan.programmeId);
      const op = del(a, 'day.archive', plan.programmeId, programme.version, { dayId: plan.dayId });
      assert.deepEqual(await applyOk(h, a, op), {
        id: plan.programmeId,
        revision: programme.version + 1,
      });
      const archived = await programmeRow(a, plan.programmeId);
      assert.equal(archived.days[0].archived, true);
      assert.equal(archived.days[0].exercises.length, 1, 'the day keeps its exercises');
      assert.equal(archived.version, programme.version + 1);
      assert.deepEqual(
        await pending(a, plan.programmeId),
        [],
        'no future occurrence of an archived day',
      );
      assert.deepEqual(
        await applyOk(h, a, op),
        { id: plan.programmeId, revision: programme.version + 1 },
        'replay',
      );
      assert.equal(
        (await programmeRow(a, plan.programmeId)).version,
        programme.version + 1,
        'a replay does not apply twice',
      );

      await applyRefused(
        h,
        a,
        del(a, 'day.archive', plan.programmeId, archived.version, { dayId: plan.dayId }),
        '22023',
        'already archived',
      );
      const refreshed = await h.rpc('refresh_schedules_v1', {}, a.token);
      assert.equal(refreshed.ok, true, brief(refreshed));
      assert.deepEqual(
        await pending(a, plan.programmeId),
        [],
        'a refresh never generates an archived day',
      );

      const restore = del(a, 'day.restore', plan.programmeId, archived.version, {
        dayId: plan.dayId,
      });
      await applyOk(h, a, restore);
      const restored = await programmeRow(a, plan.programmeId);
      assert.equal(restored.days[0].archived, undefined, 'the flag is removed on restore');
      assert.equal(
        (await pending(a, plan.programmeId)).length > 0,
        true,
        'the restored day rejoins the schedule',
      );
      await applyRefused(
        h,
        a,
        del(a, 'day.restore', plan.programmeId, restored.version, { dayId: plan.dayId }),
        '22023',
        'not archived',
      );
    },
  );
  await check(
    'day.archive and day.restore refuse a stale version, a foreign programme, an unknown day, an archived programme and a bad payload',
    async () => {
      const plan = await buildProgramme(h, a, { name: 'AP-1 day guards' });
      const programme = await programmeRow(a, plan.programmeId);
      await applyRefused(
        h,
        a,
        del(a, 'day.archive', plan.programmeId, programme.version + 1, { dayId: plan.dayId }),
        '40001',
        'a stale version',
      );
      await applyRefused(
        h,
        b,
        del(b, 'day.archive', plan.programmeId, programme.version, { dayId: plan.dayId }),
        '42501',
        'another member',
      );
      await applyRefused(
        h,
        a,
        del(a, 'day.archive', plan.programmeId, programme.version, { dayId: randomUUID() }),
        '22023',
        'an unknown day',
      );
      await applyRefused(
        h,
        a,
        del(a, 'day.archive', plan.programmeId, programme.version, {}),
        '22023',
        'no day',
      );
      await applyRefused(
        h,
        a,
        del(a, 'day.archive', plan.programmeId, programme.version, { dayId: 'x' }),
        '22023',
        'a bad day id',
      );
      await applyRefused(
        h,
        a,
        del(a, 'day.archive', plan.programmeId, programme.version, { dayId: plan.dayId, x: 1 }),
        '22023',
        'an extra field',
      );
      await applyOk(
        h,
        a,
        operation(a, 'programme.archive', plan.programmeId, programme.version, {}),
      );
      const frozen = await programmeRow(a, plan.programmeId);
      const out = await applyRefused(
        h,
        a,
        del(a, 'day.archive', plan.programmeId, frozen.version, { dayId: plan.dayId }),
        '22023',
        'an archived programme',
      );
      assert.match(message(out), /restore the programme/i);
    },
  );
  await check('an archived flag on a day must be a boolean (private.contracts days)', async () => {
    const plan = await buildProgramme(h, a, { name: 'AP-1 contract' });
    const programme = await programmeRow(a, plan.programmeId);
    const days = programme.days.map((d) => ({ ...d, archived: 'yes' }));
    const out = await h.call(`/rest/v1/programmes?id=eq.${plan.programmeId}`, {
      method: 'PATCH',
      admin: true,
      body: { days },
    });
    assert.equal(out.ok, false, 'a text flag is refused');
    assert.equal(code(out), '22023');
    const ok = await h.call(`/rest/v1/programmes?id=eq.${plan.programmeId}`, {
      method: 'PATCH',
      admin: true,
      body: { days: programme.days.map((d) => ({ ...d, archived: true })) },
    });
    assert.equal(ok.ok, true, brief(ok));
  });
  void apply;
}

export const main = (options) => runFoodSuite('manage', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
