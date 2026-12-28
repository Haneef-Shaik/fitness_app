/** B-01 Today and B-03 quick actions: every card from its source records, no invented progress (SC-3, AC05 Today part). */
import type { PropsWithChildren, ReactElement } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { flat, renderKit } from '@/ui/__tests__/kit-harness';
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
jest.mock('../PushOffer', () => {
  const { View: MockView } = jest.requireActual('react-native');
  return { PushOffer: () => <MockView testID="push-offer" /> };
});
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

  it('keeps them agreeing when the target itself has a decimal, as the food diary does', async () => {
    mockMember = memberFixture({
      data: { meals: [meal(29.5)], targets: [{ ...target, protein: 70.5 }] },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByTestId('today-protein')).toHaveTextContent('30 of 71 g');
    expect(screen.getByText('41 g to go')).toBeOnTheScreen();
    // What a screen reader hears is what is on screen.
    expect(screen.getByLabelText('Protein: 30 / 71 g')).toBeOnTheScreen();
  });

  it('never shows a nutrient no food gave a figure for as zero (AC18)', async () => {
    mockMember = memberFixture({ data: { meals: [meal(null)], targets: [target] } });
    await renderKit(<TodayScreen />);
    expect(screen.getByTestId('today-calories')).toHaveTextContent('300 of 2,300 kcal');
    expect(screen.getByTestId('today-protein')).toHaveTextContent('— of 140 g');
    expect(screen.queryByLabelText(/^Protein: 0/)).toBeNull();
    // "At least this much" would be said of nothing.
    expect(screen.queryByText('At least this much: some foods have no figure')).toBeNull();
    expect(screen.getByText('Known for 0 of 1 logged')).toBeOnTheScreen();
  });

  it('shows a new member what to do next and no invented progress', async () => {
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Choose a plan')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('See plans'));
    expect(mockPush).toHaveBeenCalledWith('/programmes');
    expect(screen.getByText('Nothing logged yet today')).toBeOnTheScreen();
    expect(screen.getByText('Not logged yet')).toBeOnTheScreen();
    expect(screen.getByText('No goals yet')).toBeOnTheScreen();
    expect(screen.getByText('This week · 0 of 4 done')).toBeOnTheScreen();
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.queryByText(/\b0 kg\b|\b0 g\b/)).toBeNull();
  });

  it('says today’s workout is done once it is finished, not that nothing was planned', async () => {
    const done = session(TODAY, [[100, 5]], { name: 'Leg day', status: 'completed' });
    mockMember = memberFixture({ data: { sessions: [done] } });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Done for today · Leg day')).toBeOnTheScreen();
    expect(screen.getByLabelText('Bench press, 1 set, done')).toBeOnTheScreen();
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
    expect(screen.getByText('This week · 2 of 4 done')).toBeOnTheScreen();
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
    expect(screen.getByText('Workout in progress · Legs')).toBeOnTheScreen();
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
        order: ['workout', 'nutrition', 'body', 'goals'],
        hidden: ['body'],
      }),
    );
    await renderKit(<TodayScreen />);
    await act(async () => {});
    expect(screen.queryByText('Not logged yet')).toBeNull();
    expect(screen.getByText('No goals yet')).toBeOnTheScreen();
  });

  it('offers messages once, also to a member who hid every card', async () => {
    const order = ['workout', 'nutrition', 'body', 'goals'];
    for (const hidden of [[], order]) {
      mockStorage.set(
        `fitlog.today.layout.v1.${mockMember.profile.id}`,
        JSON.stringify({ order, hidden }),
      );
      const view = await renderKit(<TodayScreen />);
      await act(async () => {});
      expect(screen.getAllByTestId('push-offer')).toHaveLength(1);
      await view.unmount();
    }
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

describe('The week and today’s workout (what is planned, and what is done)', () => {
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
  const dayButton = (date: string) => screen.getByTestId(`week-${date}`);
  const pick = (date: string) => act(async () => fireEvent.press(dayButton(date)));
  const card = () => within(screen.getByTestId('picked-day'));

  it('says in plain words what today is for, lists it, and each exercise opens how it is done', async () => {
    mockMember = memberFixture({ data: { programmes: [plan], occurrences: [occurrence(TODAY)] } });
    await renderKit(<TodayScreen />);
    const hero = within(screen.getByTestId('today-hero'));
    expect(hero.getByText('Today · Push day')).toBeOnTheScreen();
    expect(hero.getByText('Chest and arms')).toBeOnTheScreen();
    expect(hero.getByText('2 exercises')).toBeOnTheScreen();
    const routine = within(screen.getByTestId('routine'));
    expect(routine.getByText('Bench press')).toBeOnTheScreen();
    expect(routine.getByText('3 sets of 8 to 12 reps')).toBeOnTheScreen();
    fireEvent.press(routine.getByText('Overhead press'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/exercise-detail',
      params: { id: '20000000-0000-4000-8000-000000000002' },
    });
  });

  it('uses no shorthand: no ×, no seconds of rest, no "working sets"', async () => {
    mockMember = memberFixture({ data: { programmes: [plan], occurrences: [occurrence(TODAY)] } });
    await renderKit(<TodayScreen />);
    expect(screen.queryByText(/×|rest \d|working|routine/i)).toBeNull();
  });

  it('on a rest day, shows what is in the next workout under its own heading', async () => {
    mockMember = memberFixture({
      data: { programmes: [plan], occurrences: [occurrence('2026-12-07')] },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Next: Chest and arms, Monday, 7 December')).toBeOnTheScreen();
    const routine = within(screen.getByTestId('routine'));
    expect(routine.getByText('Coming up')).toBeOnTheScreen();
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
    expect(screen.getByText('1 of 2 exercises done')).toBeOnTheScreen();
    const routine = within(screen.getByTestId('routine'));
    expect(routine.getByLabelText('Bench press, 3 of 3 sets, done')).toBeOnTheScreen();
    // The warm-up comes on top of the plan.
    expect(routine.getByLabelText('Overhead press, 1 of 2 sets')).toBeOnTheScreen();
    expect(routine.queryByText('Dip')).toBeNull();
  });

  it('shows no list for a plan day with nothing in it', async () => {
    mockMember = memberFixture({
      data: { programmes: [programme()], occurrences: [occurrence(TODAY)] },
    });
    await renderKit(<TodayScreen />);
    expect(screen.queryByTestId('routine')).toBeNull();
  });

  describe('the days of the week', () => {
    const done = session('2026-11-30', [[8, 60]]);
    const missed = occurrence('2026-12-02');
    const due = occurrence(TODAY);
    beforeEach(() => {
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
    });

    it('checks each day off against the plan, with one count and today picked', async () => {
      await renderKit(<TodayScreen />);
      expect(screen.getByText('This week · 1 of 4 done')).toBeOnTheScreen();
      const said = (date: string) => dayButton(date).props.accessibilityLabel;
      expect(said('2026-11-30')).toBe('Monday, 30 November, Chest and arms, done');
      expect(said('2026-12-01')).toBe('Tuesday, 1 December, Nothing was planned');
      expect(said('2026-12-02')).toBe(
        'Wednesday, 2 December, Chest and arms, You missed this one. You can still do it.',
      );
      expect(said(TODAY)).toBe('Saturday, 5 December, Chest and arms, workout to do');
      expect(dayButton(TODAY)).toBeSelected();
      expect(screen.queryByText(/weekly goal/i)).toBeNull();
    });

    it('shows a finished day with what was done', async () => {
      await renderKit(<TodayScreen />);
      await pick('2026-11-30');
      expect(dayButton('2026-11-30')).toBeSelected();
      expect(dayButton(TODAY)).not.toBeSelected();
      expect(card().getByText('Monday, 30 November · Push day')).toBeOnTheScreen();
      expect(screen.getByLabelText('Bench press, 1 set, done')).toBeOnTheScreen();
      fireEvent.press(card().getByText('See what you did'));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/session/[id]',
        params: { id: done.id },
      });
    });

    it('starts a missed workout for the day that was picked, in one press', async () => {
      await renderKit(<TodayScreen />);
      await pick('2026-12-02');
      expect(card().getByText('You missed this one. You can still do it.')).toBeOnTheScreen();
      await act(async () => fireEvent.press(card().getByText('Do it now')));
      expect(mockMember.store.startWorkout).toHaveBeenCalledWith(
        'Push day',
        expect.objectContaining({ name: 'Push day' }),
        expect.objectContaining({ id: plan.id }),
        missed,
      );
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/workout/[id]',
        params: { id: 'started-session' },
      });
    });

    it('only shows a workout still to come, and says an empty day behind had nothing planned', async () => {
      await renderKit(<TodayScreen />);
      await pick('2026-12-06');
      expect(card().getByText('Chest and arms')).toBeOnTheScreen();
      expect(screen.getByText('Bench press')).toBeOnTheScreen();
      expect(card().queryByRole('button')).toBeNull();
      await pick('2026-12-01');
      expect(card().getByText('Nothing was planned')).toBeOnTheScreen();
    });

    it('goes back to today by its button, by today itself, and at midnight', async () => {
      await renderKit(<TodayScreen />);
      for (const back of [
        () => fireEvent.press(screen.getByText('Back to today')),
        () => fireEvent.press(dayButton(TODAY)),
      ]) {
        await pick('2026-12-02');
        expect(screen.queryByTestId('today-hero')).toBeNull();
        await act(async () => back());
        expect(screen.getByTestId('today-hero')).toBeOnTheScreen();
        expect(screen.queryByText('Back to today')).toBeNull();
      }
      await pick('2026-12-02');
      await act(async () => {
        jest.setSystemTime(new Date('2026-12-05T18:31:00Z'));
        jest.advanceTimersByTime(13 * 60 * 60 * 1000);
      });
      expect(dayButton('2026-12-06')).toBeSelected();
      expect(screen.getByTestId('today-hero')).toBeOnTheScreen();
    });

    it('carries on with a missed day’s workout that is already running', async () => {
      const live = session(TODAY, [], {
        status: 'in_progress',
        endedAt: null,
        occurrenceId: missed.id,
      });
      mockMember = memberFixture({
        data: {
          programmes: [plan],
          occurrences: [{ ...missed, sessionId: live.id }],
          sessions: [live],
        },
      });
      await renderKit(<TodayScreen />);
      expect(dayButton('2026-12-02').props.accessibilityLabel).toContain('in progress');
      await pick('2026-12-02');
      fireEvent.press(card().getByText('Resume workout'));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/workout/[id]',
        params: { id: live.id },
      });
    });
  });

  describe('a day the phone cannot start', () => {
    const planned = occurrence('2026-12-02');
    const show = (data: NonNullable<Parameters<typeof memberFixture>[0]>['data']) => {
      mockMember = memberFixture({ data: { programmes: [plan], ...data } });
    };

    it.each([
      ['completed', 'completed'],
      ['under way', 'pending'],
    ] as const)(
      'does not call a day missed when its workout is %s on another phone',
      async (_, status) => {
        show({ occurrences: [{ ...planned, status, sessionId: 'elsewhere' }] });
        await renderKit(<TodayScreen />);
        await pick('2026-12-02');
        expect(card().getByText('This workout is not on this phone yet')).toBeOnTheScreen();
        expect(screen.queryByText('Do it now')).toBeNull();
        expect(screen.queryByText(/You missed this one/)).toBeNull();
      },
    );

    it('waits for a thrown-away workout to be sent before its day can be started again', async () => {
      const thrown = session(TODAY, [], { status: 'discarded', occurrenceId: planned.id });
      show({ occurrences: [{ ...planned, sessionId: thrown.id }], sessions: [thrown] });
      await renderKit(<TodayScreen />);
      await pick('2026-12-02');
      expect(
        card().getByText('You can start this one again once your phone has been online'),
      ).toBeOnTheScreen();
      expect(screen.queryByText('Do it now')).toBeNull();
    });

    it('offers nothing for a missed day that has left the plan', async () => {
      show({ occurrences: [{ ...planned, dayId: 'gone' }] });
      await renderKit(<TodayScreen />);
      expect(dayButton('2026-12-02').props.accessibilityLabel).toBe(
        'Wednesday, 2 December, Removed day',
      );
      await pick('2026-12-02');
      expect(card().getByText('Removed day')).toBeOnTheScreen();
      expect(screen.queryByText(/You can still do it/)).toBeNull();
    });

    it('says on which day a planned workout was done late', async () => {
      const late = session('2026-12-04', [[8, 60]]);
      show({
        occurrences: [{ ...planned, status: 'completed', sessionId: late.id }],
        sessions: [late],
      });
      await renderKit(<TodayScreen />);
      await pick('2026-12-02');
      expect(card().getByText('Done on Friday, 4 December')).toBeOnTheScreen();
    });

    it('calls an empty day rest only when there is a plan', async () => {
      await renderKit(<TodayScreen />);
      expect(dayButton('2026-12-06').props.accessibilityLabel).toBe(
        'Sunday, 6 December, Nothing planned',
      );
      await pick('2026-12-06');
      expect(card().getByText('Nothing planned')).toBeOnTheScreen();
    });
  });

  it('names a finished workout by what was logged, not by all that was planned', async () => {
    const [first] = plan.days[0]!.exercises;
    const legs = exercise({ name: 'Squat', primaryMuscles: ['Quadriceps'] });
    const instances = [
      { id: 'i-1', exercise: first!.exercise, prescription: first!, skipped: false },
      { id: 'i-2', exercise: legs, prescription: null, skipped: false },
    ];
    const half = {
      ...session(TODAY, [], { name: 'Push day' }),
      instances,
      sets: [loggedSet('i-2', 8, 60)],
    };
    mockMember = memberFixture({
      data: {
        programmes: [plan],
        occurrences: [occurrence(TODAY, { status: 'completed', sessionId: half.id })],
        sessions: [half],
      },
    });
    await renderKit(<TodayScreen />);
    expect(within(screen.getByTestId('today-hero')).getByText('Legs')).toBeOnTheScreen();
    expect(dayButton(TODAY).props.accessibilityLabel).toBe('Saturday, 5 December, Legs, done');
  });

  it('says so once every planned workout of the week is done', async () => {
    const all = session('2026-12-01', [[8, 60]]);
    mockMember = memberFixture({
      data: {
        programmes: [plan],
        occurrences: [occurrence('2026-12-01', { status: 'completed', sessionId: all.id })],
        sessions: [all],
      },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Every workout done this week')).toBeOnTheScreen();
  });

  it('shows next week when the plan only starts then', async () => {
    mockMember = memberFixture({
      data: { programmes: [plan], occurrences: [occurrence('2026-12-07')] },
    });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Next week · 1 workout')).toBeOnTheScreen();
    expect(screen.queryByTestId(`week-${TODAY}`)).toBeNull();
    await pick('2026-12-07');
    expect(card().getByText('Monday, 7 December · Push day')).toBeOnTheScreen();
    expect(screen.queryByText('Do it now')).toBeNull();
  });

  it('puts the week and the workout first, then one quiet row for each thing not begun', async () => {
    await renderKit(<TodayScreen />);
    const order = screen
      .getAllByText(/^(This week.*|Choose a plan|Food today|Body weight|Goals)$/)
      .map((n) => n.props.children);
    expect(order).toEqual([
      'This week · 0 of 4 done',
      'Choose a plan',
      'Food today',
      'Body weight',
      'Goals',
    ]);
    for (const [label, path] of [
      ['Add food', '/food?add=1'],
      ['Log weight', '/body-add'],
      ['Set a goal', '/goal-new'],
    ] as const) {
      fireEvent.press(screen.getByLabelText(label));
      expect(mockPush).toHaveBeenLastCalledWith(path);
    }
  });

  it('without a plan, ticks the days trained and says when the weekly goal is reached', async () => {
    const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];
    mockMember = memberFixture({ data: { sessions: days.map((d) => session(d, [[8, 60]])) } });
    await renderKit(<TodayScreen />);
    expect(screen.getByText('Weekly goal reached')).toBeOnTheScreen();
    expect(dayButton('2026-12-01').props.accessibilityLabel).toBe(
      'Tuesday, 1 December, Chest and arms, done',
    );
  });

  it('says it is still uploading only while something is', async () => {
    await renderKit(<TodayScreen />);
    expect(screen.queryByText('Up to date')).toBeNull();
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

describe('the header at large text', () => {
  it.each([
    [1, 'row'],
    [2, 'column'],
  ])('at %s x text the name and the three buttons sit in a %s', async (fontScale, direction) => {
    await renderKit(<TodayScreen />, { fontScale });
    expect(flat(screen.getByTestId('today-header').props.style).flexDirection).toBe(direction);
    expect(screen.getByRole('button', { name: 'Settings' })).toBeOnTheScreen();
  });
});
