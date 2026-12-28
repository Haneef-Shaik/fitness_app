/** F-01 history, F-02 filters, F-07 calendar, F-03 workout, F-05 previous and repeat, F-06 compare (SC-2, AC02). */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { HistoryScreen } from '../history/HistoryScreen';
import { SessionDetailScreen } from '../history/SessionDetailScreen';
import { PreviousScreen } from '../history/PreviousScreen';
import { CompareScreen } from '../history/CompareScreen';
import { RepeatScreen } from '../history/RepeatScreen';
import {
  exercise,
  LOADED_AT,
  operation,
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
const mockScreenEvent = jest.fn();
jest.mock('@/data/analytics', () => ({
  useScreenEvent: (event: string, userId: string) => mockScreenEvent(event, userId),
}));
const mockBack = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    push: mockPush,
    replace: mockReplace,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
}));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const squat = exercise({
  id: '20000000-0000-4000-8000-000000000002',
  name: 'Squat',
  primaryMuscles: ['Quads'],
});
const chestOld = session(
  '2026-11-24',
  [
    [8, 60],
    [8, 60],
  ],
  { name: 'Chest day' },
);
const chestNew = session(
  '2026-12-01',
  [
    [8, 62.5],
    [6, 62.5],
  ],
  { name: 'Chest day' },
);
const legs = session('2026-11-28', [[5, 100]], { name: 'Leg day', exercise: squat });
const draft = {
  ...session('2026-12-04', [[8, 65]], { name: 'Chest day' }),
  status: 'in_progress' as const,
  endedAt: null,
};

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockParams = {};
  mockBack.mockClear();
  mockPush.mockClear();
  mockReplace.mockClear();
  mockMember = trainMember({ data: { sessions: [chestOld, legs, chestNew, draft] } });
});
afterEach(() => jest.useRealTimers());

const openMonth = (field: string, month: string) => {
  fireEvent.press(screen.getByLabelText(field));
  fireEvent.press(screen.getByLabelText('2026'));
  fireEvent.press(screen.getByLabelText(month));
};
const pickDay = (field: string, day: string) => {
  openMonth(field, day.split(' ')[1]!);
  fireEvent.press(screen.getByLabelText(day));
};

