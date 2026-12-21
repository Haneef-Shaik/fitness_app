import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { ReactTestInstance } from 'react-test-renderer';
import type { SetupAnswers } from '@fitlog/domain';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { SetupStepScreen, type ActiveSetupStep } from '../SetupStepScreen';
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

beforeEach(() => {
  setCurrentLocale('en');
  mockSave.mockResolvedValue('experience');
});
afterEach(() => setCurrentLocale(undefined));

async function open(step: ActiveSetupStep, answers: SetupAnswers = {}) {
  const onSaved = jest.fn();
  await renderThemed(<SetupStepScreen step={step} answers={answers} onSaved={onSaved} />);
  return onSaved;
}
const press = (label: string) => fireEvent.press(screen.getByLabelText(label));
const next = () => screen.getByLabelText(t('authNext'));
const disabled = (node: ReactTestInstance) => node.props.accessibilityState?.disabled === true;

describe('the six-step bar', () => {
  it.each([
    ['units', 2],
    ['experience', 3],
    ['schedule', 4],
    ['goal', 5],
    ['body', 6],
  ] as const)('%s is step %i of 6 (step 1 is About you)', async (step, position) => {
    await open(step);
    expect(
      screen.getAllByLabelText(tf('authStepOf', { step: position, total: 6 })).length,
    ).toBeGreaterThan(0);
  });
});

describe('A-07b units and time', () => {
  it('defaults to metric and the device zone, and saves what is chosen', async () => {
    mockSave.mockResolvedValue('experience');
    const onSaved = await open('units', {
      units: { weightUnit: 'lb', lengthUnit: 'in', timezone: 'Asia/Kolkata' },
    });
    press(t('authMetric'));
    fireEvent.press(next());
    await settle();
    expect(mockSave).toHaveBeenCalledWith('units', {
      weightUnit: 'kg',
      lengthUnit: 'cm',
      timezone: 'Asia/Kolkata',
    });
    expect(onSaved).toHaveBeenCalledWith('experience');
  });

  it('keeps Next off for a time zone that does not exist', async () => {
    await open('units');
    fireEvent.changeText(screen.getByLabelText(t('authTimezone')), 'Not/AZone');
    expect(disabled(next())).toBe(true);
    expect(screen.getByText(t('authTimezoneInvalid'))).toBeTruthy();
  });

  it('imperial sends lb and in', async () => {
    await open('units');
    press(t('authImperial'));
    fireEvent.press(next());
    await settle();
    expect(mockSave).toHaveBeenCalledWith(
      'units',
      expect.objectContaining({ weightUnit: 'lb', lengthUnit: 'in' }),
    );
  });
});

describe('A-07 required steps cannot be skipped', () => {
  it('experience needs a choice, then saves it', async () => {
    await open('experience');
    expect(disabled(next())).toBe(true);
    expect(screen.queryByLabelText(t('authSkip'))).toBeNull();
    press(`${t('authExpReturning')}. ${t('authExpReturningBody')}`);
    fireEvent.press(next());
    await settle();
    expect(mockSave).toHaveBeenCalledWith('experience', { experience: 'returning' });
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
    fireEvent.press(next());
    await settle();
    expect(mockSave).toHaveBeenCalledWith('schedule', {
      trainingDays: 4,
      equipment: ['dumbbells'],
    });
  });

  it('goal needs a choice, then saves it', async () => {
    await open('goal');
    expect(disabled(next())).toBe(true);
    press(t('authGoalFatLoss'));
    fireEvent.press(next());
    await settle();
    expect(mockSave).toHaveBeenCalledWith('goal', { goal: 'fat_loss' });
  });
});

describe('A-07c body, the one optional step', () => {
  it('Skip saves no answers, so the server marks the step done', async () => {
    mockSave.mockResolvedValue('done');
    const onSaved = await open('body');
    fireEvent.press(screen.getByLabelText(t('authSkip')));
    await settle();
    expect(mockSave).toHaveBeenCalledWith('body', {});
    expect(onSaved).toHaveBeenCalledWith('done');
  });

  it('saves a height and an activity level when given, and finishes', async () => {
    mockSave.mockResolvedValue('done');
    await open('body');
    fireEvent.changeText(screen.getByLabelText(t('authHeightCm')), '175');
    press(`${t('authActModerate')}. ${t('authActModerateBody')}`);
    fireEvent.press(screen.getByLabelText(t('authFinish')));
    await settle();
    expect(mockSave).toHaveBeenCalledWith('body', { heightCm: 175, activity: 'moderate' });
  });

  it('refuses a height outside 50 to 272 cm in the field', async () => {
    await open('body');
    fireEvent.changeText(screen.getByLabelText(t('authHeightCm')), '30');
    expect(screen.getByText(t('authHeightInvalid'))).toBeTruthy();
    expect(disabled(screen.getByLabelText(t('authFinish')))).toBe(true);
  });
});

describe('a step that cannot be saved', () => {
  it('shows save-failed copy, not the server text, and does not move on', async () => {
    mockSave.mockRejectedValue({ code: 'unexpected_failure', message: 'internal host detail' });
    const onSaved = await open('goal');
    press(t('authGoalStrength'));
    fireEvent.press(next());
    await settle();
    expect(screen.getByText(t('authSaveFailed'))).toBeTruthy();
    expect(screen.queryByText(/internal host detail/)).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('the setup look (owner reference, 21 Dec)', () => {
  const flat = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) ?? {};

  it.each([
    ['units', 'authUnitsSub'],
    ['experience', 'authExpSub'],
    ['schedule', 'authDaysSub'],
    ['goal', 'authGoalSub'],
    ['body', 'authBodyBody'],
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

  it('offers metric and imperial as cards, still one radio group', async () => {
    await open('units');
    expect(screen.getByLabelText(t('authMetric')).props.accessibilityRole).toBe('radio');
    expect(screen.getByLabelText(t('authImperial')).props.accessibilityRole).toBe('radio');
  });
});
