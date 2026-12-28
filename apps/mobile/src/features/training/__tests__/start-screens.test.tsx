/** C-01 Train hub, E-01 start with "Counts toward" (AC38), E-10 recovery (SC-2). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { TrainScreen } from '../TrainScreen';
import { WorkoutStartScreen } from '../start/WorkoutStartScreen';
import {
  exercise,
  LOADED_AT,
  occurrence,
  operation,
  programme,
  session,
  trainMember,
  type TrainMember,
} from './train-fixtures';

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
const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: mockPush,
    replace: mockReplace,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
}));
const mockSchedule = jest.fn(async (..._a: unknown[]) => {});
jest.mock('@/data/api', () => ({ scheduleProgramme: (...a: unknown[]) => mockSchedule(...a) }));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const P = programme();
const DAY = P.days[0]!;
/** The same plan with something in its day, so it can be chosen and put on the calendar. */
const FULL = {
  ...P,
  days: [
    {
      ...DAY,
      exercises: [
        {
          id: '40000000-0000-4000-8000-000000000001',
          exercise: exercise(),
          sets: 3,
          repsMin: 8,
          repsMax: 12,
          loadKg: null,
          durationSeconds: null,
          distanceMetres: null,
          restSeconds: 90,
          supersetId: null,
        },
      ],
    },
  ],
};
const mon = occurrence('2026-12-04', { id: '00000000-0000-4000-8000-0000000000b1' });
const tue = occurrence('2026-12-05', { id: '00000000-0000-4000-8000-0000000000b2' });
const live = {
  ...session(
    '2026-12-05',
    [
      [8, 60],
      [8, 60],
    ],
    { name: 'Push day' },
  ),
  status: 'in_progress' as const,
  endedAt: null,
  startedAt: '2026-12-05T05:30:00Z',
};

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockPush.mockClear();
  mockReplace.mockClear();
  mockSchedule.mockClear();
  mockParams = {};
  mockMember = trainMember({ data: { programmes: [P], occurrences: [mon, tue] } });
});
afterEach(() => jest.useRealTimers());

const radio = (name: string, checked: boolean) => screen.getByRole('radio', { name, checked });

