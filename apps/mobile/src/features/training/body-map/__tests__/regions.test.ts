/** AP-4: every muscle name the app can store has a region on the diagram, derived from the sources that write them. */
import { appRoot, fs, path } from '@/theme/__tests__/node';
import { bodyOutlines } from '../outlines.generated';
import { overlayHost, regionsFor } from '../regions';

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

  it('lights different places for muscles a member would tell apart', () => {
    expect(regionsFor('Chest')).toEqual(['front:chest']);
    expect(regionsFor('Lats')).toEqual(['back:upperBack']);
    expect(regionsFor('Front delts')).toEqual(['front:frontDeltoid']);
    expect(regionsFor('Rear delts')).toEqual(['back:rearDeltoid']);
    expect(regionsFor('Glutes')).toEqual(['back:gluteal']);
    expect(regionsFor('Outer hips')).toEqual(['back:gluteusMedius']);
  });

  it('every overlay outline has a host that is a base outline on the same view', () => {
    for (const view of ['front', 'back'] as const)
      for (const slug of Object.keys(bodyOutlines[view].overlays)) {
        const host = overlayHost[`${view}:${slug}`];
        expect(host?.startsWith(`${view}:`)).toBe(true);
        expect(Object.keys(bodyOutlines[view].base)).toContain(host!.split(':')[1]);
      }
  });
});
