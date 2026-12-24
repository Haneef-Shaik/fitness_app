import catalogue from '../../../../../../content/exercises/muscles.json';
import { filterExercises, inRegion, noFilter, REGIONS } from '../library/library-model';
import { exercise } from './train-fixtures';

// The custom exercise editor's own muscle names (ExerciseEditorScreen), besides the catalogue's.
const EDITOR = [
  'Chest',
  'Back',
  'Shoulders',
  'Biceps',
  'Triceps',
  'Forearms',
  'Quads',
  'Hamstrings',
  'Glutes',
  'Calves',
  'Core',
];

describe('body-part chips of the exercise library', () => {
  it('put every muscle an exercise can name under exactly one body part', () => {
    for (const name of [...catalogue.muscles.map((m) => m.name), ...EDITOR])
      expect([
        name,
        REGIONS.filter((r) => inRegion(exercise({ primaryMuscles: [name] }), r.id)).length,
      ]).toEqual([name, 1]);
  });

  it('match on the primary muscles only; a full-body exercise stays under All', () => {
    const press = exercise({ primaryMuscles: ['Chest'], secondaryMuscles: ['Triceps'] });
    const carry = exercise({
      id: '20000000-0000-4000-8000-000000000009',
      primaryMuscles: ['Full body'],
    });
    const both = [press, carry];
    expect(filterExercises(both, { ...noFilter, region: 'arms' })).toEqual([]);
    expect(filterExercises(both, { ...noFilter, region: 'chest' })).toEqual([press]);
    expect(filterExercises(both, noFilter)).toEqual(both);
  });

  it('find imported and older names, whatever their capitals', () => {
    // FitNotes imports store the category in lower case; regions and older names are stored too.
    const names: Record<string, string> = {
      chest: 'chest',
      legs: 'legs',
      Legs: 'legs',
      hips: 'legs',
      'posterior chain': 'legs',
      back: 'back',
      shoulders: 'shoulders',
      Arms: 'arms',
      biceps: 'arms',
      triceps: 'arms',
      abs: 'core',
      ' Upper  Back ': 'back',
    };
    for (const [name, region] of Object.entries(names)) {
      const own = exercise({ primaryMuscles: [name] });
      expect([name, REGIONS.filter((r) => inRegion(own, r.id)).map((r) => r.id)]).toEqual([
        name,
        [region],
      ]);
    }
  });
});
