/**
 * SC-3 attempt 2: J-03 writes keep one operation id per intended change, so a retry after a lost reply is replayed by the
 * server, never applied twice (PRD 19.3); and every text on the J-03 accent card uses the on-container ink.
 */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { renderKit, themeFor } from '@/ui/__tests__/kit-harness';
import { GoalDetailScreen } from '../GoalDetailScreen';
import { body, goal, memberFixture, session, TODAY, type MemberFixture } from './member-fixtures';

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
let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '0')}`,
}));
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn(), canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
let mockParams: Record<string, string> = {};
const mockSaveGoal = jest.fn(async (..._args: unknown[]) => {});
const mockDeleteGoal = jest.fn(async (..._args: unknown[]) => {});
jest.mock('@/data/api', () => ({
  saveGoal: (...args: unknown[]) => mockSaveGoal(...args),
  deleteGoal: (...args: unknown[]) => mockDeleteGoal(...args),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const lost = () => new Error('Network request failed');
const idOf = (call: unknown[] | undefined) =>
  (call?.[call.length - 1] as { operationId: string }).operationId;

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockUuid = 0;
  mockBack.mockClear();
  mockSaveGoal.mockReset().mockResolvedValue(undefined);
  mockDeleteGoal.mockReset().mockResolvedValue(undefined);
});
afterEach(() => jest.useRealTimers());

function open(g = goal({ revision: 2 }), data: Partial<MemberFixture['data']> = {}) {
  mockMember = memberFixture({ data: { goals: [g], ...data } });
  mockParams = { id: g.id };
  return renderKit(<GoalDetailScreen />);
}

describe('J-03 retries keep the operation id (PRD 19.3)', () => {
  it('a retried Pause after a lost reply sends the same operation id', async () => {
    mockSaveGoal.mockRejectedValueOnce(lost());
    await open();
    await act(async () => fireEvent.press(screen.getByText('Pause goal')));
    expect(
      screen.getByText(
        'No connection, so nothing was saved yet. What you typed is kept on this phone.',
      ),
    ).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Pause goal')));
    expect(mockSaveGoal).toHaveBeenCalledTimes(2);
    expect(idOf(mockSaveGoal.mock.calls[1])).toBe(idOf(mockSaveGoal.mock.calls[0]));
  });

  it('a new intent after a success gets a new operation id', async () => {
    await open();
    await act(async () => fireEvent.press(screen.getByText('Pause goal')));
    await act(async () => fireEvent.press(screen.getByText('Pause goal')));
    expect(idOf(mockSaveGoal.mock.calls[1])).not.toBe(idOf(mockSaveGoal.mock.calls[0]));
  });

  it('a retried Complete after a lost reply sends the same operation id', async () => {
    mockSaveGoal.mockRejectedValueOnce(lost());
    await open(goal({ revision: 4 }), { body: [body(TODAY, 74.5)] });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await act(async () => fireEvent.press(screen.getByText('Mark complete')));
      await act(async () => fireEvent.press(screen.getByText('Complete goal')));
    }
    expect(mockSaveGoal).toHaveBeenCalledTimes(2);
    expect(mockSaveGoal.mock.calls[1]![0]).toMatchObject({ status: 'completed' });
    expect(idOf(mockSaveGoal.mock.calls[1])).toBe(idOf(mockSaveGoal.mock.calls[0]));
  });

  it('a failed Pause followed by Mark complete sends completed under a new operation id', async () => {
    mockSaveGoal.mockRejectedValueOnce(lost());
    await open(goal({ revision: 4 }), { body: [body(TODAY, 74.5)] });
    await act(async () => fireEvent.press(screen.getByText('Pause goal')));
    await act(async () => fireEvent.press(screen.getByText('Mark complete')));
    await act(async () => fireEvent.press(screen.getByText('Complete goal')));
    expect(mockSaveGoal).toHaveBeenCalledTimes(2);
    expect(mockSaveGoal.mock.calls[0]![0]).toMatchObject({ status: 'paused' });
    expect(mockSaveGoal.mock.calls[1]![0]).toMatchObject({ status: 'completed' });
    expect(idOf(mockSaveGoal.mock.calls[1])).not.toBe(idOf(mockSaveGoal.mock.calls[0]));
  });

  it('a retried Delete after a lost reply sends the same operation id', async () => {
    mockDeleteGoal.mockRejectedValueOnce(lost());
    await open();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await act(async () => fireEvent.press(screen.getByText('Delete goal')));
      await act(async () => fireEvent.press(screen.getByText('Delete')));
    }
    expect(mockDeleteGoal).toHaveBeenCalledTimes(2);
    expect(idOf(mockDeleteGoal.mock.calls[1])).toBe(idOf(mockDeleteGoal.mock.calls[0]));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('Pause and Delete are different intents with different ids', async () => {
    mockSaveGoal.mockRejectedValueOnce(lost());
    await open();
    await act(async () => fireEvent.press(screen.getByText('Pause goal')));
    await act(async () => fireEvent.press(screen.getByText('Delete goal')));
    await act(async () => fireEvent.press(screen.getByText('Delete')));
    expect(idOf(mockDeleteGoal.mock.calls[0])).not.toBe(idOf(mockSaveGoal.mock.calls[0]));
  });

  it('a retried reference baseline resends the first cutoff with the same id (J-03a)', async () => {
    mockSaveGoal.mockRejectedValueOnce(lost());
    const g = goal({
      type: 'strength',
      metric: 'max_load',
      exerciseId: '20000000-0000-4000-8000-000000000001',
      exerciseVersion: 1,
      loadBasis: 'total',
      baseline: 80,
      baselineSetId: '00000000-0000-4000-8000-00000000dead',
      baselineCutoff: '2026-11-11T12:00:00Z',
      startDate: '2026-11-12',
      target: 100,
    });
    await open(g, { sessions: [session('2026-11-12', [[5, 90]])] });
    fireEvent.changeText(screen.getByLabelText('Or type your starting number (kg)'), '85');
    await act(async () => fireEvent.press(screen.getByText('Start from here')));
    act(() => jest.advanceTimersByTime(90_000));
    await act(async () => fireEvent.press(screen.getByText('Start from here')));
    const [first, second] = mockSaveGoal.mock.calls;
    expect(idOf(second)).toBe(idOf(first));
    expect((second![0] as { baselineCutoff: string }).baselineCutoff).toBe(
      (first![0] as { baselineCutoff: string }).baselineCutoff,
    );
  });
});

const strengthGoal = goal({
  name: 'Bench 100 kg',
  type: 'strength',
  metric: 'max_load',
  exerciseId: '20000000-0000-4000-8000-000000000001',
  exerciseVersion: 1,
  loadBasis: 'total',
  baseline: 80,
  baselineCutoff: '2026-11-11T12:00:00Z',
  startDate: '2026-11-12',
  deadline: '2026-11-30',
  target: 100,
});
const STATES = {
  progress: { goals: [goal()], body: [body(TODAY, 78)] },
  'not measured (no weight yet)': { goals: [goal()], body: [] },
  'no new measurement (J-03b), with a set outside the window': {
    goals: [strengthGoal],
    sessions: [session('2026-12-01', [[3, 100]])],
  },
} as const;

describe('J-03 accent card ink (Momentum contrast)', () => {
  it.each(
    (['dark', 'light'] as const).flatMap((scheme) =>
      Object.keys(STATES).map((state) => [scheme, state as keyof typeof STATES] as const),
    ),
  )(
    'every text on the goal state card uses onPrimaryContainer in %s, state %s',
    async (scheme, state) => {
      mockMember = memberFixture({ data: STATES[state] as never });
      mockParams = { id: mockMember.data.goals[0]!.id };
      await renderKit(<GoalDetailScreen />, { scheme });
      const ink = themeFor(scheme).colors.onPrimaryContainer;
      const card = screen.getByTestId('goal-state');
      const texts = within(card).queryAllByText(/.+/);
      expect(texts.length).toBeGreaterThan(1);
      for (const text of texts) expect(StyleSheet.flatten(text.props.style).color).toBe(ink);
    },
  );
});
