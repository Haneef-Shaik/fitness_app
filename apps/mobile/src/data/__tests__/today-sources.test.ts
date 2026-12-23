import {
  addDays,
  localDateAt,
  operationSchema,
  todaySummary,
  weekStart,
  type BodyEntry,
  type Goal,
  type MealItem,
  type NutritionTarget,
  type Operation,
  type WorkoutSession,
} from '@fitlog/domain';
import type { MemberTransport } from '../member-store';
import {
  bodyDeleteOperation,
  bodySaveOperation,
  goalDeleteOperation,
  goalSaveOperation,
} from '../body-goal-commands';
import { exercise, profile, setInput, world, type FakeServer } from './outbox-world';

/**
 * AC05, Today part (PRD 11.3): after logging, editing and deleting body entries, meals, sets, workouts and goals through the
 * store, every Today figure equals the same figure recomputed by hand from the server's source records. Today is derived on
 * read, so it never keeps a stale total. scripts/backend/verify-body.mjs proves the server half (trend and goal reads).
 */

const NOW = Date.parse('2026-11-12T04:30:00Z'); // 10:00 on Thursday 12 November in Asia/Kolkata
const STAMP = '2026-11-12T04:40:00.000Z';
/** Ids far above the ones the world's counter hands out. */
const id = (n: number) => `00000000-0000-4000-8000-${String(700_000 + n).padStart(12, '0')}`;
const refuse = (message: string, code: string) => Object.assign(new Error(message), { code });

interface Sources {
  meals: Map<string, MealItem>;
  targets: NutritionTarget[];
  body: Map<string, BodyEntry>;
  goals: Map<string, Goal>;
}

/** Revision rules of the MB-6 commands: base 0 creates, otherwise the base must be the current revision of a live record. */
function revise<T extends { revision: number; deletedAt: string | null }>(
  table: Map<string, T>,
  op: Operation,
  next: (old: T | undefined) => T,
) {
  const old = table.get(op.entityId);
  if (op.baseRevision === 0 ? old : !old || old.revision !== op.baseRevision || old.deletedAt)
    throw refuse('Changed; review the current version', '40001');
  const record = next(old);
  table.set(op.entityId, record);
  return { id: op.entityId, revision: record.revision };
}

/** The outbox fake server plus the body, goal and meal tables, with the commands that change them (MB-5, MB-6). */
function sourceServer(server: FakeServer & MemberTransport) {
  const sources: Sources = { meals: new Map(), targets: [], body: new Map(), goals: new Map() };
  const done = new Map<string, unknown>();
  function apply(op: Operation) {
    const p = op.payload as Record<string, any>;
    switch (op.kind) {
      case 'body.save':
        return revise(
          sources.body,
          op,
          (old) =>
            ({
              ...p,
              id: op.entityId,
              ownerId: op.ownerId,
              localDate: localDateAt(p.measuredAt, p.timezone),
              deletedAt: null,
              revision: (old?.revision ?? 0) + 1,
            }) as BodyEntry,
        );
      case 'goal.save':
        return revise(
          sources.goals,
          op,
          (old) =>
            ({
              ...p,
              id: op.entityId,
              deletedAt: null,
              revision: (old?.revision ?? 0) + 1,
            }) as Goal,
        );
      case 'meal.log':
      case 'meal.edit':
        return revise(sources.meals, op, (old) => ({
          ...p.meal,
          deletedAt: null,
          revision: (old?.revision ?? 0) + 1,
        }));
      case 'body.delete':
        return revise(sources.body, op, (old) => ({
          ...old!,
          deletedAt: STAMP,
          revision: old!.revision + 1,
        }));
      case 'goal.delete':
        return revise(sources.goals, op, (old) => ({
          ...old!,
          deletedAt: STAMP,
          revision: old!.revision + 1,
        }));
      case 'meal.delete':
        return revise(sources.meals, op, (old) => ({
          ...old!,
          deletedAt: STAMP,
          revision: old!.revision + 1,
        }));
      default:
        return undefined;
    }
  }
  /** The fake applies only the session commands the outbox tests need; the set and workout corrections are added here. */
  function correctSession(op: Operation) {
    const p = op.payload as Record<string, any>;
    const s = server.sessions.get(op.entityId);
    if (!s) return;
    const sets =
      op.kind === 'set.edit'
        ? s.sets.map((x) => (x.id === p.set.id ? p.set : x))
        : op.kind === 'set.delete'
          ? s.sets.map((x) =>
              x.id === p.setId ? { ...x, deletedAt: STAMP, revision: x.revision + 1 } : x,
            )
          : s.sets;
    server.sessions.set(op.entityId, {
      ...s,
      sets,
      deletedAt: op.kind === 'session.delete' ? STAMP : s.deletedAt,
    });
  }
  const transport: MemberTransport = {
    load: async () => ({
      ...(await server.load()),
      meals: structuredClone([...sources.meals.values()]),
      targets: structuredClone(sources.targets),
      body: structuredClone([...sources.body.values()]),
      goals: structuredClone([...sources.goals.values()]),
    }),
    send: async (op: Operation) => {
      if (done.has(op.id)) return done.get(op.id);
      const own = apply(op);
      if (own !== undefined) {
        done.set(op.id, own);
        return own;
      }
      const before = server.applied.length;
      const result = await server.send(op);
      if (server.applied.length > before) correctSession(op);
      return result;
    },
  };
  return { sources, transport };
}

