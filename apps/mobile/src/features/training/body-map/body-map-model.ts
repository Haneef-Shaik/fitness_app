/** AP-4: how strongly each outline lights for one exercise (D-02), a period (G-05) and a finished workout (E-08). */
import type { WorkoutSession } from '@fitlog/domain';
import { overlayHost, regionsFor, type RegionId } from './regions';

/** 3 is strongest. Roles use 3 (main) and 1 (also worked); a period's working sets use all three. */
export type MapLevel = 1 | 2 | 3;
export interface BodyMapData {
  levels: Partial<Record<RegionId, MapLevel>>;
  /** Names with no outline; the screen still says them. */
  undrawn: string[];
}

/** The strongest level wins on a region: two names on one outline are never added together. */
function build(entries: readonly { muscle: string; level: MapLevel }[]): BodyMapData {
  const own: Partial<Record<RegionId, MapLevel>> = {};
  const undrawn = new Set<string>();
  for (const { muscle, level } of entries) {
    const regions = regionsFor(muscle);
    if (!regions.length) undrawn.add(muscle);
    for (const region of regions) if ((own[region] ?? 0) < level) own[region] = level;
  }
  // An overlay is painted over its host, so it must never be fainter than what it covers.
  const levels = Object.fromEntries(
    (Object.entries(own) as [RegionId, MapLevel][]).map(([region, level]) => {
      const host = overlayHost[region];
      return [region, Math.max(level, host ? (own[host] ?? 0) : 0)];
    }),
  ) as BodyMapData['levels'];
  return { levels, undrawn: [...undrawn] };
}

export const roleMap = (primary: readonly string[], secondary: readonly string[]) =>
  build([
    ...primary.map((muscle) => ({ muscle, level: 3 as const })),
    ...secondary.map((muscle) => ({ muscle, level: 1 as const })),
  ]);

/** Thirds of the busiest muscle's working sets: above two thirds, above one third, the rest. */
function bandOf(sets: number, busiest: number): MapLevel {
  if (sets * 3 > busiest * 2) return 3;
  return sets * 3 > busiest ? 2 : 1;
}

export function volumeMap(muscles: readonly { muscle: string; workingSets: number }[]) {
  const worked = muscles.filter((m) => m.workingSets > 0);
  const busiest = Math.max(0, ...worked.map((m) => m.workingSets));
  return build(worked.map((m) => ({ muscle: m.muscle, level: bandOf(m.workingSets, busiest) })));
}

/** The muscles of the exercises that have a working set, so a skipped or warm-up-only one stays unlit. */
export function workoutMuscles(workout: WorkoutSession) {
  const worked = new Set(
    workout.sets.filter((s) => !s.deletedAt && s.type !== 'warmup').map((s) => s.instanceId),
  );
  const exercises = workout.instances.filter((i) => worked.has(i.id)).map((i) => i.exercise);
  const primary = [...new Set(exercises.flatMap((e) => e.primaryMuscles))];
  const main = new Set(primary.map((m) => m.toLowerCase()));
  const secondary = [...new Set(exercises.flatMap((e) => e.secondaryMuscles))].filter(
    (m) => !main.has(m.toLowerCase()),
  );
  return { primary, secondary };
}
