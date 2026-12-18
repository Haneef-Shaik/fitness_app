import { act, renderHook } from '@testing-library/react-native';
import { useAction } from '../parts/use-action';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
let mockId = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockId).padStart(12, '0')}`,
}));

const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('useAction', () => {
  beforeEach(() => {
    mockId = 0;
  });

  it('ignores a second press while the first is running, and is busy meanwhile', async () => {
    const gate = deferred();
    const work = jest.fn(() => gate.promise);
    const { result } = renderHook(() => useAction());
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    act(() => {
      first = result.current.run(work);
      second = result.current.run(work);
    });
    expect(result.current.busy).toBe(true);
    await act(async () => {
      gate.resolve();
      await first;
    });
    expect(await second).toBe(false);
    expect(work).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(false);
  });

  it('keeps a failure with its own reference, retries the same work, and clears the failure on success', async () => {
    const work = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new Error('first'))
      .mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useAction());
    await act(async () => {
      expect(await result.current.run(work)).toBe(false);
    });
    expect(result.current.failure?.id).toBe('00000000-0000-4000-8000-000000000001');
    await act(async () => {
      result.current.failure?.retry();
    });
    expect(work).toHaveBeenCalledTimes(2);
    expect(result.current.failure).toBeNull();
  });

  it('replaces the failure, with a new reference, when the retry fails too', async () => {
    const work = jest.fn<Promise<void>, []>().mockRejectedValue(new Error('still down'));
    const { result } = renderHook(() => useAction());
    await act(async () => {
      await result.current.run(work);
    });
    const firstId = result.current.failure?.id;
    await act(async () => {
      result.current.failure?.retry();
    });
    expect(result.current.failure?.id).not.toBe(firstId);
  });
});
