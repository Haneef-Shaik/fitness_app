import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brief } from './identity-harness.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';
import {
  activeMember,
  addDays,
  applyOk,
  applyRefused,
  asMember,
  foodDraft,
  foodMeal,
  grams,
  localDate,
  logMeal,
  nutrients,
  operation,
  quickMeal,
  recipeMeal,
  rowsOf,
  runFoodSuite,
  saveFood,
} from './food-harness.mjs';

// MB-5 boxes 2 and 3 (PRD 9.3; AC18, and AC15 food part): the diary summary agrees with the shared fixture
// packages/domain/fixtures/food-diary.v1.json that the TypeScript summary also runs, a null macro is unknown and not zero,
// coverage is shown, remaining may be negative, and editing or archiving a food or recipe leaves logged meals unchanged.
// Targets are effective-dated with explicit backdating and replacement. Every account is synthetic and removed afterwards.

const FIXTURE = JSON.parse(
  readFileSync(join(REPO_ROOT, 'packages/domain/fixtures/food-diary.v1.json'), 'utf8'),
);
const near = (actual, expected, path) => {
  if (typeof expected === 'number' && typeof actual === 'number')
    assert.ok(Math.abs(actual - expected) < 1e-9, `${path}: ${actual} vs ${expected}`);
  else assert.equal(actual, expected, path);
};
/** Every key `expected` names is checked; extra keys in `actual` are not. */
function contains(actual, expected, path) {
  if (expected !== null && typeof expected === 'object') {
    assert.equal(typeof actual, 'object', path);
    assert.notEqual(actual, null, path);
    for (const [key, value] of Object.entries(expected))
      contains(actual[key], value, `${path}.${key}`);
  } else near(actual, expected, path);
}