let opCount = 0;
const opId = () => id(5000 + opCount++);

function operation(kind: Operation['kind'], entityId: string, base: number, payload: object) {
  return operationSchema.parse({
    id: opId(),
    ownerId: profile.id,
    entityId,
    kind,
    baseRevision: base,
    payload,
    createdAt: STAMP,
    dependencies: [],
    attempts: 0,
    status: 'pending',
    error: null,
  });
}
function meal(n: number, kcal: number | null, protein: number, localDate: string): MealItem {
  return {
    id: id(n),
    ownerId: profile.id,
    label: `Meal ${n}`,
    foodId: null,
    quantity: 1,
    unit: 'serving',
    nutrients: { kcal, protein, carbs: null, fat: null, fibre: null },
    category: 'lunch',
    consumedAt: `${localDate}T03:00:00.000Z`,
    localDate,
    timezone: profile.timezone,
    source: '',
    confirmed: true,
    estimate: false,
    revision: 1,
    deletedAt: null,
  };
}
function weighIn(n: number, measuredAt: string, weightKg: number): BodyEntry {
  return {
    id: id(n),
    ownerId: profile.id,
    measuredAt,
    localDate: localDateAt(measuredAt, profile.timezone),
    timezone: profile.timezone,
    weightKg,
    bodyFat: null,
    measurements: {},
    notes: '',
    deletedAt: null,
    revision: 1,
    source: null,
    externalId: null,
    sourceApp: null,
  };
}
const goalFields = {
  exerciseId: null,
  exerciseVersion: null,
  loadBasis: null,
  fixedLoadKg: null,
  baselineSetId: null,
  baselineCutoff: '2026-11-01T00:00:00.000Z',
  startDate: '2026-11-01',
  deadline: null,
  rangeMin: null,
  rangeMax: null,
  status: 'active' as const,
  notes: '',
  revision: 1,
  deletedAt: null,
};
const lossGoal: Goal = {
  ...goalFields,
  id: id(300),
  name: 'Cut',
  type: 'loss',
  metric: 'weight',
  baseline: 80,
  target: 75,
};
const benchGoal: Goal = {
  ...goalFields,
  id: id(301),
  name: 'Bench 100',
  type: 'strength',
  metric: 'max_load',
  exerciseId: exercise.id,
  exerciseVersion: exercise.version,
  loadBasis: 'total',
  baseline: 80,
  target: 100,
};