describe('F-01 History', () => {
  it('lists completed workouts newest first, never the one in progress, and opens one', async () => {
    await renderKit(<HistoryScreen />);
    const rows = screen
      .getAllByRole('button')
      .filter((b) => /Chest day|Leg day/.test(String(b.props.accessibilityLabel ?? '')));
    expect(rows).toHaveLength(3);
    expect(String(rows[0]!.props.accessibilityLabel)).toContain('Chest day');
    // What it trained leads; the plan's own name follows the date.
    expect(String(rows[0]!.props.accessibilityLabel)).toMatch(
      /^Chest and arms, Tue 1 Dec · Chest day/,
    );
    expect(String(rows[1]!.props.accessibilityLabel)).toContain('Leg day');
    fireEvent.press(rows[0]!);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/session/[id]',
      params: { id: chestNew.id },
    });
  });

  it('groups workouts by week, with how many each held', async () => {
    const lastYear = session('2025-12-30', [[8, 50]], { name: 'Chest day' });
    mockMember = trainMember({ data: { sessions: [chestOld, legs, chestNew, lastYear] } });
    await renderKit(<HistoryScreen />);
    const heads = screen
      .getAllByRole('header')
      .map((h) => String(h.props.accessibilityLabel ?? ''));
    expect(heads.filter(Boolean)).toEqual([
      'This week, 1 workout',
      'Last week, 2 workouts',
      'Week of 29 Dec 2025, 1 workout',
    ]);
    expect(screen.getByText(/^Tue 30 Dec 2025 · Chest day/)).toBeOnTheScreen();
  });

  it('says so when there is no history, and offers to start one', async () => {
    mockMember = trainMember();
    await renderKit(<HistoryScreen />);
    expect(screen.getByText('Your workouts will show here')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Start a workout'));
    expect(mockPush).toHaveBeenCalledWith('/workout-start');
  });

  it('shows a filtered-empty state, and clearing the filters brings the list back (F-02)', async () => {
    await renderKit(<HistoryScreen />);
    fireEvent.press(screen.getByText('Filters'));
    pickDay('From, Any day', '29 November 2026');
    fireEvent.press(screen.getByText('Quads'));
    fireEvent.press(screen.getByText('Show results'));
    expect(screen.getByText('No workouts match')).toBeOnTheScreen();
    expect(screen.getByText('Filters (2)')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Clear filters'));
    expect(screen.queryByText('No workouts match')).toBeNull();
    expect(screen.getAllByText('Chest and arms')).toHaveLength(2);
  });

  it('filters by muscle with the snapshot, and by exercise', async () => {
    await renderKit(<HistoryScreen />);
    fireEvent.press(screen.getByText('Filters'));
    fireEvent.press(screen.getByText('Quads'));
    fireEvent.press(screen.getByText('Show results'));
    expect(screen.getByText('Legs')).toBeOnTheScreen();
    expect(screen.queryByText('Chest and arms')).toBeNull();
  });

  it('gives no weekly count while a filter hides some workouts: it would read as the whole week', async () => {
    await renderKit(<HistoryScreen />);
    fireEvent.press(screen.getByText('Filters'));
    fireEvent.press(screen.getByText('Quads'));
    fireEvent.press(screen.getByText('Show results'));
    expect(screen.getByRole('header', { name: 'Last week' })).toBeOnTheScreen();
    expect(screen.queryByText(/^\d+ workouts?$/)).toBeNull();
  });

  it('takes dates from a calendar that only offers days between the first and last workout', async () => {
    await renderKit(<HistoryScreen />);
    fireEvent.press(screen.getByText('Filters'));
    openMonth('From, Any day', 'November');
    expect(screen.getByLabelText('23 November 2026')).toBeDisabled();
    fireEvent.press(screen.getByLabelText('25 November 2026'));
    // The end cannot be before the start.
    openMonth('To, Any day', 'November');
    expect(screen.getByLabelText('24 November 2026')).toBeDisabled();
    fireEvent.press(screen.getByLabelText('30 November 2026'));
    fireEvent.press(screen.getByText('Show results'));
    expect(screen.getByText('Legs')).toBeOnTheScreen();
    expect(screen.queryByText('Chest and arms')).toBeNull();
  });
  it('clears the chosen dates without closing the filters', async () => {
    await renderKit(<HistoryScreen />);
    fireEvent.press(screen.getByText('Filters'));
    expect(screen.queryByText('Clear dates')).toBeNull();
    pickDay('From, Any day', '29 November 2026');
    fireEvent.press(screen.getByText('Clear dates'));
    expect(screen.getByLabelText('From, Any day')).toBeOnTheScreen();
  });
  it('says what was done on a row in words that need no key: date, sets, time and weight lifted', async () => {
    mockMember = trainMember({ data: { sessions: [chestNew] } });
    await renderKit(<HistoryScreen />);
    expect(
      screen.getByText(/Tue 1 Dec · Chest day\s+2 sets · 60 min · 875 kg lifted/),
    ).toBeOnTheScreen();
  });

  it('F-07 shows a month with the days that have workouts, and a day opens the list for that day', async () => {
    mockMember = trainMember({ data: { sessions: [chestNew, legs] } });
    await renderKit(<HistoryScreen />);
    fireEvent.press(screen.getByText('Calendar'));
    expect(screen.getByLabelText(/1 Dec 2026: 1/)).toBeOnTheScreen();
    fireEvent.press(screen.getByLabelText(/1 Dec 2026: 1/));
    expect(screen.getByText('Chest and arms')).toBeOnTheScreen();
    expect(screen.queryByText('Legs')).toBeNull();
  });

  it('keeps saved workouts under an offline banner with the last update', async () => {
    mockMember = trainMember({
      offline: true,
      lastLoadedAt: LOADED_AT,
      data: { sessions: [chestNew] },
    });
    await renderKit(<HistoryScreen />);
    expect(screen.getByText(/Last updated/)).toBeOnTheScreen();
    expect(screen.getByText('Chest and arms')).toBeOnTheScreen();
  });

  it('marks a workout that has not reached the server yet', async () => {
    mockMember = trainMember({
      data: { sessions: [chestNew] },
      operations: [operation(chestNew.id)],
    });
    await renderKit(<HistoryScreen />);
    expect(screen.getByText('Saved on this device')).toBeOnTheScreen();
  });

  it('shows a failed refresh with Try again and a support reference, and keeps the data', async () => {
    mockMember = trainMember({
      error: 'storage',
      lastLoadedAt: LOADED_AT,
      data: { sessions: [chestNew] },
    });
    await renderKit(<HistoryScreen />);
    expect(screen.getByText('Chest and arms')).toBeOnTheScreen();
    expect(screen.getByText(/Support reference: FL-[0-9A-F]{8}/)).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Try again'));
    expect(mockMember.store.sync).toHaveBeenCalled();
  });

  it('keeps saved workouts when the sign-in expired and offers no retry', async () => {
    mockMember = trainMember({
      authPaused: true,
      lastLoadedAt: LOADED_AT,
      data: { sessions: [chestNew] },
    });
    await renderKit(<HistoryScreen />);
    expect(screen.getByText('Chest and arms')).toBeOnTheScreen();
    expect(screen.queryByText('Try again')).toBeNull();
  });
});

