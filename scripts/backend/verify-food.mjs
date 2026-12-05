import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeMember,
  apply,
  applyOk,
  applyRefused,
  asMember,
  catalogueFood,
  code,
  foodDraft,
  foodMeal,
  grams,
  linkedGymStaff,
  localDate,
  logMeal,
  message,
  nutrients,
  operation,
  portion,
  quickMeal,
  recipeMeal,
  rowsOf,
  runFoodSuite,
  saveFood,
  addDays,
} from './food-harness.mjs';

// MB-5 box 1 (PRD 9.1-9.2): food versions, servings and household portions, custom foods, quick add, recipes, copy and
// favourites through apply_operation_v1, with RLS cross-user and gym-staff tests. Every account is synthetic and removed
// afterwards. Values are checked against hand-computed numbers, not against the code under test.

const near = (actual, expected, why) =>
  assert.ok(
    actual !== null && Math.abs(Number(actual) - expected) < 1e-9,
    `${why}: ${actual} vs ${expected}`,
  );

export async function suite({ h, check, ids, catalogue, gyms }) {
  const a = await activeMember(h, 'food-a', ids);
  const b = await activeMember(h, 'food-b', ids);
  const today = localDate(a.timezone);
  const yesterday = addDays(today, -1);
  const save = (member, id, base, food) => operation(member, 'food.save', id, base, { food });
  const itemRow = async (id) => (await rowsOf(h, 'meal_items', `id=eq.${id}`))[0];

  // ---------------------------------------------------------------- custom foods and versions
  const foodId = randomUUID();
  await check(
    'a custom food is created as version 1, private to its owner, with its revision kept',
    async () => {
      const out = await applyOk(h, a, save(a, foodId, 0, foodDraft(foodId)));
      assert.deepEqual(out, { id: foodId, revision: 1 });
      const rows = (await asMember(h, a, 'foods', `id=eq.${foodId}`)).data;
      assert.equal(rows.length, 1);
      assert.equal(rows[0].owner_id, a.id);
      assert.equal(rows[0].version, 1);
      assert.equal(rows[0].archived, false);
      const revisions = (await asMember(h, a, 'food_revisions', `food_id=eq.${foodId}`)).data;
      assert.deepEqual(
        revisions.map((r) => r.version),
        [1],
      );
      assert.equal(revisions[0].snapshot.name, 'MB-5 dal');
    },
  );
  await check(
    'replaying a create returns the original outcome and a changed replay is refused',
    async () => {
      const id = randomUUID();
      const op = save(a, id, 0, foodDraft(id, { name: 'Replay dal' }));
      const first = await applyOk(h, a, op);
      assert.deepEqual(await applyOk(h, a, op), first);
      assert.equal((await rowsOf(h, 'foods', `id=eq.${id}`)).length, 1);
      await applyRefused(
        h,
        a,
        { ...op, payload: { food: foodDraft(id, { name: 'Other input' }) } },
        '22023',
        'a reused operation id with other input',
      );
    },
  );
  await check(
    'an edit creates the next version, keeps the older one readable and refuses a stale or future base',
    async () => {
      const out = await applyOk(
        h,
        a,
        save(
          a,
          foodId,
          1,
          foodDraft(foodId, { nutrients: nutrients(140, 7, 22, 3, 4), name: 'MB-5 dal v2' }),
        ),
      );
      assert.deepEqual(out, { id: foodId, revision: 2 });
      const row = (await asMember(h, a, 'foods', `id=eq.${foodId}`)).data[0];
      assert.equal(row.version, 2);
      assert.equal(row.name, 'MB-5 dal v2');
      const revisions = (
        await asMember(h, a, 'food_revisions', `food_id=eq.${foodId}&order=version`)
      ).data;
      assert.deepEqual(
        revisions.map((r) => [r.version, r.snapshot.name, r.snapshot.nutrients.kcal]),
        [
          [1, 'MB-5 dal', 120],
          [2, 'MB-5 dal v2', 140],
        ],
      );
      await applyRefused(h, a, save(a, foodId, 1, foodDraft(foodId)), '40001', 'a stale base');
      await applyRefused(
        h,
        a,
        save(a, foodId, 5, foodDraft(foodId)),
        '40001',
        'a base ahead of the food',
      );
      assert.equal((await asMember(h, a, 'foods', `id=eq.${foodId}`)).data[0].version, 2);
    },
  );
  await check('a save that changes nothing keeps the version and adds no revision', async () => {
    const same = foodDraft(foodId, { nutrients: nutrients(140, 7, 22, 3, 4), name: 'MB-5 dal v2' });
    assert.deepEqual(await applyOk(h, a, save(a, foodId, 2, same)), { id: foodId, revision: 2 });
    const revisions = (await asMember(h, a, 'food_revisions', `food_id=eq.${foodId}`)).data;
    assert.equal(revisions.length, 2);
    assert.equal((await asMember(h, a, 'foods', `id=eq.${foodId}`)).data[0].version, 2);
  });
  await check('a food needs kcal or a macro, valid portions and a sane reference', async () => {
    const refused = async (overrides, why, pattern) => {
      const id = randomUUID();
      await applyRefused(h, a, save(a, id, 0, foodDraft(id, overrides)), '22023', why, pattern);
      assert.equal((await rowsOf(h, 'foods', `id=eq.${id}`)).length, 0, `${why} stored nothing`);
    };
    await refused({ nutrients: nutrients(null) }, 'no value at all', /kcal or at least one macro/);
    await refused(
      { nutrients: nutrients(null, null, null, null, 4) },
      'fibre alone',
      /kcal or at least one macro/,
    );
    await refused({ referenceQuantity: 0 }, 'a zero reference', /Invalid reference quantity/);
    await refused(
      { referenceQuantity: 100_001 },
      'an oversized reference',
      /Invalid reference quantity/,
    );
    await refused({ referenceUnit: 'cup' }, 'an unknown unit', /Invalid reference unit/);
    await refused({ name: '   ' }, 'a blank name', /Invalid name/);
    await refused({ nutrients: nutrients(-1, 1, 1, 1) }, 'a negative value', /Invalid nutrients/);
    await refused(
      { servings: [{ name: 'bowl', quantity: 0, unit: 'g' }] },
      'a zero portion',
      /Invalid portion quantity/,
    );
    await refused(
      { servings: [{ name: 'bowl', quantity: 5, unit: 'cup' }] },
      'a portion in an unknown unit',
      /Invalid portion unit/,
    );
    await refused(
      {
        servings: [
          { name: 'bowl', quantity: 5, unit: 'g' },
          { name: 'bowl', quantity: 6, unit: 'g' },
        ],
      },
      'two portions with one name',
      /Portion names must differ/,
    );
    const id = randomUUID();
    await applyOk(
      h,
      a,
      save(a, id, 0, foodDraft(id, { nutrients: nutrients(null, null, null, 0, null) })),
    );
  });
  await check('a macro-energy mismatch warns and never changes the stated kcal', async () => {
    const id = randomUUID();
    const out = await applyOk(
      h,
      a,
      save(a, id, 0, foodDraft(id, { nutrients: nutrients(500, 10, 10, 10, null) })),
    );
    assert.deepEqual(out.warnings, ['energy_mismatch']);
    assert.equal((await rowsOf(h, 'foods', `id=eq.${id}`))[0].nutrients.kcal, 500);
    const ok = randomUUID();
    const clean = await applyOk(
      h,
      a,
      save(a, ok, 0, foodDraft(ok, { nutrients: nutrients(170, 10, 10, 10, null) })),
    );
    assert.equal(clean.warnings, undefined);
    // Inside the tolerance (20 kcal, or 20% of the larger figure) nothing warns: 4x10 + 4x10 + 9x10 = 170 against 180, and
    // 4x100 + 4x100 + 9x20 = 980 against 1100 (a gap of 120 kcal, under 220).
    for (const [kcal, p, c, f] of [
      [180, 10, 10, 10],
      [1100, 100, 100, 20],
    ]) {
      const quietId = randomUUID();
      const quiet = await applyOk(
        h,
        a,
        save(a, quietId, 0, foodDraft(quietId, { nutrients: nutrients(kcal, p, c, f, null) })),
      );
      assert.equal(quiet.warnings, undefined, `${kcal} kcal against ${p}/${c}/${f}`);
    }
  });
  await check(
    'archiving a food hides it from the default search, keeps it findable, and blocks new logs until restored',
    async () => {
      const id = await saveFood(h, a, { name: 'MB-5 archive me' });
      const found = (args) => h.rpc('search_foods_v1', args, a.token);
      assert.equal((await found({ p_query: 'archive me' })).data.length, 1);
      await applyOk(h, a, operation(a, 'food.archive', id, 1, { archived: true }));
      assert.equal((await found({ p_query: 'archive me' })).data.length, 0);
      const included = (await found({ p_query: 'archive me', p_archived: 'include' })).data;
      assert.equal(included.length, 1);
      assert.equal(included[0].archived, true);
      assert.equal((await found({ p_query: 'archive me', p_archived: 'only' })).data.length, 1);
      await applyRefused(
        h,
        a,
        operation(a, 'food.archive', id, 9, { archived: false }),
        '40001',
        'a stale archive',
      );
      const blocked = await applyRefused(
        h,
        a,
        operation(a, 'meal.log', randomUUID(), 0, { meal: foodMeal(today, id, grams(100)) }),
        '22023',
        'logging an archived food',
      );
      assert.match(message(blocked), /archived/i);
      await applyOk(h, a, operation(a, 'food.archive', id, 1, { archived: false }));
      assert.equal((await found({ p_query: 'archive me' })).data.length, 1);
      await logMeal(h, a, foodMeal(today, id, grams(100)));
    },
  );

  // ---------------------------------------------------------------- logging foods, portions and quick add
  const catalogueId = await catalogueFood(h, catalogue);
  const milkId = await saveFood(h, a, {
    name: 'MB-5 milk',
    referenceUnit: 'ml',
    nutrients: nutrients(60, 3, 5, 3, 0),
    servings: [{ name: 'glass', quantity: 200, unit: 'ml' }],
  });
  const dalId = await saveFood(h, a, {
    name: 'MB-5 plain dal',
    nutrients: nutrients(120, 6, 20, null, null),
    servings: [
      { name: 'katori', quantity: 150, unit: 'g' },
      { name: 'glass', quantity: 200, unit: 'ml' },
    ],
  });
  await check(
    'a food logged by quantity is scaled on the server, unknown values stay unknown, and the version is recorded',
    async () => {
      const meal = foodMeal(today, dalId, grams(150));
      const out = await logMeal(h, a, meal);
      assert.deepEqual(out, { id: meal.id, revision: 1 });
      const row = await itemRow(meal.id);
      near(row.kcal, 180, 'kcal');
      near(row.protein, 9, 'protein');
      near(row.carbs, 30, 'carbs');
      assert.equal(row.fat, null, 'an unknown fat is not zero');
      assert.equal(row.fibre, null);
      assert.equal(row.food_id, dalId);
      assert.equal(row.food_version, 1);
      assert.equal(row.label, 'MB-5 plain dal');
      assert.equal(row.estimate, false);
      assert.equal(row.portion, null);
      near(row.quantity, 150, 'quantity');
      assert.equal(row.unit, 'g');
      assert.equal(row.confirmed, true);
      assert.equal(row.revision, 1);
    },
  );
  await check(
    'a household portion converts through the food own entry and the conversion is snapshotted',
    async () => {
      const meal = foodMeal(today, dalId, portion('katori', 2));
      await logMeal(h, a, meal);
      const row = await itemRow(meal.id);
      near(row.kcal, 360, 'kcal');
      near(row.quantity, 300, 'the equivalent weight');
      assert.equal(row.unit, 'g');
      assert.deepEqual(row.portion, { name: 'katori', count: 2, quantity: 150, unit: 'g' });
      const milk = foodMeal(today, milkId, portion('glass', 1.5));
      await logMeal(h, a, milk);
      near((await itemRow(milk.id)).kcal, 180, 'milk 300 ml at 60 per 100 ml');
    },
  );
  await check('no unknown density turns millilitres into grams, in either direction', async () => {
    const log = (id, amount) =>
      applyRefused(
        h,
        a,
        operation(a, 'meal.log', randomUUID(), 0, { meal: foodMeal(today, id, amount) }),
        '22023',
      );
    await log(dalId, { kind: 'reference', quantity: 100, unit: 'ml' });
    await log(dalId, portion('glass', 1));
    await log(milkId, grams(100));
    await log(milkId, { kind: 'reference', quantity: 1, unit: 'serving' });
  });
  await check(
    'a bad quantity, an unknown portion or an oversized amount stores nothing',
    async () => {
      const before = (await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}`)).length;
      const log = (amount, why, pattern) =>
        applyRefused(
          h,
          a,
          operation(a, 'meal.log', randomUUID(), 0, { meal: foodMeal(today, dalId, amount) }),
          '22023',
          why,
          pattern,
        );
      await log(grams(0), 'zero', /Invalid quantity/);
      await log(grams(-5), 'negative', /Invalid quantity/);
      await log(grams(100_001), 'over 100,000 g', /Invalid portion/);
      await log(portion('bowl', 1), 'a portion the food lacks', /no such portion/);
      await log(portion('katori', 0), 'zero portions', /Invalid portion count/);
      await log(
        { kind: 'reference', quantity: 'ten', unit: 'g' },
        'text for a number',
        /Invalid quantity/,
      );
      await log(
        portion('katori', 1001),
        'over 1,000 servings of a portion',
        /Invalid portion count/,
      );
      assert.equal((await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}`)).length, before);
      await logMeal(h, a, foodMeal(today, dalId, grams(100_000)));
    },
  );
  await check(
    'a catalogue food can be logged by anyone, another member private food cannot',
    async () => {
      const mine = foodMeal(today, catalogueId, portion('roti', 3));
      await logMeal(h, a, mine);
      const row = await itemRow(mine.id);
      near(row.kcal, 360, '3 x 40 g at 300 per 100 g');
      assert.equal(row.food_version, 1);
      assert.equal(row.source, 'MB-5 test catalogue:1');
      const stolen = await applyRefused(
        h,
        b,
        operation(b, 'meal.log', randomUUID(), 0, { meal: foodMeal(today, foodId, grams(100)) }),
        '42501',
        'a private food of another member',
      );
      assert.match(message(stolen), /not found/i);
      await logMeal(h, b, foodMeal(today, catalogueId, grams(100)));
    },
  );
  await check(
    'a quick add keeps blank macros unknown, is an estimate, and needs at least one value',
    async () => {
      const meal = quickMeal(today, 'Samosa', nutrients(250));
      await logMeal(h, a, meal);
      const row = await itemRow(meal.id);
      assert.equal(row.kcal, 250);
      for (const key of ['protein', 'carbs', 'fat', 'fibre']) assert.equal(row[key], null, key);
      assert.equal(row.estimate, true);
      assert.equal(row.food_id, null);
      assert.equal(row.source, 'member-quick-add:v1');
      const macros = quickMeal(today, 'Protein shake', nutrients(null, 24));
      await logMeal(h, a, macros);
      assert.equal((await itemRow(macros.id)).kcal, null);
      const refused = (n, why, pattern) =>
        applyRefused(
          h,
          a,
          operation(a, 'meal.log', randomUUID(), 0, { meal: quickMeal(today, 'Nothing', n) }),
          '22023',
          why,
          pattern,
        );
      await refused(nutrients(null), 'no value', /at least one value/);
      await refused(nutrients(-1), 'a negative value', /Invalid nutrients/);
      await refused(nutrients('lots'), 'a text value', /Invalid nutrients/);
      await applyRefused(
        h,
        a,
        operation(a, 'meal.log', randomUUID(), 0, { meal: quickMeal(today, '  ', nutrients(10)) }),
        '22023',
        'a blank label',
        /Invalid label/,
      );
      await applyRefused(
        h,
        a,
        operation(a, 'meal.log', randomUUID(), 0, {
          meal: quickMeal(today, 'Late', nutrients(10), { localDate: yesterday }),
        }),
        '22023',
        'a date that does not match the time',
      );
    },
  );
  await check('replaying a meal log returns the original outcome and logs once', async () => {
    const meal = quickMeal(today, 'Replay chai', nutrients(80));
    const op = operation(a, 'meal.log', meal.id, 0, { meal });
    const first = await applyOk(h, a, op);
    assert.deepEqual(await applyOk(h, a, op), first);
    assert.equal((await rowsOf(h, 'meal_items', `id=eq.${meal.id}`)).length, 1);
    const changed = quickMeal(today, 'Replay chai', nutrients(81), { id: meal.id });
    await applyRefused(
      h,
      a,
      { ...op, payload: { meal: changed } },
      '22023',
      'changed replay input',
    );
  });

  // ---------------------------------------------------------------- editing, deleting, restoring items
  await check(
    'an item edit needs the current revision, recomputes from the logged food version and keeps it',
    async () => {
      const id = await saveFood(h, a, {
        name: 'MB-5 editable',
        nutrients: nutrients(100, 10, 10, 1, 1),
      });
      const meal = foodMeal(today, id, grams(100));
      await logMeal(h, a, meal);
      await applyOk(
        h,
        a,
        save(
          a,
          id,
          1,
          foodDraft(id, { name: 'MB-5 editable v2', nutrients: nutrients(999, 99, 99, 9, 9) }),
        ),
      );
      const out = await logMeal(h, a, { ...meal, amount: grams(200), category: 'dinner' }, 1);
      assert.deepEqual(out, { id: meal.id, revision: 2 });
      const row = await itemRow(meal.id);
      near(row.kcal, 200, 'recomputed from version 1, not the edited food');
      assert.equal(row.food_version, 1);
      assert.equal(row.label, 'MB-5 editable');
      assert.equal(row.category, 'dinner');
      assert.equal(row.revision, 2);
      await applyRefused(
        h,
        a,
        operation(a, 'meal.edit', meal.id, 1, { meal: { ...meal, amount: grams(50) } }),
        '40001',
        'a stale edit',
      );
      const newer = await applyOk(
        h,
        a,
        operation(a, 'meal.edit', meal.id, 2, {
          meal: { ...meal, amount: grams(100), foodVersion: 2 },
        }),
      );
      assert.equal(newer.revision, 3);
      const moved = await itemRow(meal.id);
      near(moved.kcal, 999, 'an explicit newer version is recomputed from that version');
      assert.equal(moved.food_version, 2);
    },
  );
  await check(
    'a quick item is edited with its own values and the source cannot change',
    async () => {
      const meal = quickMeal(today, 'Edit me', nutrients(100));
      await logMeal(h, a, meal);
      await logMeal(h, a, { ...meal, label: 'Edited', nutrients: nutrients(150, 5) }, 1);
      const row = await itemRow(meal.id);
      assert.deepEqual([row.label, row.kcal, row.protein, row.carbs], ['Edited', 150, 5, null]);
      await applyRefused(
        h,
        a,
        operation(a, 'meal.edit', meal.id, 2, {
          meal: foodMeal(today, dalId, grams(10), { id: meal.id }),
        }),
        '22023',
        'a source change',
      );
      await applyRefused(
        h,
        a,
        operation(a, 'meal.edit', meal.id, 2, { meal: { ...meal, nutrients: nutrients(null) } }),
        '22023',
        'an edit that leaves no value',
      );
      await applyRefused(
        h,
        a,
        operation(a, 'meal.edit', randomUUID(), 1, {
          meal: quickMeal(today, 'Ghost', nutrients(1)),
        }),
        '42501',
        'an edit of an item that does not exist',
      );
    },
  );
  await check(
    'delete and restore take a base revision, a deleted item cannot be edited, and rows are never removed',
    async () => {
      const meal = quickMeal(today, 'Delete me', nutrients(100));
      await logMeal(h, a, meal);
      await applyRefused(
        h,
        a,
        operation(a, 'meal.delete', meal.id, 5, {}),
        '40001',
        'a stale delete',
      );
      const deleted = await applyOk(h, a, operation(a, 'meal.delete', meal.id, 1, {}));
      assert.equal(deleted.revision, 2);
      const row = await itemRow(meal.id);
      assert.notEqual(row.deleted_at, null);
      await applyRefused(
        h,
        a,
        operation(a, 'meal.delete', meal.id, 2, {}),
        '40001',
        'a second delete',
      );
      await applyRefused(
        h,
        a,
        operation(a, 'meal.edit', meal.id, 2, { meal }),
        '40001',
        'an edit of a deleted item',
      );
      const restored = await applyOk(h, a, operation(a, 'meal.restore', meal.id, 2, {}));
      assert.equal(restored.revision, 3);
      assert.equal((await itemRow(meal.id)).deleted_at, null);
      await applyRefused(
        h,
        a,
        operation(a, 'meal.restore', meal.id, 3, {}),
        '40001',
        'restoring a live item',
      );
    },
  );

  // ---------------------------------------------------------------- recipes
  const rice = await saveFood(h, a, {
    name: 'MB-5 rice',
    nutrients: nutrients(130, 2.5, 28, 0.3, 0.4),
    servings: [{ name: 'cup', quantity: 160, unit: 'g' }],
  });
  const ghee = await saveFood(h, a, {
    name: 'MB-5 ghee',
    nutrients: nutrients(900, 0, 0, 100, 0),
    servings: [{ name: 'tsp', quantity: 5, unit: 'g' }],
  });
  const recipeId = randomUUID();
  const recipe = (id, overrides = {}) => ({
    id,
    name: 'MB-5 khichdi',
    yieldServings: 4,
    cookedYield: { quantity: 800, unit: 'g' },
    ingredients: [
      { id: randomUUID(), foodId: rice, foodVersion: null, amount: portion('cup', 2.5) },
      { id: randomUUID(), foodId: dalId, foodVersion: null, amount: grams(200) },
    ],
    notes: '',
    ...overrides,
  });
  await check(
    'a recipe stores ingredient snapshots and per-serving totals computed on the server',
    async () => {
      const out = await applyOk(
        h,
        a,
        operation(a, 'recipe.save', recipeId, 0, { recipe: recipe(recipeId) }),
      );
      assert.equal(out.revision, 1);
      assert.deepEqual(out.warnings, ['incomplete_nutrition'], 'dal has no fat or fibre');
      const row = (await asMember(h, a, 'recipes', `id=eq.${recipeId}`)).data[0];
      assert.equal(row.owner_id, a.id);
      assert.equal(row.version, 1);
      // rice 400 g: 520 kcal, 10 protein, 112 carbs, 1.2 fat, 1.6 fibre; dal 200 g: 240 kcal, 12 protein, 40 carbs
      near(row.nutrients.kcal, (520 + 240) / 4, 'kcal per serving');
      near(row.nutrients.protein, (10 + 12) / 4, 'protein per serving');
      near(row.nutrients.carbs, (112 + 40) / 4, 'carbs per serving');
      assert.equal(row.nutrients.fat, null, 'dal states no fat, so the recipe fat is unknown');
      assert.equal(row.nutrients.fibre, null);
      assert.equal(row.incomplete, true);
      assert.equal(row.ingredients.length, 2);
      assert.equal(row.ingredients[0].foodVersion, 1);
      assert.equal(row.ingredients[0].name, 'MB-5 rice');
      near(row.ingredients[0].nutrients.kcal, 520, 'the ingredient snapshot');
      assert.equal(
        (await asMember(h, a, 'recipe_revisions', `recipe_id=eq.${recipeId}`)).data.length,
        1,
      );
    },
  );
  await check(
    'a complete recipe is not flagged incomplete and an edit makes the next version',
    async () => {
      const id = randomUUID();
      const complete = recipe(id, {
        name: 'MB-5 rice and ghee',
        yieldServings: 2,
        cookedYield: null,
        ingredients: [
          { id: randomUUID(), foodId: rice, foodVersion: null, amount: grams(200) },
          { id: randomUUID(), foodId: ghee, foodVersion: 1, amount: portion('tsp', 2) },
        ],
      });
      const out = await applyOk(h, a, operation(a, 'recipe.save', id, 0, { recipe: complete }));
      assert.equal(out.warnings, undefined);
      const row = (await asMember(h, a, 'recipes', `id=eq.${id}`)).data[0];
      near(row.nutrients.kcal, (260 + 90) / 2, 'kcal per serving');
      assert.equal(row.incomplete, false);
      // ghee is 10 g at 900 per 100 g = 90 kcal and 10 g fat; rice 200 g is 0.6 g fat and 0.8 g fibre
      near(row.nutrients.fat, 10.6 / 2, 'fat per serving');
      near(row.nutrients.fibre, 0.8 / 2, 'fibre per serving');
      const v2 = await applyOk(
        h,
        a,
        operation(a, 'recipe.save', id, 1, {
          recipe: { ...complete, name: 'MB-5 rice and ghee v2', yieldServings: 4 },
        }),
      );
      assert.equal(v2.revision, 2);
      const revisions = (
        await asMember(h, a, 'recipe_revisions', `recipe_id=eq.${id}&order=version`)
      ).data;
      assert.deepEqual(
        revisions.map((r) => r.version),
        [1, 2],
      );
      assert.equal(revisions[0].snapshot.name, 'MB-5 rice and ghee');
      await applyRefused(
        h,
        a,
        operation(a, 'recipe.save', id, 1, { recipe: complete }),
        '40001',
        'a stale recipe edit',
      );
    },
  );
  await check(
    'a recipe refuses a bad yield, no ingredients, a foreign food, an archived food and an unsupported unit',
    async () => {
      const refuse = (overrides, sqlstate, why) => {
        const id = randomUUID();
        return applyRefused(
          h,
          a,
          operation(a, 'recipe.save', id, 0, { recipe: recipe(id, overrides) }),
          sqlstate,
          why,
        );
      };
      await refuse({ yieldServings: 0 }, '22023', 'zero yield');
      await refuse({ yieldServings: 1001 }, '22023', 'a yield over 1,000');
      await refuse({ ingredients: [] }, '22023', 'no ingredients');
      await refuse(
        { cookedYield: { quantity: 100, unit: 'serving' } },
        '22023',
        'a cooked yield in servings',
      );
      await refuse({ name: '' }, '22023', 'no name');
      const bFood = await saveFood(h, b, { name: 'MB-5 B only' });
      await refuse(
        { ingredients: [{ id: randomUUID(), foodId: bFood, foodVersion: null, amount: grams(1) }] },
        '42501',
        'a foreign food',
      );
      await refuse(
        {
          ingredients: [
            {
              id: randomUUID(),
              foodId: dalId,
              foodVersion: null,
              amount: { kind: 'reference', quantity: 5, unit: 'ml' },
            },
          ],
        },
        '22023',
        'millilitres of a gram food',
      );
      await refuse(
        { ingredients: [{ id: randomUUID(), foodId: dalId, foodVersion: 9, amount: grams(5) }] },
        '42501',
        'a version that does not exist',
      );
      const archived = await saveFood(h, a, { name: 'MB-5 archived ingredient' });
      await applyOk(h, a, operation(a, 'food.archive', archived, 1, { archived: true }));
      await refuse(
        {
          ingredients: [
            { id: randomUUID(), foodId: archived, foodVersion: null, amount: grams(5) },
          ],
        },
        '22023',
        'an archived ingredient',
      );
    },
  );
  await check(
    'a recipe logged by servings or by cooked weight counts the snapshot and records its version',
    async () => {
      const byServings = recipeMeal(today, recipeId, {
        kind: 'reference',
        quantity: 1.5,
        unit: 'serving',
      });
      await logMeal(h, a, byServings);
      const row = await itemRow(byServings.id);
      near(row.kcal, 190 * 1.5, 'kcal');
      near(row.protein, 5.5 * 1.5, 'protein');
      assert.equal(row.fat, null);
      assert.equal(row.recipe_id, recipeId);
      assert.equal(row.recipe_version, 1);
      assert.equal(row.food_id, null);
      assert.equal(row.label, 'MB-5 khichdi');
      assert.equal(row.estimate, false);
      // 200 g of 800 g cooked is a quarter of the pot, which is one of four servings
      const byWeight = recipeMeal(today, recipeId, { kind: 'reference', quantity: 200, unit: 'g' });
      await logMeal(h, a, byWeight);
      near((await itemRow(byWeight.id)).kcal, 190, 'a quarter of the pot');
      await applyRefused(
        h,
        a,
        operation(a, 'meal.log', randomUUID(), 0, {
          meal: recipeMeal(today, recipeId, { kind: 'reference', quantity: 200, unit: 'ml' }),
        }),
        '22023',
        'millilitres of a recipe cooked in grams',
      );
      await applyRefused(
        h,
        a,
        operation(a, 'meal.log', randomUUID(), 0, {
          meal: recipeMeal(today, recipeId, portion('cup', 1)),
        }),
        '22023',
        'a household portion of a recipe',
      );
      await applyRefused(
        h,
        b,
        operation(b, 'meal.log', randomUUID(), 0, {
          meal: recipeMeal(today, recipeId, { kind: 'reference', quantity: 1, unit: 'serving' }),
        }),
        '42501',
        "another member's recipe",
      );
    },
  );
  await check('archiving a recipe blocks new logs but leaves its snapshots readable', async () => {
    const id = randomUUID();
    await applyOk(
      h,
      a,
      operation(a, 'recipe.save', id, 0, { recipe: recipe(id, { name: 'MB-5 retired recipe' }) }),
    );
    const meal = recipeMeal(today, id, { kind: 'reference', quantity: 1, unit: 'serving' });
    await logMeal(h, a, meal);
    await applyOk(h, a, operation(a, 'recipe.archive', id, 1, { archived: true }));
    assert.equal(
      (await h.rpc('search_foods_v1', { p_query: 'retired recipe', p_kind: 'recipe' }, a.token))
        .data.length,
      0,
    );
    const only = (
      await h.rpc('search_foods_v1', { p_query: 'retired recipe', p_archived: 'only' }, a.token)
    ).data;
    assert.equal(only.length, 1);
    assert.equal(only[0].kind, 'recipe');
    await applyRefused(
      h,
      a,
      operation(a, 'meal.log', randomUUID(), 0, {
        meal: recipeMeal(today, id, { kind: 'reference', quantity: 1, unit: 'serving' }),
      }),
      '22023',
      'logging an archived recipe',
    );
    assert.equal((await itemRow(meal.id)).label, 'MB-5 retired recipe');
    assert.equal((await asMember(h, a, 'recipe_revisions', `recipe_id=eq.${id}`)).data.length, 1);
    await applyOk(h, a, operation(a, 'recipe.archive', id, 1, { archived: false }));
  });

  // ---------------------------------------------------------------- search, favourites, recents
  await check(
    'search ranks private foods first, then exact names and aliases, then global matches',
    async () => {
      const tag = randomUUID().slice(0, 8);
      const mine = await saveFood(h, a, { name: `zz${tag} paneer tikka`, aliases: [] });
      const exact = await saveFood(h, a, { name: `zz${tag}`, aliases: [] });
      const global = await catalogueFood(h, catalogue, { name: `zz${tag} global`, aliases: [] });
      const globalExact = await catalogueFood(h, catalogue, {
        name: `other ${tag}`,
        aliases: [`zz${tag}`],
      });
      const out = (await h.rpc('search_foods_v1', { p_query: `zz${tag}` }, a.token)).data;
      const order = out.map((x) => x.id);
      assert.deepEqual(order, [exact, mine, globalExact, global]);
      assert.equal(out[0].kind, 'food');
      assert.equal(out[0].version, 1);
      assert.deepEqual(
        (
          await h.rpc('search_foods_v1', { p_query: `zz${tag}`, p_scope: 'catalogue' }, a.token)
        ).data.map((x) => x.id),
        [globalExact, global],
      );
      assert.deepEqual(
        (
          await h.rpc('search_foods_v1', { p_query: `zz${tag}`, p_scope: 'mine' }, a.token)
        ).data.map((x) => x.id),
        [exact, mine],
      );
      assert.equal(
        (await h.rpc('search_foods_v1', { p_query: `ZZ${tag.toUpperCase()}` }, a.token)).data
          .length,
        4,
        'case-insensitive',
      );
      assert.equal(
        (await h.rpc('search_foods_v1', { p_query: `zz${tag}`, p_limit: 2 }, a.token)).data.length,
        2,
      );
      const wild = (await h.rpc('search_foods_v1', { p_query: '%' }, a.token)).data;
      assert.ok(
        wild.every((x) => x.name.includes('%') || x.aliases.some((alias) => alias.includes('%'))),
        'a wildcard is literal',
      );
      assert.equal((await h.rpc('search_foods_v1', { p_limit: 0 }, a.token)).ok, false);
      assert.equal((await h.rpc('search_foods_v1', { p_archived: 'maybe' }, a.token)).ok, false);
      assert.equal(
        (await h.rpc('search_foods_v1', { p_query: 'x'.repeat(101) }, a.token)).ok,
        false,
      );
    },
  );
  await check(
    'favourites are set and cleared idempotently and need a food or recipe the member can see',
    async () => {
      const fav = (member, subject, id, favourite) =>
        operation(member, 'favourite.set', id, 0, { subject, favourite });
      await applyOk(h, a, fav(a, 'food', dalId, true));
      await applyOk(h, a, fav(a, 'food', dalId, true));
      await applyOk(h, a, fav(a, 'recipe', recipeId, true));
      await applyOk(h, a, fav(a, 'food', catalogueId, true));
      const list = (await h.rpc('list_favourites_v1', {}, a.token)).data;
      assert.deepEqual(
        list.map((x) => [x.kind, x.id]).sort(),
        [
          ['food', catalogueId],
          ['food', dalId],
          ['recipe', recipeId],
        ].sort(),
      );
      const searched = (await h.rpc('search_foods_v1', { p_query: 'MB-5 plain dal' }, a.token))
        .data;
      assert.equal(searched.find((x) => x.id === dalId).favourite, true);
      assert.equal(
        (await rowsOf(h, 'food_favourites', `owner_id=eq.${a.id}&subject_id=eq.${dalId}`)).length,
        1,
      );
      await applyOk(h, a, fav(a, 'food', dalId, false));
      await applyOk(h, a, fav(a, 'food', dalId, false));
      assert.equal(
        (await h.rpc('list_favourites_v1', {}, a.token)).data.some((x) => x.id === dalId),
        false,
      );
      await applyRefused(h, b, fav(b, 'food', foodId, true), '42501', "another member's food");
      await applyRefused(
        h,
        b,
        fav(b, 'recipe', recipeId, true),
        '42501',
        "another member's recipe",
      );
      await applyRefused(
        h,
        a,
        fav(a, 'food', randomUUID(), true),
        '42501',
        'a food that does not exist',
      );
      assert.deepEqual((await h.rpc('list_favourites_v1', {}, b.token)).data, []);
      await applyOk(h, a, fav(a, 'food', dalId, true));
      // a favourite only reuses data: nothing was logged by favouriting
      assert.equal((await rowsOf(h, 'meal_items', `owner_id=eq.${b.id}`)).length, 1);
    },
  );
  await check('recents list the latest distinct items and are private', async () => {
    const recents = (await h.rpc('recent_items_v1', { p_limit: 50 }, a.token)).data;
    assert.ok(recents.length >= 3);
    const kinds = new Set(recents.map((x) => x.kind));
    assert.ok(kinds.has('food') && kinds.has('recipe') && kinds.has('quick'));
    const keys = recents.map((x) => `${x.kind}:${x.foodId ?? x.recipeId ?? x.label}`);
    assert.equal(new Set(keys).size, keys.length, 'distinct');
    const stamps = recents.map((x) => x.lastUsedAt);
    assert.deepEqual([...stamps].sort().reverse(), stamps, 'newest first');
    const mineOnly = (await h.rpc('recent_items_v1', { p_limit: 50 }, b.token)).data;
    assert.ok(
      mineOnly.every((x) => x.foodId === catalogueId),
      'B sees only B',
    );
    assert.equal((await h.rpc('recent_items_v1', { p_limit: 0 }, a.token)).ok, false);
    const deleted = quickMeal(today, 'Deleted recent', nutrients(5));
    await logMeal(h, a, deleted);
    await applyOk(h, a, operation(a, 'meal.delete', deleted.id, 1, {}));
    assert.equal(
      (await h.rpc('recent_items_v1', { p_limit: 50 }, a.token)).data.some(
        (x) => x.label === 'Deleted recent',
      ),
      false,
    );
  });

  // ---------------------------------------------------------------- copy
  const sourceDay = addDays(today, -3);
  const targetDay = addDays(today, -2);
  const lunch = quickMeal(sourceDay, 'Copy lunch', nutrients(400, 20), {
    category: 'lunch',
    consumedAt: `${sourceDay}T13:15:00+05:30`,
  });
  const snack = foodMeal(sourceDay, dalId, grams(100), {
    category: 'snack',
    consumedAt: `${sourceDay}T17:45:00+05:30`,
  });
  const gone = quickMeal(sourceDay, 'Deleted before copy', nutrients(999), { category: 'lunch' });
  await logMeal(h, a, lunch);
  await logMeal(h, a, snack);
  await logMeal(h, a, gone);
  await applyOk(h, a, operation(a, 'meal.delete', gone.id, 1, {}));
  const copyPayload = (over = {}) => ({
    sourceDate: sourceDay,
    sourceCategory: 'lunch',
    destinationDate: targetDay,
    destinationCategory: null,
    timezone: 'Asia/Kolkata',
    ...over,
  });
  await check('copy previews the source and the destination, and writes nothing', async () => {
    const before = (await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}`)).length;
    const preview = (
      await h.rpc(
        'copy_preview_v1',
        {
          p_source_date: sourceDay,
          p_source_category: 'lunch',
          p_destination_date: targetDay,
          p_destination_category: null,
          p_timezone: 'Asia/Kolkata',
        },
        a.token,
      )
    ).data;
    assert.deepEqual(
      preview.source.map((x) => x.label),
      ['Copy lunch'],
    );
    assert.equal(preview.destinationHasEntries, false);
    assert.equal((await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}`)).length, before);
  });
  const copyId = randomUUID();
  const copyOp = operation(a, 'meal.copy', copyId, 0, copyPayload());
  let copied;
  await check(
    'copy appends new confirmed items with new ids, provenance, category and time of day kept, and never copies a deleted item',
    async () => {
      copied = await applyOk(h, a, copyOp);
      assert.equal(copied.id, copyId);
      assert.equal(copied.itemIds.length, 1);
      assert.equal(copied.warnings, undefined);
      const row = await itemRow(copied.itemIds[0]);
      assert.equal(row.copied_from, lunch.id);
      assert.equal(row.label, 'Copy lunch');
      assert.equal(row.category, 'lunch');
      assert.equal(row.local_date, targetDay);
      assert.equal(row.confirmed, true);
      assert.equal(row.revision, 1);
      assert.equal(row.deleted_at, null);
      assert.equal(row.kcal, 400);
      assert.equal(
        new Date(row.consumed_at).toISOString(),
        new Date(`${targetDay}T13:15:00+05:30`).toISOString(),
      );
      assert.notEqual(row.id, lunch.id);
      // The copy's id is derived from the operation and the source item (the contract's copiedItemId with md5), so a retry
      // can never double an entry.
      const digest = createHash('md5').update(`${copyOp.id}:${lunch.id}`).digest('hex');
      assert.equal(
        copied.itemIds[0],
        `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`,
      );
      const everything = await rowsOf(
        h,
        'meal_items',
        `owner_id=eq.${a.id}&local_date=eq.${targetDay}`,
      );
      assert.equal(
        everything.some((x) => x.label === 'Deleted before copy'),
        false,
      );
      assert.equal((await itemRow(lunch.id)).local_date, sourceDay, 'the source is untouched');
    },
  );
  await check(
    'retrying one copy creates no duplicates, a changed retry is refused, and a second copy appends with a warning',
    async () => {
      assert.equal(
        (await apply(h, a, { ...copyOp, id: undefined })).ok,
        false,
        'an envelope without an id is invalid',
      );
      assert.deepEqual(await applyOk(h, a, copyOp), copied);
      assert.equal(
        (await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}&copied_from=eq.${lunch.id}`)).length,
        1,
      );
      await applyRefused(
        h,
        a,
        { ...copyOp, payload: copyPayload({ destinationCategory: 'dinner' }) },
        '22023',
        'a changed replay',
      );
      const second = await applyOk(h, a, operation(a, 'meal.copy', randomUUID(), 0, copyPayload()));
      assert.deepEqual(second.warnings, ['destination_has_entries']);
      assert.equal(
        (await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}&copied_from=eq.${lunch.id}`)).length,
        2,
      );
      assert.equal(
        (await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}&local_date=eq.${targetDay}`)).length,
        2,
        'appended, nothing overwritten',
      );
      assert.notEqual(second.itemIds[0], copied.itemIds[0]);
    },
  );
  await check(
    'a whole day copies with a destination category, and food items copy their snapshot not a live link',
    async () => {
      const day = addDays(today, -4);
      const out = await applyOk(
        h,
        a,
        operation(
          a,
          'meal.copy',
          randomUUID(),
          0,
          copyPayload({
            sourceCategory: null,
            destinationDate: day,
            destinationCategory: 'dinner',
          }),
        ),
      );
      assert.equal(out.itemIds.length, 2);
      const rows = await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}&local_date=eq.${day}`);
      assert.deepEqual(
        rows.map((r) => r.category),
        ['dinner', 'dinner'],
      );
      const foodCopy = rows.find((r) => r.copied_from === snack.id);
      assert.equal(foodCopy.food_id, dalId);
      assert.equal(foodCopy.food_version, 1);
      near(foodCopy.kcal, 120, 'the snapshot values');
      assert.equal(
        new Date(foodCopy.consumed_at).toISOString(),
        new Date(`${day}T17:45:00+05:30`).toISOString(),
      );
    },
  );
  await check(
    'copy keeps the time of day in the destination time zone and refuses an empty or invalid copy',
    async () => {
      const out = await applyOk(
        h,
        a,
        operation(
          a,
          'meal.copy',
          randomUUID(),
          0,
          copyPayload({ destinationDate: addDays(today, -5), timezone: 'America/New_York' }),
        ),
      );
      const row = await itemRow(out.itemIds[0]);
      assert.equal(row.timezone, 'America/New_York');
      assert.equal(row.local_date, addDays(today, -5));
      assert.equal(new Date(row.consumed_at).toISOString().slice(11, 16) !== '07:45', true);
      const refuse = (over, why) =>
        applyRefused(
          h,
          a,
          operation(a, 'meal.copy', randomUUID(), 0, copyPayload(over)),
          '22023',
          why,
        );
      await refuse({ sourceCategory: 'breakfast' }, 'nothing to copy');
      await refuse({ timezone: 'Mars/Olympus' }, 'an unknown zone');
      await refuse({ sourceDate: '2026-02-30' }, 'an impossible date');
      await applyRefused(
        h,
        b,
        operation(b, 'meal.copy', randomUUID(), 0, copyPayload()),
        '22023',
        "another member's day holds nothing to copy",
      );
    },
  );

  // ---------------------------------------------------------------- cross-user, anonymous and gym staff
  await check(
    'another member and an anonymous caller read none of the food tables or food reads',
    async () => {
      const meal = quickMeal(today, 'Private to A', nutrients(321));
      await logMeal(h, a, meal);
      for (const table of [
        'foods',
        'food_revisions',
        'recipes',
        'recipe_revisions',
        'food_favourites',
        'meal_items',
        'nutrition_targets',
        'mutation_outcomes',
      ]) {
        const own = (await asMember(h, a, table, `owner_id=eq.${a.id}`)).data;
        assert.ok(Array.isArray(own), table);
        assert.deepEqual(
          (await asMember(h, b, table, `owner_id=eq.${a.id}`)).data,
          [],
          `B reads A's ${table}`,
        );
        const anon = await asMember(h, null, table, `owner_id=eq.${a.id}`);
        assert.ok(!anon.ok || anon.data.length === 0, `anon reads ${table}`);
      }
      assert.equal((await asMember(h, b, 'foods', `id=eq.${foodId}`)).data.length, 0);
      assert.equal(
        (await asMember(h, b, 'foods', `id=eq.${catalogueId}`)).data.length,
        1,
        'the catalogue is readable',
      );
      assert.equal(
        (await asMember(h, a, 'foods', `owner_id=is.null&id=eq.${catalogueId}`)).data.length,
        1,
      );
      assert.equal(
        (await h.rpc('search_foods_v1', { p_query: 'MB-5 plain dal' }, b.token)).data.length,
        0,
      );
      assert.equal(
        (await h.rpc('search_foods_v1', { p_scope: 'mine' }, b.token)).data.filter(
          (x) => x.ownerId === a.id,
        ).length,
        0,
      );
      for (const [name, args] of [
        ['list_favourites_v1', {}],
        ['recent_items_v1', {}],
        ['diary_summary_v1', { p_from: today, p_to: today }],
      ]) {
        const out = await h.rpc(name, args, b.token);
        assert.equal(out.ok, true, name);
        assert.equal(JSON.stringify(out.data).includes('Private to A'), false, `${name} leaks`);
      }
      const preview = await h.rpc(
        'copy_preview_v1',
        {
          p_source_date: today,
          p_source_category: null,
          p_destination_date: today,
          p_destination_category: null,
          p_timezone: 'Asia/Kolkata',
        },
        b.token,
      );
      assert.equal(JSON.stringify(preview.data).includes('Private to A'), false);
      for (const name of [
        'search_foods_v1',
        'list_favourites_v1',
        'recent_items_v1',
        'diary_summary_v1',
      ]) {
        const out = await h.call(`/rest/v1/rpc/${name}`, {
          method: 'POST',
          body: name === 'diary_summary_v1' ? { p_from: today, p_to: today } : {},
        });
        assert.equal(out.ok, false, `anonymous ${name}`);
      }
      assert.equal(
        (
          await apply(
            h,
            { id: a.id, token: undefined },
            operation(a, 'meal.log', randomUUID(), 0, {
              meal: quickMeal(today, 'Anon', nutrients(1)),
            }),
          )
        ).ok,
        false,
      );
    },
  );
  await check(
    'another member cannot edit, delete, restore, copy from or favourite the data of a member',
    async () => {
      const meal = quickMeal(today, 'Guarded', nutrients(100));
      await logMeal(h, a, meal);
      for (const [kind, base, payload] of [
        ['meal.edit', 1, { meal: { ...meal, label: 'Hijacked' } }],
        ['meal.delete', 1, {}],
        ['meal.restore', 1, {}],
      ]) {
        const out = await applyRefused(
          h,
          b,
          operation(b, kind, meal.id, base, payload),
          '42501',
          `B ${kind} of A's item`,
        );
        assert.match(message(out), /not found/i);
      }
      const row = await itemRow(meal.id);
      assert.deepEqual([row.label, row.deleted_at, row.revision], ['Guarded', null, 1]);
      await applyRefused(
        h,
        b,
        save(b, foodId, 2, foodDraft(foodId, { name: 'Takeover' })),
        '42501',
        "B edits A's food",
      );
      await applyRefused(
        h,
        b,
        operation(b, 'recipe.save', recipeId, 1, {
          recipe: recipe(recipeId, {
            ingredients: [
              { id: randomUUID(), foodId: catalogueId, foodVersion: null, amount: grams(10) },
            ],
          }),
        }),
        '42501',
        "B edits A's recipe",
      );
      await applyRefused(
        h,
        b,
        operation(b, 'food.archive', foodId, 2, { archived: true }),
        '42501',
        "B archives A's food",
      );
      await applyRefused(
        h,
        b,
        operation(b, 'recipe.archive', recipeId, 1, { archived: true }),
        '42501',
        "B archives A's recipe",
      );
      assert.equal((await rowsOf(h, 'foods', `id=eq.${foodId}`))[0].name, 'MB-5 dal v2');
      const forged = await apply(h, b, {
        ...operation(b, 'meal.log', randomUUID(), 0, {
          meal: quickMeal(today, 'Forged', nutrients(1)),
        }),
        ownerId: a.id,
      });
      assert.equal(forged.ok, false);
      assert.equal(code(forged), '42501');
      // An operation id belongs to its owner: another member who sends the same envelope under it gets no replay of the outcome.
      const mine = quickMeal(today, 'Replay theft', nutrients(77));
      const mineOp = operation(a, 'meal.log', mine.id, 0, { meal: mine });
      await applyOk(h, a, mineOp);
      const theft = await applyRefused(
        h,
        b,
        { ...mineOp, ownerId: b.id },
        '22023',
        "B replays A's operation id",
      );
      assert.match(message(theft), /reused/i);
      assert.equal((await rowsOf(h, 'meal_items', `id=eq.${mine.id}`))[0].owner_id, a.id);
    },
  );
  await check(
    'a member cannot write the food tables directly, or take a version of another id',
    async () => {
      const id = randomUUID();
      const direct = await h.call('/rest/v1/foods', {
        method: 'POST',
        token: a.token,
        body: {
          id,
          owner_id: a.id,
          name: 'Direct',
          reference_quantity: 100,
          reference_unit: 'g',
          nutrients: nutrients(1),
          servings: [],
          source: 'x',
          source_version: '1',
        },
      });
      assert.equal(direct.ok, false, 'a direct food insert is closed');
      const meal = await h.call('/rest/v1/meal_items', {
        method: 'POST',
        token: a.token,
        body: {
          id: randomUUID(),
          owner_id: a.id,
          label: 'Direct',
          quantity: 1,
          unit: 'serving',
          kcal: 1,
          category: 'lunch',
          consumed_at: new Date().toISOString(),
          local_date: today,
          timezone: 'Asia/Kolkata',
          source: 'x',
        },
      });
      assert.equal(meal.ok, false, 'a direct meal insert is closed');
      const [owned] = await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}&deleted_at=is.null`);
      const patched = await h.call(`/rest/v1/meal_items?id=eq.${owned.id}`, {
        method: 'PATCH',
        token: a.token,
        body: { label: 'Direct meal edit', kcal: 99999 },
      });
      assert.ok(!patched.ok || !patched.data?.length, 'a direct meal update is closed');
      const after = (await rowsOf(h, 'meal_items', `id=eq.${owned.id}`))[0];
      assert.deepEqual([after.label, after.kcal], [owned.label, owned.kcal]);
      const edit = await h.call(`/rest/v1/foods?id=eq.${foodId}`, {
        method: 'PATCH',
        token: a.token,
        body: { name: 'Direct edit' },
      });
      assert.ok(!edit.ok || edit.data.length === 0, 'a direct food update is closed');
      assert.equal((await rowsOf(h, 'foods', `id=eq.${foodId}`))[0].name, 'MB-5 dal v2');
    },
  );
  await check(
    'gym staff, even of a gym the member is linked to, read none of the food data and write none of it',
    async () => {
      const staff = await linkedGymStaff(h, a, ids, gyms);
      const meal = quickMeal(today, 'Staff must not see', nutrients(777));
      await logMeal(h, a, meal);
      for (const person of staff) {
        for (const table of [
          'foods',
          'food_revisions',
          'recipes',
          'recipe_revisions',
          'food_favourites',
          'meal_items',
          'nutrition_targets',
        ]) {
          assert.deepEqual(
            (await asMember(h, person, table, `owner_id=eq.${a.id}`)).data,
            [],
            `${person.email} reads ${table}`,
          );
        }
        for (const [name, args] of [
          ['search_foods_v1', { p_scope: 'mine' }],
          ['list_favourites_v1', {}],
          ['recent_items_v1', {}],
          ['diary_summary_v1', { p_from: today, p_to: today }],
          [
            'copy_preview_v1',
            {
              p_source_date: today,
              p_source_category: null,
              p_destination_date: today,
              p_destination_category: null,
              p_timezone: 'Asia/Kolkata',
            },
          ],
          ['target_preview_v1', { p_effective: today }],
        ]) {
          const out = await h.rpc(name, args, person.token);
          assert.equal(
            JSON.stringify(out.data ?? '').includes('Staff must not see'),
            false,
            `${person.email} ${name}`,
          );
          assert.equal(
            JSON.stringify(out.data ?? '').includes('MB-5 plain dal'),
            false,
            `${person.email} ${name} foods`,
          );
        }
        for (const [kind, id, base, payload] of [
          ['meal.edit', meal.id, 1, { meal: { ...meal, label: 'Staff edit' } }],
          ['meal.delete', meal.id, 1, {}],
          ['food.save', foodId, 2, { food: foodDraft(foodId, { name: 'Staff takeover' }) }],
          ['recipe.archive', recipeId, 1, { archived: true }],
          ['favourite.set', dalId, 0, { subject: 'food', favourite: true }],
        ]) {
          const out = await applyRefused(
            h,
            person,
            operation(person, kind, id, base, payload),
            '42501',
            `${person.email} ${kind}`,
          );
          assert.match(message(out), /not found/i);
        }
        const copy = await applyRefused(
          h,
          person,
          operation(
            person,
            'meal.copy',
            randomUUID(),
            0,
            copyPayload({ sourceDate: today, sourceCategory: null, destinationDate: today }),
          ),
          '22023',
          `${person.email} copy`,
        );
        assert.match(message(copy), /nothing to copy/i);
      }
      const row = await itemRow(meal.id);
      assert.deepEqual([row.label, row.deleted_at], ['Staff must not see', null]);
    },
  );

  // ---------------------------------------------------------------- bounds and snapshots (review follow-ups)
  await check(
    'a copy keeps the logged snapshot after the food changes, never repricing from the live food',
    async () => {
      const day = addDays(today, -20);
      const food = await saveFood(h, a, { name: 'MB-5 snapshot food', nutrients: nutrients(100) });
      await logMeal(h, a, foodMeal(day, food, grams(100)));
      await applyOk(
        h,
        a,
        save(
          a,
          food,
          1,
          foodDraft(food, { name: 'MB-5 snapshot food', nutrients: nutrients(999) }),
        ),
      );
      const out = await applyOk(
        h,
        a,
        operation(
          a,
          'meal.copy',
          randomUUID(),
          0,
          copyPayload({ sourceDate: day, sourceCategory: null, destinationDate: addDays(day, -1) }),
        ),
      );
      const row = await itemRow(out.itemIds[0]);
      assert.equal(row.food_version, 1);
      near(row.kcal, 100, 'the copy keeps the price it was logged at');
    },
  );
  await check('a day holds at most 500 meal items, so a copy cannot multiply a day', async () => {
    const day = addDays(today, -30);
    await logMeal(h, a, quickMeal(day, 'Seed', nutrients(1)));
    const onto = () =>
      operation(
        a,
        'meal.copy',
        randomUUID(),
        0,
        copyPayload({ sourceDate: day, sourceCategory: null, destinationDate: day }),
      );
    for (let i = 0; i < 8; i += 1) await applyOk(h, a, onto());
    assert.equal(
      (await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}&local_date=eq.${day}`)).length,
      256,
    );
    const refused = await applyRefused(h, a, onto(), '22023', 'a copy past 500 items');
    assert.match(message(refused), /at most 500/);
    assert.equal(
      (await rowsOf(h, 'meal_items', `owner_id=eq.${a.id}&local_date=eq.${day}`)).length,
      256,
    );
  });
  await check('a recipe stores only the validated fields of an ingredient amount', async () => {
    const id = randomUUID();
    await applyOk(
      h,
      a,
      operation(a, 'recipe.save', id, 0, {
        recipe: recipe(id, {
          ingredients: [
            {
              id: randomUUID(),
              foodId: catalogueId,
              foodVersion: null,
              amount: { ...grams(50), junk: 'x'.repeat(2000) },
            },
          ],
        }),
      }),
    );
    const [row] = await rowsOf(h, 'recipes', `id=eq.${id}`);
    assert.deepEqual(row.ingredients[0].amount, grams(50));
    const [revision] = await rowsOf(h, 'recipe_revisions', `recipe_id=eq.${id}`);
    assert.equal(JSON.stringify(revision.snapshot).includes('junk'), false);
  });
  await check('an oversized command or an endless dependency list is refused', async () => {
    const big = quickMeal(today, 'Big', nutrients(1));
    const huge = await applyRefused(
      h,
      a,
      operation(a, 'meal.log', big.id, 0, { meal: { ...big, label: 'x'.repeat(1_100_000) } }),
      '22023',
      'a megabyte of label',
    );
    assert.match(message(huge), /Invalid operation/);
    const many = quickMeal(today, 'Many', nutrients(1));
    await applyRefused(
      h,
      a,
      {
        ...operation(a, 'meal.log', many.id, 0, { meal: many }),
        dependencies: Array.from({ length: 51 }, () => randomUUID()),
      },
      '22023',
      'fifty-one dependencies',
      /Invalid operation/,
    );
    assert.equal((await rowsOf(h, 'meal_items', `id=in.(${big.id},${many.id})`)).length, 0);
  });
  await check('a search limit of 200 is allowed and 201 is refused', async () => {
    assert.equal((await h.rpc('search_foods_v1', { p_limit: 200 }, a.token)).ok, true);
    assert.equal((await h.rpc('search_foods_v1', { p_limit: 201 }, a.token)).ok, false);
  });
}

export const main = (options) => runFoodSuite('food', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
