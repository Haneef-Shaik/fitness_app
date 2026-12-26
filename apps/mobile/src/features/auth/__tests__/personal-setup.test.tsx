import { act, fireEvent, screen } from '@testing-library/react-native';
import { BackHandler, StyleSheet } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import type { SetupAnswers } from '@fitlog/domain';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { PersonalSetup } from '../PersonalSetup';
import type { ActiveSetupStep } from '../setup-plan';
import { renderThemed, settle } from './support';

const mockSave = jest.fn();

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
jest.mock('@/lib/supabase', () => ({
  backendConfigured: true,
  supabase: null,
  requireBackend: () => ({}),
}));
jest.mock('../onboarding-api', () => ({
  saveSetupStep: (...args: unknown[]) => mockSave(...args),
}));

/** The server's order: what each saved step leads to. */
const AFTER = {
  units: 'experience',
  experience: 'schedule',
  schedule: 'goal',
  goal: 'body',
  body: 'done',
} as const;
const EXPERIENCED = `${t('authExpExperienced')}. ${t('authExpExperiencedBody')}`;
const NEW = `${t('authExpNew')}. ${t('authExpNewBody')}`;

beforeEach(() => {
  setCurrentLocale('en');
  mockSave.mockReset();
  mockSave.mockImplementation(async (step: ActiveSetupStep) => AFTER[step]);
});
afterEach(() => setCurrentLocale(undefined));

async function open(
  step: ActiveSetupStep,
  answers: SetupAnswers = {},
  options: { estimates?: boolean; onGymInvite?: () => void } = {},
) {
  const calls = { onProgress: jest.fn(), onDone: jest.fn() };
  await renderThemed(<PersonalSetup step={step} answers={answers} {...calls} {...options} />);
  return calls;
}
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const goOn = async () => {
  press(t('authNext'));
  await settle();
};
const next = () => screen.getByLabelText(t('authNext'));
const disabled = (node: ReactTestInstance) => node.props.accessibilityState?.disabled === true;
const checked = (label: string) =>
  screen.getByLabelText(label).props.accessibilityState?.checked === true;

describe('the progress bar counts every screen the member will see', () => {
  it.each([
    ['units', 2],
    ['experience', 2],
    ['schedule', 3],
    ['goal', 4],
    ['body', 4],
  ] as const)('%s is step %i of 5 (1 is About you, 5 the plan)', async (step, position) => {
    await open(step);
    expect(
      screen.getAllByLabelText(tf('authStepOf', { step: position, total: 5 })).length,
    ).toBeGreaterThan(0);
  });
});

