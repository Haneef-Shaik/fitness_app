/** AP-2.relink: move a finished workout to another planned day from its page: data, empty, offline, pending, conflict, rejected (PRD 6.3, 20). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { RelinkRefusedError } from '@/data/member-store-relink';
import { setCurrentLocale } from '@/lib/i18n';
import { iconNames, renderKit } from '@/ui/__tests__/kit-harness';
import { SessionDetailScreen } from '../history/SessionDetailScreen';
import { occurrence, programme, session, trainMember, type TrainMember } from './train-fixtures';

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
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
}));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

// A workout done on Tuesday 1 December 2026 (09:30 in Kolkata); the tests' clock is Saturday 5 December.
const DAY = '30000000-0000-4000-8000-000000000011';
const PLAN = '30000000-0000-4000-8000-000000000001';
const plan = programme({
  days: [{ id: DAY, name: 'Push day', notes: '', weekdays: [1], exercises: [] }],
});
const nov26 = occurrence('2026-11-26', { status: 'missed' });
const nov30 = occurrence('2026-11-30', { status: 'missed' });
const nov24 = occurrence('2026-11-23', { status: 'missed' }); // eight days before the workout: out of the window
const dec2 = occurrence('2026-12-02', { status: 'pending' }); // after the workout: never offered
const cancelled = occurrence('2026-11-30', {
  status: 'cancelled',
  dayId: '30000000-0000-4000-8000-000000000012',
});
const taken = occurrence('2026-11-29', { status: 'completed', sessionId: 'someone-else' });
const workout = (over: Partial<ReturnType<typeof session>> = {}) =>
  session('2026-12-01', [[8, 62.5]], { name: 'Chest day', programmeId: PLAN, dayId: DAY, ...over });
const relinkOp = (
  status: 'pending' | 'conflict' | 'rejected',
  entityId: string,
  occurrenceId: string,
  error: string | null = null,
) => ({
  id: '00000000-0000-4000-8000-0000000007a1',
  ownerId: '00000000-0000-4000-8000-0000000000aa',
  entityId,
  kind: 'session.relink' as const,
  baseRevision: 1,
  payload: { occurrenceId, occurrenceRevision: 1 },
  createdAt: '2026-12-05T05:00:00Z',
  dependencies: [],
  attempts: status === 'pending' ? 0 : 1,
  status,
  error,
});
const open = async () => {
  await renderKit(<SessionDetailScreen />);
};
const tap = async (label: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByText(label));
  });
};

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  setCurrentLocale('en');
});
afterEach(() => jest.useRealTimers());

describe('data: the days a workout can move to, and what the move does', () => {
  const w = workout({ occurrenceId: nov30.id });
  beforeEach(() => {
    mockParams = { id: w.id };
    mockMember = trainMember({
      data: {
        sessions: [w],
        programmes: [plan],
        occurrences: [
          nov26,
          { ...nov30, status: 'completed', sessionId: w.id },
          nov24,
          dec2,
          cancelled,
          taken,
        ],
      },
    });
  });
  it('offers only free, uncancelled days inside the window, newest first, and says what it counts toward now', async () => {
    await open();
    await tap('Move to another day');
    expect(screen.getByText('Move this workout to another day')).toBeOnTheScreen();
    expect(screen.getByText('Counts toward Push day, Monday, 30 November')).toBeOnTheScreen();
    expect(screen.getByLabelText('Push day, Thursday, 26 November, Missed')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/23 November/)).toBeNull();
    expect(screen.queryByLabelText(/2 December/)).toBeNull();
    expect(screen.queryByLabelText(/29 November/)).toBeNull();
    expect(screen.getByText('Days that already have a workout are not offered.')).toBeOnTheScreen();
    expect(screen.getByTestId('relink-confirm').props.accessibilityState.disabled).toBe(true);
  });
  it('previews both days and both weeks before confirming, then queues the move and syncs', async () => {
    await open();
    await tap('Move to another day');
    await tap('Push day, Thursday, 26 November, Missed');
    expect(screen.getByText('What changes')).toBeOnTheScreen();
    expect(
      screen.getByText('Push day, Monday, 30 November goes back to Missed.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Push day, Thursday, 26 November is marked done late.'),
    ).toBeOnTheScreen();
    // The workout leaves the week of 30 November and lands in the week of 23 November: both weeks are previewed.
    expect(
      screen.getByText('Week of 23 Nov to 29 Nov: 33% (1 of 3 days) to 67% (2 of 3 days)'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Week of 30 Nov to 6 Dec: 50% (1 of 2 days) to 0% (0 of 2 days)'),
    ).toBeOnTheScreen();
    expect(mockMember.store.relinkWorkout).not.toHaveBeenCalled();
    await tap('Move workout');
    expect(mockMember.store.relinkWorkout).toHaveBeenCalledWith(w.id, nov26.id);
    expect(mockMember.store.sync).toHaveBeenCalled();
    expect(screen.queryByText('Move this workout to another day')).toBeNull();
  });
  it('gives a workout with no day its first one', async () => {
    const free = workout();
    mockParams = { id: free.id };
    mockMember = trainMember({
      data: { sessions: [free], programmes: [plan], occurrences: [nov30] },
    });
    await open();
    await tap('Move to another day');
    expect(screen.getByText('Not counted toward a planned day yet')).toBeOnTheScreen();
    await tap('Push day, Monday, 30 November, Missed');
    expect(
      screen.getByText('Push day, Monday, 30 November is marked done late.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/goes back to/)).toBeNull();
  });
  it('shows a refusal the phone found, and keeps the sheet open with nothing queued', async () => {
    mockMember.store.relinkWorkout.mockRejectedValueOnce(new RelinkRefusedError('occupied'));
    await open();
    await tap('Move to another day');
    await tap('Push day, Thursday, 26 November, Missed');
    await tap('Move workout');
    expect(screen.getByTestId('relink-refused')).toBeOnTheScreen();
    expect(screen.getByText(/Nothing was overwritten/)).toBeOnTheScreen();
    expect(screen.getByText('Move this workout to another day')).toBeOnTheScreen();
  });
  it('says what failed in words with a support reference, never the error text, and can try again', async () => {
    mockMember.store.relinkWorkout.mockRejectedValueOnce(new Error('disk exploded'));
    await open();
    await tap('Move to another day');
    await tap('Push day, Thursday, 26 November, Missed');
    await tap('Move workout');
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.queryByText(/disk exploded/)).toBeNull();
    await tap('Try again');
    expect(mockMember.store.relinkWorkout).toHaveBeenCalledTimes(2);
  });
});

describe('empty: no day fits', () => {
  it('says why and keeps the confirm button off', async () => {
    const w = workout();
    mockParams = { id: w.id };
    mockMember = trainMember({
      data: { sessions: [w], programmes: [plan], occurrences: [nov24, dec2, cancelled] },
    });
    await open();
    await tap('Move to another day');
    expect(screen.getByText('No other day fits')).toBeOnTheScreen();
    expect(
      screen.getByText(/on the date of the workout or up to 7 days before it/),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('relink-confirm').props.accessibilityState.disabled).toBe(true);
  });
});

describe('offline: the move is kept on the phone', () => {
  it('says so before confirming, and still queues it', async () => {
    const w = workout();
    mockParams = { id: w.id };
    mockMember = trainMember({
      offline: true,
      data: { sessions: [w], programmes: [plan], occurrences: [nov30] },
    });
    await open();
    await tap('Move to another day');
    expect(screen.getByTestId('relink-offline')).toBeOnTheScreen();
    expect(
      screen.getByText(/saved on this phone and sent when you are back online/),
    ).toBeOnTheScreen();
    await tap('Push day, Monday, 30 November, Missed');
    await tap('Move workout');
    expect(mockMember.store.relinkWorkout).toHaveBeenCalledWith(w.id, nov30.id);
  });
  it('online it says it is sent now', async () => {
    const w = workout();
    mockParams = { id: w.id };
    mockMember = trainMember({ data: { sessions: [w], programmes: [plan], occurrences: [nov30] } });
    await open();
    await tap('Move to another day');
    expect(screen.queryByTestId('relink-offline')).toBeNull();
    expect(screen.getByText(/sent to your account now/)).toBeOnTheScreen();
  });
});

describe('pending: a move waiting to sync', () => {
  it('names the day it will count toward, hides the move button, and says it is kept when offline', async () => {
    const w = workout({ syncState: 'pending' });
    mockParams = { id: w.id };
    mockMember = trainMember({
      offline: true,
      data: {
        sessions: [w],
        programmes: [plan],
        occurrences: [{ ...nov30, status: 'completed', sessionId: w.id }],
      },
      operations: [relinkOp('pending', w.id, nov30.id)],
    });
    await open();
    expect(screen.getByText('Move not saved to your account yet')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'This workout will count toward Push day, Monday, 30 November once it reaches your account.',
      ),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('It is kept on this phone and goes when you are back online.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Move to another day')).toBeNull();
  });
});

describe('conflict: the day was taken or changed (the 409 choices)', () => {
  const setup = (error: string) => {
    const w = workout();
    mockParams = { id: w.id };
    mockMember = trainMember({
      data: { sessions: [w], programmes: [plan], occurrences: [nov30, nov26] },
      operations: [relinkOp('conflict', w.id, nov30.id, error)],
    });
    return w;
  };
  it('a taken day: nothing overwritten, and the member chooses', async () => {
    setup('That planned day already has a workout; review the choices');
    await open();
    expect(screen.getByText('That day already has a workout')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Nothing was overwritten. Choose another day, or keep this workout where it was.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Move to another day')).toBeNull();
    // A taken day is a warning (the member can fix it), not an error: its own icon says so as well as the words.
    expect(iconNames()).toContain('warning');
    expect(iconNames()).not.toContain('error');
    await tap('Keep it where it was');
    expect(mockMember.store.discardLocal).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-0000000007a1',
    );
  });
  it('choosing another day first lets go of the conflicted move, then opens the days', async () => {
    setup('That planned day already has a workout; review the choices');
    await open();
    await tap('Choose another day');
    expect(mockMember.store.discardLocal).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Move this workout to another day')).toBeOnTheScreen();
  });
  it('a plan that changed meanwhile has its own words', async () => {
    setup('The planned day changed; review the days');
    await open();
    expect(screen.getByText('Your plan changed since you looked')).toBeOnTheScreen();
    expect(screen.getByText(/changed somewhere else/)).toBeOnTheScreen();
  });
});

describe('rejected: a move that is not allowed', () => {
  it.each([
    ['A cancelled day cannot take a workout', 'That day was cancelled.'],
    [
      "The workout is outside that planned day's window",
      'A workout can only count toward a planned day on the date of the workout or up to 7 days before it.',
    ],
    ['The workout is already on that day', 'The workout is already on that day.'],
    ['Completed workout required', 'Only a finished workout can move to another day.'],
    ['Planned day not found', 'That day or workout is no longer there.'],
    ['Something nobody planned for', 'Your account could not take this move.'],
  ])('%s', async (server, shown) => {
    const w = workout();
    mockParams = { id: w.id };
    mockMember = trainMember({
      data: { sessions: [w], programmes: [plan], occurrences: [nov30] },
      operations: [relinkOp('rejected', w.id, nov30.id, server)],
    });
    await open();
    expect(screen.getByText('This move is not allowed')).toBeOnTheScreen();
    expect(iconNames()).toContain('error');
    expect(screen.getByText(shown)).toBeOnTheScreen();
    expect(screen.queryByText(server)).toBeNull();
    expect(screen.getByText('Choose another day')).toBeOnTheScreen();
    expect(screen.getByText('Keep it where it was')).toBeOnTheScreen();
  });
});

describe('Hindi', () => {
  it('the button, the days, the preview and the panels all read in Hindi', async () => {
    setCurrentLocale('hi');
    const w = workout({ occurrenceId: nov30.id });
    mockParams = { id: w.id };
    mockMember = trainMember({
      data: {
        sessions: [w],
        programmes: [plan],
        occurrences: [nov26, { ...nov30, status: 'completed', sessionId: w.id }],
      },
    });
    await open();
    await tap('दूसरे दिन पर ले जाएँ');
    expect(screen.getByText('इस वर्कआउट को दूसरे दिन पर ले जाएँ')).toBeOnTheScreen();
    expect(screen.getByText('ये दिन जिनमें यह वर्कआउट गिना जा सकता है')).toBeOnTheScreen();
    expect(screen.getByTestId('relink-confirm')).toBeOnTheScreen();
    expect(screen.queryByText('Move this workout to another day')).toBeNull();
  });
});
