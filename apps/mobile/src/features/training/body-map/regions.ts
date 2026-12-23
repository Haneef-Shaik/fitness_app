/** AP-4: which outline each stored muscle name lights. Names are data as the catalogue, editor and imports write them. */
export type BodyView = 'front' | 'back';
export type RegionId = `${BodyView}:${string}`;

const both = (slug: string): RegionId[] => [`front:${slug}`, `back:${slug}`];
const union = (...lists: readonly (readonly RegionId[])[]) => [...new Set(lists.flat())];

/** The catalogue's 21 muscles (content/exercises/muscles.json). */
const muscle = {
  chest: ['front:chest'],
  lats: ['back:upperBack'],
  upperBack: ['back:rhomboids'],
  traps: ['front:trapezius', 'back:upperTrapezius'],
  lowerBack: ['back:lowerBack'],
  frontDelts: ['front:frontDeltoid'],
  // The artwork has no lateral head of its own, so side delts light the whole shoulder cap.
  sideDelts: both('deltoids'),
  rearDelts: ['back:rearDeltoid'],
  rotatorCuff: ['back:rotatorCuff'],
  biceps: ['front:biceps'],
  triceps: both('triceps'),
  forearms: both('forearm'),
  abs: ['front:abs'],
  obliques: ['front:obliques'],
  glutes: ['back:gluteal'],
  outerHips: ['back:gluteusMedius'],
  innerThighs: both('adductors'),
  hipFlexors: ['front:hipFlexors'],
  quadriceps: ['front:quadriceps'],
  hamstrings: ['back:hamstring'],
  calves: both('calves'),
} as const satisfies Record<string, readonly RegionId[]>;

/** A broad name lights every part it holds, overlays included, so the strongest level wins on each. */
const shoulders = union(muscle.sideDelts, muscle.frontDelts, muscle.rearDelts, muscle.rotatorCuff);
const back = union(
  ['back:trapezius'],
  muscle.traps,
  muscle.lats,
  muscle.upperBack,
  muscle.lowerBack,
);
const arms = union(muscle.biceps, muscle.triceps, muscle.forearms);
const core = union(muscle.abs, muscle.obliques);
const hips = union(muscle.glutes, muscle.outerHips, muscle.innerThighs, muscle.hipFlexors);
const legs = union(muscle.quadriceps, muscle.hamstrings, muscle.calves);

/** Keys are lower case with single spaces: the catalogue's muscles, then its regions and older names. */
const byName: Readonly<Record<string, readonly RegionId[]>> = {
  chest: muscle.chest,
  lats: muscle.lats,
  'upper back': muscle.upperBack,
  traps: muscle.traps,
  'lower back': muscle.lowerBack,
  'front delts': muscle.frontDelts,
  'side delts': muscle.sideDelts,
  'rear delts': muscle.rearDelts,
  'rotator cuff': muscle.rotatorCuff,
  biceps: muscle.biceps,
  triceps: muscle.triceps,
  forearms: muscle.forearms,
  abs: muscle.abs,
  obliques: muscle.obliques,
  glutes: muscle.glutes,
  'outer hips': muscle.outerHips,
  'inner thighs': muscle.innerThighs,
  'hip flexors': muscle.hipFlexors,
  quadriceps: muscle.quadriceps,
  hamstrings: muscle.hamstrings,
  calves: muscle.calves,
  back,
  shoulders,
  arms,
  core,
  hips,
  legs,
  quads: muscle.quadriceps,
  'posterior chain': union(muscle.hamstrings, muscle.glutes, muscle.lowerBack),
};
const everything = union(...Object.values(byName));

export function regionsFor(name: string): readonly RegionId[] {
  const key = name.trim().replace(/\s+/g, ' ').toLowerCase();
  if (key === 'full body') return everything;
  return Object.prototype.hasOwnProperty.call(byName, key) ? byName[key]! : [];
}
