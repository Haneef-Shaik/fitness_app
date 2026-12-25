/** J-01…J-03: goal progress through the MB-6 rules, strength choices and baseline sources (SC-3, AC19, AC42). */
import {
  baselineCandidates,
  goalGroups,
  goalProgressFor,
  strengthOptions,
  validateGoalDraft,
} from '../goal-model';
import { body, exercise, goal, session } from './member-fixtures';

const bench = exercise();
const dumbbell = exercise({
  id: '20000000-0000-4000-8000-000000000002',
  name: 'DB press',
  loadBasis: 'per_hand',
});
const assisted = exercise({
  id: '20000000-0000-4000-8000-000000000003',
  name: 'Assisted dip',
  loadBasis: 'assistance',
});

describe('goal progress', () => {
  it('reads 80 → 75 at 78 as 40% and no weight as not measured (AC19)', () => {
    const g = goal();
    const p = goalProgressFor(g, { body: [body('2026-12-05', 78)], sessions: [] }, '2026-12-05');
    expect(p).toMatchObject({ state: 'progress', progress: 0.4, reached: false });
    expect(goalProgressFor(g, { body: [], sessions: [] }, '2026-12-05')).toEqual({
      state: 'not_measured',
    });
    expect(
      goalProgressFor(
        goal({ type: 'custom', metric: 'manual' }),
        { body: [], sessions: [] },
        '2026-12-05',
      ),
    ).toEqual({ state: 'manual' });
  });

  it('counts only post-baseline sets of the goal’s exercise and load basis inside the window (AC42)', () => {
    const g = goal({
      type: 'strength',
      metric: 'max_load',
      exerciseId: bench.id,
      exerciseVersion: 1,
      loadBasis: 'total',
      baseline: 80,
      baselineCutoff: '2026-10-11T12:00:00Z',
      startDate: '2026-10-12',
      deadline: '2026-10-31',
      target: 100,
    });
    const before = session('2026-10-10', [[5, 100]]);
    const other = session('2026-10-13', [[5, 90]], { exercise: dumbbell });
    const after = session('2026-11-01', [[3, 100]]);
    expect(
      goalProgressFor(g, { body: [], sessions: [before, other, after] }, '2026-11-02'),
    ).toEqual({
      state: 'baseline_only',
      outsideWindow: expect.objectContaining({ value: 100 }),
    });
    const inside = session('2026-10-12', [[5, 90]]);
    expect(
      goalProgressFor(g, { body: [], sessions: [before, inside, after] }, '2026-11-02'),
    ).toMatchObject({
      state: 'progress',
      progress: 0.5,
      reached: false,
    });
  });

  it('sorts goals into active, paused and completed, leaving deleted ones out', () => {
    const groups = goalGroups([
      goal({ name: 'a' }),
      goal({ name: 'b', status: 'paused' }),
      goal({ name: 'c', status: 'completed' }),
      goal({ name: 'd', deletedAt: '2026-12-01T00:00:00Z' }),
    ]);
    expect(groups.map((g) => [g.status, g.goals.map((x) => x.name)])).toEqual([
      ['active', ['a']],
      ['paused', ['b']],
      ['completed', ['c']],
    ]);
  });
});

describe('strength goal choices', () => {
  const sessions = [
    session('2026-10-11', [
      [8, 80],
      [10, 40, 'warmup'],
    ]),
    session('2026-10-11', [[8, 30]], { exercise: dumbbell }),
    session('2026-10-11', [[8, 20]], { exercise: assisted }),
    session('2026-10-12', [[8, 85]], { status: 'in_progress' }),
  ];

  it('offers each exercise version and load basis the member has performed, never an assisted one', () => {
    expect(strengthOptions(sessions).map((o) => [o.name, o.loadBasis])).toEqual([
      ['Bench press', 'total'],
      ['DB press', 'per_hand'],
    ]);
  });

  it('offers eligible completed working sets as baseline sources with the metric’s value', () => {
    const option = strengthOptions(sessions)[0]!;
    const e1rm = baselineCandidates(sessions, option, 'e1rm', null);
    expect(e1rm).toHaveLength(1);
    expect(e1rm[0]!.value).toBeCloseTo(101.3333, 3);
    expect(baselineCandidates(sessions, option, 'max_load', null)[0]!.value).toBe(80);
    expect(baselineCandidates(sessions, option, 'reps', 80)[0]!.value).toBe(8);
    expect(baselineCandidates(sessions, option, 'reps', 70)).toEqual([]);
  });
});

describe('goal draft validation', () => {
  const base = {
    name: 'Cut',
    baseline: '80',
    target: '75',
    rangeMin: '',
    rangeMax: '',
    deadline: '',
  };
  it('needs a name, a baseline and a target above 0, and a deadline on or after today', () => {
    expect(validateGoalDraft('loss', base, '2026-12-05')).toEqual({
      ok: true,
      baseline: 80,
      target: 75,
      rangeMin: null,
      rangeMax: null,
      deadline: null,
    });
    expect(validateGoalDraft('loss', { ...base, name: ' ' }, '2026-12-05')).toEqual({
      ok: false,
      error: 'goalErrName',
    });
    expect(validateGoalDraft('loss', { ...base, target: '' }, '2026-12-05')).toEqual({
      ok: false,
      error: 'goalErrTarget',
    });
    expect(validateGoalDraft('loss', { ...base, deadline: '2026-12-01' }, '2026-12-05')).toEqual({
      ok: false,
      error: 'goalErrDeadline',
    });
  });

  it('names the first thing missing in the order of the form: start, target, date, then name', () => {
    const empty = { ...base, name: '', baseline: '', target: '', deadline: '2026-12-01' };
    const error = (d: typeof base) => validateGoalDraft('loss', d, '2026-12-05');
    expect(error(empty)).toEqual({ ok: false, error: 'goalErrBaseline' });
    expect(error({ ...empty, baseline: '80' })).toEqual({ ok: false, error: 'goalErrTarget' });
    expect(error({ ...empty, baseline: '80', target: '75' })).toEqual({
      ok: false,
      error: 'goalErrDeadline',
    });
    expect(error({ ...base, name: 'x'.repeat(101) })).toEqual({ ok: false, error: 'goalErrName' });
    expect(error({ ...base, name: 'x'.repeat(100) })).toMatchObject({ ok: true });
  });

  it('asks for a low and high bound for maintenance', () => {
    expect(
      validateGoalDraft('maintenance', { ...base, rangeMin: '74', rangeMax: '73' }, '2026-12-05'),
    ).toEqual({
      ok: false,
      error: 'goalErrRange',
    });
    expect(
      validateGoalDraft('maintenance', { ...base, rangeMin: '73', rangeMax: '76' }, '2026-12-05'),
    ).toMatchObject({
      ok: true,
      rangeMin: 73,
      rangeMax: 76,
    });
  });
});
