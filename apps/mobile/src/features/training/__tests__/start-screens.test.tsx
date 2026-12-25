/** C-01 Train hub, E-01 start with "Counts toward" (AC38), E-10 recovery (SC-2). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { TrainScreen } from '../TrainScreen';
import { WorkoutStartScreen } from '../start/WorkoutStartScreen';
import {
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
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const P = programme();
const DAY = P.days[0]!;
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
  mockParams = {};
  mockMember = trainMember({ data: { programmes: [P], occurrences: [mon, tue] } });
});
afterEach(() => jest.useRealTimers());

const radio = (name: string, checked: boolean) => screen.getByRole('radio', { name, checked });

describe('E-01 Start: Counts toward (AC38)', () => {
  it('preselects the occurrence the member started from, and starts it only on Start', async () => {
    mockParams = { occurrenceId: tue.id };
    await renderKit(<WorkoutStartScreen />);
    expect(screen.getByText('Counts toward')).toBeOnTheScreen();
    expect(radio('Today, 5 Dec 2026', true)).toBeOnTheScreen();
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
    expect(radio('Unscheduled', true)).toBeOnTheScreen();
    expect(radio('Missed 4 Dec 2026', false)).toBeOnTheScreen();
    expect(radio('Today, 5 Dec 2026', false)).toBeOnTheScreen();
    fireEvent.press(radio('Missed 4 Dec 2026', false));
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
    expect(screen.queryByText(/27 Nov 2026/)).toBeNull();
    expect(screen.queryByText(/3 Dec 2026/)).toBeNull();
    expect(screen.getByText('Today, 5 Dec 2026')).toBeOnTheScreen();
  });

  it('lets the member pick a plan day from a list, or start from scratch counting toward nothing', async () => {
    await renderKit(<WorkoutStartScreen />);
    fireEvent.press(screen.getByText('Push day'));
    expect(screen.getByText('Counts toward')).toBeOnTheScreen();
    mockMember = trainMember({ data: { programmes: [P], occurrences: [] } });
    await renderKit(<WorkoutStartScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Start from scratch'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Empty workout');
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
    expect(radio('Today, 5 Dec 2026', true)).toBeOnTheScreen();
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

  it('says there is no programme yet, and still offers a scratch workout', async () => {
    mockMember = trainMember();
    await renderKit(<WorkoutStartScreen />);
    expect(screen.getByText('No programme yet')).toBeOnTheScreen();
    expect(screen.getByText('Start from scratch')).toBeOnTheScreen();
  });

  it('offers Resume, not a second start, while a workout is in progress', async () => {
    mockMember = trainMember({ data: { programmes: [P], sessions: [live] } });
    await renderKit(<WorkoutStartScreen />);
    expect(screen.queryByText('Start from scratch')).toBeNull();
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
    expect(screen.getByText('Push day')).toBeOnTheScreen();
    expect(screen.getByText(/2 sets/)).toBeOnTheScreen();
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
      fireEvent.press(screen.getByText('Confirm'));
    });
    expect(mockMember.store.finishWorkout).toHaveBeenCalledWith(live.id, false);
  });
  it('discards after confirming, and only offers Discard when nothing was logged', async () => {
    mockMember = trainMember({ data: { sessions: [{ ...live, sets: [] }] } });
    await renderKit(<TrainScreen />);
    expect(screen.queryByText('Finish workout')).toBeNull();
    fireEvent.press(screen.getByText('Discard workout'));
    await act(async () => {
      fireEvent.press(screen.getByText('Confirm'));
    });
    expect(mockMember.store.finishWorkout).toHaveBeenCalledWith(live.id, true);
  });
  it('shows a failed finish with a support reference and keeps the card', async () => {
    mockMember.store.finishWorkout.mockRejectedValueOnce(new Error('x'));
    await renderKit(<TrainScreen />);
    fireEvent.press(screen.getByText('Finish workout'));
    await act(async () => {
      fireEvent.press(screen.getByText('Confirm'));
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
    fireEvent.press(screen.getByText('Start a workout'));
    expect(mockPush).toHaveBeenCalledWith('/workout-start');
  });

  it('leads with today’s planned day and starts it through the Counts toward step', async () => {
    await renderKit(<TrainScreen />);
    expect(screen.getByText('Next up')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Start Push day'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/workout-start',
      params: { occurrenceId: tue.id },
    });
  });
  it('links to programmes, the exercise library, the schedule and history', async () => {
    await renderKit(<TrainScreen />);
    for (const [label, path] of [
      ['Programmes', '/programmes'],
      ['Exercise library', '/exercises'],
      ['Schedule', '/schedule'],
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
    expect(screen.getByText('Pull day')).toBeOnTheScreen();
  });
  it('welcomes a new member with a way to start, and never invents a plan', async () => {
    mockMember = trainMember();
    await renderKit(<TrainScreen />);
    expect(screen.getByText('No programmes yet')).toBeOnTheScreen();
    expect(screen.queryByText('Next up')).toBeNull();
    fireEvent.press(screen.getByText('Start a workout'));
    expect(mockPush).toHaveBeenCalledWith('/workout-start');
  });
  it('keeps the hub under an offline banner', async () => {
    mockMember = trainMember({ offline: true, lastLoadedAt: LOADED_AT, data: { programmes: [P] } });
    await renderKit(<TrainScreen />);
    expect(screen.getByText(/Last updated/)).toBeOnTheScreen();
    expect(screen.getByText('Programmes')).toBeOnTheScreen();
  });
});