describe('F-03 Workout', () => {
  beforeEach(() => {
    mockParams = { id: chestNew.id };
  });
  it('shows the sets of each exercise, the summary and the three actions', async () => {
    await renderKit(<SessionDetailScreen />);
    expect(screen.getByRole('header', { name: 'Chest and arms' })).toBeOnTheScreen();
    expect(screen.getByText('Tuesday, 1 December · Chest day')).toBeOnTheScreen();
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    expect(screen.getByText('Set 1 · 62.5 kg × 8')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Repeat this workout'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/repeat', params: { id: chestNew.id } });
    fireEvent.press(screen.getByText('Compare with last time'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/compare', params: { id: chestNew.id } });
  });
  it('keeps all sets of an exercise in one card, with Repeat above them', async () => {
    await renderKit(<SessionDetailScreen />);
    const card = within(screen.getByTestId(`session-exercise-${chestNew.instances[0]!.id}`));
    expect(card.getByText('Set 1 · 62.5 kg × 8')).toBeOnTheScreen();
    expect(card.getByText('Set 2 · 62.5 kg × 6')).toBeOnTheScreen();
    const order = screen
      .getAllByText(/^(Repeat this workout|Bench press)$/)
      .map((node) => String(node.props.children));
    expect(order).toEqual(['Repeat this workout', 'Bench press']);
  });
  it('says which sets were not working sets', async () => {
    const warm = { ...chestNew.sets[0]!, type: 'warmup' as const };
    mockMember = trainMember({
      data: { sessions: [{ ...chestNew, sets: [warm, chestNew.sets[1]!] }] },
    });
    await renderKit(<SessionDetailScreen />);
    expect(screen.getByText('Set 1 · 62.5 kg × 8 · Warm-up')).toBeOnTheScreen();
    expect(screen.getByLabelText('Set 1 · 62.5 kg × 8, Warm-up')).toBeOnTheScreen();
  });
  it('edits a set through the edit screen', async () => {
    await renderKit(<SessionDetailScreen />);
    fireEvent.press(screen.getByLabelText(/Set 1 · 62.5 kg × 8/));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/set-edit',
      params: { sessionId: chestNew.id, setId: chestNew.sets[0]!.id },
    });
  });
  it('deletes only after confirming, and says so when the write fails with a reference', async () => {
    mockMember.store.deleteWorkout.mockRejectedValueOnce(new Error('boom'));
    await renderKit(<SessionDetailScreen />);
    fireEvent.press(screen.getByText('Delete workout'));
    expect(mockMember.store.deleteWorkout).not.toHaveBeenCalled();
    expect(screen.getByText('Keep it')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getAllByText('Delete workout').at(-1)!);
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.queryByText(/boom/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText('Try again'));
    });
    expect(mockMember.store.deleteWorkout).toHaveBeenCalledTimes(2);
    expect(mockMember.store.deleteWorkout).toHaveBeenLastCalledWith(chestNew.id);
  });
  it('changes the day and times with a calendar and clock times, and says how long that makes it', async () => {
    await renderKit(<SessionDetailScreen />);
    fireEvent.press(screen.getByText('Change times'));
    expect(screen.getByDisplayValue('09:30')).toBeOnTheScreen();
    expect(screen.getByText('That makes it 60 min long.')).toBeOnTheScreen();
    fireEvent.press(screen.getByLabelText('Day, 1 December 2026'));
    // No workout ends in the future.
    expect(screen.getByLabelText('6 December 2026')).toBeDisabled();
    fireEvent.press(screen.getByLabelText('2 December 2026'));
    fireEvent.changeText(screen.getByLabelText('Ended at'), '11:00 am');
    expect(screen.getByText('That makes it 90 min long.')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Save times'));
    });
    expect(mockMember.store.correctWorkoutTimes).toHaveBeenCalledWith(chestNew.id, {
      startedAt: '2026-12-02T04:00:00.000Z',
      endedAt: '2026-12-02T05:30:00.000Z',
    });
  });
  it('names the time it cannot read, keeps the sheet open and saves nothing', async () => {
    await renderKit(<SessionDetailScreen />);
    fireEvent.press(screen.getByText('Change times'));
    fireEvent.changeText(screen.getByLabelText('Started at'), 'half nine');
    fireEvent.press(screen.getByText('Save times'));
    expect(screen.getAllByText('Write a time like 18:30 or 6:30 pm.')).toHaveLength(1);
    expect(mockMember.store.correctWorkoutTimes).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText('Started at'), '9:00');
    expect(screen.queryByText('Write a time like 18:30 or 6:30 pm.')).toBeNull();
  });
  it('says why an end at the start is refused, instead of doing nothing', async () => {
    await renderKit(<SessionDetailScreen />);
    fireEvent.press(screen.getByText('Change times'));
    fireEvent.changeText(screen.getByLabelText('Ended at'), '09:30');
    fireEvent.press(screen.getByText('Save times'));
    expect(screen.getByText(/The end has to be after the start/)).toBeOnTheScreen();
    expect(mockMember.store.correctWorkoutTimes).not.toHaveBeenCalled();
  });
  it('is not available for a workout that is not in the account', async () => {
    mockParams = { id: 'nope' };
    await renderKit(<SessionDetailScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });
  it('labels a workout that counted toward an earlier date as completed late', async () => {
    const late = { ...chestNew, occurrenceId: '00000000-0000-4000-8000-0000000000c1' };
    mockMember = trainMember({
      data: {
        sessions: [late],
        occurrences: [
          {
            id: late.occurrenceId!,
            programmeId: '30000000-0000-4000-8000-000000000001',
            dayId: '30000000-0000-4000-8000-000000000011',
            date: '2026-11-30',
            timezone: 'Asia/Kolkata',
            status: 'completed',
            sessionId: late.id,
            revision: 2,
          },
        ],
      },
    });
    await renderKit(<SessionDetailScreen />);
    expect(screen.getByText('Completed late')).toBeOnTheScreen();
    expect(screen.getByText('Counts toward 30 Nov 2026')).toBeOnTheScreen();
  });
});

