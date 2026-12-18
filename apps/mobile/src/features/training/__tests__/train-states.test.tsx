/**
 * PRD 19.3 for every Train screen, in one table: saved content stays under an offline banner, a refresh that failed shows
 * Try again with a support reference, an expired sign-in keeps the content and offers no retry that would only pause again,
 * and a record that is not the member's says so without showing it. Each screen's own data, empty and write-error states are
 * in its own test file.
 */
import type { ReactElement } from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { TrainScreen } from '../TrainScreen';
import { PlatesScreen } from '../PlatesScreen';
import { EditSetScreen } from '../EditSetScreen';
import { HistoryScreen } from '../history/HistoryScreen';
import { SessionDetailScreen } from '../history/SessionDetailScreen';
import { SessionEditScreen } from '../history/SessionEditScreen';
import { PreviousScreen } from '../history/PreviousScreen';
import { RepeatScreen } from '../history/RepeatScreen';
import { CompareScreen } from '../history/CompareScreen';
import { ExerciseLibraryScreen } from '../library/ExerciseLibraryScreen';
import { ExerciseDetailScreen } from '../library/ExerciseDetailScreen';
import { ExerciseEditorScreen } from '../library/ExerciseEditorScreen';
import { ProgrammesScreen } from '../programmes/ProgrammesScreen';
import { ProgrammeDetailScreen } from '../programmes/ProgrammeDetailScreen';
import { ProgrammeEditScreen } from '../programmes/ProgrammeEditScreen';
import { ScheduleScreen } from '../schedule/ScheduleScreen';
import { WorkoutStartScreen } from '../start/WorkoutStartScreen';
import {
  exercise,
  LOADED_AT,
  OWNER,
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
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn() }),
}));
jest.mock('@/data/api', () => ({ scheduleProgramme: jest.fn() }));
jest.mock('../library/exercise-commands', () => ({
  saveExercise: jest.fn(),
  archiveExercise: jest.fn(),
}));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const mine = exercise({
  id: '20000000-0000-4000-8000-000000000009',
  name: 'My fly',
  ownerId: OWNER,
});
const done = session('2026-12-01', [[8, 60]], { name: 'Chest day' });
const earlier = session('2026-11-24', [[8, 55]], { name: 'Chest day' });
const P = programme();
const data = { sessions: [done, earlier], programmes: [P], exercises: [exercise(), mine] };

const screens: [string, ReactElement, Record<string, string>][] = [
  ['C-01 Train', <TrainScreen key="a" />, {}],
  ['E-01 Start', <WorkoutStartScreen key="b" />, {}],
  ['C-02 Programmes', <ProgrammesScreen key="c" />, {}],
  ['C-03 Programme', <ProgrammeDetailScreen key="d" />, { id: P.id }],
  ['C-04 Edit programme', <ProgrammeEditScreen key="e" />, { id: P.id }],
  ['C-08 Schedule', <ScheduleScreen key="f" />, {}],
  ['D-01 Library', <ExerciseLibraryScreen key="g" />, {}],
  ['D-02 Exercise', <ExerciseDetailScreen key="h" />, { id: mine.id }],
  ['D-03 Custom exercise', <ExerciseEditorScreen key="i" />, {}],
  ['E-12 Plates', <PlatesScreen key="j" />, {}],
  ['F-01 History', <HistoryScreen key="k" />, {}],
  ['F-03 Workout', <SessionDetailScreen key="l" />, { id: done.id }],
  ['F-04 Edit set', <EditSetScreen key="m" />, { sessionId: done.id, setId: done.sets[0]!.id }],
  ['F-04 Edit workout', <SessionEditScreen key="q" />, { id: done.id }],
  ['F-05 Previous', <PreviousScreen key="n" />, {}],
  ['F-05 Repeat', <RepeatScreen key="o" />, { id: done.id }],
  ['F-06 Compare', <CompareScreen key="p" />, { id: done.id }],
];

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockParams = {};
});
afterEach(() => jest.useRealTimers());

describe.each(screens)('%s', (_name, element, params) => {
  it('stays on screen under an offline banner with Last updated', async () => {
    mockMember = trainMember({ offline: true, lastLoadedAt: LOADED_AT, data });
    mockParams = params;
    await renderKit(element);
    expect(screen.getByText(/Showing saved data\. Last updated/)).toBeOnTheScreen();
    expect(screen.queryByText('This is not available')).toBeNull();
  });
  it('shows a failed refresh with Try again and a support reference that carries no error text', async () => {
    mockMember = trainMember({ error: 'disk full: /private/path', lastLoadedAt: LOADED_AT, data });
    mockParams = params;
    await renderKit(element);
    expect(screen.getByText(/Support reference: FL-[0-9A-F]{8}/)).toBeOnTheScreen();
    expect(screen.queryByText(/disk full|private/)).toBeNull();
    fireEvent.press(screen.getByText('Try again'));
    expect(mockMember.store.sync).toHaveBeenCalled();
  });
  it('keeps the content and offers no retry when the sign-in expired', async () => {
    mockMember = trainMember({ authPaused: true, lastLoadedAt: LOADED_AT, data });
    mockParams = params;
    await renderKit(element);
    expect(screen.getByText('Couldn’t refresh')).toBeOnTheScreen();
    expect(screen.queryByText('Try again')).toBeNull();
  });
});

describe('a record that is not the member’s', () => {
  it.each([
    ['F-03 Workout', <SessionDetailScreen key="a" />],
    ['F-04 Edit set', <EditSetScreen key="b" />],
    ['F-04 Edit workout', <SessionEditScreen key="r" />],
    ['F-05 Repeat', <RepeatScreen key="c" />],
    ['F-06 Compare', <CompareScreen key="d" />],
    ['C-03 Programme', <ProgrammeDetailScreen key="e" />],
    ['C-04 Edit programme', <ProgrammeEditScreen key="f" />],
    ['D-02 Exercise', <ExerciseDetailScreen key="g" />],
    ['D-03 Custom exercise', <ExerciseEditorScreen key="h" />],
    ['E-01 Start', <WorkoutStartScreen key="i" />],
  ] as [string, ReactElement][])('%s shows nothing of it', async (_n, element) => {
    mockMember = trainMember({ data });
    mockParams = { id: 'someone-elses', sessionId: 'x', setId: 'y', occurrenceId: 'z' };
    await renderKit(element);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });
});
