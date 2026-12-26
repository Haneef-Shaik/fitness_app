/** The exercises the library opens with: what this member logged last (docs/25, M2). */
import { MAX_RECENT_EXERCISES, recentExercises } from '../library/library-model';
import { exercise, session } from './train-fixtures';

const id = (n: number) => `20000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const bench = exercise({ id: id(1), name: 'Bench press' });
const squat = exercise({ id: id(2), name: 'Squat' });
const row = exercise({ id: id(3), name: 'Cable row' });
const library = [bench, squat, row];
const did = (date: string, ex = bench, over = {}) => ({
  ...session(date, [[8, 60]], { exercise: ex }),
  ...over,
});
const names = (list: readonly { name: string }[]) => list.map((e) => e.name);

describe('recentExercises', () => {
  it('lists each logged exercise once, the last one first', () => {
    const sessions = [did('2026-12-01'), did('2026-12-03', squat), did('2026-11-20', squat)];
    expect(names(recentExercises(sessions, library))).toEqual(['Squat', 'Bench press']);
  });

  it('shows the exercise as the library has it now, not as it was when it was logged', () => {
    const renamed = { ...bench, version: 2, name: 'Barbell bench press' };
    expect(names(recentExercises([did('2026-12-01')], [renamed]))).toEqual(['Barbell bench press']);
  });

  it('counts only sets that stand: no deleted or discarded workout, no deleted set, no skipped exercise', () => {
    const kept = did('2026-12-01', row);
    const removed = did('2026-12-02');
    const sessions = [
      kept,
      did('2026-12-04', squat, { deletedAt: '2026-12-04T10:00:00Z' }),
      did('2026-12-04', squat, { status: 'discarded' as const }),
      {
        ...removed,
        sets: removed.sets.map((s) => ({ ...s, deletedAt: '2026-12-02T10:00:00Z' })),
      },
      { ...did('2026-12-03', squat), sets: [] },
    ];
    expect(names(recentExercises(sessions, library))).toEqual(['Cable row']);
  });

  it('leaves out archived exercises and those already in the workout', () => {
    const sessions = [did('2026-12-01'), did('2026-12-02', squat), did('2026-12-03', row)];
    const now = [bench, { ...squat, archived: true }, row];
    expect(names(recentExercises(sessions, now, new Set([row.id])))).toEqual(['Bench press']);
  });

  it('stops at the limit, and is empty with no history', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      exercise({ id: id(i + 10), name: `Lift ${i}` }),
    );
    const sessions = many.map((e, i) => did(`2026-11-${String(i + 10)}`, e));
    const recent = names(recentExercises(sessions, many));
    expect(recent).toHaveLength(MAX_RECENT_EXERCISES);
    expect(recent[0]).toBe('Lift 11');
    expect(recentExercises([], many)).toEqual([]);
  });
});
