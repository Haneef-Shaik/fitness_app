import { randomUUID } from 'node:crypto';
import { seeder } from './seed.mjs';

// QA-3 scenario journeys: what each member has before the phone is touched. Everything is written through the same
// command the app sends (apply_operation_v1), so the account holds real rows with real revisions; the few facts no command
// can set (a goal's baseline set id) are read back with the service key. The shapes follow the backend suites
// (scripts/backend/verify-history.mjs, verify-body.mjs, verify-diary.mjs), which prove the rules; the journeys prove the screens.
//   seedTraining   AC02, AC03, AC17: an old session with a strongest set, the AC03 session, a draft
//   seedBody       AC05, AC16, AC19, AC42: weights (two on one day), a 80 to 75 goal, and the AC42 strength-goal fixture
//   seedFood       AC04, AC18: a meal with an unstated macro, a meal over target

const ZONE = 'Asia/Kolkata';
const DAY = 86_400_000;
const BENCH = '20000000-0000-4000-8000-000000000001';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const bench = Object.freeze({
  id: BENCH,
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
});

export const localDate = (at) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
export const addDays = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** The app's short date ("16 Dec 2026"), for the flows to look for. */
export const shortDate = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
/** "16 December": the day as a page writes it in full, after the weekday. */
export const longDay = (date) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );
const at = (date, hour) =>
  new Date(Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00+05:30`));

/** A signed-in member's command sender: `apply(kind, entityId, baseRevision, payload)` returns the outcome. */
export async function memberApplier(keys, account, send = globalThis.fetch) {
  const { call } = seeder(keys, send);
  const login = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: account.email, password: account.password },
  });
  const token = login.access_token;
  const apply = (kind, entityId, baseRevision, payload, id = randomUUID()) =>
    call('/rest/v1/rpc/apply_operation_v1', {
      method: 'POST',
      token,
      body: {
        p_operation: {
          id,
          ownerId: account.id,
          entityId,
          kind,
          baseRevision,
          payload,
          dependencies: [],
        },
      },
    });
  return { apply, call };
}

/**
 * A workout of bench sets at given instants. `sets` are `{reps, loadKg, type?}`; `finished: false` leaves a draft.
 * Returns the session id, the set ids in order and the final revision.
 */
async function workout(
  { apply, account },
  { name, startedAt, sets, finished = true, exercise = bench },
) {
  const id = randomUUID();
  const instanceId = randomUUID();
  const session = {
    id,
    ownerId: account.id,
    name,
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    status: 'in_progress',
    startedAt: startedAt.toISOString(),
    localDate: localDate(startedAt),
    timezone: ZONE,
    sets: [],
    instances: [{ id: instanceId, exercise, prescription: null, skipped: false }],
    pauses: [],
  };
  let { revision } = await apply('session.create', id, 0, { session });
  const setIds = [];
  for (const [n, s] of sets.entries()) {
    const mutationId = randomUUID();
    const setId = randomUUID();
    ({ revision } = await apply(
      'set.commit',
      id,
      revision,
      {
        set: {
          id: setId,
          mutationId,
          instanceId,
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
      },
      mutationId,
    ));
    setIds.push(setId);
  }
  if (finished)
    ({ revision } = await apply('session.finish', id, revision, {
      status: 'completed',
      endedAt: new Date(startedAt.getTime() + 3_600_000).toISOString(),
      notes: '',
    }));
  return { id, setIds, revision };
}

/**
 * AC02, AC03, AC17. "Chest day" three times:
 *   old    40 days ago (outside the 30-day analytics range): 10 x 50 and the strongest set, 5 x 100 (e1RM 116.67)
 *   ac03   3 days ago: a 40 x 10 warm-up and three 80 x 8 working sets (volume 1,920, e1RM 101.33)
 *   draft  started now, never finished, one 5 x 60: it must never be found as "previous" and never count
 */
export async function seedTraining(keys, account, { now = new Date(), send } = {}) {
  const { apply } = await memberApplier(keys, account, send);
  const ctx = { apply, account };
  const today = localDate(now);
  const oldDate = addDays(today, -40);
  const ac03Date = addDays(today, -3);
  const old = await workout(ctx, {
    name: 'Chest day',
    startedAt: at(oldDate, 18),
    sets: [
      { reps: 10, loadKg: 50 },
      { reps: 5, loadKg: 100 },
    ],
  });
  const ac03 = await workout(ctx, {
    name: 'Chest day',
    startedAt: at(ac03Date, 18),
    sets: [
      { reps: 10, loadKg: 40, type: 'warmup' },
      { reps: 8, loadKg: 80 },
      { reps: 8, loadKg: 80 },
      { reps: 8, loadKg: 80 },
    ],
  });
  const draft = await workout(ctx, {
    name: 'Chest day',
    startedAt: new Date(now.getTime() - 600_000),
    sets: [{ reps: 5, loadKg: 60 }],
    finished: false,
  });
  return {
    old,
    ac03,
    draft,
    flowEnv: {
      OLD_DATE: shortDate(oldDate),
      OLD_DAY: longDay(oldDate),
      AC03_DATE: shortDate(ac03Date),
      AC03_DAY: longDay(ac03Date),
    },
  };
}

const entryPayload = (measuredAt, values) => ({
  measuredAt,
  timezone: ZONE,
  weightKg: null,
  bodyFat: null,
  measurements: {},
  notes: '',
  ...values,
});

const goalPayload = (values) => ({
  name: 'Cut to 75',
  type: 'loss',
  metric: 'weight',
  exerciseId: null,
  exerciseVersion: null,
  loadBasis: null,
  fixedLoadKg: null,
  baseline: 80,
  baselineSetId: null,
  baselineCutoff: new Date().toISOString(),
  startDate: null,
  deadline: null,
  target: 75,
  rangeMin: null,
  rangeMax: null,
  status: 'active',
  notes: '',
  ...values,
});

/**
 * AC05, AC16, AC19, AC42.
 *   weights  5 days ago two on one day (80 at 07:00, 80.6 at 21:00), 3 days ago 79, yesterday 78 (so: latest 78, three
 *            measured days, mean 79.2, no value for the days between)
 *   goal     "Cut to 75": 80 to 75, latest 78 -> 40%
 *   strength "Bench strength" (PRD 11.2 fixture moved to now): 100 x 3 twelve days ago (before the baseline), the baseline
 *            80 x 6 eleven days ago, in the window a 95 x 1 warm-up and 90 x 5 nine days ago, 100 x 2 two days ago after the
 *            deadline (three days ago). Progress 50% from the 90, and the 100 shown as outside the window.
 */
export async function seedBody(keys, account, { now = new Date(), send } = {}) {
  const { apply, call } = await memberApplier(keys, account, send);
  const ctx = { apply, account };
  const today = localDate(now);
  const d = (n) => addDays(today, -n);
  const weights = [];
  for (const [date, hour, kg] of [
    [d(5), 7, 80],
    [d(5), 21, 80.6],
    [d(3), 7, 79],
    [d(1), 7, 78],
  ]) {
    const id = randomUUID();
    await apply('body.save', id, 0, entryPayload(at(date, hour).toISOString(), { weightKg: kg }));
    weights.push({ id, date, kg });
  }
  const weightGoal = randomUUID();
  await apply('goal.save', weightGoal, 0, goalPayload({ startDate: d(20) }));

  const lift = (days, sets) => workout(ctx, { name: 'Bench day', startedAt: at(d(days), 7), sets });
  await lift(12, [{ reps: 3, loadKg: 100 }]);
  const base = await lift(11, [{ reps: 6, loadKg: 80 }]);
  await lift(9, [
    { reps: 1, loadKg: 95, type: 'warmup' },
    { reps: 5, loadKg: 90 },
  ]);
  await lift(2, [{ reps: 2, loadKg: 100 }]);
  const [baselineSet] = await call(
    `/rest/v1/performed_sets?id=eq.${base.setIds[0]}&select=id,performed_at`,
    { admin: true },
  );
  const strengthGoal = randomUUID();
  await apply(
    'goal.save',
    strengthGoal,
    0,
    goalPayload({
      name: 'Bench strength',
      type: 'strength',
      metric: 'max_load',
      exerciseId: BENCH,
      exerciseVersion: 1,
      loadBasis: 'total',
      baseline: 80,
      baselineSetId: baselineSet.id,
      baselineCutoff: baselineSet.performed_at,
      startDate: d(10),
      deadline: d(3),
      target: 100,
    }),
  );
  return {
    weights,
    weightGoal,
    strengthGoal,
    flowEnv: {
      LATEST_DATE: shortDate(d(1)),
      LATEST_ID: weights.at(-1).id,
      PREV_DATE: shortDate(d(3)),
    },
  };
}

const nutrients = (kcal, protein = null, carbs = null, fat = null, fibre = null) => ({
  kcal,
  protein,
  carbs,
  fat,
  fibre,
});

/**
 * AC04 (manual part), AC18. Today holds a quick-added "Journey toast" of 500 kcal with no protein stated and a "Journey dal" of
 * 300 kcal and 20 g protein, against a target of 2,300 kcal: kcal is known for both (800), protein for one of two. Going over
 * the target is driven on the phone (a quick add of 2,000 kcal), not seeded.
 */
export async function seedFood(keys, account, { now = new Date(), send } = {}) {
  const { apply } = await memberApplier(keys, account, send);
  const today = localDate(now);
  const targetId = randomUUID();
  await apply('target.save', targetId, 0, {
    target: {
      id: targetId,
      effectiveDate: today,
      kcal: 2300,
      protein: 100,
      carbs: null,
      fat: null,
      fibre: null,
      method: 'manual',
    },
    replace: false,
    confirmBackdate: false,
  });
  const meals = [];
  // Eaten a few minutes ago, so no meal is ever in the future of the replay's clock.
  for (const [label, n, category, minutesAgo] of [
    ['Journey toast', nutrients(500), 'breakfast', 5],
    ['Journey dal', nutrients(300, 20), 'lunch', 3],
  ]) {
    const id = randomUUID();
    await apply('meal.log', id, 0, {
      meal: {
        id,
        category,
        consumedAt: new Date(now.getTime() - minutesAgo * 60_000).toISOString(),
        localDate: today,
        timezone: ZONE,
        source: 'quick',
        label,
        nutrients: n,
      },
    });
    meals.push({ id, label });
  }
  return { targetId, meals };
}

/**
 * AC15 (QA-3.rest). A custom exercise "Journey cable press" (version 1) used by a finished workout three days ago (one set, 10 x 30 kg), and a
 * custom food "Journey oats" (120 kcal per 100 g) logged today as 100 g. The phone edits the exercise and the food; the old workout and the diary
 * keep the version they used.
 */
export async function seedSnapshots(keys, account, { now = new Date(), send } = {}) {
  const ctx = await memberApplier(keys, account, send);
  const { apply } = ctx;
  const today = localDate(now);
  const exerciseId = randomUUID();
  const draft = {
    id: exerciseId,
    name: 'Journey cable press',
    type: 'resistance',
    loadBasis: 'total',
    multiplier: 1,
    equipment: 'Cable',
    primaryMuscles: ['Chest'],
    secondaryMuscles: ['Triceps'],
    instructions: '',
    aliases: [],
  };
  await apply('exercise.save', exerciseId, 0, { exercise: draft });
  const exercise = { ...draft, version: 1, ownerId: account.id, archived: false };
  const sessionDate = addDays(today, -3);
  const session = await workout(
    { apply, account },
    {
      name: 'Cable day',
      startedAt: at(sessionDate, 18),
      sets: [{ reps: 10, loadKg: 30 }],
      exercise,
    },
  );
  const foodId = randomUUID();
  await apply('food.save', foodId, 0, {
    food: {
      id: foodId,
      name: 'Journey oats',
      aliases: [],
      brand: '',
      referenceQuantity: 100,
      referenceUnit: 'g',
      nutrients: nutrients(120, 6, 20, 2),
      servings: [],
      source: 'QA-3.rest',
    },
  });
  const mealId = randomUUID();
  await apply('meal.log', mealId, 0, {
    meal: {
      id: mealId,
      category: 'breakfast',
      consumedAt: new Date(now.getTime() - 5 * 60_000).toISOString(),
      localDate: today,
      timezone: ZONE,
      source: 'food',
      foodId,
      foodVersion: null,
      amount: { kind: 'reference', quantity: 100, unit: 'g' },
    },
  });
  return {
    exerciseId,
    foodId,
    mealId,
    session,
    flowEnv: {
      SESSION_DATE: shortDate(sessionDate),
      EXERCISE: draft.name,
      FOOD: 'Journey oats',
    },
  };
}
