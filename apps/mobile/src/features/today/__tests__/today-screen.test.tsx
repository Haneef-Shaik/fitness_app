/** B-01 Today and B-03 quick actions: every card from its source records, no invented progress (SC-3, AC05 Today part). */
import type { PropsWithChildren, ReactElement } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { TodayScreen } from '../TodayScreen';
import {
  body,
  exercise,
  goal,
  LOADED_AT,
  memberFixture,
  occurrence,
  programme,
  session,
  set as loggedSet,
  TODAY,
  ZONE,
  type MemberFixture,
} from '../../progress/__tests__/member-fixtures';
import { formatDateTime } from '@/lib/i18n';
import type { MealItem, NutritionTarget, Prescription } from '@fitlog/domain';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStorage.set(key, value);
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, canGoBack: () => true, replace: jest.fn() }),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const meal = (protein: number | null, over: Partial<MealItem> = {}): MealItem => ({
  id: `meal-${protein}-${Math.random()}`,
  ownerId: mockMember.profile.id,
  label: 'Dal',
  foodId: null,
  quantity: 1,
  unit: 'serving',
  nutrients: { kcal: 300, protein, carbs: null, fat: null, fibre: null },
  category: 'lunch',
  consumedAt: '2026-12-05T05:00:00Z',
  localDate: TODAY,
  timezone: 'Asia/Kolkata',
  source: 'member-quick-add:v1',
  confirmed: true,
  estimate: false,
  revision: 1,
  deletedAt: null,
  ...over,
});
const target: NutritionTarget = {
  id: 'target-1',
  effectiveDate: '2026-11-01',
  kcal: 2300,
  protein: 140,
  carbs: null,
  fat: null,
  fibre: null,
};

/** Like renderKit, but the providers stay through a rerender, so a changed record re-renders the same screen. */
async function renderLive(ui: ReactElement) {
  const store = createPreferenceStore({ getItem: async () => 'dark', setItem: async () => {} });
  await store.hydrate();
  const Wrapper = ({ children }: PropsWithChildren) => (
    <ThemeProvider store={store}>
      <ReducedMotionProvider store={fixedReducedMotionStore(false)}>
        {children}
      </ReducedMotionProvider>
    </ThemeProvider>
  );
  return render(ui, { wrapper: Wrapper });
}

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockStorage.clear();
  mockPush.mockClear();
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