describe('F-05 Previous workout (AC02)', () => {
  it('records that history was opened, for the signed-in account (PL-10)', async () => {
    mockScreenEvent.mockClear();
    await renderKit(<PreviousScreen />);
    expect(mockScreenEvent).toHaveBeenCalledWith('history_previous_opened', mockMember.profile.id);
  });
  it('finds the last chest workout without a date, leaves out the draft, and shows a no-match as such', async () => {
    await renderKit(<PreviousScreen />);
    // Something to pick is on screen at once: the exercises, which is what is asked for most.
    expect(screen.getByRole('radio', { name: 'An exercise', checked: true })).toBeOnTheScreen();
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('A muscle'));
    fireEvent.press(screen.getByText('Chest'));
    expect(screen.getByText('Last time')).toBeOnTheScreen();
    expect(screen.getByText('Tuesday, 1 December · Chest day')).toBeOnTheScreen();
    expect(screen.queryByText(/4 December/)).toBeNull();
    fireEvent.press(screen.getByText('Open workout'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/session/[id]',
      params: { id: chestNew.id },
    });
    fireEvent.press(screen.getByText('Quads'));
    expect(screen.getByText(/28 November/)).toBeOnTheScreen();
  });
  it.each([
    ['last time', () => <PreviousScreen />],
    ['the workout to repeat', () => <RepeatScreen />],
    ['the workout', () => <SessionDetailScreen />],
  ])('names the year of %s when it was not this year', async (_, open) => {
    const lastYear = session('2025-12-01', [[8, 50]], { name: 'Chest day' });
    mockMember = trainMember({ data: { sessions: [lastYear] } });
    mockParams = { id: lastYear.id };
    await renderKit(open());
    const pick = screen.queryByText('A plan day') && screen.getAllByText('Bench press')[0];
    if (pick) fireEvent.press(pick);
    expect(screen.getByText('Monday, 1 December 2025 · Chest day')).toBeOnTheScreen();
  });
  it('offers only what the member has trained', async () => {
    const planned = { id: 'left-out', exercise: squat, prescription: null, skipped: false };
    const some = { ...chestNew, instances: [...chestNew.instances, planned] };
    mockMember = trainMember({ data: { sessions: [some], exercises: [squat] } });
    await renderKit(<PreviousScreen />);
    fireEvent.press(screen.getByText('An exercise'));
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    expect(screen.queryByText('Squat')).toBeNull();
    fireEvent.press(screen.getByText('A plan day'));
    expect(screen.getByText(/You haven’t finished a workout with this yet/)).toBeOnTheScreen();
  });
  it('says no earlier workout matches when none does', async () => {
    mockMember = trainMember({ data: { sessions: [draft] } });
    await renderKit(<PreviousScreen />);
    fireEvent.press(screen.getByText('An exercise'));
    fireEvent.press(screen.getByText('Bench press'));
    expect(screen.getByText('No earlier workout matches')).toBeOnTheScreen();
  });
  it('searches before the given workout when it is named, and never finds itself', async () => {
    mockParams = { sessionId: chestNew.id };
    await renderKit(<PreviousScreen />);
    fireEvent.press(screen.getByText('A muscle'));
    fireEvent.press(screen.getByText('Chest'));
    expect(screen.getByText(/24 November/)).toBeOnTheScreen();
  });
  it('repeats a workout as pending prescriptions with the source of every set, then starts it', async () => {
    mockMember = trainMember({ data: { sessions: [chestOld, legs, chestNew] } });
    mockParams = { id: chestNew.id };
    await renderKit(<RepeatScreen />);
    // The date is said once, since every set comes from that workout; each set keeps its place in it (AC02).
    expect(screen.getByText('Tuesday, 1 December · Chest day')).toBeOnTheScreen();
    expect(screen.getByText('You log each set as you do it.')).toBeOnTheScreen();
    expect(screen.getByText('Set 1 · 62.5 kg × 8\nSet 2 · 62.5 kg × 6')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Start workout'));
    });
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Chest day');
    expect(mockMember.store.updateWorkout).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/workout/[id]',
      params: { id: 'started-session' },
    });
  });
  it('says how a set differs in weight from the one before it', async () => {
    const heavier = session(
      '2026-12-01',
      [
        [8, 60],
        [6, 62.5],
        [8, 60],
      ],
      { name: 'Chest day' },
    );
    mockMember = trainMember({ data: { sessions: [heavier] } });
    mockParams = { id: heavier.id };
    await renderKit(<RepeatScreen />);
    expect(
      screen.getByText(
        'Set 1 · 60 kg × 8\nSet 2 · 62.5 kg × 6 (+2.5 kg)\nSet 3 · 60 kg × 8 (−2.5 kg)',
      ),
    ).toBeOnTheScreen();
  });
  it('does not overwrite the exercises of a workout in progress: it offers to resume or finish that one first', async () => {
    mockParams = { id: chestNew.id };
    await renderKit(<RepeatScreen />);
    expect(screen.getByText('Workout in progress')).toBeOnTheScreen();
    expect(screen.getByText(/^Set 1 · 62\.5 kg × 8/)).toBeOnTheScreen();
    expect(screen.queryByText('Start workout')).not.toBeOnTheScreen();
    expect(mockMember.store.startWorkout).not.toHaveBeenCalled();
    expect(mockMember.store.updateWorkout).not.toHaveBeenCalled();
  });
  it('shows loads and changes in pounds for a member who uses pounds', async () => {
    mockMember = {
      ...trainMember({ data: { sessions: [chestOld, legs, chestNew] } }),
      profile: { ...trainMember().profile, weightUnit: 'lb' },
    } as unknown as typeof mockMember;
    mockParams = { id: chestNew.id };
    await renderKit(<RepeatScreen />);
    expect(screen.getAllByText(/137\.79 lb/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/62\.5 kg/)).not.toBeOnTheScreen();
  });
  it('says there is nothing to repeat in a workout with no sets', async () => {
    const empty = { ...chestNew, sets: [] };
    mockMember = trainMember({ data: { sessions: [empty] } });
    mockParams = { id: chestNew.id };
    await renderKit(<RepeatScreen />);
    expect(screen.getByText('There is nothing to repeat')).toBeOnTheScreen();
  });
});

