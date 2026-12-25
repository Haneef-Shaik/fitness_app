import {
  formFrom,
  progressOf,
  savesFor,
  screenFor,
  screenNeeds,
  setupScreens,
  suggestedWeightUnit,
  toggleEquipment,
  type SetupForm,
} from '../setup-plan';
import { suggestStarter } from '@/features/training/programmes/suggest-starter';
import { STARTERS } from '@/features/training/programmes/starters';

const ZONE = 'Asia/Kolkata';

describe('which screens the setup shows', () => {
  it('asks about the body only when an estimate can use it', () => {
    expect(setupScreens(false)).toEqual(['training', 'schedule', 'goal']);
    expect(setupScreens(true)).toEqual(['training', 'schedule', 'goal', 'body']);
  });

  it.each([
    ['units', false, 'training'],
    ['experience', false, 'training'],
    ['schedule', false, 'schedule'],
    ['goal', false, 'goal'],
    ['body', false, 'goal'],
    ['body', true, 'body'],
  ] as const)('server step %s (estimates %s) resumes at %s', (step, estimates, shown) => {
    expect(screenFor(step, estimates)).toBe(shown);
  });

  it('counts every screen up to the plan, so the bar is never full early', () => {
    expect(progressOf('about', false)).toEqual({ step: 1, total: 5 });
    expect(progressOf('goal', false)).toEqual({ step: 4, total: 5 });
    expect(progressOf('plan', false)).toEqual({ step: 5, total: 5 });
    expect(progressOf('targets', true)).toEqual({ step: 6, total: 7 });
    expect(progressOf('plan', true)).toEqual({ step: 7, total: 7 });
  });
});

describe('what each screen saves', () => {
  const form = {
    ...formFrom({}, ZONE, 'en-IN'),
    experience: 'new' as const,
    trainingDays: 3,
    equipment: ['full_gym' as const],
    goal: 'muscle' as const,
  };

  it('saves the units with the experience, the length following the weight', () => {
    expect(savesFor('training', { ...form, weightUnit: 'lb' }, false)).toEqual([
      ['units', { weightUnit: 'lb', lengthUnit: 'in', timezone: ZONE }],
      ['experience', { experience: 'new' }],
    ]);
  });

  it('closes the body step with the goal when it is not asked', () => {
    expect(savesFor('goal', form, false)).toEqual([
      ['goal', { goal: 'muscle' }],
      ['body', {}],
    ]);
    expect(savesFor('goal', form, true)).toEqual([['goal', { goal: 'muscle' }]]);
  });

  it('never wipes body answers saved earlier', () => {
    const saved = formFrom({ body: { heightCm: 175, activity: 'low' } }, ZONE, 'en-IN');
    expect(savesFor('goal', { ...saved, goal: 'muscle' }, false)[1]).toEqual([
      'body',
      { heightCm: 175, activity: 'low' },
    ]);
  });

  it('keeps a time zone and length unit saved earlier', () => {
    const saved = formFrom(
      { units: { weightUnit: 'lb', lengthUnit: 'in', timezone: 'Europe/London' } },
      ZONE,
      'en-IN',
    );
    expect(savesFor('training', saved, false)[0]).toEqual([
      'units',
      { weightUnit: 'lb', lengthUnit: 'in', timezone: 'Europe/London' },
    ]);
  });
});

describe('what a screen still needs', () => {
  const answered = formFrom({}, ZONE, 'en-IN');
  it.each([
    ['training', { experience: null }, 'authNeedsExperience'],
    ['training', { experience: 'new' }, null],
    ['schedule', { trainingDays: null, equipment: ['full_gym'] }, 'authNeedsDays'],
    ['schedule', { trainingDays: 3, equipment: [] }, 'authNeedsEquipment'],
    ['schedule', { trainingDays: 3, equipment: ['full_gym'] }, null],
    ['goal', { goal: null }, 'authNeedsGoal'],
    ['body', { heightCm: 'tall' }, 'authNeedsHeight'],
  ] as const)('%s with %j: %s', (screen, form, needs) => {
    expect(screenNeeds(screen, { ...answered, ...form } as SetupForm)).toBe(needs);
  });
});

describe('the unit offered first', () => {
  it.each([
    ['America/New_York', 'en-US', 'lb'],
    ['Pacific/Honolulu', 'en-US', 'lb'],
    ['Asia/Kolkata', 'en-US', 'kg'], // many phones in India are set to US English
    ['America/Sao_Paulo', 'pt-BR', 'kg'],
    ['Europe/London', 'en-GB', 'kg'],
  ] as const)('%s with %s is %s', (zone, locale, unit) => {
    expect(suggestedWeightUnit(zone, locale)).toBe(unit);
  });
});

describe('equipment', () => {
  it('full gym stands alone, and picking one item takes it off', () => {
    expect(toggleEquipment(['dumbbells', 'barbell'], 'full_gym')).toEqual(['full_gym']);
    expect(toggleEquipment(['full_gym'], 'dumbbells')).toEqual(['dumbbells']);
    expect(toggleEquipment(['full_gym'], 'full_gym')).toEqual([]);
    expect(toggleEquipment(['dumbbells'], 'barbell')).toEqual(['dumbbells', 'barbell']);
  });
});

describe('the starter suggested from the answers', () => {
  const suggest = (days: number, experience: 'new' | 'experienced', equipment: string[]) =>
    suggestStarter(STARTERS, {
      schedule: { trainingDays: days, equipment: equipment as never },
      experience: { experience },
    })?.slug;

  it.each([
    [3, 'new', ['full_gym'], 'full-body-three-day'],
    [5, 'new', ['full_gym'], 'full-body-three-day'], // four days is not a beginner's plan
    [4, 'experienced', ['full_gym'], 'upper-lower-four-day'],
    [4, 'experienced', ['dumbbells'], 'home-bodyweight-dumbbell-three-day'],
    [3, 'new', ['dumbbells', 'machines'], 'full-body-three-day'],
    [2, 'new', ['full_gym'], undefined], // no starter fits two days
    [3, 'new', ['bodyweight'], undefined], // every starter needs some kit
  ] as const)('%i days, %s, %j: %s', (days, experience, equipment, slug) => {
    expect(suggest(days, experience, [...equipment])).toBe(slug);
  });

  it('suggests nothing without the answers', () => {
    expect(suggestStarter(STARTERS, {})).toBeNull();
  });
});