describe('A-07 what each screen asks and saves', () => {
  it('training saves the units and the experience, with the zone kept from before', async () => {
    const { onProgress } = await open('units', {
      units: { weightUnit: 'lb', lengthUnit: 'in', timezone: 'Asia/Kolkata' },
    });
    expect(disabled(next())).toBe(true); // experience has no default
    expect(screen.getByText(t('authNeedsExperience'))).toBeTruthy();
    press(t('authUnitKg'));
    press(NEW);
    await goOn();
    expect(mockSave.mock.calls).toEqual([
      ['units', { weightUnit: 'kg', lengthUnit: 'cm', timezone: 'Asia/Kolkata' }],
      ['experience', { experience: 'new' }],
    ]);
    expect(onProgress).toHaveBeenLastCalledWith('schedule', expect.anything());
    expect(screen.getByText(t('authDaysTitle'))).toBeTruthy();
  });

  it("never asks for a time zone: it uses the phone's and says where to change it", async () => {
    await open('units');
    expect(screen.getByText(t('authUnitNote'))).toBeTruthy();
    press(t('authUnitLb'));
    press(NEW);
    await goOn();
    expect(mockSave).toHaveBeenCalledWith('units', {
      weightUnit: 'lb',
      lengthUnit: 'in',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  });

  it('schedule needs days and at least one kind of equipment, and shows the weekly goal', async () => {
    await open('schedule');
    expect(disabled(next())).toBe(true);
    press('4');
    expect(screen.getByText(tf('authDaysCount', { count: 4 }))).toBeTruthy();
    expect(disabled(next())).toBe(true);
    press(t('authEquipDumbbells'));
    press(t('authEquipBarbell'));
    press(t('authEquipBarbell')); // a second tap takes it off again
    await goOn();
    expect(mockSave).toHaveBeenCalledWith('schedule', {
      trainingDays: 4,
      equipment: ['dumbbells'],
    });
  });

  it('a full gym stands alone, as checkboxes and not as one choice of many', async () => {
    const gym = `${t('authEquipFull')}. ${t('authEquipFullBody')}`;
    await open('schedule');
    expect(screen.getByLabelText(gym).props.accessibilityRole).toBe('checkbox');
    press(t('authEquipDumbbells'));
    press(gym);
    expect(checked(t('authEquipDumbbells'))).toBe(false);
    press(t('authEquipBarbell'));
    expect(checked(gym)).toBe(false);
  });

  it('goal is the last question: it also closes the server step nothing can use yet', async () => {
    const { onDone, onProgress } = await open('goal');
    expect(disabled(next())).toBe(true);
    press(t('authGoalFatLoss'));
    await goOn();
    expect(mockSave.mock.calls).toEqual([
      ['goal', { goal: 'fat_loss' }],
      ['body', {}],
    ]);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onProgress).not.toHaveBeenCalledWith('done', expect.anything());
  });
});

describe('A-07c body, asked only while an estimate can use it', () => {
  const estimates = { estimates: true };
  it('Skip saves no answers, so the server marks the step done', async () => {
    const { onDone } = await open('body', {}, estimates);
    press(t('authSkip'));
    await settle();
    expect(mockSave).toHaveBeenCalledWith('body', {});
    expect(onDone).toHaveBeenCalled();
  });

  it('saves a height and an activity level when given, and finishes', async () => {
    await open('body', {}, estimates);
    fireEvent.changeText(screen.getByLabelText(t('authHeightCm')), '175');
    press(`${t('authActModerate')}. ${t('authActModerateBody')}`);
    await goOn();
    expect(mockSave).toHaveBeenCalledWith('body', { heightCm: 175, activity: 'moderate' });
  });

  it('refuses a height outside 50 to 272 cm in the field', async () => {
    await open('body', {}, estimates);
    fireEvent.changeText(screen.getByLabelText(t('authHeightCm')), '30');
    expect(screen.getByText(t('authHeightInvalid'))).toBeTruthy();
    expect(disabled(next())).toBe(true);
  });
});

describe('going back', () => {
  it('the first screen has nothing to go back to', async () => {
    await open('units');
    expect(screen.queryByLabelText(t('back'))).toBeNull();
  });

  it('keeps every answer, saved or not, and saves a changed one over the old', async () => {
    await open('units');
    press(NEW);
    await goOn();
    press('5'); // chosen and not saved yet
    press(t('back'));
    expect(checked(NEW)).toBe(true);
    press(EXPERIENCED);
    await goOn();
    expect(mockSave).toHaveBeenLastCalledWith('experience', { experience: 'experienced' });
    expect(checked('5')).toBe(true);
  });

  it('Android back goes one screen back, and from the first screen leaves it to the phone', async () => {
    const handlers = new Set<Parameters<typeof BackHandler.addEventListener>[1]>();
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
      handlers.add(handler);
      return { remove: () => handlers.delete(handler) };
    });
    try {
      await open('schedule');
      expect(handlers.size).toBe(1);
      act(() => handlers.forEach((handler) => expect(handler({} as never)).toBe(true)));
      expect(screen.getByText(t('authExpTitle'))).toBeTruthy();
      expect(handlers.size).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('a screen that cannot be saved', () => {
  it('shows save-failed copy, not the server text, keeps the answer and saves on a second press', async () => {
    mockSave.mockRejectedValueOnce({ code: 'unexpected_failure', message: 'internal host detail' });
    const { onDone } = await open('goal');
    press(t('authGoalStrength'));
    await goOn();
    expect(screen.getByText(t('authSaveFailed'))).toBeTruthy();
    expect(screen.queryByText(/internal host detail/)).toBeNull();
    expect(checked(t('authGoalStrength'))).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
    await goOn();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('keeps a change made on the way back when the server is already done, and goes on through the setup', async () => {
    mockSave.mockResolvedValue('done');
    const { onDone } = await open('units', { goal: { goal: 'muscle' } });
    press(EXPERIENCED);
    await goOn();
    expect(mockSave).toHaveBeenLastCalledWith('experience', { experience: 'experienced' });
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByText(t('authDaysTitle'))).toBeTruthy();
  });

  it('a screen that is gone saves nothing more and reports nothing (sign-out in the middle of a save)', async () => {
    let answer: (step: string) => void = () => undefined;
    mockSave.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { onDone, onProgress } = await open('goal', { goal: { goal: 'muscle' } });
    press(t('authNext'));
    screen.unmount();
    answer('body');
    await settle();
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(onProgress).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('the gym code cannot be opened while a screen is being saved', async () => {
    mockSave.mockReturnValueOnce(new Promise(() => undefined));
    const onGymInvite = jest.fn();
    await open('goal', { goal: { goal: 'muscle' } }, { onGymInvite });
    press(t('authNext'));
    press(t('joinHaveInvite'));
    expect(onGymInvite).not.toHaveBeenCalled();
  });

  it('a double tap on Next saves once and skips no screen', async () => {
    await open('schedule', { schedule: { trainingDays: 3, equipment: ['dumbbells'] } });
    const button = next();
    act(() => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    await settle();
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('authGoalTitle'))).toBeTruthy();
  });
});

describe('the setup look (owner reference, 21 Dec)', () => {
  const flat = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) ?? {};

  it.each([
    ['experience', 'authExpSub'],
    ['schedule', 'authDaysSub'],
    ['goal', 'authGoalSub'],
  ] as const)('%s says in one line what to do', async (step, key) => {
    await open(step);
    expect(screen.getByText(t(key))).toBeTruthy();
  });

  it.each(['experience', 'goal'] as const)('%s cards lead with an icon badge', async (step) => {
    await open(step);
    expect(screen.getAllByTestId('option-icon').length).toBeGreaterThanOrEqual(3);
  });

  it('marks a chosen card with a soft tint, a strong border and a check, not a lime block', async () => {
    const theme = createTheme(momentum, 'dark', 'ios');
    await open('experience', { experience: { experience: 'returning' } });
    const chosen = flat(
      screen.getByLabelText(`${t('authExpReturning')}. ${t('authExpReturningBody')}`),
    );
    expect(chosen.backgroundColor).toBe(theme.colors.secondaryContainer);
    expect(chosen.borderColor).toBe(theme.colors.primary);
    expect(chosen.backgroundColor).not.toBe(theme.colors.primaryContainer);
  });

  it('draws the day counts as round buttons, the chosen one ringed so colour is not the only sign', async () => {
    const theme = createTheme(momentum, 'dark', 'ios');
    await open('schedule', { schedule: { trainingDays: 4, equipment: ['full_gym'] } });
    const four = flat(screen.getByLabelText('4'));
    const two = flat(screen.getByLabelText('2'));
    expect(four.width).toBe(four.height);
    expect(four.borderRadius).toBe(theme.radius.full);
    expect(four.borderColor).toBe(theme.colors.primary);
    expect(two.borderColor).not.toBe(theme.colors.primary);
  });

  it('sums up the weekly goal in a card with a calendar icon once a count is chosen', async () => {
    await open('schedule');
    expect(screen.queryByTestId('days-summary')).toBeNull();
    press('3');
    expect(screen.getByTestId('days-summary')).toBeTruthy();
    expect(screen.getByText(tf('authDaysCount', { count: 3 }))).toBeTruthy();
  });

  it('offers kilograms and pounds as one radio group', async () => {
    await open('units');
    expect(screen.getByLabelText(t('authUnitKg')).props.accessibilityRole).toBe('radio');
    expect(screen.getByLabelText(t('authUnitLb')).props.accessibilityRole).toBe('radio');
  });
});
