import type { SetupAnswers, SetupStep } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';

// The personal setup as the member sees it (A-07), over the steps the server tracks (save_setup_step_v1). One screen may save
// two server steps, and a server step nothing can use yet is closed without being asked, so the server's order, its resume point
// and its checks stay as they are. Pure rules: PersonalSetup draws them.

export type ActiveSetupStep = Exclude<SetupStep, 'done'>;
export type SetupScreen = 'training' | 'schedule' | 'goal' | 'body';
export type WeightUnit = NonNullable<SetupAnswers['units']>['weightUnit'];
export type Experience = NonNullable<SetupAnswers['experience']>['experience'];
export type Equipment = NonNullable<SetupAnswers['schedule']>['equipment'][number];
export type Goal = NonNullable<SetupAnswers['goal']>['goal'];
export type Activity = NonNullable<NonNullable<SetupAnswers['body']>['activity']>;

/**
 * Height and activity feed the calorie estimate and nothing else, so they are asked only while an estimate can be made
 * (targets-flow TARGET_ESTIMATES_ENABLED).
 */
export const setupScreens = (estimates: boolean): readonly SetupScreen[] =>
  estimates ? ['training', 'schedule', 'goal', 'body'] : ['training', 'schedule', 'goal'];

/** The screen a server step resumes at. A body step that is not asked is closed by the goal screen. */
export function screenFor(step: ActiveSetupStep, estimates: boolean): SetupScreen {
  if (step === 'units' || step === 'experience') return 'training';
  if (step === 'body') return estimates ? 'body' : 'goal';
  return step;
}

/** Where a screen sits among everything the member is asked, the first-run target and plan offers included. */
export function progressOf(
  screen: 'about' | SetupScreen | 'targets' | 'plan',
  estimates: boolean,
): { step: number; total: number } {
  const all: readonly string[] = [
    'about',
    ...setupScreens(estimates),
    ...(estimates ? ['targets'] : []),
    'plan',
  ];
  return { step: Math.max(0, all.indexOf(screen)) + 1, total: all.length };
}

/** Every answer of the setup, held together so going back and forth loses nothing. */
export interface SetupForm {
  readonly weightUnit: WeightUnit;
  readonly timezone: string;
  readonly experience: Experience | null;
  readonly trainingDays: number | null;
  readonly equipment: readonly Equipment[];
  readonly goal: Goal | null;
  readonly heightCm: string;
  readonly activity: Activity | null;
}

/** Pounds only where both the place and the language are American: many phones elsewhere are set to US English. */
export function suggestedWeightUnit(timezone: string, locale: string): WeightUnit {
  const american = /[-_]US\b/i.test(locale);
  return american && /^(America\/|Pacific\/Honolulu$|US\/)/.test(timezone) ? 'lb' : 'kg';
}

export const formFrom = (
  answers: SetupAnswers,
  deviceTimezone: string,
  deviceLocale: string,
): SetupForm => ({
  weightUnit: answers.units?.weightUnit ?? suggestedWeightUnit(deviceTimezone, deviceLocale),
  timezone: answers.units?.timezone ?? deviceTimezone,
  experience: answers.experience?.experience ?? null,
  trainingDays: answers.schedule?.trainingDays ?? null,
  equipment: answers.schedule?.equipment ?? [],
  goal: answers.goal?.goal ?? null,
  heightCm: answers.body?.heightCm === undefined ? '' : String(answers.body.heightCm),
  activity: answers.body?.activity ?? null,
});

/** The typed height in centimetres, null when empty, or undefined when it is not a height the server takes. */
export function heightOf(text: string): number | null | undefined {
  if (text.trim() === '') return null;
  const value = Number(text.trim().replace(',', '.'));
  return Number.isFinite(value) && value >= 50 && value <= 272 ? value : undefined;
}

/** Whether a screen has what the server requires of it. */
export function screenReady(screen: SetupScreen, form: SetupForm): boolean {
  switch (screen) {
    case 'training':
      return form.experience !== null;
    case 'schedule':
      return form.trainingDays !== null && form.equipment.length > 0;
    case 'goal':
      return form.goal !== null;
    case 'body':
      return heightOf(form.heightCm) !== undefined;
  }
}

export type SetupSave = readonly [ActiveSetupStep, Record<string, unknown>];

/** What the screen still needs before Next, in words; null when there is nothing left to answer. */
export function screenNeeds(screen: SetupScreen, form: SetupForm): CopyKey | null {
  if (screenReady(screen, form)) return null;
  switch (screen) {
    case 'training':
      return 'authNeedsExperience';
    case 'schedule':
      return form.trainingDays === null ? 'authNeedsDays' : 'authNeedsEquipment';
    case 'goal':
      return 'authNeedsGoal';
    case 'body':
      return 'authNeedsHeight';
  }
}

/** What Next saves, in the server's order. */
export function savesFor(
  screen: SetupScreen,
  form: SetupForm,
  estimates: boolean,
): readonly SetupSave[] {
  switch (screen) {
    case 'training':
      return [
        [
          'units',
          {
            weightUnit: form.weightUnit,
            lengthUnit: form.weightUnit === 'kg' ? 'cm' : 'in',
            timezone: form.timezone,
          },
        ],
        ['experience', { experience: form.experience }],
      ];
    case 'schedule':
      return [['schedule', { trainingDays: form.trainingDays, equipment: form.equipment }]];
    case 'goal':
      return [
        ['goal', { goal: form.goal }],
        ...(estimates ? [] : [['body', bodyAnswers(form)] as const]),
      ];
    case 'body':
      return [['body', bodyAnswers(form)]];
  }
}

function bodyAnswers(form: SetupForm): Record<string, unknown> {
  const height = heightOf(form.heightCm);
  return {
    ...(height ? { heightCm: height } : {}),
    ...(form.activity ? { activity: form.activity } : {}),
  };
}

/** A full gym has everything on the list, so it stands alone; picking a single item takes it off. */
export function toggleEquipment(
  current: readonly Equipment[],
  item: Equipment,
): readonly Equipment[] {
  if (current.includes(item)) return current.filter((entry) => entry !== item);
  if (item === 'full_gym') return ['full_gym'];
  return [...current.filter((entry) => entry !== 'full_gym'), item];
}
