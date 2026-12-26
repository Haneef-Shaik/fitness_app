/** AP-3: the member chooses a rule for one exercise of a plan and confirms the step their equipment allows. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Exercise, Prescription } from '@fitlog/domain';
import { t, tf } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { PrescriptionSheet } from '../programmes/PrescriptionSheet';
import { prescriptionProblem } from '../programmes/programme-model';
import { exercise, prescription } from '../logger/__tests__/logger-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

/** Opens the sheet with its rules showing: they stay behind one button until a plan uses one. */
async function show(rx: Prescription, unit: 'kg' | 'lb' = 'kg', openRules = true) {
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  const onSave = jest.fn<void, [Prescription]>();
  render(
    <ThemeProvider store={themes}>
      <PrescriptionSheet prescription={rx} unit={unit} onSave={onSave} onDismiss={jest.fn()} />
    </ThemeProvider>,
  );
  const rules = screen.queryByText(t('planAutoProgress'));
  if (openRules && rules) fireEvent.press(rules);
  return onSave;
}
const choose = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
const offered = (name: string) => screen.queryByRole('radio', { name }) !== null;
const save = () => fireEvent.press(screen.getByRole('button', { name: t('save') }));
const step = (unit: string) => screen.getByLabelText(tf('progressionFieldStep', { unit }));

const bar = (over: Partial<Exercise> = {}) => prescription(exercise(over));

it('offers no rule until the member chooses one', async () => {
  const onSave = await show(bar());
  expect(
    screen.getByRole('radio', { name: t('progressionRuleNone') }).props.accessibilityState.checked,
  ).toBe(true);
  save();
  expect('progression' in onSave.mock.calls[0]![0]).toBe(false);
});

it('keeps the rules out of the way until they are asked for or one is set', async () => {
  await show(bar(), 'kg', false);
  expect(offered(t('progressionRuleNone'))).toBe(false);
  fireEvent.press(screen.getByText(t('planAutoProgress')));
  expect(offered(t('progressionRuleNone'))).toBe(true);
});

it('offers only the rules that fit the exercise', async () => {
  await show(bar());
  expect(offered(t('progressionRuleDouble'))).toBe(true);
  expect(offered(t('progressionRuleTimed'))).toBe(false);
  expect(offered(t('progressionRuleBodyweight'))).toBe(false);
});

it('offers no rules at all for assisted or distance work', async () => {
  await show(bar({ type: 'bodyweight', loadBasis: 'assistance' }));
  expect(offered(t('progressionRuleNone'))).toBe(false);
});

it.each([
  ['Barbell', 'kg', '2.5'],
  ['Dumbbell', 'kg', '1'],
  ['Barbell', 'lb', '5'],
  ['Dumbbell', 'lb', '2.5'],
  ['Cable', 'kg', ''],
] as const)(
  'proposes the %s step in %s for the member to confirm',
  async (equipment, unit, value) => {
    await show(bar({ equipment }), unit);
    choose(t('progressionRuleLinear'));
    expect(step(unit).props.value).toBe(value);
  },
);

it('saves the rule with the confirmed step and leaves the rest null', async () => {
  const onSave = await show(bar());
  choose(t('progressionRuleDouble'));
  save();
  expect(onSave.mock.calls[0]![0].progression).toEqual({
    kind: 'double',
    version: 1,
    increment: null,
    step: 2.5,
    incrementUnit: 'kg',
    threshold: null,
    maxSeconds: null,
  });
});

it('saves a timed rule with its longest hold and no weight step', async () => {
  const onSave = await show(
    prescription(exercise({ type: 'timed', loadBasis: 'none' }), {
      durationSeconds: 30,
      repsMin: 1,
      repsMax: 1,
    }),
  );
  choose(t('progressionRuleTimed'));
  fireEvent.changeText(screen.getByLabelText(t('progressionFieldLongest')), '90');
  save();
  expect(onSave.mock.calls[0]![0].progression).toMatchObject({
    kind: 'timed',
    step: null,
    maxSeconds: 90,
  });
});

it('keeps an existing rule in its own unit, and removes it on "No rule"', async () => {
  const rx = prescription(exercise(), {
    progression: {
      kind: 'amrap',
      version: 1,
      increment: 10,
      step: 5,
      incrementUnit: 'lb',
      threshold: 9,
      maxSeconds: null,
    },
  });
  const onSave = await show(rx, 'kg');
  expect(step('lb').props.value).toBe('5');
  expect(screen.getByLabelText(t('progressionFieldThreshold')).props.value).toBe('9');
  save();
  expect(onSave.mock.calls[0]![0].progression).toEqual(rx.progression);
  choose(t('progressionRuleNone'));
  save();
  expect('progression' in onSave.mock.calls[1]![0]).toBe(false);
});

it('refuses a step that is not a positive number', async () => {
  const onSave = await show(bar());
  choose(t('progressionRuleLinear'));
  fireEvent.changeText(step('kg'), '0');
  save();
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByText(t('trainRxRule'))).toBeTruthy();
});

it('refuses a longest hold shorter than the planned one', async () => {
  const onSave = await show(
    prescription(exercise({ type: 'timed', loadBasis: 'none' }), {
      durationSeconds: 60,
      repsMin: 1,
      repsMax: 1,
    }),
  );
  choose(t('progressionRuleTimed'));
  fireEvent.changeText(screen.getByLabelText(t('progressionFieldLongest')), '30');
  save();
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByText(t('trainRxRule'))).toBeTruthy();
});

it('names the rule problem only for a broken rule', () => {
  expect(prescriptionProblem(bar())).toBeNull();
  expect(prescriptionProblem({ ...bar(), progression: { kind: 'linear' } as never })).toBe(
    'trainRxRule',
  );
});
