/** AP-4: what lights up, and how strongly, for an exercise, a period and a finished workout. */
import { exercise, session, set as setOf } from '../../__tests__/train-fixtures';
import { roleMap, volumeMap, workoutMuscles } from '../body-map-model';

describe('roleMap (D-02, E-08)', () => {
  it('lights main muscles at full strength and secondary ones faintly', () => {
    expect(roleMap(['Chest'], ['Biceps'])).toEqual({
      levels: { 'front:chest': 3, 'front:biceps': 1 },
      undrawn: [],
    });
  });

  it('a muscle that is both stays main, whichever is listed first', () => {
    expect(roleMap(['Chest'], ['chest']).levels['front:chest']).toBe(3);
    expect(roleMap(['Back'], ['Lats']).levels['back:upperBack']).toBe(3);
    expect(roleMap(['Lats'], ['Back']).levels['back:upperBack']).toBe(3);
  });

  it('keeps a name it cannot draw, once, rather than dropping it', () => {
    expect(roleMap(['Grip', 'Chest'], ['Grip', 'Jaw']).undrawn).toEqual(['Grip', 'Jaw']);
  });

  it('a broad name covers its parts, so a faint part never hides a strong muscle', () => {
    const { levels } = roleMap(['Shoulders'], ['Front delts']);
    expect(levels['front:deltoids']).toBe(3);
    expect(levels['front:frontDeltoid']).toBe(3);
  });

  it('a part named for itself keeps its own strength inside a stronger neighbour', () => {
    // Bench press with lateral raises: the front delts were only "also worked" and must look it.
    const { levels } = roleMap(['Side delts'], ['Front delts']);
    expect(levels['front:deltoids']).toBe(3);
    expect(levels['front:frontDeltoid']).toBe(1);
  });
});

describe('volumeMap (G-05)', () => {
  const row = (muscle: string, workingSets: number) => ({ muscle, workingSets });

  it('shades in thirds of the busiest muscle', () => {
    const { levels } = volumeMap([row('Chest', 9), row('Biceps', 6), row('Triceps', 3)]);
    expect(levels['front:chest']).toBe(3);
    expect(levels['front:biceps']).toBe(2);
    expect(levels['front:triceps']).toBe(1);
  });

  it('puts the thirds on the lower step and just above them on the higher', () => {
    const { levels } = volumeMap([row('Chest', 9), row('Biceps', 7), row('Triceps', 4)]);
    expect(levels['front:biceps']).toBe(3);
    expect(levels['front:triceps']).toBe(2);
  });

  it('two names on one outline take the larger count, never the sum', () => {
    // Back 3 + Lats 3 would reach the busiest muscle's 9 if exposure were added twice.
    const { levels } = volumeMap([row('Chest', 9), row('Back', 3), row('Lats', 3)]);
    expect(levels['back:upperBack']).toBe(1);
  });

  it('a muscle with no sets is not lit, and an unknown one is kept by name', () => {
    expect(volumeMap([row('Chest', 0), row('Grip', 2)])).toEqual({
      levels: {},
      undrawn: ['Grip'],
    });
    expect(volumeMap([]).levels).toEqual({});
  });
});

describe('workoutMuscles (E-08)', () => {
  const bench = exercise({ primaryMuscles: ['Chest'], secondaryMuscles: ['Triceps'] });
  const curl = exercise({
    id: 'curl',
    primaryMuscles: ['Biceps'],
    secondaryMuscles: ['Forearms'],
  });
  const squat = exercise({
    id: 'squat',
    primaryMuscles: ['Quads'],
    secondaryMuscles: ['Chest'],
  });
  const workout = (sets: Parameters<typeof session>[1]) => {
    const base = session('2026-12-01', sets);
    const instance = (id: string, snapshot: typeof bench) => ({
      ...base.instances[0]!,
      id,
      exercise: snapshot,
    });
    return {
      ...base,
      instances: [instance('i1', bench), instance('i2', curl), instance('i3', squat)],
    };
  };
  const set = (instanceId: string, over: Parameters<typeof setOf>[3] = {}) =>
    setOf(instanceId, 8, 60, over);

  it('counts only exercises with a working set: not skipped, warm-up only or deleted', () => {
    const w = {
      ...workout([]),
      sets: [
        set('i1'),
        set('i2', { type: 'warmup' }),
        set('i3', { deletedAt: '2026-12-01T06:00:00.000Z' }),
      ],
    };
    expect(workoutMuscles(w)).toEqual({ primary: ['Chest'], secondary: ['Triceps'] });
  });

  it('counts drop and failure sets as worked, as the period totals do', () => {
    const w = {
      ...workout([]),
      sets: [set('i1', { type: 'drop' }), set('i2', { type: 'failure' })],
    };
    expect(workoutMuscles(w).primary).toEqual(['Chest', 'Biceps']);
  });

  it('reads a name once whatever its case', () => {
    const base = workout([]);
    const w = {
      ...base,
      instances: [
        base.instances[0]!,
        {
          ...base.instances[1]!,
          exercise: exercise({ id: 'x', primaryMuscles: ['chest'], secondaryMuscles: ['triceps'] }),
        },
      ],
      sets: [set('i1'), set('i2')],
    };
    expect(workoutMuscles(w)).toEqual({ primary: ['Chest'], secondary: ['Triceps'] });
  });

  it('lists each name once and never lists a main muscle as also worked', () => {
    const w = { ...workout([]), sets: [set('i1'), set('i1'), set('i3')] };
    expect(workoutMuscles(w)).toEqual({ primary: ['Chest', 'Quads'], secondary: ['Triceps'] });
  });

  it('is empty when nothing was worked', () => {
    expect(workoutMuscles({ ...workout([]), sets: [] })).toEqual({ primary: [], secondary: [] });
  });
});