describe('E-01 Start: Counts toward (AC38)', () => {
  it('preselects the occurrence the member started from, and starts it only on Start', async () => {
    mockParams = { occurrenceId: tue.id };
    await renderKit(<WorkoutStartScreen />);
    expect(screen.getByText('Which planned day is this?')).toBeOnTheScreen();
    expect(radio('Today, Saturday, 5 December', true)).toBeOnTheScreen();
    expect(mockMember.store.startWorkout).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByText('Start workout'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Push day', DAY, P, tue);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/workout/[id]',
      params: { id: 'started-session' },
    });
  });

  it('defaults a programme start to Unscheduled, offers Monday as missed, and links Monday only when chosen', async () => {
    mockParams = { programmeId: P.id, dayId: DAY.id };
    await renderKit(<WorkoutStartScreen />);
    expect(radio('Extra workout', true)).toBeOnTheScreen();
    expect(radio('Missed Friday, 4 December', false)).toBeOnTheScreen();
    expect(radio('Today, Saturday, 5 December', false)).toBeOnTheScreen();
    fireEvent.press(radio('Missed Friday, 4 December', false));
    await act(async () => {
      fireEvent.press(screen.getByText('Start workout'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Push day', DAY, P, mon);
  });

  it('links nothing for Unscheduled', async () => {
    mockParams = { programmeId: P.id, dayId: DAY.id };
    await renderKit(<WorkoutStartScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Start workout'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Push day', DAY, P);
  });

  it('offers no day older than seven days, and no day a workout already holds', async () => {
    mockMember = trainMember({
      data: {
        programmes: [P],
        occurrences: [
          occurrence('2026-11-27'),
          occurrence('2026-12-03', {
            status: 'completed',
            sessionId: '00000000-0000-4000-8000-0000000000e1',
          }),
          tue,
        ],
      },
    });
    mockParams = { programmeId: P.id, dayId: DAY.id };
    await renderKit(<WorkoutStartScreen />);
    expect(screen.queryByText(/27 November/)).toBeNull();
    expect(screen.queryByText(/3 December/)).toBeNull();
    expect(screen.getByText('Today, Saturday, 5 December')).toBeOnTheScreen();
  });

  it('says what each plan day trains, and marks the one that is next', async () => {
    mockMember = trainMember({ data: { programmes: [FULL], occurrences: [tue] } });
    await renderKit(<WorkoutStartScreen />);
    expect(screen.getByLabelText('Chest and arms, Push day · 1 exercise, Next')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: FULL.name })).toBeOnTheScreen();
  });

  it('lets the member pick a plan day from a list, or start from scratch counting toward nothing', async () => {
    mockMember = trainMember({ data: { programmes: [FULL], occurrences: [mon, tue] } });
    await renderKit(<WorkoutStartScreen />);
    fireEvent.press(screen.getByText('Chest and arms'));
    expect(screen.getByLabelText('Bench press, 3 sets of 8 to 12 reps')).toBeOnTheScreen();
    expect(screen.getByText('Which planned day is this?')).toBeOnTheScreen();
    mockMember = trainMember({ data: { programmes: [P], occurrences: [] } });
    await renderKit(<WorkoutStartScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Start without a plan'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Morning workout');
  });

  it('shows a start that failed with a reference, keeps the choice and retries it', async () => {
    mockParams = { occurrenceId: tue.id };
    mockMember.store.startWorkout.mockRejectedValueOnce(new Error('Occurrence unavailable'));
    await renderKit(<WorkoutStartScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Start workout'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.queryByText(/Occurrence unavailable/)).toBeNull();
    expect(radio('Today, Saturday, 5 December', true)).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Try again'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledTimes(2);
  });

  it('is not available for an occurrence the member does not have', async () => {
    mockParams = { occurrenceId: 'nope' };
    await renderKit(<WorkoutStartScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });

  it('opens the exercise list with a workout that has no plan, since choosing one is all there is to do', async () => {
    mockMember = trainMember();
    await renderKit(<WorkoutStartScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Start without a plan'));
    });
    expect(mockPush.mock.calls).toEqual([
      [{ pathname: '/workout/[id]', params: { id: 'started-session' } }],
      [{ pathname: '/exercises', params: { sessionId: 'started-session' } }],
    ]);
  });

  it('asks nothing when no planned day could be meant, and shows what is in the workout', async () => {
    mockParams = { programmeId: P.id, dayId: DAY.id };
    mockMember = trainMember({ data: { programmes: [P] } });
    await renderKit(<WorkoutStartScreen />);
    expect(screen.queryByText('Which planned day is this?')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText('Start workout'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Push day', DAY, P);
  });

  it('offers Resume, not a second start, while a workout is in progress', async () => {
    mockMember = trainMember({ data: { programmes: [P], sessions: [live] } });
    await renderKit(<WorkoutStartScreen />);
    expect(screen.queryByText('Start without a plan')).toBeNull();
    fireEvent.press(screen.getByText('Resume'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/workout/[id]', params: { id: live.id } });
  });
});

describe('E-10 Recovery', () => {
  beforeEach(() => {
    mockMember = trainMember({
      data: { programmes: [P], sessions: [live] },
      operations: [operation(live.id)],
    });
  });
  it('shows the saved sets, the name, the elapsed time and the sync state, with Resume, Finish and Discard', async () => {
    await renderKit(<TrainScreen />);
    expect(screen.getByText('Workout in progress')).toBeOnTheScreen();
    expect(screen.getByText('Chest and arms')).toBeOnTheScreen();
    expect(screen.getByText(/^Push day · 2 sets/)).toBeOnTheScreen();
    expect(screen.getByText(/30 min/)).toBeOnTheScreen();
    expect(screen.getByText('Saved on this device')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Resume'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/workout/[id]', params: { id: live.id } });
  });
  it('draws Discard as an outline, so it never competes with Resume', async () => {
    await renderKit(<TrainScreen />);
    const fill = (name: string) =>
      StyleSheet.flatten(screen.getByRole('button', { name }).props.style).backgroundColor;
    expect(fill('Discard workout')).toBeUndefined();
    expect(fill('Resume')).toBeDefined();
  });
  it('finishes after confirming', async () => {
    await renderKit(<TrainScreen />);
    fireEvent.press(screen.getByText('Finish workout'));
    expect(mockMember.store.finishWorkout).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getAllByText('Finish workout').at(-1)!);
    });
    expect(mockMember.store.finishWorkout).toHaveBeenCalledWith(live.id, false);
  });
  it('discards after confirming, and only offers Discard when nothing was logged', async () => {
    mockMember = trainMember({ data: { sessions: [{ ...live, sets: [] }] } });
    await renderKit(<TrainScreen />);
    expect(screen.queryByText('Finish workout')).toBeNull();
    fireEvent.press(screen.getByText('Discard workout'));
    await act(async () => {
      fireEvent.press(screen.getAllByText('Discard workout').at(-1)!);
    });
    expect(mockMember.store.finishWorkout).toHaveBeenCalledWith(live.id, true);
  });
  it('shows a failed finish with a support reference and keeps the card', async () => {
    mockMember.store.finishWorkout.mockRejectedValueOnce(new Error('x'));
    await renderKit(<TrainScreen />);
    fireEvent.press(screen.getByText('Finish workout'));
    await act(async () => {
      fireEvent.press(screen.getAllByText('Finish workout').at(-1)!);
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.getByText('Workout in progress')).toBeOnTheScreen();
  });
});

describe('C-01 Train hub', () => {
  it('offers a start, not Resume, over a workout that was opened and left with nothing in it', async () => {
    const opened = { ...live, name: 'Empty workout', instances: [], sets: [] };
    mockMember = trainMember({ data: { sessions: [opened] } });
    await renderKit(<TrainScreen />);
    expect(screen.queryByTestId('recovery-card')).toBeNull();
    expect(screen.queryByText('Empty workout')).toBeNull();
    expect(screen.getByText('Start a workout now')).toBeOnTheScreen();
  });

  it('leads with today’s workout and starts exactly that one', async () => {
    await renderKit(<TrainScreen />);
    expect(screen.getByText('Push day')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Start workout'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Push day', DAY, P, tue);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/workout/[id]',
      params: { id: 'started-session' },
    });
  });
  it('lists what is in the next workout, exercise by exercise', async () => {
    mockMember = trainMember({ data: { programmes: [FULL], occurrences: [tue] } });
    const { unmount } = await renderKit(<TrainScreen />);
    expect(screen.getByText('Today · Push day')).toBeOnTheScreen();
    expect(screen.getByText('Chest and arms')).toBeOnTheScreen();
    expect(screen.getByLabelText('Bench press, 3 sets of 8 to 12 reps')).toBeOnTheScreen();
    await unmount();
    mockMember = trainMember({
      data: { programmes: [FULL], occurrences: [occurrence('2026-12-08')] },
    });
    await renderKit(<TrainScreen />);
    expect(screen.getByText('Next workout · Push day')).toBeOnTheScreen();
    expect(screen.getByText('Tuesday, 8 December')).toBeOnTheScreen();
    expect(screen.getByLabelText('Bench press, 3 sets of 8 to 12 reps')).toBeOnTheScreen();
  });
  it('left open past midnight, never completes yesterday’s workout without asking', async () => {
    await renderKit(<TrainScreen />);
    const start = screen.getByText('Start workout');
    // The next day in the member's zone, before the screen has had a chance to redraw.
    jest.setSystemTime(new Date('2026-12-05T18:45:00Z'));
    await act(async () => {
      fireEvent.press(start);
    });
    expect(mockMember.store.startWorkout).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/workout-start',
      params: { occurrenceId: tue.id },
    });
  });
  it('says when the next workout is on a day with none', async () => {
    const thursday = occurrence('2026-12-10');
    mockMember = trainMember({ data: { programmes: [P], occurrences: [thursday] } });
    await renderKit(<TrainScreen />);
    expect(screen.getByText('Next workout')).toBeOnTheScreen();
    expect(screen.getByText(/Thursday, 10 December/)).toBeOnTheScreen();
    expect(screen.queryByText('Start workout')).toBeNull();
  });
  it('offers to put a plan in use on the calendar when none of its days are there', async () => {
    mockMember = trainMember({ data: { programmes: [FULL] } });
    mockMember.store.getSnapshot.mockReturnValue({ data: { programmes: [FULL] } } as never);
    await renderKit(<TrainScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Add to calendar'));
    });
    expect(mockSchedule).toHaveBeenCalledWith(P.id, P.version, '2026-12-05', 'Asia/Kolkata');
  });
  it('says so, with a reference, when the plan could not be put on the calendar', async () => {
    mockSchedule.mockRejectedValueOnce(new Error('x'));
    mockMember = trainMember({ data: { programmes: [FULL] } });
    await renderKit(<TrainScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Add to calendar'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.getByText('Add to calendar')).toBeOnTheScreen();
  });
  it('offline, says the plan is waiting for a connection and offers no button that cannot work', async () => {
    mockMember = trainMember({ offline: true, data: { programmes: [FULL] } });
    await renderKit(<TrainScreen />);
    expect(screen.getByText('Your workouts are not on the calendar yet')).toBeOnTheScreen();
    expect(screen.queryByText('Add to calendar')).toBeNull();
  });
  it('archives the plan the member moved on from, once they confirm, so its days leave the calendar', async () => {
    const old = { ...P, id: '30000000-0000-4000-8000-000000000009', name: 'Old', current: false };
    mockMember = trainMember({
      data: {
        programmes: [FULL, old],
        occurrences: [occurrence('2026-12-10'), occurrence('2026-12-11', { programmeId: old.id })],
      },
    });
    await renderKit(<TrainScreen />);
    fireEvent.press(screen.getByText('Archive Old'));
    expect(mockMember.store.archiveProgramme).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByText('Archive plan'));
    });
    expect(mockMember.store.archiveProgramme).toHaveBeenCalledWith(old.id);
  });
  it('says which plan is the member’s, and what each place is for', async () => {
    mockMember = trainMember({ data: { programmes: [FULL], occurrences: [tue] } });
    await renderKit(<TrainScreen />);
    expect(screen.getByLabelText(new RegExp(`^${FULL.name}, Your plan · `))).toBeOnTheScreen();
    for (const line of [
      'How each exercise is done, and what you lifted',
      'What is planned, and what you did',
      'Ready-made plans, or build your own',
      'Every workout you finished',
    ])
      expect(screen.getByText(line)).toBeOnTheScreen();
  });
  it('links to the exercise library, the calendar, plans and history', async () => {
    await renderKit(<TrainScreen />);
    for (const [label, path] of [
      ['Exercise library', '/exercises'],
      ['Calendar', '/schedule'],
      ['Plans', '/programmes'],
      ['Workout history', '/history'],
    ] as const) {
      fireEvent.press(screen.getByText(label));
      expect(mockPush).toHaveBeenLastCalledWith(path);
    }
  });
  it('shows recent workouts', async () => {
    mockMember = trainMember({
      data: { programmes: [P], sessions: [session('2026-12-01', [[8, 60]], { name: 'Pull day' })] },
    });
    await renderKit(<TrainScreen />);
    expect(screen.getByText(/^Tue 1 Dec · Pull day/)).toBeOnTheScreen();
  });
  it('welcomes a new member with a way to start, and never invents a plan', async () => {
    mockMember = trainMember();
    await renderKit(<TrainScreen />);
    expect(screen.getByText('Build your own plan')).toBeOnTheScreen();
    expect(screen.queryByTestId('next-workout')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText('Start a workout now'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Morning workout');
  });
  it('keeps the hub under an offline banner', async () => {
    mockMember = trainMember({ offline: true, lastLoadedAt: LOADED_AT, data: { programmes: [P] } });
    await renderKit(<TrainScreen />);
    expect(screen.getByText(/Last updated/)).toBeOnTheScreen();
    expect(screen.getByText('Plans')).toBeOnTheScreen();
  });
});
