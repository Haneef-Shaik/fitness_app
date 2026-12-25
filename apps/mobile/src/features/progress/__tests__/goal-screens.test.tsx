/** J-01 goals, J-02/J-02a new goal, J-03/J-03a/J-03b goal detail and J-04 outcome (SC-3, AC19, AC42). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { t as copy } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { GoalsScreen } from '../GoalsScreen';
import { NewGoalScreen } from '../NewGoalScreen';
import { GoalDetailScreen } from '../GoalDetailScreen';
import {
  body,
  exercise,
  goal,
  memberFixture,
  session,
  TODAY,
  type MemberFixture,
} from './member-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-00000000900d' }));
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    push: mockPush,
    canGoBack: () => mockCanGoBack,
    replace: mockReplace,
  }),
  useLocalSearchParams: () => mockParams,
}));
const mockSaveGoal = jest.fn(async (..._args: unknown[]) => {});
const mockDeleteGoal = jest.fn(async (..._args: unknown[]) => {});
jest.mock('@/data/api', () => ({
  saveGoal: (...args: unknown[]) => mockSaveGoal(...args),
  deleteGoal: (...args: unknown[]) => mockDeleteGoal(...args),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockParams = {};
  mockBack.mockClear();
  mockReplace.mockClear();
  mockCanGoBack = true;
  mockPush.mockClear();
  mockSaveGoal.mockReset().mockResolvedValue(undefined);
  mockDeleteGoal.mockReset().mockResolvedValue(undefined);
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

const strength = (over = {}) =>
  goal({
    name: 'Bench 100 kg',
    type: 'strength',
    metric: 'e1rm',
    exerciseId: '20000000-0000-4000-8000-000000000001',
    exerciseVersion: 1,
    loadBasis: 'total',
    baseline: 80,
    baselineCutoff: '2026-11-11T12:00:00Z',
    startDate: '2026-11-12',
    deadline: '2026-11-30',
    target: 100,
    ...over,
  });

describe('GoalsScreen (J-01)', () => {
  it('shows a new member how to start, and no percentage', async () => {
    await renderKit(<GoalsScreen />);
    expect(screen.getByText('No goals yet')).toBeOnTheScreen();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('lists active goals with their state and completed goals apart', async () => {
    mockMember = memberFixture({
      data: {
        body: [body(TODAY, 78)],
        goals: [goal(), strength(), goal({ name: 'Old cut', status: 'completed' })],
      },
    });
    await renderKit(<GoalsScreen />);
    expect(screen.getByText('40% of the way · 78 kg on 5 Dec 2026')).toBeOnTheScreen();
    expect(screen.getByText('No new sets yet')).toBeOnTheScreen();
    expect(screen.getByText('Completed')).toBeOnTheScreen();
    expect(screen.getByText('Old cut')).toBeOnTheScreen();
  });
});

describe('NewGoalScreen (J-02, J-02a)', () => {
  it('creates an 80 → 75 kg loss goal through the goal command', async () => {
    await renderKit(<NewGoalScreen />);
    fireEvent.changeText(screen.getByLabelText('Goal name'), 'Reach 75');
    fireEvent.changeText(screen.getByLabelText('Starting weight (kg)'), '80');
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '75');
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    expect(mockSaveGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'loss',
        metric: 'weight',
        baseline: 80,
        target: 75,
        startDate: TODAY,
        status: 'active',
      }),
      mockMember.profile.id,
      { baseRevision: 0, operationId: '00000000-0000-4000-8000-00000000900d' },
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it('opened by its own address, it leaves for the goals once saved, so the goal is not made twice', async () => {
    mockCanGoBack = false;
    await renderKit(<NewGoalScreen />);
    fireEvent.changeText(screen.getByLabelText('Starting weight (kg)'), '80');
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '75');
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    expect(mockReplace).toHaveBeenCalledWith('/goals');
  });

  it('fills in the latest weigh-in and names the goal until the member changes them', async () => {
    mockMember = memberFixture({ data: { body: [body('2026-12-04', 78.6)] } });
    await renderKit(<NewGoalScreen />);
    expect(screen.getByLabelText('Starting weight (kg)').props.value).toBe('78.6');
    expect(screen.getByText(/^Your weigh-in on 4 Dec\./)).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '75');
    expect(screen.getByLabelText('Goal name').props.value).toBe('Reach 75 kg');
    fireEvent.changeText(screen.getByLabelText('Goal name'), '');
    expect(screen.getByLabelText('Goal name').props.value).toBe('');
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    expect(screen.getByText('Give your goal a name.')).toBeOnTheScreen();
    expect(mockSaveGoal).not.toHaveBeenCalled();
  });

  it('sends the same goal again after a lost reply, whatever was weighed since', async () => {
    mockSaveGoal.mockRejectedValueOnce(new TypeError('Network request failed'));
    mockMember = memberFixture({ data: { body: [body('2026-12-04', 78.6)] } });
    await renderKit(<NewGoalScreen />);
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '75');
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    mockMember = { ...mockMember, data: { ...mockMember.data, body: [body(TODAY, 77)] } };
    await act(async () => jest.advanceTimersByTime(90_000));
    // Any change of the form reads the member's data again.
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '74');
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '75');
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    const [first, second] = mockSaveGoal.mock.calls;
    expect(first![0]).toMatchObject({ name: 'Reach 75 kg', baseline: 78.6 });
    expect(second).toEqual(first);
  });

  it('asks an empty new goal for its target, not for the name the app fills in', async () => {
    mockMember = memberFixture({ data: { body: [body('2026-12-04', 78.6)] } });
    await renderKit(<NewGoalScreen />);
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    expect(screen.queryByText('Give your goal a name.')).toBeNull();
    expect(screen.getByText(copy('goalErrTarget'))).toBeOnTheScreen();
  });

  it('refuses a target above the start of a weight-loss goal', async () => {
    mockMember = memberFixture({ data: { body: [body('2026-12-04', 78.6)] } });
    await renderKit(<NewGoalScreen />);
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '80');
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    expect(
      screen.getByText('To lose weight, choose a target below your starting weight.'),
    ).toBeOnTheScreen();
    expect(mockSaveGoal).not.toHaveBeenCalled();
  });

  it('refuses a deadline before today without sending', async () => {
    // A target date kept in a draft can have passed since.
    mockMember = memberFixture();
    mockMember.drafts['new-goal'] = { deadline: '2026-12-01' };
    await renderKit(<NewGoalScreen />);
    fireEvent.changeText(screen.getByLabelText('Goal name'), 'Reach 75');
    fireEvent.changeText(screen.getByLabelText('Starting weight (kg)'), '80');
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '75');
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    expect(screen.getByText('The target date must be today or later.')).toBeOnTheScreen();
    expect(mockSaveGoal).not.toHaveBeenCalled();
  });

  it('builds a strength goal from a chosen exercise, metric and baseline set (J-02, J-02a)', async () => {
    const base = session('2026-12-01', [[8, 80]]);
    mockMember = memberFixture({ data: { sessions: [base] } });
    await renderKit(<NewGoalScreen />);
    fireEvent.press(screen.getByText('Strength'));
    expect(screen.getByText('Assisted exercises can’t be a strength goal.')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Bench press'));
    fireEvent.press(screen.getByText('Estimated max'));
    fireEvent.press(screen.getByText('Next: start and target'));
    fireEvent.press(screen.getByText('1 Dec 2026 · 80 kg × 8 · estimated max 101.3 kg'));
    fireEvent.changeText(screen.getByLabelText('Goal name'), 'Bench 110');
    fireEvent.changeText(screen.getByLabelText('Target (kg)'), '110');
    await act(async () => fireEvent.press(screen.getByText('Create strength goal')));
    const sent = mockSaveGoal.mock.calls[0]![0] as Record<string, unknown>;
    expect(sent).toMatchObject({
      type: 'strength',
      metric: 'e1rm',
      exerciseId: base.instances[0]!.exercise.id,
      exerciseVersion: 1,
      loadBasis: 'total',
      baselineSetId: base.sets[0]!.id,
      baselineCutoff: base.sets[0]!.performedAt,
      target: 110,
      startDate: TODAY,
    });
    expect(sent.baseline as number).toBeCloseTo(101.3333, 3);
  });

  describe('for a member who uses pounds', () => {
    const LB = 0.45359237;
    const start = async (metric: string, kg: number) => {
      const base = memberFixture({ data: { sessions: [session('2026-12-01', [[5, kg]])] } });
      mockMember = { ...base, profile: { ...base.profile, weightUnit: 'lb' } };
      await renderKit(<NewGoalScreen />);
      fireEvent.press(screen.getByText('Strength'));
      fireEvent.press(screen.getByText('Bench press'));
      fireEvent.press(screen.getByText(metric));
    };
    const create = async () => {
      await act(async () => fireEvent.press(screen.getByText('Create strength goal')));
      return mockSaveGoal.mock.calls[0]![0] as Record<string, number | null>;
    };

    it('asks for, names and shows a strength goal in pounds, and keeps kilograms', async () => {
      await start('Heaviest weight', 185 * LB);
      fireEvent.press(screen.getByText('Next: start and target'));
      expect(screen.queryByText(/kg/)).toBeNull();
      fireEvent.press(screen.getByText('1 Dec 2026 · 185 lb × 5'));
      fireEvent.changeText(screen.getByLabelText('Target (lb)'), '225');
      expect(screen.getByLabelText('Goal name').props.value).toBe('Bench press: 225 lb');
      const sent = await create();
      expect(sent.baseline).toBeCloseTo(185 * LB, 9);
      // Rounded down to the six decimals an edited set is kept with, so that set reaches it too.
      expect(sent.target).toBe(102.058283);
    });

    it.each([
      ['Lose weight', '250', '225', { target: 102.058284 }],
      ['Gain weight', '200', '225', { target: 102.058283 }],
    ])('%s: the target is one its own weight reaches', async (type, from, to, kept) => {
      const base = memberFixture();
      mockMember = { ...base, profile: { ...base.profile, weightUnit: 'lb' } };
      await renderKit(<NewGoalScreen />);
      fireEvent.press(screen.getByRole('radio', { name: type }));
      fireEvent.changeText(screen.getByLabelText('Starting weight (lb)'), from);
      fireEvent.changeText(screen.getByLabelText('Target weight (lb)'), to);
      await act(async () => fireEvent.press(screen.getByText('Create goal')));
      expect(mockSaveGoal.mock.calls[0]![0]).toMatchObject(kept);
    });

    it('converts a typed starting number too', async () => {
      await start('Heaviest weight', 185 * LB);
      fireEvent.press(screen.getByText('Next: start and target'));
      fireEvent.changeText(screen.getByLabelText('Or type your starting number (lb)'), '180');
      fireEvent.changeText(screen.getByLabelText('Target (lb)'), '225');
      expect((await create()).baseline).toBeCloseTo(180 * LB, 9);
    });

    it('counts reps at the weight as typed in pounds, and never converts the reps', async () => {
      await start('Reps at one weight', 60);
      fireEvent.changeText(screen.getByLabelText('Weight for these reps (lb)'), '132.28');
      fireEvent.press(screen.getByText('Next: start and target'));
      fireEvent.press(screen.getByText('1 Dec 2026 · 132.28 lb × 5'));
      fireEvent.changeText(screen.getByLabelText('Target'), '10');
      expect(screen.getByLabelText('Goal name').props.value).toBe(
        'Bench press: 10 reps at 132.28 lb',
      );
      expect(await create()).toMatchObject({ fixedLoadKg: 60, baseline: 5, target: 10 });
    });
  });

  it('says there is nothing to measure a strength goal against for a member with no sets', async () => {
    await renderKit(<NewGoalScreen />);
    fireEvent.press(screen.getByText('Strength'));
    expect(
      screen.getByText('Log a workout first: a strength goal starts from a set you did.'),
    ).toBeOnTheScreen();
  });
});

describe('GoalDetailScreen (J-03, J-03a, J-03b, J-04)', () => {
  it('shows progress with the qualifying set, the baseline and the window (J-03)', async () => {
    const g = strength({ metric: 'max_load' });
    mockMember = memberFixture({
      data: { goals: [g], sessions: [session('2026-11-12', [[5, 90]])] },
    });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    expect(screen.getByText('50%')).toBeOnTheScreen();
    expect(screen.getByText('of the way to 100 kg')).toBeOnTheScreen();
    for (const [label, figure] of [
      ['Start', '80 kg'],
      ['Now', '90 kg'],
      ['Target', '100 kg'],
    ] as const) {
      expect(screen.getByText(label)).toBeOnTheScreen();
      expect(screen.getByText(figure)).toBeOnTheScreen();
    }
    for (const [label, date] of [
      ['Started', '12 Nov 2026'],
      ['Target date', '30 Nov 2026'],
    ] as const) {
      expect(screen.getByText(label)).toBeOnTheScreen();
      expect(screen.getByText(date)).toBeOnTheScreen();
    }
  });

  it('says when a goal has no target date', async () => {
    const g = strength({ deadline: null });
    mockMember = memberFixture({ data: { goals: [g] } });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    expect(screen.getByText('Target date')).toBeOnTheScreen();
    expect(screen.getByText('Not set')).toBeOnTheScreen();
  });

  it('says there is no new measurement and names a set outside the window, with no percentage (J-03b)', async () => {
    const g = strength({ metric: 'max_load' });
    mockMember = memberFixture({
      data: { goals: [g], sessions: [session('2026-12-01', [[3, 100]])] },
    });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    expect(screen.getByText('No new sets yet')).toBeOnTheScreen();
    expect(
      screen.getByText('100 kg on 1 Dec 2026 came after your target date, so it doesn’t count.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('pauses progress when the baseline set changed, until the member reviews it (J-03a)', async () => {
    const g = strength({ baselineSetId: '00000000-0000-4000-8000-00000000dead' });
    mockMember = memberFixture({
      data: { goals: [g], sessions: [session('2026-11-12', [[5, 90]])] },
    });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    expect(screen.getAllByText('Choose a new starting point')).not.toHaveLength(0);
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('saves a newly chosen baseline set at the goal revision (J-03a)', async () => {
    const g = strength({
      metric: 'max_load',
      revision: 3,
      baselineSetId: '00000000-0000-4000-8000-00000000dead',
    });
    const s = session('2026-11-12', [[5, 90]]);
    mockMember = memberFixture({ data: { goals: [g], sessions: [s] } });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    fireEvent.press(screen.getByText('12 Nov 2026 · 90 kg × 5'));
    await act(async () => fireEvent.press(screen.getByText('Start from here')));
    expect(mockSaveGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        id: g.id,
        baseline: 90,
        baselineSetId: s.sets[0]!.id,
        baselineCutoff: s.sets[0]!.performedAt,
      }),
      mockMember.profile.id,
      expect.objectContaining({ baseRevision: 3 }),
    );
  });

  it('saves a reference value as a baseline with no source set (J-03a)', async () => {
    const g = strength({
      metric: 'max_load',
      baselineSetId: '00000000-0000-4000-8000-00000000dead',
    });
    mockMember = memberFixture({ data: { goals: [g] } });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    await act(async () => fireEvent.press(screen.getByText('Start from here')));
    expect(
      screen.getByText('Choose the set you start from, or type a starting number.'),
    ).toBeOnTheScreen();
    expect(mockSaveGoal).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText('Or type your starting number (kg)'), '85');
    await act(async () => fireEvent.press(screen.getByText('Start from here')));
    expect(mockSaveGoal).toHaveBeenCalledWith(
      expect.objectContaining({ baseline: 85, baselineSetId: null }),
      mockMember.profile.id,
      expect.objectContaining({ baseRevision: g.revision }),
    );
  });

  it('reads and saves a strength baseline in pounds for a member who uses pounds', async () => {
    const g = strength({
      name: 'Stronger bench',
      metric: 'max_load',
      baselineSetId: '00000000-0000-4000-8000-00000000dead',
    });
    const base = memberFixture({ data: { goals: [g] } });
    mockMember = { ...base, profile: { ...base.profile, weightUnit: 'lb' } };
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    expect(screen.queryByText(/\d kg/)).toBeNull();
    fireEvent.changeText(screen.getByLabelText('Or type your starting number (lb)'), '185');
    await act(async () => fireEvent.press(screen.getByText('Start from here')));
    const sent = mockSaveGoal.mock.calls[0]![0] as { baseline: number };
    expect(sent.baseline).toBeCloseTo(83.914588, 6);
  });

  it('suggests completion when the target is reached and completes only on confirm (J-04)', async () => {
    const g = goal({ revision: 4 });
    mockMember = memberFixture({ data: { goals: [g], body: [body(TODAY, 74.5)] } });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    expect(screen.getByText('Target reached · mark it complete')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Mark complete')));
    expect(screen.getByText('Goal reached')).toBeOnTheScreen();
    expect(mockSaveGoal).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByText('Complete goal')));
    expect(mockSaveGoal).toHaveBeenCalledWith(
      expect.objectContaining({ id: g.id, status: 'completed' }),
      mockMember.profile.id,
      expect.objectContaining({ baseRevision: 4 }),
    );
  });

  it('pauses and deletes a goal at its revision', async () => {
    const g = goal({ revision: 2 });
    mockMember = memberFixture({ data: { goals: [g] } });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    await act(async () => fireEvent.press(screen.getByText('Pause goal')));
    expect(mockSaveGoal).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'paused' }),
      mockMember.profile.id,
      expect.objectContaining({ baseRevision: 2 }),
    );
    await act(async () => fireEvent.press(screen.getByText('Delete goal')));
    await act(async () => fireEvent.press(screen.getByText('Delete')));
    expect(mockDeleteGoal).toHaveBeenCalledWith(
      expect.objectContaining({ id: g.id, revision: 2 }),
      mockMember.profile.id,
      expect.objectContaining({ operationId: expect.any(String) }),
    );
  });

  it('shows not found for a goal that is not there', async () => {
    mockParams = { id: 'missing' };
    await renderKit(<GoalDetailScreen />);
    expect(screen.getByText('Page not found')).toBeOnTheScreen();
  });
});

describe('SC-3 review findings (goals)', () => {
  it('builds a per-hand strength goal with its own load basis (AC42)', async () => {
    const db = exercise({
      id: '20000000-0000-4000-8000-000000000009',
      name: 'DB press',
      loadBasis: 'per_hand',
    });
    mockMember = memberFixture({
      data: {
        sessions: [
          session('2026-12-01', [[8, 80]]),
          session('2026-12-02', [[10, 30]], { exercise: db }),
        ],
      },
    });
    await renderKit(<NewGoalScreen />);
    fireEvent.press(screen.getByText('Strength'));
    fireEvent.press(screen.getByText('DB press · weight per hand'));
    fireEvent.press(screen.getByText('Heaviest weight'));
    fireEvent.press(screen.getByText('Next: start and target'));
    fireEvent.press(screen.getByText('2 Dec 2026 · 30 kg × 10'));
    fireEvent.changeText(screen.getByLabelText('Goal name'), 'DB 40');
    fireEvent.changeText(screen.getByLabelText('Target (kg)'), '40');
    await act(async () => fireEvent.press(screen.getByText('Create strength goal')));
    expect(mockSaveGoal.mock.calls[0]![0]).toMatchObject({
      exerciseId: db.id,
      loadBasis: 'per_hand',
      baseline: 30,
    });
  });

  it('retries a lost save with the same cutoff and start date as the first send', async () => {
    mockSaveGoal.mockRejectedValueOnce(new Error('Network request failed'));
    await renderKit(<NewGoalScreen />);
    fireEvent.changeText(screen.getByLabelText('Goal name'), 'Reach 75');
    fireEvent.changeText(screen.getByLabelText('Starting weight (kg)'), '80');
    fireEvent.changeText(screen.getByLabelText('Target weight (kg)'), '75');
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    expect(mockBack).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(60_000));
    await act(async () => fireEvent.press(screen.getByText('Create goal')));
    const [first, second] = mockSaveGoal.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(second!.baselineCutoff).toBe(first!.baselineCutoff);
    expect(second!.startDate).toBe(first!.startDate);
    expect(mockSaveGoal.mock.calls[1]![2]).toEqual(mockSaveGoal.mock.calls[0]![2]);
  });

  it('shows a weight goal in the member’s unit (lb)', async () => {
    const base = memberFixture({ data: { goals: [goal()], body: [body(TODAY, 78)] } });
    mockMember = {
      ...base,
      profile: { ...base.profile, weightUnit: 'lb' } as unknown as MemberFixture['profile'],
    };
    await renderKit(<GoalsScreen />);
    expect(screen.getByText(/171\.96 lb on 5 Dec 2026/)).toBeOnTheScreen();
    expect(screen.queryByText(/\d kg on/)).toBeNull();
  });

  it('a loss goal with no weight says Not measured, with no percentage (box 3)', async () => {
    const g = goal();
    mockMember = memberFixture({ data: { goals: [g] } });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    expect(screen.getByText('Log your weight to see progress.')).toBeOnTheScreen();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('a maintenance goal shows its range, never a midpoint target it was not given', async () => {
    const g = goal({ type: 'maintenance', baseline: 75, target: 72, rangeMin: 70, rangeMax: 74 });
    mockMember = memberFixture({ data: { goals: [g], body: [body(TODAY, 72)] } });
    mockParams = { id: g.id };
    await renderKit(<GoalDetailScreen />);
    expect(screen.getByText('Between 70 kg and 74 kg')).toBeOnTheScreen();
    // Said nowhere on the state card, whose figures are the start, now and the range.
    expect(screen.queryByText('Target')).toBeNull();
    expect(screen.queryByText('72 kg', { exact: true })).toBeOnTheScreen();
  });
});
