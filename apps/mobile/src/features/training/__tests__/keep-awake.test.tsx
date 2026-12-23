/** AP-5: opt-in keep-awake. Off unless the member turns it on, and held only while an active workout's logger is open. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { WorkoutScreen } from '../WorkoutScreen';
import { KEEP_AWAKE_KEY } from '../logger/use-keep-awake';
import { session, trainMember, type TrainMember } from './train-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
const mockStored = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStored.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStored.set(key, value);
  }),
}));
const mockActivate = jest.fn(async (..._a: unknown[]) => {});
const mockDeactivate = jest.fn(async (..._a: unknown[]) => {});
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: (...a: unknown[]) => mockActivate(...a),
  deactivateKeepAwake: (...a: unknown[]) => mockDeactivate(...a),
}));
jest.mock('../logger/LoggerView', () => {
  const { Text } = jest.requireActual('react-native');
  return { LoggerView: () => <Text>logger</Text> };
});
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

const active = session('2026-12-05', [[8, 60]], { status: 'in_progress', endedAt: null });
const done = session('2026-12-04', [[8, 60]]);
const flush = () => act(async () => {});
const open = async (id: string) => {
  mockParams = { id };
  const view = await renderKit(<WorkoutScreen />);
  await flush();
  return view;
};

beforeEach(async () => {
  mockStored.clear();
  mockActivate.mockClear();
  mockDeactivate.mockClear();
  mockMember = trainMember({ data: { sessions: [active, done] } });
});

describe('keep awake during a workout', () => {
  it('is off until the member turns it on', async () => {
    await open(active.id);
    expect(screen.getByText('logger')).toBeOnTheScreen();
    expect(mockActivate).not.toHaveBeenCalled();
  });

  it('holds the screen while the active workout is open, and lets go on leaving', async () => {
    await act(async () => AsyncStorage.setItem(KEEP_AWAKE_KEY, 'true'));
    const view = await open(active.id);
    expect(mockActivate).toHaveBeenCalledTimes(1);
    expect(mockDeactivate).not.toHaveBeenCalled();
    view.unmount();
    await flush();
    expect(mockDeactivate).toHaveBeenCalledWith(mockActivate.mock.calls[0]![0]);
  });

  it('never holds it for a finished workout', async () => {
    await act(async () => AsyncStorage.setItem(KEEP_AWAKE_KEY, 'true'));
    await open(done.id);
    expect(mockActivate).not.toHaveBeenCalled();
  });

  it('lets go when the workout is finished while the screen stays', async () => {
    await act(async () => AsyncStorage.setItem(KEEP_AWAKE_KEY, 'true'));
    const view = await open(active.id);
    mockMember = trainMember({
      data: { sessions: [{ ...active, status: 'completed', endedAt: done.endedAt }, done] },
    });
    view.rerender(<WorkoutScreen />);
    await flush();
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
  });

  it('releases only after a slow hold has landed, when the member leaves at once', async () => {
    await act(async () => AsyncStorage.setItem(KEEP_AWAKE_KEY, 'true'));
    let land!: () => void;
    mockActivate.mockImplementationOnce(() => new Promise<void>((resolve) => (land = resolve)));
    const view = await open(active.id);
    view.unmount();
    await flush();
    expect(mockDeactivate).not.toHaveBeenCalled();
    await act(async () => land());
    expect(mockDeactivate).toHaveBeenCalledTimes(1);
  });

  it('carries on when the phone cannot hold the screen awake', async () => {
    await act(async () => AsyncStorage.setItem(KEEP_AWAKE_KEY, 'true'));
    mockActivate.mockRejectedValueOnce(new Error('not supported'));
    const view = await open(active.id);
    expect(screen.getByText('logger')).toBeOnTheScreen();
    view.unmount();
    await flush();
  });
});
