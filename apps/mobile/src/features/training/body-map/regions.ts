/** AP-4: which outline each stored muscle name lights. Names are data as the catalogue, editor and imports write them. */
export type BodyView = 'front' | 'back';
export type RegionId = `${BodyView}:${string}`;

const both = (slug: string): RegionId[] => [`front:${slug}`, `back:${slug}`];
const chest: RegionId[] = ['front:chest'];
const biceps: RegionId[] = ['front:biceps'];
const triceps = both('triceps');
const forearms = both('forearm');
const calves = both('calves');
const quads: RegionId[] = ['front:quadriceps'];
const hamstrings: RegionId[] = ['back:hamstring'];
const glutes: RegionId[] = ['back:gluteal'];
const shoulders = both('deltoids');
const back: RegionId[] = ['back:trapezius', 'back:upperBack', 'back:lowerBack', 'front:trapezius'];
const core: RegionId[] = ['front:abs', 'front:obliques'];
const arms = [...biceps, ...triceps, ...forearms];
const legs = [...quads, ...hamstrings, ...calves];
const hips: RegionId[] = [
  'back:gluteal',
  'back:gluteusMedius',
  ...both('adductors'),
  'front:hipFlexors',
];

/** Keys are lower case with single spaces. The catalogue's 21 muscles first, then its regions and older names. */
const byName: Readonly<Record<string, readonly RegionId[]>> = {
  chest,
  lats: ['back:upperBack'],
  'upper back': ['back:rhomboids'],
  traps: ['front:trapezius', 'back:upperTrapezius'],
  'lower back': ['back:lowerBack'],
  'front delts': ['front:frontDeltoid'],
  'side delts': shoulders,
  'rear delts': ['back:rearDeltoid'],
  'rotator cuff': ['back:rotatorCuff'],
  biceps,
  triceps,
  forearms,
  abs: ['front:abs'],
  obliques: ['front:obliques'],
  glutes,
  'outer hips': ['back:gluteusMedius'],
  'inner thighs': both('adductors'),
  'hip flexors': ['front:hipFlexors'],
  quadriceps: quads,
  hamstrings,
  calves,
  back,
  shoulders,
  arms,
  core,
  hips,
  legs,
  quads,
  'posterior chain': [...hamstrings, ...glutes, 'back:lowerBack'],
};
const everything = [...new Set(Object.values(byName).flat())];

export function regionsFor(name: string): readonly RegionId[] {
  const key = name.trim().replace(/\s+/g, ' ').toLowerCase();
  if (key === 'full body') return everything;
  return Object.prototype.hasOwnProperty.call(byName, key) ? byName[key]! : [];
}

/** The base region each overlay lies on. */
export const overlayHost: Readonly<Record<string, RegionId>> = {
  'front:frontDeltoid': 'front:deltoids',
  'front:hipFlexors': 'front:quadriceps',
  'back:rhomboids': 'back:trapezius',
  'back:upperTrapezius': 'back:trapezius',
  'back:rearDeltoid': 'back:deltoids',
};
