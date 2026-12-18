import { findSimilarExercise, nameKey } from '../similar-name';
import { exercise } from '@/features/training/__tests__/train-fixtures';

const bench = exercise({ id: '20000000-0000-4000-8000-000000000001', name: 'Bench press' });
const squat = exercise({ id: '20000000-0000-4000-8000-000000000002', name: 'Back squat' });
const old = exercise({
  id: '20000000-0000-4000-8000-000000000003',
  name: 'Cable fly',
  archived: true,
});
const library = [bench, squat, old];

describe('nameKey (what makes two exercise names the same one)', () => {
  it.each([
    ['Bench Press', 'bench press'],
    ['  bench   press ', 'bench press'],
    ['Bench-press!', 'bench press'],
    ['Press, bench', 'bench press'],
    ['Bench presses', 'bench press'],
    ['Béntch prëss'.replace('Béntch', 'Bench'), 'bench press'],
  ])('%s reads as %s', (typed, key) => expect(nameKey(typed)).toBe(key));
  it('keeps short words and other scripts whole', () => {
    expect(nameKey('Abs')).toBe('abs');
    expect(nameKey('पुश अप')).toBe('अप पुश');
  });
});

describe('findSimilarExercise (PRD 6.1: similar-name creation warns but is allowed)', () => {
  it.each([
    'bench press',
    'Bench-Press',
    'press bench',
    'Bench presses',
    'Bench prss',
    'Benchpress',
  ])('finds the bench press for %s', (typed) => {
    expect(findSimilarExercise(typed, library, null)?.exercise.id).toBe(bench.id);
  });
  it('says whether the name is exactly the same', () => {
    expect(findSimilarExercise('Bench press', library, null)?.exact).toBe(true);
    expect(findSimilarExercise('bench-press', library, null)?.exact).toBe(false);
  });
  it('also finds an archived exercise and says so, so it can be restored instead', () => {
    const hit = findSimilarExercise('cable fly', library, null);
    expect(hit?.exercise.id).toBe(old.id);
    expect(hit?.exercise.archived).toBe(true);
  });
  it('ignores the exercise being edited, a blank name and a different exercise', () => {
    expect(findSimilarExercise('Bench press', library, bench.id)).toBeNull();
    expect(findSimilarExercise('   ', library, null)).toBeNull();
    expect(findSimilarExercise('Overhead press', library, null)).toBeNull();
    expect(findSimilarExercise('Back squats', [squat], squat.id)).toBeNull();
  });
  it('does not call two different short names alike', () => {
    expect(findSimilarExercise('Row', [exercise({ name: 'Raw' })], null)).toBeNull();
    expect(findSimilarExercise('Dip', [exercise({ name: 'Dips' })], null)).not.toBeNull();
  });
  it('prefers the exact match and an active exercise over an archived near one', () => {
    const archivedExact = exercise({
      id: '20000000-0000-4000-8000-000000000009',
      name: 'Bench press',
      archived: true,
    });
    const near = exercise({ id: '20000000-0000-4000-8000-00000000000a', name: 'Bench pres' });
    const hit = findSimilarExercise('Bench press', [near, archivedExact, bench], null);
    expect(hit?.exercise.id).toBe(bench.id);
  });
});
