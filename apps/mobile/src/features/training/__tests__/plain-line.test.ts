/** What an exercise asks for, as a sentence anyone can read (docs/24 §4). */
import type { Prescription } from '@fitlog/domain';
import { plainLine } from '../programmes/plain-line';
import { exercise } from './train-fixtures';

const rx = (over: Partial<Prescription> = {}): Prescription => ({
  id: '40000000-0000-4000-8000-000000000001',
  exercise: exercise(),
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
  ...over,
});
const of = (type: 'timed' | 'distance', over: Partial<Prescription>) =>
  rx({ exercise: exercise({ type }), repsMin: 1, repsMax: 1, ...over });

describe('plainLine', () => {
  it.each([
    [rx(), '3 sets of 8 to 12 reps'],
    [rx({ repsMin: 5, repsMax: 5 }), '3 sets of 5 reps'],
    [rx({ sets: 1, repsMin: 1, repsMax: 1 }), '1 set of 1 rep'],
    [of('timed', { durationSeconds: 30 }), '3 holds of 30 sec'],
    [of('timed', { sets: 1, durationSeconds: 60 }), '1 hold of 1 min'],
    [of('timed', {}), '3 holds'],
    [of('distance', { sets: 1, durationSeconds: 1200 }), '20 min'],
    [of('distance', { durationSeconds: 90 }), '3 sets of 1 min 30 sec'],
    [of('distance', { distanceMetres: 400, durationSeconds: 90 }), '3 sets of 400 m'],
    [of('distance', {}), '3 sets'],
  ])('%#: %s', (e, line) => expect(plainLine(e)).toBe(line));

  it('adds the rest only where it is asked for, in minutes', () => {
    expect(plainLine(rx({ restSeconds: 150 }), { rest: true })).toBe(
      '3 sets of 8 to 12 reps · rest 2 min 30 sec',
    );
    expect(plainLine(rx({ restSeconds: 0 }), { rest: true })).toBe('3 sets of 8 to 12 reps');
  });
});
