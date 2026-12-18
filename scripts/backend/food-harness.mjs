import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeMember,
  addDays,
  apply,
  applyOk,
  applyRefused as planRefused,
  code,
  localDate,
  message,
  operation as planOperation,
  withPlanCleanup,
} from './plans-harness.mjs';

// Shared plumbing for MB-5's suites (verify-food, verify-diary). Every account is synthetic and removed afterwards, and so is
// every catalogue food a suite adds with the service role. The food tables reference each other and the profile, so cleanup
// removes them child first, before the generic harness cleanup removes the rest.

export { activeMember, addDays, apply, applyOk, code, localDate, message };

/** An apply_operation_v1 envelope. A meal command names its meal as the entity, so a draft cannot be built with another id. */
export function operation(member, kind, entityId, baseRevision, payload, dependencies = []) {
  const id =
    (kind === 'meal.log' || kind === 'meal.edit') && payload?.meal?.id ? payload.meal.id : entityId;
  return planOperation(member, kind, id, baseRevision, payload, dependencies);
}

/** Applies and asserts a refusal with the SQLSTATE and, when given, a message pattern: a refusal for the wrong reason fails. */
export async function applyRefused(h, member, op, sqlstate, why = op.kind, pattern = undefined) {
  const out = await planRefused(h, member, op, sqlstate, why);
  if (pattern) assert.match(message(out), pattern, `${why}: ${message(out)}`);
  return out;
}

const FOOD_OWNER_TABLES = [
  'meal_items',
  'food_favourites',
  'recipe_revisions',
  'recipes',
  'food_revisions',
];

export const nutrients = (kcal, protein = null, carbs = null, fat = null, fibre = null) => ({
  kcal,
  protein,
  carbs,
  fat,
  fibre,
});
export const NONE = nutrients(null);

export const foodDraft = (id, overrides = {}) => ({
  id,
  name: 'MB-5 dal',
  aliases: ['mb5 daal'],
  brand: '',
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients: nutrients(120, 6, 20, 2, null),
  servings: [{ name: 'katori', quantity: 150, unit: 'g' }],
  source: 'MB-5 test',
  ...overrides,
});

export const when = (date, time = '12:00:00', zone = '+05:30') => `${date}T${time}${zone}`;
/** A meal draft for apply_operation_v1. */
export function mealDraft(date, fields) {
  return {
    id: randomUUID(),
    category: 'lunch',
    consumedAt: when(date),
    localDate: date,
    timezone: 'Asia/Kolkata',
    ...fields,
  };
}
export const quickMeal = (date, label, n, extra = {}) =>
  mealDraft(date, { source: 'quick', label, nutrients: n, ...extra });
export const foodMeal = (date, foodId, amount, extra = {}) =>
  mealDraft(date, { source: 'food', foodId, foodVersion: null, amount, ...extra });
export const recipeMeal = (date, recipeId, amount, extra = {}) =>
  mealDraft(date, { source: 'recipe', recipeId, recipeVersion: null, amount, ...extra });
export const grams = (quantity) => ({ kind: 'reference', quantity, unit: 'g' });
export const portion = (name, count) => ({ kind: 'portion', name, count });

/** Logs a meal (base 0) and returns its outcome. */
export const logMeal = (h, member, meal, base = 0) =>
  applyOk(
    h,
    member,
    operation(member, base === 0 ? 'meal.log' : 'meal.edit', meal.id, base, { meal }),
  );

/** A custom food saved as version 1; returns its id. */
export async function saveFood(h, member, overrides = {}) {
  const id = randomUUID();
  await applyOk(
    h,
    member,
    operation(member, 'food.save', id, 0, { food: foodDraft(id, overrides) }),
  );
  return id;
}

/** Rows of a table read with the service role. */
export async function rowsOf(h, table, query) {
  const out = await h.call(`/rest/v1/${table}?${query}`, { admin: true });
  assert.equal(out.ok, true, `reading ${table}: ${brief(out)}`);
  return out.data;
}
/** Rows a member reads over RLS. */
export const asMember = (h, member, table, query = '') =>
  h.call(`/rest/v1/${table}?${query}`, { token: member?.token });

