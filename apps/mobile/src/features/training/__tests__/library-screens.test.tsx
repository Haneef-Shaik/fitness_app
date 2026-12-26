/** D-01 library, D-02 detail, D-03 custom exercise, D-04 muscles, E-05 add and swap (SC-2, AC15 exercise part). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { t as copy } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ExerciseLibraryScreen } from '../library/ExerciseLibraryScreen';
import { ExerciseDetailScreen } from '../library/ExerciseDetailScreen';
import { ExerciseEditorScreen } from '../library/ExerciseEditorScreen';
import {
  exercise,
  LOADED_AT,
  OWNER,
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
let mockUuidCount = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(9000 + mockUuidCount++).padStart(12, '0')}`,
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
const mockSave = jest.fn(async (..._a: unknown[]) => {});
const mockArchive = jest.fn(async (..._a: unknown[]) => {});
jest.mock('../library/exercise-commands', () => ({
  saveExercise: (...a: unknown[]) => mockSave(...a),
  archiveExercise: (...a: unknown[]) => mockArchive(...a),
}));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const bench = exercise({ aliases: ['Flat press'] });
const squat = exercise({
  id: '20000000-0000-4000-8000-000000000002',
  name: 'Squat',
  equipment: 'Barbell',
  primaryMuscles: ['Quads'],
  secondaryMuscles: ['Glutes'],
});
const row = exercise({
  id: '20000000-0000-4000-8000-000000000003',
  name: 'Cable row',
  equipment: 'Cable',
  primaryMuscles: ['Back'],
});
const mine = exercise({
  id: '20000000-0000-4000-8000-000000000004',
  version: 2,
  name: 'My fly',
  equipment: 'Cable',
  primaryMuscles: ['Chest'],
  ownerId: OWNER,
});
const old = exercise({
  id: '20000000-0000-4000-8000-000000000005',
  name: 'Old curl',
  equipment: 'Dumbbell',
  primaryMuscles: ['Biceps'],
  ownerId: OWNER,
  archived: true,
});
const live = {
  ...session('2026-12-05', [], { name: 'Push day' }),
  status: 'in_progress' as const,
  endedAt: null,
};

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  [mockBack, mockPush, mockReplace, mockSave, mockArchive].forEach((m) => m.mockClear());
  mockParams = {};
  mockMember = trainMember({
    data: {
      exercises: [bench, squat, row, mine, { ...mine, version: 1, name: 'My fly (old)' }, old],
    },
  });
});
afterEach(() => jest.useRealTimers());

describe('D-01 Exercise library', () => {
  it('lists the latest version of each exercise, hides archived ones, and opens one', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    expect(screen.getByText('My fly')).toBeOnTheScreen();
    expect(screen.queryByText('My fly (old)')).toBeNull();
    expect(screen.queryByText('Old curl')).toBeNull();
    fireEvent.press(screen.getByText('Squat'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/exercise-detail',
      params: { id: squat.id },
    });
  });
  it('opens with the exercises logged last, each listed once, until something is searched or filtered', async () => {
    mockMember = trainMember({
      data: {
        exercises: [bench, squat, row],
        sessions: [
          session('2026-11-28', [[8, 60]]),
          session('2026-12-01', [[8, 60]], { exercise: row }),
        ],
      },
    });
    await renderKit(<ExerciseLibraryScreen />);
    const wanted = [
      'Your recent exercises',
      'All other exercises',
      'Cable row',
      'Bench press',
      'Squat',
    ];
    const order = () =>
      screen
        .getAllByText(new RegExp(`^(${wanted.join('|')})$`))
        .map((node) => String(node.props.children));
    expect(order()).toEqual([
      'Your recent exercises',
      'Cable row',
      'Bench press',
      'All other exercises',
      'Squat',
    ]);
    fireEvent.changeText(screen.getByLabelText('Search exercises'), 'bench');
    expect(order()).toEqual(['Bench press']);
    fireEvent.changeText(screen.getByLabelText('Search exercises'), '');
    fireEvent.press(screen.getByLabelText('Legs'));
    expect(order()).toEqual(['Squat']);
  });
  it('shows a member with no history the plain list, with no headings', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.queryByText('Your recent exercises')).toBeNull();
    expect(screen.queryByText('All other exercises')).toBeNull();
  });
  it('searches names and aliases without caring about case', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    fireEvent.changeText(screen.getByLabelText('Search exercises'), 'FLAT');
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    expect(screen.queryByText('Squat')).toBeNull();
  });
  const openFilters = () => fireEvent.press(screen.getByLabelText(/^Filters/));
  it('shows one row of body parts, not a wall of every equipment and muscle', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    for (const part of ['All', 'Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core'])
      expect(screen.getByRole('checkbox', { name: part })).toBeOnTheScreen();
    expect(screen.queryByLabelText('Barbell')).toBeNull();
    expect(screen.queryByLabelText('Quads')).toBeNull();
  });
  it('narrows by body part, and the same chip or All brings everything back', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    fireEvent.press(screen.getByLabelText('Legs'));
    expect(screen.getByText('Squat')).toBeOnTheScreen();
    expect(screen.queryByText('Bench press')).toBeNull();
    fireEvent.press(screen.getByRole('checkbox', { name: 'Back' })); // the header has a Back too
    expect(screen.getByText('Cable row')).toBeOnTheScreen();
    expect(screen.queryByText('Squat')).toBeNull();
    fireEvent.press(screen.getByRole('checkbox', { name: 'Back' })); // the header has a Back too
    expect(screen.getByText('Squat')).toBeOnTheScreen();
    fireEvent.press(screen.getByLabelText('Arms'));
    fireEvent.press(screen.getByLabelText('All'));
    expect(screen.getByText('Squat')).toBeOnTheScreen();
  });
  it('combines the sheet filters with AND, says nothing matches, and clears', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    openFilters();
    fireEvent.press(screen.getByLabelText('Cable'));
    fireEvent.press(screen.getByLabelText('Quads'));
    fireEvent.press(screen.getByLabelText('Close'));
    expect(screen.queryByText('Squat')).toBeNull();
    expect(screen.getByText('No exercises match your search.')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Clear filters'));
    expect(screen.getByText('Squat')).toBeOnTheScreen();
  });
  it('keeps a chosen filter visible beside the body parts, and removes it from there', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    openFilters();
    fireEvent.press(screen.getByLabelText('Cable'));
    fireEvent.press(screen.getByText('Show 2 exercises'));
    expect(screen.getByLabelText('Filters, 1 on')).toBeOnTheScreen();
    expect(screen.queryByText('Squat')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Remove filter: Cable' }));
    expect(screen.getByText('Squat')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Remove filter: Cable')).toBeNull();
  });
  it('leaves a muscle that a body-part chip already names out of the sheet', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    openFilters();
    expect(screen.getByLabelText('Quads')).toBeOnTheScreen();
    // One "Chest" and one "Back": the chips in the row, not a second copy among the sheet's muscles.
    expect(screen.getAllByRole('checkbox', { name: 'Chest' })).toHaveLength(1);
    expect(screen.getAllByRole('checkbox', { name: 'Back' })).toHaveLength(1);
  });
  it('marks All only when nothing narrows the list, and All clears what does', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    const all = () => screen.getByRole('checkbox', { name: 'All' });
    expect(all().props.accessibilityState).toMatchObject({ checked: true });
    openFilters();
    fireEvent.press(screen.getByLabelText('Cable'));
    fireEvent.press(screen.getByLabelText('Close'));
    expect(all().props.accessibilityState).toMatchObject({ checked: false });
    fireEvent.press(all());
    expect(screen.getByText('Squat')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Remove filter: Cable')).toBeNull();
  });
  it('shows archived exercises on request, so they can be restored', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    openFilters();
    fireEvent.press(screen.getByLabelText('Show archived'));
    fireEvent.press(screen.getByLabelText('Close'));
    expect(screen.getByText('Old curl')).toBeOnTheScreen();
  });
  it('adds a custom exercise from the header, not from under a long list', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    fireEvent.press(screen.getByLabelText('New'));
    expect(mockPush).toHaveBeenCalledWith('/exercise-new');
    expect(screen.queryByText('Custom exercise')).toBeNull();
  });
  it('welcomes an empty library with a way to add one', async () => {
    mockMember = trainMember();
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText('No exercises yet')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Custom exercise'));
    expect(mockPush).toHaveBeenCalledWith('/exercise-new');
  });
  it('keeps the library under an offline banner', async () => {
    mockMember = trainMember({
      offline: true,
      lastLoadedAt: LOADED_AT,
      data: { exercises: [bench] },
    });
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText(/Last updated/)).toBeOnTheScreen();
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
  });
});

describe('E-05 Add and swap while logging', () => {
  beforeEach(() => {
    mockMember = trainMember({ data: { exercises: [bench, squat], sessions: [live] } });
  });
  it('adds the chosen exercise to the workout as an unplanned exercise, then goes back', async () => {
    mockParams = { sessionId: live.id };
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText('Add exercise')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Squat'));
    });
    expect(mockMember.store.updateWorkout).toHaveBeenCalledWith(live.id, expect.any(Function));
    const change = mockMember.store.updateWorkout.mock.calls[0]![1] as (
      s: typeof live,
    ) => typeof live;
    const next = change(live);
    expect(next.instances.at(-1)).toMatchObject({
      prescription: null,
      skipped: false,
      exercise: { name: 'Squat' },
    });
    expect(mockBack).toHaveBeenCalled();
  });
  it('swaps an exercise that has no performed sets in place, and keeps the performed sets of one that has', async () => {
    const instance = {
      id: '50000000-0000-4000-8000-000000000001',
      exercise: bench,
      prescription: null,
      skipped: false,
    };
    const withSet = {
      ...live,
      instances: [instance],
      sets: [
        {
          id: 's1',
          mutationId: 'm1',
          instanceId: instance.id,
          reps: 8,
          loadKg: 60,
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          rir: null,
          type: 'working' as const,
          notes: '',
          performedAt: '2026-12-05T05:30:00Z',
          revision: 1,
          deletedAt: null,
        },
      ],
    };
    mockParams = { sessionId: live.id, swapInstanceId: instance.id };
    mockMember = trainMember({ data: { exercises: [bench, squat], sessions: [withSet] } });
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText('Swap exercise')).toBeOnTheScreen();
    // AP-11: suggestions come first; the whole library is one press away.
    await act(async () => {
      fireEvent.press(screen.getByText('Browse all exercises'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Squat'));
    });
    const change = mockMember.store.updateWorkout.mock.calls[0]![1] as (
      s: typeof withSet,
    ) => typeof withSet;
    const kept = change(withSet);
    expect(kept.instances.map((i) => [i.exercise.name, i.skipped])).toEqual([
      ['Bench press', true],
      ['Squat', false],
    ]);
    expect(kept.sets).toHaveLength(1);
    const empty = change({ ...withSet, sets: [] });
    expect(empty.instances.map((i) => i.exercise.name)).toEqual(['Squat']);
  });
  it('hands a chosen exercise back to the programme editor through a draft', async () => {
    mockParams = { selectionKey: 'key-1' };
    await renderKit(<ExerciseLibraryScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Squat'));
    });
    expect(mockMember.store.saveDraft).toHaveBeenCalledWith('key-1', squat);
    expect(mockBack).toHaveBeenCalled();
  });
  it('shows a failed add with a reference and keeps the library', async () => {
    mockParams = { sessionId: live.id };
    mockMember.store.updateWorkout.mockRejectedValueOnce(new Error('Workout is not active'));
    await renderKit(<ExerciseLibraryScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Squat'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.queryByText(/not active/)).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('D-02 Exercise detail', () => {
  it('shows equipment, muscles, the load basis in words and instructions, and the member’s best', async () => {
    mockParams = { id: bench.id };
    mockMember = trainMember({
      data: {
        exercises: [{ ...bench, instructions: 'Lie flat. Press up.' }],
        sessions: [session('2026-12-01', [[8, 60]])],
      },
    });
    await renderKit(<ExerciseDetailScreen />);
    expect(screen.getByText('Lie flat. Press up.')).toBeOnTheScreen();
    expect(screen.getByText('Chest')).toBeOnTheScreen();
    expect(screen.getByText(/Your best.*76 kg/)).toBeOnTheScreen();
    expect(screen.queryByText('Edit')).toBeNull();
    expect(
      screen.getByText('This exercise comes with the app, so it can’t be edited.'),
    ).toBeOnTheScreen();
  });
  it.each([
    ['the version it shows', 3, 105],
    ['the newest version with records when that one has none', 4, 105],
  ])('takes the best and the progress link from %s', async (_what, version, load) => {
    const at = (v: number) => ({ ...bench, version: v });
    mockParams = { id: bench.id };
    mockMember = trainMember({
      data: {
        exercises: [at(version)],
        sessions: [
          session('2026-11-01', [[1, 60]], { exercise: at(1) }),
          session('2026-11-08', [[1, 80]], { exercise: at(2) }),
          session('2026-12-01', [[1, load]], { exercise: at(3) }),
        ],
      },
    });
    await renderKit(<ExerciseDetailScreen />);
    expect(screen.getByText(/Your best.*108.5 kg/)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: copy('trainDetailProgress') }));
    expect(mockPush).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ lift: `${bench.id}:3:total` }),
      }),
    );
  });
  it('converts the member’s best to pounds, not only its label', async () => {
    mockParams = { id: bench.id };
    const base = trainMember({
      data: { exercises: [bench], sessions: [session('2026-12-01', [[8, 60]])] },
    });
    mockMember = { ...base, profile: { ...base.profile, weightUnit: 'lb' } };
    await renderKit(<ExerciseDetailScreen />);
    expect(screen.getByText(/167.6 lb/)).toBeOnTheScreen();
  });
  it('lets the member edit and archive their own exercise, archiving only after confirming', async () => {
    mockParams = { id: mine.id };
    await renderKit(<ExerciseDetailScreen />);
    fireEvent.press(screen.getByText('Edit'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/exercise-new', params: { id: mine.id } });
    fireEvent.press(screen.getByText('Manage'));
    fireEvent.press(screen.getByText('Archive'));
    expect(mockArchive).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByText('Confirm'));
    });
    expect(mockArchive).toHaveBeenCalledWith(
      expect.objectContaining({ id: mine.id }),
      OWNER,
      true,
      { operationId: expect.any(String) },
    );
  });
  it('is not available for an exercise that is not in the library', async () => {
    mockParams = { id: 'nope' };
    await renderKit(<ExerciseDetailScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });
});

describe('D-03 and D-04 Custom exercise', () => {
  it('needs a name, equipment and a muscle, and warns about a similar name without blocking it', async () => {
    await renderKit(<ExerciseEditorScreen />);
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('Give the exercise a name.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Exercise name'), 'bench PRESS');
    expect(
      screen.getByText(
        'You already have an exercise called “Bench press”. You can still save this one.',
      ),
    ).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Equipment'), 'Barbell');
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('Choose at least one main muscle.')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Choose muscles'));
    fireEvent.press(screen.getByText('Chest'));
    fireEvent.press(screen.getByText('Done'));
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'bench PRESS',
        equipment: 'Barbell',
        primaryMuscles: ['Chest'],
        multiplier: 1,
      }),
      OWNER,
      { baseRevision: 0, operationId: expect.any(String) },
    );
    expect(mockBack).toHaveBeenCalled();
  });
  it('says everything that is missing at once', async () => {
    await renderKit(<ExerciseEditorScreen />);
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('Give the exercise a name.')).toBeOnTheScreen();
    expect(screen.getByText(copy('trainEditorEquipmentNeeded'))).toBeOnTheScreen();
    expect(screen.getByText('Choose at least one main muscle.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Exercise name'), 'Landmine press');
    expect(screen.queryByText('Give the exercise a name.')).toBeNull();
    expect(screen.getByText(copy('trainEditorEquipmentNeeded'))).toBeOnTheScreen();
    expect(mockSave).not.toHaveBeenCalled();
  });
  it('saves a per-hand exercise with the multiplier 2, and an edit as the next version from the one it was made from', async () => {
    mockParams = { id: mine.id };
    await renderKit(<ExerciseEditorScreen />);
    expect(screen.getByDisplayValue('My fly')).toBeOnTheScreen();
    fireEvent.press(screen.getByLabelText('Per hand'));
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: mine.id, loadBasis: 'per_hand', multiplier: 2 }),
      OWNER,
      { baseRevision: 2, operationId: expect.any(String) },
    );
  });
  it('keeps the input and the operation id when the save fails, and retries with the same id', async () => {
    mockParams = { id: mine.id };
    mockSave.mockRejectedValueOnce(new Error('Exercise changed; review the current version'));
    await renderKit(<ExerciseEditorScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.getByDisplayValue('My fly')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Try again'));
    });
    expect(mockSave).toHaveBeenCalledTimes(2);
    expect(mockSave.mock.calls[1]![2]).toEqual(mockSave.mock.calls[0]![2]);
  });
  it('sends an edited form as a new request, not as a replay of the one that failed', async () => {
    mockParams = { id: mine.id };
    mockSave.mockRejectedValueOnce(new Error('offline'));
    await renderKit(<ExerciseEditorScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    fireEvent.changeText(screen.getByLabelText('Exercise name'), 'My fly, heavier');
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(mockSave).toHaveBeenCalledTimes(2);
    expect(mockSave.mock.calls[1]![2]).not.toEqual(mockSave.mock.calls[0]![2]);
  });
  it('says what is too long instead of failing, and sends nothing', async () => {
    mockParams = { id: mine.id };
    await renderKit(<ExerciseEditorScreen />);
    fireEvent.changeText(screen.getByLabelText('Exercise name'), 'x'.repeat(101));
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText(/Something is too long/)).toBeOnTheScreen();
    expect(mockSave).not.toHaveBeenCalled();
  });
  it('will not edit a catalogue exercise', async () => {
    mockParams = { id: bench.id };
    await renderKit(<ExerciseEditorScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });
});