export async function suite({ h, check, ids, gyms, catalogue }) {
  void gyms;
  void catalogue;
  const a = await activeMember(h, 'diary-a', ids);
  const b = await activeMember(h, 'diary-b', ids);
  const t = await activeMember(h, 'diary-targets', ids);
  const today = localDate(a.timezone);
  const summary = (member, from, to) =>
    h.rpc('diary_summary_v1', { p_from: from, p_to: to }, member.token);
  const targetOp = (member, id, over = {}, flags = {}) =>
    operation(member, 'target.save', id, 0, {
      target: {
        id,
        effectiveDate: today,
        kcal: 2000,
        protein: 100,
        carbs: null,
        fat: null,
        fibre: null,
        method: 'manual',
        ...over,
      },
      replace: false,
      confirmBackdate: false,
      ...flags,
    });

  // ---------------------------------------------------------------- AC18
  await check(
    'AC18 fixture: unknown is not zero, an unlogged day is not logged, remaining may be negative',
    async () => {
      for (const target of FIXTURE.targets) {
        const id = randomUUID();
        const out = await applyOk(
          h,
          a,
          targetOp(a, id, { ...target }, { confirmBackdate: target.effectiveDate < today }),
        );
        assert.equal(out.revision, 1);
      }
      for (const item of FIXTURE.items) {
        const row = {
          id: randomUUID(),
          owner_id: a.id,
          label: item.label,
          quantity: 1,
          unit: 'serving',
          ...item.nutrients,
          category: 'lunch',
          consumed_at: `${item.localDate}T12:00:00+05:30`,
          local_date: item.localDate,
          timezone: 'Asia/Kolkata',
          source: 'fixture',
          estimate: true,
          deleted_at: item.deleted ? '2026-11-06T00:00:00Z' : null,
        };
        const out = await h.call('/rest/v1/meal_items', { method: 'POST', admin: true, body: row });
        assert.equal(out.ok, true, brief(out));
      }
      const out = await summary(a, FIXTURE.from, FIXTURE.to);
      assert.equal(out.ok, true, brief(out));
      contains(out.data.range, FIXTURE.expected.range, 'range');
      assert.equal(out.data.days.length, 7, 'one row per calendar day');
      for (const [date, expected] of Object.entries(FIXTURE.expected.days)) {
        const day = out.data.days.find((d) => d.date === date);
        assert.ok(day, date);
        contains(day, expected, date);
      }
    },
  );
  await check(
    'a null-macro quick add is unknown in the diary, never zero, and an over-target item is allowed',
    async () => {
      const day = addDays(today, -1);
      await applyOk(
        h,
        b,
        targetOp(
          b,
          randomUUID(),
          { effectiveDate: day, kcal: 1000, protein: 80 },
          { confirmBackdate: true },
        ),
      );
      const samosa = quickMeal(day, 'Samosa', nutrients(300));
      await logMeal(h, b, samosa);
      const big = quickMeal(day, 'Thali', nutrients(1200, 20));
      await logMeal(h, b, big);
      const out = (await summary(b, day, day)).data.days[0];
      assert.equal(out.nutrients.kcal.known, 1500);
      assert.equal(out.nutrients.kcal.remaining, -500, 'negative remaining is allowed');
      assert.ok(out.nutrients.kcal.progress > 1);
      assert.equal(out.nutrients.protein.known, 20, 'the known subtotal, not a total');
      assert.equal(out.nutrients.protein.incomplete, true);
      assert.equal(out.nutrients.protein.coverage, 0.5);
      assert.equal(out.nutrients.protein.progress, null, 'no falsely precise ring');
      assert.equal(out.nutrients.carbs.known, null);
      assert.equal(out.nutrients.carbs.incomplete, true);
      const stored = await rowsOf(h, 'meal_items', `id=eq.${samosa.id}`);
      assert.equal(stored[0].protein, null, 'stored as null');
      await applyOk(h, b, operation(b, 'meal.delete', big.id, 1, {}));
      const after = (await summary(b, day, day)).data.days[0];
      assert.equal(
        after.nutrients.protein.known,
        null,
        'with the known item deleted, protein is unknown again',
      );
      assert.equal(after.nutrients.kcal.known, 300);
    },
  );
  await check('an empty member has nothing logged, nothing known and no percentages', async () => {
    const c = await activeMember(h, 'diary-empty', ids);
    const out = (await summary(c, FIXTURE.from, FIXTURE.to)).data;
    assert.equal(out.range.loggedDays, 0);
    assert.equal(out.range.notLoggedDays, 7);
    assert.equal(out.range.nutrients.kcal.known, null);
    assert.equal(out.range.nutrients.kcal.average, null);
    assert.equal(out.range.nutrients.kcal.coverage, null);
    assert.equal(out.range.adherence.kcal.percent, null);
    assert.ok(out.days.every((d) => d.logged === false && d.nutrients.kcal.known === null));
  });
  await check('the summary refuses a missing, reversed or oversized range', async () => {
    const bad = async (args, why) =>
      assert.equal((await h.rpc('diary_summary_v1', args, a.token)).ok, false, why);
    await bad({ p_from: today }, 'a missing end');
    await bad({ p_from: today, p_to: addDays(today, -1) }, 'a reversed range');
    await bad({ p_from: addDays(today, -400), p_to: today }, 'a range over 400 days');
    await bad({ p_from: 'not-a-date', p_to: today }, 'a bad date');
    assert.equal((await summary(a, addDays(today, -399), today)).data.days.length, 400);
  });

  // ---------------------------------------------------------------- AC15, food part
  await check(
    'AC15 food part: editing or archiving a food or recipe leaves logged meals unchanged',
    async () => {
      const day = addDays(today, -6);
      const foodId = await saveFood(h, a, {
        name: 'MB-5 AC15 dal',
        nutrients: nutrients(120, 6, 20, 2, 3),
      });
      const recipeId = randomUUID();
      const draft = {
        id: recipeId,
        name: 'MB-5 AC15 recipe',
        yieldServings: 2,
        cookedYield: null,
        ingredients: [{ id: randomUUID(), foodId, foodVersion: null, amount: grams(300) }],
        notes: '',
      };
      await applyOk(h, a, operation(a, 'recipe.save', recipeId, 0, { recipe: draft }));
      const foodItem = foodMeal(day, foodId, grams(150));
      const recipeItem = recipeMeal(day, recipeId, {
        kind: 'reference',
        quantity: 1,
        unit: 'serving',
      });
      await logMeal(h, a, foodItem);
      await logMeal(h, a, recipeItem);
      const read = () =>
        rowsOf(h, 'meal_items', `id=in.(${foodItem.id},${recipeItem.id})&order=id`);
      const before = await read();
      const totals = (await summary(a, day, day)).data.days[0];
      assert.equal(before.length, 2);
      // edit the food (new nutrients, name, portions), edit the recipe, archive both
      await applyOk(
        h,
        a,
        operation(a, 'food.save', foodId, 1, {
          food: foodDraft(foodId, {
            name: 'MB-5 AC15 dal (reformulated)',
            nutrients: nutrients(999, 99, 99, 99, 99),
            referenceQuantity: 50,
            servings: [{ name: 'tub', quantity: 1, unit: 'g' }],
          }),
        }),
      );
      await applyOk(
        h,
        a,
        operation(a, 'recipe.save', recipeId, 1, {
          recipe: { ...draft, name: 'MB-5 AC15 recipe v2', yieldServings: 10 },
        }),
      );
      await applyOk(h, a, operation(a, 'food.archive', foodId, 2, { archived: true }));
      await applyOk(h, a, operation(a, 'recipe.archive', recipeId, 2, { archived: true }));
      assert.deepEqual(await read(), before, 'the logged rows are byte-identical');
      assert.deepEqual(
        (await summary(a, day, day)).data.days[0],
        totals,
        'and so are the diary totals',
      );
      // the exact versions they used stay readable, as do the items' own names and values
      assert.equal(
        (await asMember(h, a, 'food_revisions', `food_id=eq.${foodId}&version=eq.1`)).data[0]
          .snapshot.name,
        'MB-5 AC15 dal',
      );
      assert.equal(
        (await asMember(h, a, 'recipe_revisions', `recipe_id=eq.${recipeId}&version=eq.1`)).data[0]
          .snapshot.name,
        'MB-5 AC15 recipe',
      );
      // a new log uses the new version (once restored)
      await applyOk(h, a, operation(a, 'food.archive', foodId, 2, { archived: false }));
      const fresh = foodMeal(day, foodId, { kind: 'reference', quantity: 50, unit: 'g' });
      await logMeal(h, a, fresh);
      const row = (await rowsOf(h, 'meal_items', `id=eq.${fresh.id}`))[0];
      assert.equal(row.food_version, 2);
      near(row.kcal, 999, 'the new version values');
      assert.deepEqual(
        await rowsOf(h, 'meal_items', `id=in.(${foodItem.id},${recipeItem.id})&order=id`),
        before,
      );
    },
  );

  // ---------------------------------------------------------------- targets
  await check(
    'a target is effective-dated, defaults to today, and replaying it returns the original outcome',
    async () => {
      const id = randomUUID();
      const op = targetOp(t, id);
      const out = await applyOk(h, t, op);
      assert.deepEqual(out, { id, revision: 1 });
      assert.deepEqual(await applyOk(h, t, op), out);
      const rows = (await asMember(h, t, 'nutrition_targets', `owner_id=eq.${t.id}`)).data;
      assert.equal(rows.length, 1);
      assert.deepEqual(
        [rows[0].effective_date, rows[0].kcal, rows[0].protein, rows[0].carbs, rows[0].method],
        [today, 2000, 100, null, 'manual'],
      );
      await applyRefused(
        h,
        t,
        { ...op, payload: { ...op.payload, replace: true } },
        '22023',
        'changed replay input',
      );
    },
  );
  await check(
    'a second target on the same date needs an explicit replace, which keeps the id and counts a revision',
    async () => {
      const [stored] = await rowsOf(h, 'nutrition_targets', `owner_id=eq.${t.id}`);
      await applyRefused(
        h,
        t,
        targetOp(t, randomUUID(), { kcal: 2200 }),
        '40001',
        'an unconfirmed replace',
      );
      const out = await applyOk(
        h,
        t,
        targetOp(
          t,
          randomUUID(),
          { kcal: 2200, protein: 120, method: 'estimate' },
          { replace: true },
        ),
      );
      assert.deepEqual(out, { id: stored.id, revision: 2 });
      const rows = await rowsOf(h, 'nutrition_targets', `owner_id=eq.${t.id}`);
      assert.equal(rows.length, 1);
      assert.deepEqual(
        [rows[0].kcal, rows[0].protein, rows[0].method, rows[0].revision],
        [2200, 120, 'estimate', 2],
      );
    },
  );
  await check('a backdated target needs confirmation, and a future target does not', async () => {
    const past = addDays(today, -3);
    await applyRefused(
      h,
      t,
      targetOp(t, randomUUID(), { effectiveDate: past }),
      '40001',
      'an unconfirmed backdate',
    );
    await applyOk(
      h,
      t,
      targetOp(t, randomUUID(), { effectiveDate: past, kcal: 1900 }, { confirmBackdate: true }),
    );
    await applyOk(
      h,
      t,
      targetOp(t, randomUUID(), { effectiveDate: addDays(today, 10), kcal: 1800 }),
    );
    const dates = (
      await rowsOf(h, 'nutrition_targets', `owner_id=eq.${t.id}&order=effective_date`)
    ).map((r) => r.effective_date);
    assert.deepEqual(dates, [past, today, addDays(today, 10)]);
  });
  await check(
    'the preview compares what is in effect, what replaces it, and how many logged days it would change',
    async () => {
      for (const offset of [-2, -1])
        await logMeal(h, t, quickMeal(addDays(today, offset), `Day ${offset}`, nutrients(500)));
      const preview = async (date) =>
        (await h.rpc('target_preview_v1', { p_effective: date }, t.token)).data;
      const future = await preview(addDays(today, 5));
      assert.equal(future.existingOnDate, null);
      assert.equal(future.inEffect.kcal, 2200);
      assert.equal(future.laterTarget.kcal, 1800);
      assert.equal(future.requiresReplace, false);
      assert.equal(future.requiresBackdate, false);
      const same = await preview(today);
      assert.equal(same.existingOnDate.kcal, 2200);
      assert.equal(same.requiresReplace, true);
      assert.equal(same.loggedDaysAffected, 0, 'no logged day falls on today yet');
      const early = await preview(addDays(today, -6));
      assert.equal(early.inEffect, null);
      assert.equal(early.laterTarget.kcal, 1900);
      assert.equal(early.requiresBackdate, true);
      assert.equal(early.loggedDaysAffected, 0, 'the logged days sit after the target at today-3');
      const mid = await preview(addDays(today, -3));
      assert.equal(mid.existingOnDate.kcal, 1900);
      assert.equal(mid.loggedDaysAffected, 2, 'days -2 and -1 are logged and fall under it');
      assert.equal((await h.rpc('target_preview_v1', { p_effective: 'nope' }, t.token)).ok, false);
    },
  );
  await check(
    'a target refuses a zero kcal, a negative macro, nothing at all and a bad method or date',
    async () => {
      const refuse = (over, why) =>
        applyRefused(
          h,
          t,
          targetOp(t, randomUUID(), { effectiveDate: addDays(today, 20), ...over }),
          '22023',
          why,
        );
      await refuse({ kcal: 0 }, 'zero kcal');
      await refuse({ kcal: -5 }, 'negative kcal');
      await refuse({ protein: -1 }, 'a negative macro');
      await refuse({ kcal: null, protein: null }, 'nothing stated');
      await refuse({ method: 'guess' }, 'an unknown method');
      await refuse({ effectiveDate: '2026-13-01' }, 'a bad date');
      await refuse({ kcal: 'plenty' }, 'a text value');
      assert.equal(
        (
          await rowsOf(
            h,
            'nutrition_targets',
            `owner_id=eq.${t.id}&effective_date=gte.${addDays(today, 20)}`,
          )
        ).length,
        0,
      );
      const warned = await applyOk(
        h,
        t,
        targetOp(t, randomUUID(), {
          effectiveDate: addDays(today, 21),
          kcal: 3000,
          protein: 10,
          carbs: 10,
          fat: 10,
        }),
      );
      assert.deepEqual(warned.warnings, ['energy_mismatch']);
      assert.equal(
        (
          await rowsOf(
            h,
            'nutrition_targets',
            `owner_id=eq.${t.id}&effective_date=eq.${addDays(today, 21)}`,
          )
        )[0].kcal,
        3000,
      );
    },
  );
  await check(
    'a target never changes logged intake, and another member cannot touch it',
    async () => {
      const before = await rowsOf(h, 'meal_items', `owner_id=eq.${t.id}&order=id`);
      await applyOk(h, t, targetOp(t, randomUUID(), { kcal: 1500 }, { replace: true }));
      assert.deepEqual(await rowsOf(h, 'meal_items', `owner_id=eq.${t.id}&order=id`), before);
      const [row] = await rowsOf(
        h,
        'nutrition_targets',
        `owner_id=eq.${t.id}&effective_date=eq.${today}`,
      );
      await applyRefused(
        h,
        b,
        targetOp(b, row.id, { effectiveDate: addDays(today, 40) }),
        '40001',
        "B reusing A's target id",
      );
      assert.equal((await rowsOf(h, 'nutrition_targets', `id=eq.${row.id}`))[0].owner_id, t.id);
      assert.deepEqual((await asMember(h, b, 'nutrition_targets', `owner_id=eq.${t.id}`)).data, []);
      const direct = await h.call('/rest/v1/nutrition_targets', {
        method: 'POST',
        token: t.token,
        body: { id: randomUUID(), owner_id: t.id, effective_date: addDays(today, 50), kcal: 1 },
      });
      assert.equal(direct.ok, false, 'a direct insert is closed');
      const patch = await h.call(`/rest/v1/nutrition_targets?id=eq.${row.id}`, {
        method: 'PATCH',
        token: t.token,
        body: { kcal: 1 },
      });
      assert.ok(!patch.ok || patch.data.length === 0, 'a direct update is closed');
      assert.equal((await rowsOf(h, 'nutrition_targets', `id=eq.${row.id}`))[0].kcal, 1500);
    },
  );
}

export const main = (options) => runFoodSuite('diary', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
