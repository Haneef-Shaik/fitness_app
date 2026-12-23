import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { aiJobs } from './ai-jobs-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeMember,
  addDays,
  applyOk,
  applyRefused,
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

// AP-12 box 1 (PRD 24, FD10): vitamins and minerals keep the unit their source states, an unknown one is never a zero,
// and every way a meal is written carries what its food states. Through the real RPCs on a real database. Every account is
// synthetic and removed afterwards.

const near = (actual, expected, why) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, `${why}: ${actual} vs ${expected}`);
const micro = (amount, unit) => ({ amount, unit });
/** Grams of sodium, a stated zero of vitamin C, and nothing about the rest. */
const PER_100G = { sodium: micro(0.4, 'g'), iron: micro(4, 'mg'), vitaminC: micro(0, 'mg') };

export async function suite(context) {
  const { h, check, ids } = context;
  const a = await activeMember(h, 'micro-a', ids);
  const today = localDate(a.timezone);
  const food = async (id) => (await rowsOf(h, 'foods', `id=eq.${id}`))[0];
  const item = async (id) => (await rowsOf(h, 'meal_items', `id=eq.${id}`))[0];
  const save = (member, id, base, over) =>
    applyOk(h, member, operation(member, 'food.save', id, base, { food: foodDraft(id, over) }));
  const newFood = (over) => saveFood(h, a, { micronutrients: PER_100G, ...over });
  const log = async (draft) => {
    await logMeal(h, a, draft);
    return item(draft.id);
  };

  await check(
    'a food keeps each value in the unit stated, a stated zero too, and no other name',
    async () => {
      const id = await newFood();
      assert.deepEqual((await food(id)).micronutrients, PER_100G);
      const [revision] = await rowsOf(h, 'food_revisions', `food_id=eq.${id}`);
      assert.deepEqual(revision.snapshot.micronutrients, PER_100G);
      assert.deepEqual((await food(await saveFood(h, a))).micronutrients, {});
    },
  );

  await check(
    'a value with no unit, an IU, a negative, a null or an unknown name is refused and nothing is written',
    async () => {
      for (const bad of [
        { iron: { amount: 1 } },
        { iron: micro(1, 'IU') },
        { iron: micro(-1, 'mg') },
        { iron: micro('1', 'mg') },
        { iron: micro(100001, 'mg') },
        { iron: null },
        { sugar: micro(1, 'g') },
        { iron: { amount: 1, unit: 'mg', per: 'serving' } },
        null,
        [],
      ]) {
        const id = randomUUID();
        const op = operation(a, 'food.save', id, 0, {
          food: foodDraft(id, { micronutrients: bad }),
        });
        await applyRefused(h, a, op, '22023', JSON.stringify(bad), /Invalid micronutrients/);
        assert.equal(await food(id), undefined, JSON.stringify(bad));
      }
    },
  );

  await check(
    'an edit that does not mention them keeps them; a new reference amount drops them',
    async () => {
      const id = await newFood();
      await save(a, id, 1, { name: 'Renamed' });
      assert.deepEqual([(await food(id)).version, (await food(id)).micronutrients], [2, PER_100G]);
      await save(a, id, 2, { name: 'Renamed', micronutrients: { iron: micro(5, 'mg') } });
      assert.deepEqual(
        [(await food(id)).version, (await food(id)).micronutrients],
        [3, { iron: micro(5, 'mg') }],
      );
      await save(a, id, 3, { name: 'Renamed', referenceQuantity: 50 });
      assert.deepEqual([(await food(id)).version, (await food(id)).micronutrients], [4, {}]);
      const sameCount = await newFood();
      await save(a, sameCount, 1, { referenceUnit: 'ml', servings: [] });
      assert.deepEqual((await food(sameCount)).micronutrients, {}, 'another unit, the same number');
    },
  );

  await check('a logged portion scales them in the same units and never adds a name', async () => {
    const id = await newFood();
    const logged = await log(foodMeal(today, id, grams(150)));
    assert.deepEqual(Object.keys(logged.micronutrients).sort(), ['iron', 'sodium', 'vitaminC']);
    near(logged.micronutrients.sodium.amount, 0.6, 'sodium');
    near(logged.micronutrients.iron.amount, 6, 'iron');
    assert.deepEqual(
      [logged.micronutrients.sodium.unit, logged.micronutrients.iron.unit],
      ['g', 'mg'],
    );
    assert.equal(logged.micronutrients.vitaminC.amount, 0);
    const plain = await log(foodMeal(today, await saveFood(h, a), grams(150)));
    assert.deepEqual(plain.micronutrients, {});
    const quick = await log(quickMeal(today, 'tea', nutrients(40)));
    assert.deepEqual(quick.micronutrients, {});
  });

  await check(
    'editing the amount rescales; editing the food leaves the logged meal as it was',
    async () => {
      const id = await newFood();
      const draft = foodMeal(today, id, grams(100));
      await log(draft);
      await save(a, id, 1, { micronutrients: { iron: micro(40, 'mg') } });
      near((await item(draft.id)).micronutrients.iron.amount, 4, 'after the food changed');
      await logMeal(h, a, { ...draft, amount: grams(50) }, 1);
      near((await item(draft.id)).micronutrients.iron.amount, 2, 'after the amount changed');
    },
  );

  await check('copying a day carries them', async () => {
    const day = addDays(today, -3);
    const id = await newFood();
    await log(foodMeal(day, id, grams(200)));
    const out = await applyOk(
      h,
      a,
      operation(a, 'meal.copy', randomUUID(), 0, {
        sourceDate: day,
        destinationDate: addDays(today, -2),
        sourceCategory: null,
        destinationCategory: null,
        timezone: 'Asia/Kolkata',
      }),
    );
    near((await item(out.itemIds[0])).micronutrients.iron.amount, 8, 'copied iron');
  });

  await check(
    'a recipe states a value only when every ingredient does, per serving, across units',
    async () => {
      const one = await newFood({ name: 'One', aliases: [] });
      const two = await newFood({
        name: 'Two',
        aliases: [],
        micronutrients: { sodium: micro(200, 'mg'), iron: micro(2, 'mg'), calcium: micro(1, 'mg') },
      });
      const recipeId = randomUUID();
      const ingredient = (foodId) => ({
        id: randomUUID(),
        foodId,
        foodVersion: null,
        amount: grams(100),
      });
      await applyOk(
        h,
        a,
        operation(a, 'recipe.save', recipeId, 0, {
          recipe: {
            id: recipeId,
            name: 'Mix',
            yieldServings: 2,
            cookedYield: { quantity: 400, unit: 'g' },
            ingredients: [ingredient(one), ingredient(two)],
            notes: '',
          },
        }),
      );
      const served = await log(
        recipeMeal(today, recipeId, { kind: 'reference', quantity: 1, unit: 'serving' }),
      );
      // vitaminC and calcium are each stated by one ingredient only: unknown for the recipe, not a partial sum.
      assert.deepEqual(Object.keys(served.micronutrients).sort(), ['iron', 'sodium']);
      assert.equal(served.micronutrients.sodium.unit, 'g');
      near(
        served.micronutrients.sodium.amount,
        (0.4 + 0.2) / 2,
        'sodium per serving, g and mg together',
      );
      assert.equal(served.micronutrients.iron.unit, 'mg');
      near(served.micronutrients.iron.amount, (4 + 2) / 2, 'iron per serving');
      // Micrograms, alone and beside milligrams.
      const three = await newFood({
        name: 'Three',
        aliases: [],
        micronutrients: { vitaminD: micro(10, 'ug'), iron: micro(500, 'ug') },
      });
      const four = await newFood({
        name: 'Four',
        aliases: [],
        micronutrients: { vitaminD: micro(6, 'ug'), iron: micro(1.5, 'mg') },
      });
      const traceId = randomUUID();
      await applyOk(
        h,
        a,
        operation(a, 'recipe.save', traceId, 0, {
          recipe: {
            id: traceId,
            name: 'Trace',
            yieldServings: 2,
            cookedYield: null,
            ingredients: [ingredient(three), ingredient(four)],
            notes: '',
          },
        }),
      );
      const trace = await log(
        recipeMeal(today, traceId, { kind: 'reference', quantity: 1, unit: 'serving' }),
      );
      assert.deepEqual(
        [trace.micronutrients.vitaminD.unit, trace.micronutrients.iron.unit],
        ['ug', 'g'],
      );
      near(trace.micronutrients.vitaminD.amount, 8, 'vitamin D in micrograms');
      near(
        trace.micronutrients.iron.amount,
        (0.0005 + 0.0015) / 2,
        'iron, micrograms beside milligrams',
      );
      const weighed = await log(recipeMeal(today, recipeId, grams(100)));
      near(weighed.micronutrients.iron.amount, (4 + 2) / 4, 'a quarter of the cooked weight');
    },
  );

  await check(
    'an AI proposal confirmed against a food of the member carries what that food states',
    async () => {
      const ai = aiJobs(context);
      const found = await ai.service('ai_spend_summary_v1');
      await ai.cap(1_000_000_000_000);
      try {
        const m = await ai.member();
        const foodId = await saveFood(h, m, {
          name: 'Roti',
          aliases: [],
          referenceQuantity: 40,
          referenceUnit: 'g',
          nutrients: nutrients(100, 3, 20, 1, 2),
          servings: [{ name: 'piece', quantity: 40, unit: 'g' }],
          micronutrients: { iron: micro(1, 'mg') },
        });
        const sent = ai.describe(m);
        await ai.submit(m, sent);
        await ai.work();
        const roti = (await ai.get(m, sent.id)).candidates[1];
        assert.equal(roti.foodId, foodId);
        const row = ai.confirmRow(roti);
        await ai.confirm(m, sent.id, [row]);
        // The proposal counts in pieces; the logged item in the food's grams, and the value follows the item.
        const logged = await item(row.mealItemId);
        assert.deepEqual(
          [logged.quantity, logged.unit, logged.food_id],
          [40 * roti.quantity, 'g', foodId],
        );
        near(logged.micronutrients.iron.amount, roti.quantity, 'iron of the confirmed roti');
      } finally {
        // The cap that was in force comes back; a stack that had none is left refusing everything.
        await ai.service('ai_spend_cap_set_v1', {
          p_daily_micros: found.dayCapMicros ?? 0,
          p_monthly_micros: found.monthCapMicros ?? 0,
        });
      }
    },
  );

  await check(
    'deleting and restoring a meal keeps its values, though a food behind it is gone',
    async () => {
      const gone = await newFood({ name: 'Gone', aliases: [] });
      const kept = await newFood({ name: 'Kept', aliases: [] });
      const recipeId = randomUUID();
      const version = (base, ...foods) =>
        applyOk(
          h,
          a,
          operation(a, 'recipe.save', recipeId, base, {
            recipe: {
              id: recipeId,
              name: 'Shrinking',
              yieldServings: 1,
              cookedYield: null,
              ingredients: foods.map((foodId) => ({
                id: randomUUID(),
                foodId,
                foodVersion: null,
                amount: grams(100),
              })),
              notes: '',
            },
          }),
        );
      await version(0, gone, kept);
      const draft = recipeMeal(today, recipeId, {
        kind: 'reference',
        quantity: 1,
        unit: 'serving',
      });
      await log(draft);
      await version(1, kept);
      await applyOk(h, a, operation(a, 'food.delete', gone, 1, {}));
      await applyOk(h, a, operation(a, 'meal.delete', draft.id, 1, {}));
      await applyOk(h, a, operation(a, 'meal.restore', draft.id, 2, {}));
      near((await item(draft.id)).micronutrients.iron.amount, 8, 'iron after the restore');
    },
  );

  await check('no client writes them directly, and another member reads none of them', async () => {
    const id = await newFood();
    const draft = foodMeal(today, id, grams(100));
    await log(draft);
    const b = await activeMember(h, 'micro-b', ids);
    for (const [table, key] of [
      ['foods', id],
      ['meal_items', draft.id],
    ]) {
      const read = await h.call(`/rest/v1/${table}?id=eq.${key}&select=micronutrients`, {
        token: b.token,
      });
      assert.deepEqual([read.ok, read.data], [true, []], table);
      const write = await h.call(`/rest/v1/${table}?id=eq.${key}`, {
        method: 'PATCH',
        token: a.token,
        body: { micronutrients: { iron: micro(999, 'mg') } },
      });
      assert.equal(write.ok, false, `${table} write`);
    }
    near((await item(draft.id)).micronutrients.iron.amount, 4, 'unchanged');
    // Even the service role cannot store a value the database does not know how to read. The next version is named, so it
    // is the column's check that answers (23514), not the version guard.
    const forged = await h.call(`/rest/v1/foods?id=eq.${id}`, {
      method: 'PATCH',
      admin: true,
      body: { version: 2, micronutrients: { iron: micro(1, 'IU') } },
    });
    assert.deepEqual(
      [forged.ok, forged.data?.code],
      [false, '23514'],
      'the column refuses an unknown unit',
    );
    const overwritten = await h.call(`/rest/v1/meal_items?id=eq.${draft.id}`, {
      method: 'PATCH',
      admin: true,
      body: { micronutrients: { iron: micro(999, 'mg') } },
    });
    assert.equal(overwritten.ok, true, 'the service role may touch the row');
    near(
      (await item(draft.id)).micronutrients.iron.amount,
      4,
      'the database derives it, whatever is sent',
    );
  });
}

export const main = (options) => runFoodSuite('AP-12 micronutrients', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