describe('TodayScreen (B-01)', () => {
  it('shows protein in whole grams: a glance, not a lab reading', async () => {
    mockMember = memberFixture({ data: { meals: [meal(60.3), meal(29.15)], targets: [target] } });
    await renderKit(<TodayScreen />);
    expect(screen.getByTestId('today-protein')).toHaveTextContent('89 of 140 g');
    expect(screen.getByText('51 g to go')).toBeOnTheScreen();
  });

  it.each([
    [60.3, 29.2, '90 of 140 g', '50 g to go'],
    [100.3, 40, '140 of 140 g', 'Target reached'],
    [120, 40, '160 of 140 g', 'Target reached'],
  ])('keeps the rounded protein figures agreeing (%s + %s)', async (a, b, amount, left) => {
    mockMember = memberFixture({ data: { meals: [meal(a), meal(b)], targets: [target] } });
    await renderKit(<TodayScreen />);
    expect(screen.getByTestId('today-protein')).toHaveTextContent(amount);
    expect(screen.getByText(left)).toBeOnTheScreen();
  });

  it('shows a new member what to do next and no invented progress', async () => {
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Choose a plan')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('See plans'));
    expect(mockPush).toHaveBeenCalledWith('/programmes');
    expect(screen.getByText('Nothing logged yet today')).toBeOnTheScreen();
    expect(screen.getByText('Not logged yet')).toBeOnTheScreen();
    expect(screen.getByText('No goals yet')).toBeOnTheScreen();
    expect(screen.getByText('This week · 0 of 4')).toBeOnTheScreen();
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.queryByText(/\b0 kg\b|\b0 g\b/)).toBeNull();
  });

  it('says today’s workout is done once it is finished, not that nothing was planned', async () => {
    const done = session(TODAY, [[100, 5]], { name: 'Leg day', status: 'completed' });
    mockMember = memberFixture({ data: { sessions: [done] } });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Done for today')).toBeOnTheScreen();
    expect(screen.getByText('Leg day')).toBeOnTheScreen();
    expect(screen.queryByText('Nothing planned today')).toBeNull();
    fireEvent.press(screen.getByText('See what you did'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: done.id } });
    expect(screen.getByText('Start another workout')).toBeOnTheScreen();
  });

  it('calls a day with nothing planned a rest day, and says what comes next', async () => {
    mockMember = memberFixture({
      data: { programmes: [programme()], occurrences: [occurrence('2026-12-07')] },
    });
    await renderKit(<TodayScreen />);
    expect(within(screen.getByTestId('today-rest')).getByText('Rest day')).toBeOnTheScreen();
    expect(screen.getByText('Next: Push day, Monday, 7 December')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Train anyway'));
    expect(mockPush).toHaveBeenCalledWith('/workout-start');
  });

  it('offers only the plan in use, not one the member moved on from', async () => {
    const old = programme({ id: '30000000-0000-4000-8000-000000000009', current: false });
    mockMember = memberFixture({
      data: {
        programmes: [programme(), old],
        occurrences: [occurrence(TODAY, { programmeId: old.id }), occurrence('2026-12-07')],
      },
    });
    await renderKit(<TodayScreen />);
    expect(within(screen.getByTestId('today-rest')).getByText('Rest day')).toBeOnTheScreen();
    expect(screen.queryByText('Start workout')).toBeNull();
  });

  it('follows a plan that is on the calendar without being marked in use', async () => {
    mockMember = memberFixture({
      data: {
        programmes: [programme({ current: false })],
        occurrences: [occurrence('2026-12-07')],
      },
    });
    await renderKit(<TodayScreen />);
    expect(within(screen.getByTestId('today-rest')).getByText('Rest day')).toBeOnTheScreen();
    expect(screen.getByText('Next: Push day, Monday, 7 December')).toBeOnTheScreen();
  });

  it('with no plan but some history, offers the last workout again', async () => {
    const last = session('2026-12-03', [[8, 80]], { name: 'Leg day' });
    mockMember = memberFixture({ data: { sessions: [last] } });
    await renderKit(<TodayScreen />);
    fireEvent.press(screen.getByText('Repeat Leg day'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/repeat', params: { id: last.id } });
  });

  it('shows calories and protein together, and flags only calories for going over', async () => {
    mockMember = memberFixture({ data: { meals: [meal(30)] } });
    await renderKit(<TodayScreen />);
    expect(screen.getByTestId('today-calories')).toBeOnTheScreen();
    expect(screen.getByTestId('today-protein')).toHaveTextContent('30 g');
    fireEvent.press(screen.getByText('Set daily targets'));
    expect(mockPush).toHaveBeenCalledWith('/nutrition-targets');
  });

  it('shows the latest weight of the day, the seven-day mean with its days, protein and goal progress', async () => {
    mockMember = memberFixture({
      data: {
        body: [
          body('2026-12-03', 79),
          body(TODAY, 78.4, { measuredAt: '2026-12-05T01:00:00Z' }),
          body(TODAY, 78, { measuredAt: '2026-12-05T03:00:00Z' }),
        ],
        goals: [goal()],
        meals: [meal(60), meal(36)],
        targets: [target],
        sessions: [session('2026-12-01', [[8, 80]]), session('2026-12-03', [[8, 80]])],
      },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByTestId('today-body-latest')).toHaveTextContent('78 kg');
    expect(screen.getByText('7-day average 78.5 kg, from 2 days')).toBeOnTheScreen();
    expect(screen.getByTestId('today-protein')).toHaveTextContent('96 of 140 g');
    expect(screen.getByText('44 g to go')).toBeOnTheScreen();
    expect(screen.getByText('40% of the way · 78 kg on 5 Dec 2026')).toBeOnTheScreen();
    expect(screen.getByText('This week · 2 of 4')).toBeOnTheScreen();
    expect(screen.getByText('2 more to reach your weekly goal')).toBeOnTheScreen();
  });

  it('says no average of a single day', async () => {
    mockMember = memberFixture({ data: { body: [body(TODAY, 78)] } });
    await renderKit(<TodayScreen />);
    expect(screen.getByTestId('today-body-latest')).toHaveTextContent('78 kg');
    expect(screen.queryByText(/7-day average/)).toBeNull();
  });

  it('recalculates every card after an edit and a delete in the source records', async () => {
    const weight = body(TODAY, 78);
    const lunch = meal(60);
    mockMember = memberFixture({
      data: { body: [weight], goals: [goal()], meals: [lunch], targets: [target] },
    });
    const view = await renderLive(<TodayScreen />);
    expect(screen.getByText('40% of the way · 78 kg on 5 Dec 2026')).toBeOnTheScreen();
    mockMember = memberFixture({
      data: {
        body: [{ ...weight, weightKg: 77, revision: 2 }],
        goals: [goal()],
        meals: [{ ...lunch, deletedAt: '2026-12-05T05:30:00Z' }],
        targets: [target],
      },
    });
    view.rerender(<TodayScreen />);
    expect(screen.getByTestId('today-body-latest')).toHaveTextContent('77 kg');
    expect(screen.getByText('60% of the way · 77 kg on 5 Dec 2026')).toBeOnTheScreen();
    expect(screen.getByText('Nothing logged yet today')).toBeOnTheScreen();
  });

  it('offers Resume for an active workout, and Start for today’s scheduled day', async () => {
    mockMember = memberFixture({
      data: {
        sessions: [session(TODAY, [], { status: 'in_progress', endedAt: null, name: 'Legs' })],
      },
    });
    const view = await renderLive(<TodayScreen />);
    expect(screen.getByText('Resume workout')).toBeOnTheScreen();
    expect(screen.getByText('Legs')).toBeOnTheScreen();
    const due = occurrence(TODAY);
    mockMember = memberFixture({ data: { programmes: [programme()], occurrences: [due] } });
    view.rerender(<TodayScreen />);
    expect(within(screen.getByTestId('today-hero')).getByText('Push day')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Start workout')));
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith(
      'Push day',
      expect.objectContaining({ name: 'Push day' }),
      expect.objectContaining({ name: 'Push pull legs' }),
      due,
    );
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/workout/[id]',
      params: { id: 'started-session' },
    });
  });

  it('keeps every card and says it is saved data when offline', async () => {
    mockMember = memberFixture({ offline: true, data: { body: [body(TODAY, 78)] } });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
    expect(screen.getByText('Showing saved data.')).toBeOnTheScreen();
    expect(screen.queryByText(/Last updated/)).toBeNull();
    expect(screen.getByTestId('today-body-latest')).toHaveTextContent('78 kg');
  });

  it('shows the last-updated time in the account’s zone, not the phone’s', async () => {
    mockMember = memberFixture({
      offline: true,
      lastLoadedAt: '2026-12-05T03:30:00.000Z',
      timezone: 'America/New_York',
      data: { body: [body(TODAY, 78)] },
    });
    await renderKit(<TodayScreen />);
    expect(
      screen.getByText('Showing saved data. Last updated 4 Dec 2026, 10:30 pm.'),
    ).toBeOnTheScreen();
  });

  it('says the refresh failed, keeps the cards with Last updated, and retries (PRD §19.3)', async () => {
    mockMember = memberFixture({
      error: 'Storage full',
      lastLoadedAt: LOADED_AT,
      data: { body: [body(TODAY, 78)] },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Couldn’t refresh')).toBeOnTheScreen();
    expect(
      screen.getByText(`Showing saved data. Last updated ${formatDateTime(LOADED_AT, ZONE)}.`),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('today-body-latest')).toHaveTextContent('78 kg');
    fireEvent.press(screen.getByText('Try again'));
    expect(mockMember.store.sync).toHaveBeenCalled();
  });

  it('says when the saved data was last updated while offline (PRD §19.3)', async () => {
    mockMember = memberFixture({
      offline: true,
      lastLoadedAt: LOADED_AT,
      data: { body: [body(TODAY, 78)] },
    });
    await renderKit(<TodayScreen />);
    expect(
      screen.getByText(`Showing saved data. Last updated ${formatDateTime(LOADED_AT, ZONE)}.`),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('today-body-latest')).toHaveTextContent('78 kg');
  });

  it('a card that fails shows its own error and the other cards stay', async () => {
    mockMember = memberFixture({
      data: {
        body: [body(TODAY, 78), body(TODAY, 77, { measuredAt: 'not a time' })],
        meals: [meal(30)],
      },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByTestId('today-card-error-body')).toBeOnTheScreen();
    expect(screen.getByTestId('today-protein')).toHaveTextContent('30 g');
    expect(screen.getByText('Choose a plan')).toBeOnTheScreen();
  });

  it('leaves out a card the member hid', async () => {
    mockStorage.set(
      `fitlog.today.layout.v1.${mockMember.profile.id}`,
      JSON.stringify({
        order: ['workout', 'nutrition', 'body', 'goals', 'week'],
        hidden: ['body'],
      }),
    );
    await renderKit(<TodayScreen />);
    await act(async () => {});
    expect(screen.queryByText('Not logged yet')).toBeNull();
    expect(screen.getByText('No goals yet')).toBeOnTheScreen();
  });

  it('moves to the new day at local midnight', async () => {
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Saturday, 5 December')).toBeOnTheScreen();
    // 18:30 UTC is midnight in India.
    await act(async () => {
      jest.setSystemTime(new Date('2026-12-05T18:31:00Z'));
      jest.advanceTimersByTime(13 * 60 * 60 * 1000);
    });
    expect(screen.getByText('Sunday, 6 December')).toBeOnTheScreen();
  });
});

describe('The routine and the week (what is planned, and what is done)', () => {
  const rx = (n: number, name: string, over: Partial<Prescription> = {}): Prescription => ({
    id: `40000000-0000-4000-8000-00000000000${n}`,
    exercise: exercise({ id: `20000000-0000-4000-8000-00000000000${n}`, name }),
    sets: 3,
    repsMin: 8,
    repsMax: 12,
    loadKg: null,
    durationSeconds: null,
    distanceMetres: null,
    restSeconds: 90,
    supersetId: null,
    ...over,
  });
  const base = programme().days[0]!;
  const plan = programme({
    days: [{ ...base, exercises: [rx(1, 'Bench press'), rx(2, 'Overhead press', { sets: 2 })] }],
  });
  const row = (date: string) => screen.getByTestId(`week-${date}`);

  it('lists today’s exercises with their sets, and each opens how it is done', async () => {
    mockMember = memberFixture({ data: { programmes: [plan], occurrences: [occurrence(TODAY)] } });
    await renderKit(<TodayScreen />);
    const routine = within(screen.getByTestId('routine'));
    expect(routine.getByText('Today’s routine')).toBeOnTheScreen();
    expect(routine.getByText('Bench press')).toBeOnTheScreen();
    expect(routine.getByText('3 × 8 to 12 reps · rest 90 s')).toBeOnTheScreen();
    expect(routine.getByText('Overhead press')).toBeOnTheScreen();
    expect(screen.getByText('2 exercises · 5 sets')).toBeOnTheScreen();
    fireEvent.press(routine.getByText('Overhead press'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/exercise-detail',
      params: { id: '20000000-0000-4000-8000-000000000002' },
    });
  });

  it('on a rest day, shows what is in the next workout', async () => {
    mockMember = memberFixture({
      data: { programmes: [plan], occurrences: [occurrence('2026-12-07')] },
    });
    await renderKit(<TodayScreen />);
    const routine = within(screen.getByTestId('routine'));
    expect(routine.getByText('What’s in Push day')).toBeOnTheScreen();
    expect(routine.getByText('Bench press')).toBeOnTheScreen();
  });

  it('ticks each exercise of the running workout off once its planned sets are done', async () => {
    const [first, second] = plan.days[0]!.exercises;
    const live = session(TODAY, [], { status: 'in_progress', endedAt: null });
    const instances = [
      { id: 'i-1', exercise: first!.exercise, prescription: first!, skipped: false },
      { id: 'i-2', exercise: second!.exercise, prescription: second!, skipped: false },
      { id: 'i-3', exercise: exercise({ name: 'Dip' }), prescription: null, skipped: true },
    ];
    const sets = [
      ...[1, 2, 3].map(() => loggedSet('i-1', 8, 60)),
      loggedSet('i-2', 8, 30),
      loggedSet('i-2', 8, 20, { type: 'warmup' }),
    ];
    mockMember = memberFixture({
      data: { programmes: [plan], sessions: [{ ...live, instances, sets }] },
    });
    await renderKit(<TodayScreen />);
    const routine = within(screen.getByTestId('routine'));
    expect(routine.getByLabelText('Bench press, 3 of 3 sets, done')).toBeOnTheScreen();
    // The warm-up comes on top of the plan.
    expect(routine.getByLabelText('Overhead press, 1 of 2 sets')).toBeOnTheScreen();
    expect(routine.queryByText('Dip')).toBeNull();
  });

  it('shows no routine for a plan day with nothing in it', async () => {
    mockMember = memberFixture({
      data: { programmes: [programme()], occurrences: [occurrence(TODAY)] },
    });
    await renderKit(<TodayScreen />);
    expect(screen.queryByTestId('routine')).toBeNull();
  });

  it('checks the days of the week off against the plan, and each opens where it leads', async () => {
    const done = session('2026-11-30', [[8, 60]]);
    const missed = occurrence('2026-12-02');
    const due = occurrence(TODAY);
    mockMember = memberFixture({
      data: {
        programmes: [plan],
        occurrences: [
          occurrence('2026-11-30', { status: 'completed', sessionId: done.id }),
          missed,
          due,
          occurrence('2026-12-06'),
        ],
        sessions: [done],
      },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('1 of 4 planned workouts done')).toBeOnTheScreen();
    expect(row('2026-11-30')).toHaveProp(
      'accessibilityLabel',
      'Monday, 30 November, Push day, Done',
    );
    expect(row('2026-12-01')).toHaveProp(
      'accessibilityLabel',
      'Tuesday, 1 December, Nothing planned',
    );
    expect(row('2026-12-02')).toHaveProp(
      'accessibilityLabel',
      'Wednesday, 2 December, Push day, Missed. You can still do it',
    );
    fireEvent.press(row('2026-11-30'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/session/[id]',
      params: { id: done.id },
    });
    fireEvent.press(row('2026-12-02'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/workout-start',
      params: { occurrenceId: missed.id },
    });
    fireEvent.press(row(TODAY));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/workout-start',
      params: { occurrenceId: due.id },
    });
    fireEvent.press(row('2026-12-06'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/programme/[id]',
      params: { id: plan.id },
    });
    // The strip of dots gives way to the checklist: it would call a planned day "no workout".
    expect(screen.queryByLabelText(/no workout/)).toBeNull();
  });

  it('puts the week right after the workout, and says an empty day ahead is rest', async () => {
    mockMember = memberFixture({
      data: { programmes: [plan], occurrences: [occurrence('2026-12-06')] },
    });
    await renderKit(<TodayScreen />);
    expect(row(TODAY)).toHaveProp('accessibilityLabel', 'Saturday, 5 December, Rest day');
    const order = screen
      .getAllByText(/^(Your week|Food today|Goals)$/)
      .map((n) => n.props.children);
    expect(order).toEqual(['Your week', 'Food today', 'Goals']);
  });

  it('shows next week when the plan only starts then', async () => {
    mockMember = memberFixture({
      data: { programmes: [plan], occurrences: [occurrence('2026-12-07')] },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('This week · 0 of 4')).toBeOnTheScreen();
    expect(screen.getByText('Next week')).toBeOnTheScreen();
    expect(screen.getByText('1 workout')).toBeOnTheScreen();
    expect(row('2026-12-07')).toHaveProp(
      'accessibilityLabel',
      'Monday, 7 December, Push day, 2 exercises',
    );
    expect(row('2026-12-08')).toHaveProp('accessibilityLabel', 'Tuesday, 8 December, Rest day');
  });

  it('keeps the seven dots for a member with no plan', async () => {
    await renderKit(<TodayScreen />);
    expect(screen.getByLabelText('Monday, 30 November 2026: no workout')).toBeOnTheScreen();
    expect(screen.queryByText('Your week')).toBeNull();
  });
});

describe('Quick actions (B-03)', () => {
  it('opens the menu and sends each action to its screen', async () => {
    await renderKit(<TodayScreen />);
    fireEvent.press(screen.getByLabelText('Add'));
    fireEvent.press(screen.getByTestId('quick-body'));
    expect(mockPush).toHaveBeenCalledWith('/body-add');
    fireEvent.press(screen.getByLabelText('Add'));
    fireEvent.press(screen.getByTestId('quick-food'));
    expect(mockPush).toHaveBeenCalledWith('/food?add=1');
    fireEvent.press(screen.getByLabelText('Add'));
    await act(async () => fireEvent.press(screen.getByTestId('quick-workout')));
    // Nothing is planned, so which workout it is gets chosen on the start screen.
    expect(mockPush).toHaveBeenCalledWith('/workout-start');
    expect(mockMember.store.startWorkout).not.toHaveBeenCalled();
  });

  it('keeps the sheet open and shows the error when a start fails, and clears it on reopen', async () => {
    mockMember = memberFixture({
      data: { programmes: [programme()], occurrences: [occurrence(TODAY)] },
    });
    jest.mocked(mockMember.store.startWorkout).mockRejectedValueOnce(new Error('disk full'));
    await renderKit(<TodayScreen />);
    fireEvent.press(screen.getByLabelText('Add'));
    await act(async () => fireEvent.press(screen.getByTestId('quick-workout')));
    expect(mockPush).not.toHaveBeenCalledWith(
      expect.objectContaining({ pathname: '/workout/[id]' }),
    );
    expect(screen.getByTestId('quick-workout')).toBeOnTheScreen();
    expect(screen.getByTestId('quick-error')).toHaveTextContent(
      'The workout could not start. Try again.',
    );
    expect(screen.queryByText('disk full')).toBeNull();
    fireEvent.press(screen.getByText('Close'));
    fireEvent.press(screen.getByLabelText('Add'));
    expect(screen.queryByTestId('quick-error')).toBeNull();
  });

  it('a second tap while the start is pending starts one workout', async () => {
    mockMember = memberFixture({
      data: { programmes: [programme()], occurrences: [occurrence(TODAY)] },
    });
    let finish: (id: string) => void = () => undefined;
    jest
      .mocked(mockMember.store.startWorkout)
      .mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)) as never);
    await renderKit(<TodayScreen />);
    fireEvent.press(screen.getByLabelText('Add'));
    fireEvent.press(screen.getByTestId('quick-workout'));
    fireEvent.press(screen.getByTestId('quick-workout'));
    expect(mockMember.store.startWorkout).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('quick-workout')).toHaveProp(
      'accessibilityState',
      expect.objectContaining({ busy: true }),
    );
    await act(async () => finish('started-session'));
  });

  it('closes the sheet once a start succeeds', async () => {
    mockMember = memberFixture({
      data: { programmes: [programme()], occurrences: [occurrence(TODAY)] },
    });
    await renderKit(<TodayScreen />);
    fireEvent.press(screen.getByLabelText('Add'));
    await act(async () => fireEvent.press(screen.getByTestId('quick-workout')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/workout/[id]',
      params: { id: 'started-session' },
    });
    expect(screen.queryByTestId('quick-workout')).toBeNull();
  });
});