/** The Today figures computed by hand from the server's records, with none of the domain's Today, diary or body code. */
function recomputed(sources: Sources, sessions: WorkoutSession[], date: string) {
  const meals = [...sources.meals.values()].filter((m) => !m.deletedAt && m.localDate === date);
  const sum = (key: 'kcal' | 'protein') => {
    const known = meals.map((m) => m.nutrients[key]).filter((v): v is number => v !== null);
    return known.length ? known.reduce((a, b) => a + b, 0) : null;
  };
  const daily = new Map<string, BodyEntry>();
  for (const b of sources.body.values()) {
    if (b.deletedAt || b.weightKg === null) continue;
    const old = daily.get(b.localDate);
    if (!old || Date.parse(b.measuredAt) > Date.parse(old.measuredAt)) daily.set(b.localDate, b);
  }
  const days = [...daily.keys()].sort();
  const latest = days.length ? daily.get(days.at(-1)!)!.weightKg! : null;
  const week = days
    .filter((d) => d >= addDays(date, -6) && d <= date)
    .map((d) => daily.get(d)!.weightKg!);
  const live = sessions.filter((s) => s.status === 'completed' && !s.deletedAt);
  const loads = live.flatMap((s) =>
    s.sets
      .filter(
        (x) =>
          !x.deletedAt &&
          x.type !== 'warmup' &&
          x.performedAt > benchGoal.baselineCutoff &&
          localDateAt(x.performedAt, s.timezone) >= benchGoal.startDate,
      )
      .map((x) => x.loadKg ?? 0),
  );
  const loss = [...sources.goals.values()].find((g) => g.id === lossGoal.id && !g.deletedAt);
  const ratio = (current: number, g: Goal) =>
    Math.min(1, Math.max(0, (current - g.baseline) / (g.target - g.baseline)));
  return {
    kcal: sum('kcal'),
    protein: sum('protein'),
    latest,
    sevenDay: week.length
      ? { mean: week.reduce((a, b) => a + b, 0) / week.length, count: week.length }
      : null,
    lossProgress: loss && latest !== null ? ratio(latest, loss) : null,
    benchBest: loads.length ? Math.max(...loads) : null,
    goals: [...sources.goals.values()]
      .filter((g) => !g.deletedAt && g.status === 'active')
      .map((g) => g.id),
    weekCompleted: live.filter((s) => s.localDate >= weekStart(date) && s.localDate <= date).length,
  };
}

