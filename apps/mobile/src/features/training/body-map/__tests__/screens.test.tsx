/** AP-4 box 1: D-02, G-05 and E-08 each show the body map with its text equivalent. */
import { screen } from '@testing-library/react-native';
import { AnalyticsViewScreen } from '@/features/progress/AnalyticsViewScreen';
import { setCurrentLocale } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ExerciseDetailScreen } from '../../library/ExerciseDetailScreen';
import { WorkoutComplete } from '../../logger/WorkoutComplete';
import {
  exercise,
  session,
  set,
  trainMember,
  type TrainMember,
} from '../../__tests__/train-fixtures';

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

const bench = exercise({ primaryMuscles: ['Chest'], secondaryMuscles: ['Triceps'] });
const curl = exercise({
  id: '20000000-0000-4000-8000-000000000009',
  name: 'Curl',
  primaryMuscles: ['Biceps'],
  secondaryMuscles: ['Forearms'],
});
const imageLabel = () => screen.getByRole('image').props.accessibilityLabel as string;

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockParams = {};
  mockMember = trainMember();
});
afterEach(() => setCurrentLocale('en'));

describe('D-02 body map', () => {
  it('lights the main and secondary muscles and says both in words', async () => {
    mockParams = { id: bench.id };
    mockMember = trainMember({ data: { exercises: [bench] } });
    await renderKit(<ExerciseDetailScreen />);
    expect(imageLabel()).toBe('Muscle map. Main muscles: Chest. Also worked: Triceps.');
    expect(screen.getByTestId('body-map-front:chest-lit-3')).toBeTruthy();
    expect(screen.getByTestId('body-map-back:triceps-lit-1')).toBeTruthy();
    // The names stay visible as they were, and the key says what the two strengths mean.
    expect(screen.getByText('Chest')).toBeTruthy();
    expect(screen.getByText('Main')).toBeTruthy();
    expect(screen.getByText('Also worked')).toBeTruthy();
  });

  it('is in Hindi around the muscle names', async () => {
    setCurrentLocale('hi');
    mockParams = { id: bench.id };
    mockMember = trainMember({ data: { exercises: [bench] } });
    await renderKit(<ExerciseDetailScreen />);
    expect(imageLabel()).toBe(
      'मांसपेशी नक्शा। मुख्य मांसपेशियाँ: Chest। साथ में काम करने वाली: Triceps।',
    );
  });
});

describe('G-05 body map', () => {
  const day = (date: string, ex: typeof bench, count: number) =>
    session(
      date,
      Array.from({ length: count }, () => [8, 60] as const),
      { exercise: ex },
    );

  it('shades by working sets in the range and lists each muscle’s sets in words', async () => {
    mockMember = trainMember({
      data: { sessions: [day('2026-12-01', bench, 6), day('2026-12-02', curl, 2)] },
    });
    mockParams = { view: 'balance' };
    await renderKit(<AnalyticsViewScreen />);
    expect(imageLabel()).toBe('Muscle map of the sets you did. Biceps: 2 sets. Chest: 6 sets.');
    expect(screen.getByTestId('body-map-front:chest-lit-3')).toBeTruthy();
    expect(screen.getByTestId('body-map-front:biceps-lit-1')).toBeTruthy();
    // Secondary muscles are not counted in a period (PRD 8.2), so they stay unlit.
    expect(screen.queryByTestId(/body-map-back:triceps-lit/)).toBeNull();
    expect(
      screen.getByText(
        'The stronger the colour, the more sets that muscle did in this period. Warm-ups aren’t counted.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Most sets')).toBeTruthy();
    expect(screen.getByText('Fewest')).toBeTruthy();
  });

  it('says an unknown muscle in words, and shows no shading note without a diagram', async () => {
    const grip = exercise({ id: 'grip', primaryMuscles: ['Grip'] });
    mockMember = trainMember({
      data: { sessions: [day('2026-12-01', bench, 3), day('2026-12-02', grip, 2)] },
    });
    mockParams = { view: 'balance' };
    const view = await renderKit(<AnalyticsViewScreen />);
    expect(imageLabel()).toContain('Not drawn on the diagram: Grip.');
    view.unmount();
    mockMember = trainMember({ data: { sessions: [day('2026-12-02', grip, 2)] } });
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByText('Not drawn on the diagram: Grip.')).toBeTruthy();
    expect(screen.queryByText(/The stronger the colour/)).toBeNull();
  });

  it('leaves out work outside the range', async () => {
    mockMember = trainMember({
      data: { sessions: [day('2026-12-01', bench, 3), day('2026-09-01', curl, 3)] },
    });
    mockParams = { view: 'balance' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.queryByTestId(/body-map-front:biceps-lit/)).toBeNull();
    expect(screen.getByTestId('body-map-front:chest-lit-3')).toBeTruthy();
  });

  it('has no map when the range has no finished workout', async () => {
    mockMember = trainMember();
    mockParams = { view: 'balance' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.queryByRole('image')).toBeNull();
  });
});

describe('E-08 body map', () => {
  const finished = (types: readonly ('working' | 'warmup')[]) => {
    const base = session('2026-12-05', [], { exercise: bench });
    const second = { ...base.instances[0]!, id: 'second', exercise: curl };
    return {
      ...base,
      instances: [...base.instances, second],
      sets: types.map((type, i) =>
        set(i === 0 ? base.instances[0]!.id : 'second', 8, 60, { type }),
      ),
    };
  };
  const show = (workout: ReturnType<typeof finished>) =>
    renderKit(
      <WorkoutComplete
        workout={workout}
        sessions={[workout]}
        unit="kg"
        onDone={jest.fn()}
        onEditSet={jest.fn()}
        onDelete={jest.fn()}
      />,
    );

  it('shows the muscles of the exercises that were worked, on the map and in words', async () => {
    await show(finished(['working', 'warmup']));
    expect(imageLabel()).toBe('Muscle map. Main muscles: Chest. Also worked: Triceps.');
    expect(screen.getByTestId('body-map-front:chest-lit-3')).toBeTruthy();
    expect(screen.queryByTestId(/body-map-front:biceps-lit/)).toBeNull();
    expect(screen.getByText('Muscles worked')).toBeTruthy();
    expect(screen.getByText('Main muscles: Chest.')).toBeTruthy();
    expect(screen.getByText('Also worked: Triceps.')).toBeTruthy();
  });

  it('has no map or heading when only warm-ups were logged', async () => {
    await show(finished(['warmup']));
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.queryByText('Muscles worked')).toBeNull();
  });
});
