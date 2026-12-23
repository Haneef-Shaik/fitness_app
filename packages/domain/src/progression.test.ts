import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  nextTarget,
  progressionKindsFor,
  progressionRuleSchema,
  proposeProgression,
  type ProgressionInput,
  type ProgressionState,
} from './progression.ts';
import type { Exercise, Prescription, WorkoutSession } from './models.ts';

// AP-3, PRD 24.1: the shared vectors. scripts/backend/verify-progression.mjs runs the same file through SQL.
const vectors = JSON.parse(
  readFileSync(new URL('../fixtures/progression.v1.json', import.meta.url), 'utf8'),
) as { cases: { name: string; input: ProgressionInput; expected: unknown }[] };

test('the vectors name each case once and every rule kind', () => {
  const names = vectors.cases.map((c) => c.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual([...new Set(vectors.cases.map((c) => c.input.rule.kind))].sort(), [
    'amrap',
    'bodyweight',
    'double',
    'linear',
    'timed',
  ]);
});

for (const c of vectors.cases)
  test(c.name, () => {
    assert.equal(progressionRuleSchema.safeParse(c.input.rule).success, true);
    assert.deepEqual(nextTarget(c.input), c.expected);
  });

test('missed reps never raise the load, whatever the rule, the reps or the history', () => {
  for (const c of vectors.cases) {
    const last = c.input.attempts.at(-1);
    const out = nextTarget(c.input);
    if (!last || out.target.loadKg === null) continue;
    const working = last.sets.filter((s) => s.type === 'working' || s.type === 'failure');
    // With no working set there is no history, and the plan's own starting load stands.
    if (!working.length) continue;
    const missed =
      working.length < c.input.prescription.sets ||
      working
        .slice(0, c.input.prescription.sets)
        .some((s) => s.reps !== null && s.reps < c.input.prescription.repsMin);
    if (missed)
      assert.ok(
        out.target.loadKg <=
          Math.max(...working.map((s) => s.loadKg ?? 0), last.accepted?.loadKg ?? 0),
        c.name,
      );
  }
});

const exercise: Exercise = {
  id: '10000000-0000-4000-8000-000000000001',
  version: 2,
  name: 'Bench',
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
};
const rule = {
  kind: 'linear',
  version: 1,
  increment: 2.5,
  step: 2.5,
  incrementUnit: 'kg',
  threshold: null,
  maxSeconds: null,
} as const;
const prescription: Prescription = {
  id: '20000000-0000-4000-8000-000000000001',
  exercise,
  sets: 2,
  repsMin: 5,
  repsMax: 5,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
  progression: rule,
};
const uid = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function session(
  n: number,
  load: number,
  reps: number[],
  over: {
    status?: WorkoutSession['status'];
    deletedAt?: string | null;
    prescription?: Prescription | null;
    skipped?: boolean;
    progression?: WorkoutSession['instances'][number]['progression'];
    exercise?: Exercise;
  } = {},
): WorkoutSession {
  const instanceId = uid(n * 100);
  const at = `2026-12-${String(n).padStart(2, '0')}T06:00:00Z`;
  return {
    id: uid(n),
    ownerId: uid(999),
    name: 'Push',
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    startedAt: at,
    endedAt: at,
    timezone: 'Asia/Kolkata',
    localDate: at.slice(0, 10),
    status: over.status ?? 'completed',
    revision: 1,
    instances: [
      {
        id: instanceId,
        exercise: over.exercise ?? exercise,
        prescription: over.prescription === undefined ? prescription : over.prescription,
        skipped: over.skipped ?? false,
        ...(over.progression ? { progression: over.progression } : {}),
      },
    ],
    sets: reps.map((r, i) => ({
      id: uid(n * 100 + i + 1),
      mutationId: uid(n * 100 + i + 51),
      instanceId,
      reps: r,
      loadKg: load,
      durationSeconds: null,
      distanceMetres: null,
      rpe: null,
      rir: null,
      type: 'working',
      notes: '',
      performedAt: `2026-12-${String(n).padStart(2, '0')}T06:0${i + 1}:00Z`,
      revision: 1,
      deletedAt: null,
    })),
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: over.deletedAt ?? null,
    syncState: 'synced',
  };
}
const before = '2026-12-20T06:00:00Z';
const propose = (sessions: WorkoutSession[], rx: Prescription = prescription) =>
  proposeProgression(sessions, rx, exercise, before);

test('a prescription with no rule has nothing to propose', () => {
  const { progression: _rule, ...plain } = prescription;
  assert.equal(propose([session(1, 60, [5, 5])], plain), null);
});

test('the proposal reads the latest completed instance of the same exercise version, and writes nothing', () => {
  const history = [session(2, 70, [5, 5]), session(1, 60, [5, 5])];
  const copy = structuredClone(history);
  const state = propose(history)!;
  assert.equal(state.decision, 'pending');
  assert.equal(state.action, 'increase');
  assert.deepEqual(state.proposed, { loadKg: 72.5, reps: 5, durationSeconds: null });
  assert.deepEqual(state.base, { loadKg: 70, reps: 5, durationSeconds: null });
  assert.deepEqual(state.evidenceSessionIds, [uid(2)]);
  assert.deepEqual(state.evidenceSetIds, [uid(201), uid(202)]);
  assert.equal(state.ruleVersion, 1);
  assert.equal(state.amrapSetId, null);
  assert.deepEqual(history, copy);
});

for (const [name, over] of [
  ['an unfinished workout', { status: 'in_progress' }],
  ['a discarded workout', { status: 'discarded' }],
  ['a deleted workout', { deletedAt: '2026-12-03T00:00:00Z' }],
  ['a skipped exercise', { skipped: true }],
  ['another version of the exercise', { exercise: { ...exercise, version: 1 } }],
  ['another load basis', { exercise: { ...exercise, loadBasis: 'per_hand' } }],
  ['a plan whose range was edited since', { prescription: { ...prescription, repsMin: 3 } }],
  [
    'a plan whose starting load was edited since',
    { prescription: { ...prescription, loadKg: 20 } },
  ],
  [
    'a different rule kind',
    { prescription: { ...prescription, progression: { ...rule, kind: 'double' } } },
  ],
] as const)
  test(`history skips ${name}`, () => {
    const state = propose([session(1, 60, [5, 5]), session(2, 90, [5, 5], over as never)])!;
    assert.equal(state.proposed.loadKg, 62.5);
  });

test('history from before the rule was chosen still counts', () => {
  const { progression: _rule, ...plain } = prescription;
  assert.equal(propose([session(1, 60, [5, 5], { prescription: plain })])!.proposed.loadKg, 62.5);
  assert.equal(propose([session(1, 60, [5, 5], { prescription: null })])!.proposed.loadKg, 62.5);
});

test('a workout started at or after this one is not history', () => {
  const state = proposeProgression(
    [session(5, 60, [5, 5])],
    prescription,
    exercise,
    '2026-12-05T06:00:00Z',
  )!;
  assert.equal(state.action, 'start');
});

test('a deleted set is not performed work', () => {
  const s = session(1, 60, [5, 5]);
  const cut = { ...s, sets: [s.sets[0]!, { ...s.sets[1]!, deletedAt: before }] };
  assert.equal(propose([cut])!.reason, 'missed_sets');
});

test('the accepted target and the confirmed step carry into the next proposal', () => {
  const unconfirmed = { ...prescription, progression: { ...rule, step: null } };
  const state = {
    ...propose([session(1, 60, [5, 5])])!,
    decision: 'accepted' as const,
    proposed: { loadKg: 65, reps: 5, durationSeconds: null },
  };
  const next = propose([session(2, 60, [5, 5], { progression: state })], unconfirmed)!;
  assert.equal(next.reason, 'load_short');
  assert.equal(next.proposed.loadKg, 65);
  const stepped = propose(
    [
      session(2, 60, [5, 5], {
        prescription: { ...prescription, progression: { ...rule, step: 5, increment: 5 } },
      }),
    ],
    { ...prescription, progression: { ...rule, step: null, increment: 5 } },
  )!;
  assert.equal(stepped.proposed.loadKg, 65);
});

test('a target that was only proposed is not required of the member', () => {
  const state = {
    ...propose([session(1, 60, [5, 5])])!,
    proposed: { loadKg: 99, reps: 5, durationSeconds: null },
  };
  assert.equal(propose([session(2, 60, [5, 5], { progression: state })])!.proposed.loadKg, 62.5);
});

test('the rule refuses unknown fields, versions and kinds', () => {
  for (const bad of [
    { ...rule, extra: 1 },
    { ...rule, version: 2 },
    { ...rule, kind: 'wave' },
    { ...rule, step: 0 },
    { ...rule, increment: -1 },
  ])
    assert.equal(progressionRuleSchema.safeParse(bad).success, false, JSON.stringify(bad));
});

test('a step confirmed in pounds is carried in pounds, not read as kilograms', () => {
  const unconfirmed = { ...prescription, progression: { ...rule, step: null } };
  const confirmed = { ...rule, step: 5, increment: null, incrementUnit: 'lb' as const };
  const next = propose(
    [
      session(2, 61.23496995, [5, 5], {
        prescription: { ...prescription, progression: confirmed },
      }),
    ],
    unconfirmed,
  )!;
  assert.equal(next.proposed.loadKg, 63.502932);
});

test('the kinds offered for an exercise are those the rules accept', () => {
  const kinds = (type: Exercise['type'], loadBasis: Exercise['loadBasis']) =>
    progressionKindsFor({ type, loadBasis });
  assert.deepEqual(kinds('resistance', 'total'), ['linear', 'double', 'amrap']);
  assert.deepEqual(kinds('bodyweight', 'none'), ['bodyweight']);
  assert.deepEqual(kinds('bodyweight', 'total'), ['linear', 'double', 'amrap', 'bodyweight']);
  assert.deepEqual(kinds('bodyweight', 'assistance'), []);
  assert.deepEqual(kinds('timed', 'none'), ['timed']);
  assert.deepEqual(kinds('distance', 'none'), []);
});

const state = (over: Partial<ProgressionState>): ProgressionState => ({
  ruleVersion: 1,
  action: 'hold',
  reason: 'below_minimum',
  proposed: { loadKg: 60, reps: 5, durationSeconds: null },
  base: null,
  decision: 'pending',
  evidenceSessionIds: [],
  evidenceSetIds: [],
  amrapSetId: null,
  ...over,
});
const amrap = { ...prescription, repsMax: 8, progression: { ...rule, kind: 'amrap' as const } };

test('the marked all-out set of an earlier workout reaches the rule, in the order it was performed', () => {
  const s = session(1, 60, [5, 8], {
    prescription: amrap,
    progression: state({ amrapSetId: uid(102) }),
  });
  const shuffled = { ...s, sets: [s.sets[1]!, s.sets[0]!] };
  assert.equal(propose([shuffled], amrap)!.action, 'increase');
});

for (const [name, last] of [
  ['an override', { decision: 'overridden' }],
  ['an accepted deload', { decision: 'accepted', action: 'deload' }],
] as const)
  test(`${name} in the history restarts the stall count`, () => {
    const failing = (n: number, progression?: ProgressionState) =>
      session(n, 60, [5, 4], progression ? { progression } : {});
    assert.equal(propose([failing(1), failing(2), failing(3)])!.action, 'deload');
    assert.equal(propose([failing(1), failing(2, state(last)), failing(3)])!.action, 'hold');
  });

test('a set below the accepted load counts towards the stall across workouts', () => {
  const accepted = state({ decision: 'accepted' });
  const light = (n: number, over: Partial<ProgressionState> = {}) => {
    const s = session(n, 60, [5, 5], { progression: { ...accepted, ...over } });
    return { ...s, sets: [s.sets[0]!, { ...s.sets[1]!, loadKg: 55 }] };
  };
  const third = propose([light(1), light(2), light(3)])!;
  assert.equal(third.action, 'deload');
  assert.equal(third.proposed.loadKg, 52.5);
  // A declined suggestion starts a new baseline; a cancelled workout is not an attempt.
  const declined = light(2, { decision: 'overridden' });
  assert.equal(propose([light(1), declined, light(3)])!.action, 'hold');
  const cancelled = { ...light(3), status: 'discarded' as const };
  assert.equal(propose([light(1), light(2), cancelled])!.action, 'hold');
});

test('an exercise done twice in a workout is read from the instance the rule was on', () => {
  const ruled = session(1, 100, [5, 5]);
  const extra = uid(777);
  const both: WorkoutSession = {
    ...ruled,
    instances: [{ id: extra, exercise, prescription: null, skipped: false }, ...ruled.instances],
    sets: [...ruled.sets, { ...ruled.sets[0]!, id: uid(778), instanceId: extra, loadKg: 120 }],
  };
  assert.equal(propose([both])!.proposed.loadKg, 102.5);
  // And an instance with nothing logged does not hide the one that has sets.
  const empty: WorkoutSession = {
    ...ruled,
    instances: [{ ...ruled.instances[0]!, id: extra }, ...ruled.instances],
  };
  assert.equal(propose([empty])!.proposed.loadKg, 102.5);
});

test('an ad hoc set after ruled work does not become the baseline', () => {
  const light = session(2, 20, [5], { prescription: null });
  assert.equal(propose([session(1, 100, [5, 5]), light])!.proposed.loadKg, 102.5);
});

test('once a rule has been edited, work from before the rule is not brought back', () => {
  const unruled = session(1, 90, [5, 5], { prescription: null });
  const edited = session(2, 60, [3, 3], {
    prescription: { ...prescription, repsMin: 3, repsMax: 3 },
  });
  assert.equal(propose([unruled, edited])!.action, 'start');
});

for (const [name, change] of [
  ['the set count', { sets: 3 }],
  ['the upper bound', { repsMax: 6 }],
  ['the planned time', { durationSeconds: 20 }],
] as const)
  test(`changing ${name} of the plan starts a new baseline`, () => {
    const history = session(1, 60, [5, 5], { prescription: { ...prescription, ...change } });
    assert.equal(propose([history])!.action, 'start');
  });

test('the newest confirmed step wins, and the plan keeps its own step and increment', () => {
  const confirmed = (n: number, step: number) =>
    session(n, 60, [5, 5], {
      prescription: { ...prescription, progression: { ...rule, step, increment: null } },
    });
  const history = [confirmed(1, 5), confirmed(2, 1)];
  const open = { ...rule, step: null, increment: null };
  assert.equal(propose(history, { ...prescription, progression: open })!.proposed.loadKg, 61);
  assert.equal(
    propose(history, { ...prescription, progression: { ...open, step: 2 } })!.proposed.loadKg,
    62,
  );
  assert.equal(
    propose(history, { ...prescription, progression: { ...open, increment: 5 } })!.proposed.loadKg,
    65,
  );
});

test('a step confirmed before the plan was edited is still confirmed', () => {
  const edited = { ...prescription, repsMin: 3, repsMax: 3, progression: { ...rule, step: null } };
  assert.equal(propose([session(1, 60, [5, 5])], edited)!.reason, 'no_history');
  const lifted = session(2, 60, [3, 3], { prescription: edited });
  assert.equal(propose([session(1, 60, [5, 5]), lifted], edited)!.proposed.loadKg, 62.5);
});
