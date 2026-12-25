import type { SetupAnswers } from '@fitlog/domain';
import type { Starter } from './starters';

// Which starter programme fits what the member said in the setup (A-09). It only marks one of the reviewed starters (PRD 6.1);
// it never writes or changes a programme, and it says nothing when none of them fits.

type Kit = NonNullable<SetupAnswers['schedule']>['equipment'][number];

/** What the setup asked about, by the library's equipment name. A bench or a pull-up bar is not asked, so it is not checked. */
const KIT_OF: Readonly<Record<string, Kit>> = {
  Dumbbells: 'dumbbells',
  Barbell: 'barbell',
  Machine: 'machines',
  'Cable machine': 'machines',
};

const kitFor = (starter: Starter): ReadonlySet<Kit> =>
  new Set(
    starter.days.flatMap((day) =>
      day.exercises.flatMap((rx) => KIT_OF[rx.exercise.equipment] ?? []),
    ),
  );

/**
 * The starter with the most training days the member can make, among those their kit covers; a tie goes to the one that uses
 * more of their kit. Someone new to training is never pointed at an intermediate one.
 */
export function suggestStarter(
  starters: readonly Starter[],
  { schedule, experience }: SetupAnswers,
): Starter | null {
  if (!schedule || !experience) return null;
  const has = new Set<Kit>(schedule.equipment);
  const fits = starters.filter(
    (starter) =>
      starter.days.length <= schedule.trainingDays &&
      (experience.experience !== 'new' || starter.level === 'introductory') &&
      (has.has('full_gym') || [...kitFor(starter)].every((kit) => has.has(kit))),
  );
  return (
    [...fits].sort((a, b) => b.days.length - a.days.length || kitFor(b).size - kitFor(a).size)[0] ??
    null
  );
}