describe('AC05 Today: the dashboard agrees with its sources after logs, edits and deletes', () => {
  it('recomputes every card from the records at each step', async () => {
    const w = world({ start: NOW });
    const { sources, transport } = sourceServer(w.server);
    const store = w.open(transport);
    const date = localDateAt(new Date(NOW), profile.timezone);
    expect(date).toBe('2026-11-12');
    const write = (op: Operation) => store.onlineWrite(async () => void (await transport.send(op)));

    const check = () => {
      const data = store.getSnapshot().data;
      const today = todaySummary({ ...data, date, weeklyGoal: profile.weeklyGoal });
      const hand = recomputed(sources, [...w.server.sessions.values()], date);
      expect(today.nutrition.nutrients.kcal.known).toBe(hand.kcal);
      expect(today.nutrition.nutrients.protein.known).toBe(hand.protein);
      expect(today.body.latest?.value ?? null).toBe(hand.latest);
      if (hand.sevenDay === null) expect(today.body.sevenDay).toBeNull();
      else {
        expect(today.body.sevenDay?.count).toBe(hand.sevenDay.count);
        expect(today.body.sevenDay?.value).toBeCloseTo(hand.sevenDay.mean, 9);
      }
      expect(today.goals.map((g) => g.id)).toEqual(hand.goals);
      const loss = today.goals.find((g) => g.id === lossGoal.id)?.progress;
      if (hand.lossProgress === null) expect(loss?.state ?? 'none').not.toBe('progress');
      else expect(loss?.state === 'progress' && loss.progress).toBeCloseTo(hand.lossProgress, 9);
      const bench = today.goals.find((g) => g.id === benchGoal.id)?.progress;
      if (hand.benchBest === null)
        expect(bench).toEqual({ state: 'baseline_only', outsideWindow: null });
      else expect(bench?.state === 'progress' && bench.current.value).toBe(hand.benchBest);
      expect(today.week.completed).toBe(hand.weekCompleted);
      return { today, hand };
    };

    // Log: a workout, two meals, three weigh-ins (two today) and two goals.
    sources.targets.push({
      id: id(400),
      effectiveDate: '2026-11-01',
      kcal: 2000,
      protein: 150,
      carbs: null,
      fat: null,
      fibre: null,
    });
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId, { reps: 5, loadKg: 100 }), 90, w.uuid());
    w.clock.now += 5_000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 8, loadKg: 90 }), 90, w.uuid());
    w.clock.now += 30 * 60_000;
    await store.finishWorkout(sessionId);
    await write(operation('meal.log', id(30), 0, { meal: meal(30, 600, 40, date) }));
    await write(operation('meal.log', id(31), 0, { meal: meal(31, 400, 30, date) }));
    await write(bodySaveOperation(weighIn(40, '2026-11-09T02:00:00.000Z', 79.5), opId(), 0));
    await write(bodySaveOperation(weighIn(41, '2026-11-12T01:00:00.000Z', 78.6), opId(), 0));
    await write(bodySaveOperation(weighIn(42, '2026-11-12T02:00:00.000Z', 78.0), opId(), 0));
    await write(goalSaveOperation(lossGoal, profile.id, opId(), 0));
    await write(goalSaveOperation(benchGoal, profile.id, opId(), 0));
    let { today, hand } = check();
    expect(today.workout).toEqual({ action: 'choose' });
    expect(hand).toMatchObject({
      kcal: 1000,
      protein: 70,
      latest: 78,
      benchBest: 100,
      weekCompleted: 1,
    });
    expect(today.nutrition.nutrients.kcal.remaining).toBe(1000);

    // Edit: a meal loses its kcal, today's later weight changes, the best set drops to 95 kg and the loss target moves.
    await write(
      operation('meal.edit', id(30), 1, { meal: { ...meal(30, null, 45, date), revision: 1 } }),
    );
    await write(bodySaveOperation({ ...weighIn(42, '2026-11-12T02:00:00.000Z', 77.0) }, opId(), 1));
    const best = store.getSnapshot().data.sessions.find((s) => s.id === sessionId)!.sets[0]!;
    await store.editSet(sessionId, { ...best, loadKg: 95 });
    await store.sync();
    await write(goalSaveOperation({ ...lossGoal, target: 70 }, profile.id, opId(), 1));
    ({ today, hand } = check());
    expect(hand).toMatchObject({ kcal: 400, protein: 75, latest: 77, benchBest: 95 });
    expect(today.nutrition.nutrients.kcal.incomplete).toBe(true);

    // Delete: today's later weight, a meal, the best set, then the whole workout and the loss goal.
    await write(bodyDeleteOperation(profile.id, id(42), 2, opId()));
    await write(operation('meal.delete', id(31), 1, {}));
    await store.deleteSet(sessionId, best.id);
    await store.sync();
    ({ today, hand } = check());
    expect(hand).toMatchObject({ kcal: null, protein: 45, latest: 78.6, benchBest: 90 });
    await store.deleteWorkout(sessionId);
    await store.sync();
    await write(goalDeleteOperation(profile.id, lossGoal.id, 2, opId()));
    ({ today, hand } = check());
    expect(hand).toMatchObject({ benchBest: null, weekCompleted: 0, goals: [benchGoal.id] });
    expect(today.goals.map((g) => g.id)).toEqual([benchGoal.id]);
  });

  it('a stale edit is refused and Today keeps the server version', async () => {
    const w = world({ start: NOW });
    const { transport } = sourceServer(w.server);
    const store = w.open(transport);
    const write = (op: Operation) => store.onlineWrite(async () => void (await transport.send(op)));
    await write(bodySaveOperation(weighIn(50, '2026-11-12T02:00:00.000Z', 78.0), opId(), 0));
    await write(bodySaveOperation(weighIn(50, '2026-11-12T02:00:00.000Z', 77.5), opId(), 1));
    await expect(
      write(bodySaveOperation(weighIn(50, '2026-11-12T02:00:00.000Z', 79.0), opId(), 1)),
    ).rejects.toMatchObject({ code: '40001' });
    const data = store.getSnapshot().data;
    expect(todaySummary({ ...data, date: '2026-11-12', weeklyGoal: 3 }).body.latest?.value).toBe(
      77.5,
    );
  });
});