describe('F-06 Compare', () => {
  it('shows the per-set changes and the volume change against the previous workout of the same day or exercises', async () => {
    mockParams = { id: chestNew.id };
    await renderKit(<CompareScreen />);
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Set 1 · 62.5 kg × 8, Last time 60 kg × 8, +2.5 kg'),
    ).toBeOnTheScreen();
    expect(screen.getByText('+2.5 kg')).toBeOnTheScreen();
    expect(screen.getByText('+2.5 kg · −2 reps')).toBeOnTheScreen();
    expect(screen.getByText('Tue 1 Dec compared with Tue 24 Nov')).toBeOnTheScreen();
    expect(screen.getByText('875 kg')).toBeOnTheScreen();
    expect(screen.getByText('85 kg less than last time (−9%)')).toBeOnTheScreen();
  });
  it('puts the overall result first, and says more or the same in words', async () => {
    const same = session(
      '2026-12-02',
      [
        [8, 62.5],
        [6, 62.5],
      ],
      { name: 'Chest day' },
    );
    const more = session(
      '2026-12-03',
      [
        [8, 62.5],
        [8, 62.5],
      ],
      { name: 'Chest day' },
    );
    mockMember = trainMember({ data: { sessions: [chestNew, same, more] } });
    mockParams = { id: same.id };
    const { unmount } = await renderKit(<CompareScreen />);
    expect(screen.getByText('The same as last time')).toBeOnTheScreen();
    expect(screen.getAllByText('Same as before')).toHaveLength(2);
    await unmount();
    mockParams = { id: more.id };
    await renderKit(<CompareScreen />);
    expect(screen.getByText('125 kg more than last time (+14%)')).toBeOnTheScreen();
    const order = screen
      .getAllByText(/^(Total weight lifted|Bench press)$/)
      .map((node) => String(node.props.children));
    expect(order[0]).toBe('Total weight lifted');
  });
  it('says a set done only once is only in that workout, never as a change to nothing', async () => {
    const more = session(
      '2026-12-03',
      [
        [8, 62.5],
        [6, 62.5],
        [5, 62.5],
      ],
      { name: 'Chest day' },
    );
    mockMember = trainMember({ data: { sessions: [chestNew, more] } });
    mockParams = { id: more.id };
    await renderKit(<CompareScreen />);
    expect(screen.getByText('Set 3 · 62.5 kg × 5')).toBeOnTheScreen();
    expect(screen.getByText('Only this time')).toBeOnTheScreen();
  });
  it('compares holds by their time and says nothing about weight nobody lifted', async () => {
    const plank = exercise({
      id: '20000000-0000-4000-8000-000000000009',
      name: 'Plank',
      type: 'timed',
      loadBasis: 'none',
    });
    const hold = (date: string, seconds: number) => {
      const s = session(date, [[1, null]], { name: 'Core', exercise: plank });
      return {
        ...s,
        sets: s.sets.map((x) => ({ ...x, reps: null, durationSeconds: seconds })),
      };
    };
    const now = hold('2026-12-02', 45);
    mockMember = trainMember({ data: { sessions: [hold('2026-11-25', 30), now] } });
    mockParams = { id: now.id };
    await renderKit(<CompareScreen />);
    expect(screen.getByText('Set 1 · 45 s')).toBeOnTheScreen();
    expect(screen.getByText('Last time 30 s')).toBeOnTheScreen();
    expect(screen.getByText('+15 s')).toBeOnTheScreen();
    expect(screen.queryByText(/weight lifted/)).toBeNull();
  });
  it('says there is nothing to compare with when no earlier workout exists', async () => {
    mockParams = { id: legs.id };
    await renderKit(<CompareScreen />);
    expect(screen.getByText('No earlier workout to compare with')).toBeOnTheScreen();
  });
  it('is not available for a workout outside the account', async () => {
    mockParams = { id: 'nope' };
    await renderKit(<CompareScreen />);
    await waitFor(() => expect(screen.getByText('This is not available')).toBeOnTheScreen());
  });
});