/** A catalogue food (owner null), as migrations and the seed write it; the suite removes it. */
export async function catalogueFood(h, catalogue, overrides = {}) {
  const id = randomUUID();
  const row = {
    id,
    owner_id: null,
    name: 'MB-5 catalogue roti',
    aliases: ['mb5 chapati'],
    brand: '',
    reference_quantity: 100,
    reference_unit: 'g',
    nutrients: nutrients(300, 9, 50, 7, 8),
    servings: [{ name: 'roti', quantity: 40, unit: 'g' }],
    source: 'MB-5 test catalogue',
    source_version: '1',
    ...overrides,
  };
  const out = await h.call('/rest/v1/foods', { method: 'POST', admin: true, body: row });
  assert.equal(out.ok, true, `catalogue food: ${brief(out)}`);
  catalogue.push(id);
  return id;
}

/** Wraps cleanup so the food tables go first, the catalogue foods the suite added go with them, and plan cleanup follows. */
export function withFoodCleanup(h, ids, catalogue, gyms) {
  withPlanCleanup(h, ids, gyms);
  const plan = h.cleanup;
  h.cleanup = async () => {
    const problems = [];
    if (ids.length) {
      const filter = encodeURIComponent(`in.(${ids.join(',')})`);
      for (const table of FOOD_OWNER_TABLES) {
        const out = await h.call(`/rest/v1/${table}?owner_id=${filter}`, {
          method: 'DELETE',
          admin: true,
        });
        if (!out.ok) problems.push(`${table} (${brief(out)})`);
      }
    }
    for (const foodId of catalogue) {
      for (const table of ['food_revisions', 'foods']) {
        const out = await h.call(
          `/rest/v1/${table}?${table === 'foods' ? 'id' : 'food_id'}=eq.${foodId}`,
          { method: 'DELETE', admin: true },
        );
        if (!out.ok) problems.push(`${table} ${foodId} (${brief(out)})`);
      }
    }
    return [...problems, ...(await plan())];
  };
}

/** runSuite with food-aware cleanup: the suite gets `ids`, `catalogue` and `gyms` to fill. */
export function runFoodSuite(name, suite, options) {
  return runSuite(
    name,
    async (context) => {
      const ids = [];
      const catalogue = [];
      const gyms = [];
      withFoodCleanup(context.h, ids, catalogue, gyms);
      await suite({ ...context, ids, catalogue, gyms });
    },
    options,
  );
}

/** Owner, manager and front desk of a gym the member is linked to; none may read or write the member's food. */
export async function linkedGymStaff(h, member, ids, gyms) {
  const owner = await activeMember(h, 'food-gym-owner', ids);
  const desk = await activeMember(h, 'food-gym-desk', ids);
  const manager = await activeMember(h, 'food-gym-manager', ids);
  const gid = randomUUID();
  gyms.push(gid);
  const created = await h.rpc(
    'gym_command_v1',
    {
      p_command: {
        id: randomUUID(),
        gymId: gid,
        ownerId: owner.id,
        kind: 'gym.create',
        payload: {
          code: `M${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`,
          name: 'MB-5 disposable gym',
          timezone: 'Asia/Kolkata',
        },
      },
    },
    owner.token,
  );
  assert.equal(created.ok, true, brief(created));
  for (const [user, role] of [
    [desk, 'front_desk'],
    [manager, 'manager'],
  ]) {
    const out = await h.call('/rest/v1/gym_roles', {
      method: 'POST',
      admin: true,
      body: { gym_id: gid, user_id: user.id, role },
    });
    assert.equal(out.ok, true, brief(out));
  }
  const memberId = randomUUID();
  const saved = await h.rpc(
    'gym_command_v1',
    {
      p_command: {
        id: randomUUID(),
        gymId: gid,
        ownerId: owner.id,
        kind: 'member.save',
        payload: {
          memberId,
          name: 'Linked food member',
          ageStatus: 'adult',
          joinedOn: '2026-10-01',
          noticeVersion: 'dev',
        },
      },
    },
    owner.token,
  );
  assert.equal(saved.ok, true, brief(saved));
  const link = await h.call(`/rest/v1/gym_members?id=eq.${memberId}`, {
    method: 'PATCH',
    admin: true,
    body: { linked_user_id: member.id },
  });
  assert.equal(link.ok, true, brief(link));
  return [owner, manager, desk];
}
