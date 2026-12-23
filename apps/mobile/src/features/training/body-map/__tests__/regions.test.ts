/** AP-4: every muscle name the app can store has a region on the diagram, derived from the sources that write them. */
import { appRoot, fs, path } from '@/theme/__tests__/node';
import { bodyOutlines } from '../outlines.generated';
import { regionsFor } from '../regions';

const read = (file: string) => fs.readFileSync(path.join(appRoot, file), 'utf8');

const taxonomy = JSON.parse(read('../../content/exercises/muscles.json')) as {
  regions: { name: string }[];
  muscles: { id: string; name: string }[];
};
/** The names the custom exercise editor offers. */
const editorNames = [
  ...read('src/features/training/library/ExerciseEditorScreen.tsx')
    .match(/const MUSCLES = \[([^\]]*)\] as const/)![1]!
    .matchAll(/'([^']+)'/g),
].map((m) => m[1]!);
/** The names the local development catalogue stores. */
const developmentNames = [
  ...read('../../supabase/development-catalogue.sql').matchAll(/array\['([^']+)'\]/g),
].map((m) => m[1]!);

const drawn = new Set(
  (['front', 'back'] as const).flatMap((view) =>
    [...Object.keys(bodyOutlines[view].base), ...Object.keys(bodyOutlines[view].overlays)].map(
      (slug) => `${view}:${slug}`,
    ),
  ),
);

describe('muscle names on the diagram', () => {
  const names = [
    ...taxonomy.muscles.map((m) => m.name),
    ...taxonomy.regions.map((r) => r.name),
    ...editorNames,
    ...developmentNames,
  ];

  it('reads all three name sources (guards the derivation itself)', () => {
    expect(taxonomy.muscles).toHaveLength(21);
    expect(editorNames).toContain('Full body');
    expect(developmentNames).toContain('Posterior chain');
  });

  it.each([...new Set(names)])('%s lights at least one outline that exists', (name) => {
    const regions = regionsFor(name);
    expect(regions.length).toBeGreaterThan(0);
    for (const region of regions) expect(drawn.has(region)).toBe(true);
  });

  it('ignores case and surrounding or doubled spaces', () => {
    expect(regionsFor('  upper   BACK ')).toEqual(regionsFor('Upper back'));
    expect(regionsFor('Upper back').length).toBeGreaterThan(0);
  });

  it('gives no region for a name it does not know, including object prototype keys', () => {
    expect(regionsFor('Neck flexors of doom')).toEqual([]);
    expect(regionsFor('constructor')).toEqual([]);
    expect(regionsFor('')).toEqual([]);
  });

  const delts = ['front:deltoids', 'back:deltoids'];
  const arms = ['front:biceps', 'front:triceps', 'back:triceps', 'front:forearm', 'back:forearm'];
  const calves = ['front:calves', 'back:calves'];
  const adductors = ['front:adductors', 'back:adductors'];
  it.each<[string, string[]]>([
    ['Chest', ['front:chest']],
    ['Lats', ['back:upperBack']],
    ['Upper back', ['back:rhomboids']],
    ['Traps', ['front:trapezius', 'back:upperTrapezius']],
    ['Lower back', ['back:lowerBack']],
    ['Front delts', ['front:frontDeltoid']],
    ['Side delts', delts],
    ['Rear delts', ['back:rearDeltoid']],
    ['Rotator cuff', ['back:rotatorCuff']],
    ['Biceps', ['front:biceps']],
    ['Triceps', ['front:triceps', 'back:triceps']],
    ['Forearms', ['front:forearm', 'back:forearm']],
    ['Abs', ['front:abs']],
    ['Obliques', ['front:obliques']],
    ['Glutes', ['back:gluteal']],
    ['Outer hips', ['back:gluteusMedius']],
    ['Inner thighs', adductors],
    ['Hip flexors', ['front:hipFlexors']],
    ['Quadriceps', ['front:quadriceps']],
    ['Quads', ['front:quadriceps']],
    ['Hamstrings', ['back:hamstring']],
    ['Calves', calves],
    ['Shoulders', [...delts, 'front:frontDeltoid', 'back:rearDeltoid', 'back:rotatorCuff']],
    [
      'Back',
      [
        'front:trapezius',
        'back:trapezius',
        'back:upperTrapezius',
        'back:rhomboids',
        'back:upperBack',
        'back:lowerBack',
      ],
    ],
    ['Arms', arms],
    ['Core', ['front:abs', 'front:obliques']],
    ['Hips', ['back:gluteal', 'back:gluteusMedius', ...adductors, 'front:hipFlexors']],
    ['Legs', ['front:quadriceps', 'back:hamstring', ...calves]],
    ['Posterior chain', ['back:hamstring', 'back:gluteal', 'back:lowerBack']],
  ])('%s lights exactly its outlines', (name, expected) => {
    expect([...regionsFor(name)].sort()).toEqual([...expected].sort());
  });

  it('a region of the catalogue covers every muscle it holds', () => {
    const { regions, muscles } = taxonomy as unknown as {
      regions: { id: string; name: string }[];
      muscles: { name: string; region: string }[];
    };
    for (const region of regions)
      for (const muscle of muscles.filter((m) => m.region === region.id))
        expect(regionsFor(region.name)).toEqual(
          expect.arrayContaining([...regionsFor(muscle.name)]),
        );
  });

  it('Full body lights every outline any muscle has', () => {
    const all = new Set(taxonomy.muscles.flatMap((m) => regionsFor(m.name)));
    expect(regionsFor('Full body')).toEqual(expect.arrayContaining([...all]));
  });
});
