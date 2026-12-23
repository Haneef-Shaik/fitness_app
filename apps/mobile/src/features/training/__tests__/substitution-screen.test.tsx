/** AP-11: the swap screen suggests substitutes, says why each fits, and waits for the member to choose (E-05). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ExerciseLibraryScreen } from '../library/ExerciseLibraryScreen';
import { MOVEMENT_BY_ID, type Movement } from '../substitution/movements.generated';
import { exercise, session, trainMember, type TrainMember } from './train-fixtures';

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
  randomUUID: () => `00000000-0000-4000-8000-${String(9500 + mockUuidCount++).padStart(12, '0')}`,
}));
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
}));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const idsOf = (movement: Movement) =>
  Object.entries(MOVEMENT_BY_ID)
    .filter(([, m]) => m === movement)
    .map(([id]) => id);
const press = idsOf('push_horizontal');
const isolation = idsOf('isolation_upper');
const chest = { primaryMuscles: ['Chest', 'Triceps'] };

const bench = exercise({ id: press[0]!, name: 'Barbell bench press', ...chest });
const dumbbell = exercise({
  id: press[1]!,
  name: 'Dumbbell bench press',
  equipment: 'Dumbbells',
  ...chest,
});
const pushUp = exercise({ id: press[2]!, name: 'Push-up', equipment: 'Bodyweight', ...chest });
const incline = exercise({ id: press[3]!, name: 'Incline barbell press', ...chest });
const pushdown = exercise({
  id: isolation[0]!,
  name: 'Cable pushdown',
  equipment: 'Cable machine',
  primaryMuscles: ['Triceps'],
});
const own = exercise({
  id: '30000000-0000-4000-8000-000000000001',
  name: 'My press',
  equipment: 'Machine',
  ownerId: '00000000-0000-4000-8000-0000000000aa',
  ...chest,
});
const library = [bench, dumbbell, pushUp, incline, pushdown, own];

const INSTANCE = '50000000-0000-4000-8000-000000000001';
const live = (current = bench, performed = true) => {
  const base = session('2026-12-05', performed ? [[8, 60]] : [], { status: 'in_progress' });
  return {
    ...base,
    instances: [{ id: INSTANCE, exercise: current, prescription: null, skipped: false }],
    sets: base.sets.map((s) => ({ ...s, instanceId: INSTANCE })),
  };
};
let workout = live();
function swapping(
  current = bench,
  { performed = true, exercises = library, past = [] as ReturnType<typeof session>[] } = {},
) {
  workout = live(current, performed);
  mockParams = { sessionId: workout.id, swapInstanceId: INSTANCE };
  mockMember = trainMember({ data: { exercises, sessions: [workout, ...past] } });
}
const chip = (name: string) => screen.getByRole('checkbox', { name });
const offered = () =>
  screen.queryAllByTestId('substitute-name').map((n) => n.props.children as string);
const toggle = async (name: string) => {
  await act(async () => {
    fireEvent.press(chip(name));
  });
};

beforeEach(() => swapping());
afterEach(() => setCurrentLocale('en'));

describe('substitute suggestions on the swap screen', () => {
  it('offers the same movement on equipment that is free, says why, and changes nothing until asked', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    expect(offered()).toEqual(['Dumbbell bench press', 'Push-up']);
    expect(screen.getAllByText('Same movement: Horizontal push')).toHaveLength(2);
    expect(screen.getAllByText('Works Chest, Triceps')).toHaveLength(2);
    expect(screen.getByText('Dumbbells instead of Barbell')).toBeOnTheScreen();
    expect(screen.getByText('Bodyweight instead of Barbell')).toBeOnTheScreen();
    expect(screen.getAllByText(t('subFresh'))).toHaveLength(2);
    expect(screen.getAllByText(t('subTop'))).toHaveLength(1);
    expect(chip('Barbell').props.accessibilityState).toMatchObject({ checked: false });
    expect(mockMember.store.updateWorkout).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('swaps to the suggestion the member picks and returns to the workout', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: tf('subUse', { name: 'Push-up' }) }));
    });
    expect(mockMember.store.updateWorkout).toHaveBeenCalledTimes(1);
    const change = mockMember.store.updateWorkout.mock.calls[0]![1] as (
      s: typeof workout,
    ) => typeof workout;
    const next = change(workout);
    expect(next.instances.map((i) => [i.exercise.name, i.skipped])).toEqual([
      ['Barbell bench press', true],
      ['Push-up', false],
    ]);
    expect(next.sets).toEqual(workout.sets);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('does not change under the member when the unused exercise is replaced as the screen closes', async () => {
    swapping(bench, { performed: false });
    const chosen = { ...workout.instances[0]!, id: 'fresh', exercise: pushUp };
    const after = trainMember({
      data: { exercises: library, sessions: [{ ...workout, instances: [chosen] }] },
    });
    mockMember.store.updateWorkout.mockImplementationOnce(async () => {
      mockMember = after;
    });
    await renderKit(<ExerciseLibraryScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: tf('subUse', { name: 'Push-up' }) }));
    });
    // Any later render of the screen reads the changed workout; opening the library causes one.
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: t('subBrowse') }));
    });
    expect(mockMember).toBe(after);
    expect(screen.getByText(tf('subTitle', { name: bench.name }))).toBeOnTheScreen();
  });

  it('takes one choice: a second press while the screen closes does nothing', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    const use = () =>
      act(async () => {
        fireEvent.press(screen.getByRole('button', { name: tf('subUse', { name: 'Push-up' }) }));
      });
    await use();
    await use();
    expect(mockMember.store.updateWorkout).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('does not count a deleted set as performed', async () => {
    const deleted = workout.sets.map((s) => ({ ...s, deletedAt: s.performedAt }));
    mockMember = trainMember({
      data: { exercises: library, sessions: [{ ...workout, sets: deleted }] },
    });
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText(tf('subReplaces', { name: bench.name }))).toBeOnTheScreen();
  });

  it("shows the last figures in the member's unit", async () => {
    swapping(bench, { past: [session('2026-11-30', [[10, 20]], { exercise: dumbbell })] });
    mockMember = { ...mockMember, profile: { ...mockMember.profile, weightUnit: 'lb' as 'kg' } };
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText(/Your last: [\d.]+ lb × 10 on 30 Nov/)).toBeOnTheScreen();
  });

  it('says what happens to the sets already logged, and when there are none', async () => {
    const kept = await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText(/Kept under Barbell bench press: 1 set\./)).toBeOnTheScreen();
    await kept.unmount();
    swapping(bench, { performed: false });
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText(tf('subReplaces', { name: bench.name }))).toBeOnTheScreen();
  });

  it('brings back the busy equipment, and drops one the member turns off', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    await toggle('Barbell');
    expect(offered()).toContain('Incline barbell press');
    expect(screen.getByText('Same equipment: Barbell')).toBeOnTheScreen();
    await toggle('Dumbbells');
    expect(offered()).not.toContain('Dumbbell bench press');
  });

  it('widens to other movements only when the member says so, and says they differ', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    expect(offered()).not.toContain('Cable pushdown');
    await toggle(t('subSameMovement'));
    expect(offered()).toContain('Cable pushdown');
    expect(screen.getByText('Different movement: Upper-body isolation')).toBeOnTheScreen();
    expect(screen.getByText(t('subWhyUnrecorded'))).toBeOnTheScreen();
  });

  it('narrows to the muscles kept selected, and never to none', async () => {
    await renderKit(<ExerciseLibraryScreen />);
    await toggle(t('subSameMovement'));
    await toggle('Chest');
    expect(screen.getAllByText('Works Triceps').length).toBeGreaterThan(1);
    expect(screen.queryByText('Works Chest, Triceps')).toBeNull();
    await toggle('Triceps');
    expect(chip('Triceps').props.accessibilityState).toMatchObject({ checked: true });
    expect(offered().length).toBeGreaterThan(0);
  });

  it("shows each suggestion's own last figures, not the replaced exercise's", async () => {
    const past = [
      session('2026-11-30', [[10, 22.5]], { exercise: dumbbell }),
      session('2026-11-29', [[5, 100]], { exercise: bench }),
    ];
    swapping(bench, { past });
    await renderKit(<ExerciseLibraryScreen />);
    expect(
      screen.getByText(tf('subLast', { value: '22.5 kg × 10', date: '30 Nov' })),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/100 kg/)).toBeNull();
  });

  it('says plainly when the movement of the exercise is not recorded', async () => {
    swapping(own);
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText(tf('subNoMovement', { name: 'My press' }))).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox', { name: t('subSameMovement') })).toBeNull();
    expect(screen.getAllByText('Movement: Horizontal push').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Same movement:/)).toBeNull();
  });

  it('explains an empty result and keeps the whole library within reach', async () => {
    swapping(bench, { exercises: [bench, incline] });
    await renderKit(<ExerciseLibraryScreen />);
    expect(offered()).toEqual([]);
    expect(screen.getByText(t('subNoneTitle'))).toBeOnTheScreen();
    expect(screen.getByText(t('subNoneMovement'))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: t('subBrowse') }));
    });
    expect(screen.getByText('Incline barbell press')).toBeOnTheScreen();
  });

  it('shows the first four and the rest on request', async () => {
    const many = press
      .slice(4, 10)
      .map((id, i) => exercise({ id, name: `Press ${i}`, equipment: 'Machine', ...chest }));
    swapping(bench, { exercises: [bench, ...many] });
    await renderKit(<ExerciseLibraryScreen />);
    expect(offered()).toHaveLength(4);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: t('subMore') }));
    });
    expect(offered()).toHaveLength(6);
    expect(screen.queryByRole('button', { name: t('subMore') })).toBeNull();
  });

  it('keeps the screen and shows a reference when the swap cannot be saved', async () => {
    mockMember.store.updateWorkout.mockRejectedValueOnce(new Error('Workout is not active'));
    await renderKit(<ExerciseLibraryScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: tf('subUse', { name: 'Push-up' }) }));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('reads in Hindi', async () => {
    setCurrentLocale('hi');
    await renderKit(<ExerciseLibraryScreen />);
    expect(screen.getByText(tf('subTitle', { name: bench.name }))).toBeOnTheScreen();
    expect(screen.getByText('सुझाए गए विकल्प')).toBeOnTheScreen();
    expect(screen.getAllByText('वही मूवमेंट: आगे की ओर धकेलना')).toHaveLength(2);
  });
});
