import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeMember,
  applyOk,
  foodDraft,
  foodMeal,
  localDate,
  logMeal,
  operation,
  portion,
  runFoodSuite,
} from './food-harness.mjs';

// Packaged products in food search (H-04) on a stack that holds the G14.data seed (scripts/backend/replay-g14.mjs loads it): what
// the app does when a member finds a branded product by name and logs it. The app's own limit is used: USDA records share it
// and come first at the same rank, so a very short or generic search ("raw") can still miss products. The Open Food Facts record is never copied into the ownerless catalogue: each member
// who logs it gets a food of their own, so two members logging one product must not meet.

const LIMIT = 100;

export async function suite({ h, check, ids }) {
  const a = await activeMember(h, 'packaged-a', ids);
  const b = await activeMember(h, 'packaged-b', ids);
  const today = localDate('Asia/Kolkata');
  const products = async (query, member) => {
    const out = await h.rpc(
      'search_catalogue_v1',
      { p_query: query, p_limit: LIMIT },
      member.token,
    );
    assert.equal(out.ok, true, `searching ${query}`);
    return out.data.filter((item) => item.source === 'open-food-facts');
  };
  const read = async (path, member) => (await h.call(path, { token: member.token })).data;
  /** The save the app sends for a product, as productFood in apps/mobile builds it. */
  const saveOf = (member, item, id) =>
    operation(member, 'food.save', id, 0, {
      food: foodDraft(id, {
        name: item.name,
        aliases: [],
        brand: item.brand,
        nutrients: item.nutrients,
        micronutrients: {},
        servings: item.portions,
        source: `Open Food Facts (ODbL) · barcode ${item.sourceRecordId} · ${item.sourceUrl}`,
      }),
    });

  await check('a branded product is found by its name, with its brand and its page', async () => {
    const found = (await products('spiced chunky chicken', a))[0];
    assert.equal(found.brand, 'Cup Noodles');
    assert.equal(found.sourceUrl, 'https://world.openfoodfacts.org/product/8901014004935');
  });

  await check(
    'two members log the same product: each gets a food and a meal of their own, a repeated save makes no second food',
    async () => {
      const item = (await products('spiced chunky chicken', a))[0];
      const foods = [];
      for (const member of [a, b]) {
        const id = randomUUID();
        const save = saveOf(member, item, id);
        await applyOk(h, member, save);
        await applyOk(h, member, save);
        const meal = foodMeal(today, id, portion('70 g', 1), { foodVersion: 1 });
        await logMeal(h, member, meal);
        const rows = await read(
          `/rest/v1/foods?select=id,source,nutrients&owner_id=eq.${member.id}`,
          member,
        );
        assert.deepEqual(
          rows.map((row) => row.id),
          [id],
        );
        assert.deepEqual(rows[0].nutrients, item.nutrients);
        assert.match(rows[0].source, /openfoodfacts\.org\/product\/8901014004935$/);
        const [logged] = await read(
          `/rest/v1/meal_items?select=label,food_id,kcal&id=eq.${meal.id}`,
          member,
        );
        assert.equal(logged.label, item.name);
        assert.equal(logged.food_id, id);
        assert.ok(Math.abs(logged.kcal - 463 * 0.7) < 0.01, `kcal ${logged.kcal}`);
        foods.push(id);
      }
      assert.deepEqual(await read(`/rest/v1/foods?select=id&id=eq.${foods[0]}`, b), []);
    },
  );

  await check('no Open Food Facts record is an ownerless catalogue food', async () => {
    const out = await h.call(
      '/rest/v1/foods?select=id&owner_id=is.null&source=ilike.*open*food*facts*',
      { admin: true },
    );
    assert.deepEqual(out.data, []);
  });
}

export const main = (options) => runFoodSuite('packaged foods', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
