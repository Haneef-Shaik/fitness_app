/**
 * SC-1.review: the decision hook on its own. The screen tests go through buttons that are inert while busy, so the
 * same-frame guard (two presses before the re-render) is pinned here, calling the handlers directly.
 */
import { act, renderHook } from '@testing-library/react-native';
import { CorrectionRefusedError } from '@/data/correction';
import { useSyncDecisions } from '../use-sync-decisions';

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

const deferred = () => {
  let resolve: () => void = () => {};
  let reject: (e: unknown) => void = () => {};
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const storeOf = () => ({
  discardLocal: jest.fn(async () => {}),
  retryOperation: jest.fn(async () => {}),
  applyAsCorrection: jest.fn(async () => {}),
});
const ids = (...v: string[]) => new Set(v);

describe('useSyncDecisions', () => {
  it('runs Keep mine once for two presses in the same frame, and the second is not a failure', async () => {
    const store = storeOf();
    const run = deferred();
    store.retryOperation.mockReturnValue(run.promise);
    const { result } = renderHook(() => useSyncDecisions(store, ids('a')));
    act(() => {
      result.current.centre.onKeepMine('a');
      result.current.centre.onKeepMine('a');
    });
    expect(store.retryOperation).toHaveBeenCalledTimes(1);
    expect(result.current.centre.busyIds.has('a')).toBe(true);
    await act(async () => run.resolve());
    expect(result.current.failed).toBe(false);
    expect(result.current.centre.busyIds.size).toBe(0);
  });

  it('applies a confirmed correction once even if confirm is pressed twice, and ignores a question about a busy item', async () => {
    const store = storeOf();
    const run = deferred();
    store.applyAsCorrection.mockReturnValue(run.promise);
    const { result } = renderHook(() => useSyncDecisions(store, ids('a')));
    act(() => result.current.centre.onApplyCorrection('a'));
    expect(result.current.asking).toEqual({ id: 'a', choice: 'correction' });
    act(() => {
      result.current.confirm();
      result.current.confirm();
    });
    expect(store.applyAsCorrection).toHaveBeenCalledTimes(1);
    act(() => result.current.centre.onApplyCorrection('a'));
    act(() => result.current.centre.onKeepServer('a'));
    expect(result.current.asking).toBeNull();
    await act(async () => run.resolve());
  });

  it('does not ask, and does not act, for an item that is no longer under review', async () => {
    const store = storeOf();
    const { result, rerender } = renderHook(
      ({ live }: { live: ReadonlySet<string> }) => useSyncDecisions(store, live),
      { initialProps: { live: ids('a') } },
    );
    act(() => result.current.centre.onApplyCorrection('a'));
    expect(result.current.asking).not.toBeNull();
    rerender({ live: ids() });
    expect(result.current.asking).toBeNull();
    act(() => result.current.confirm());
    expect(store.applyAsCorrection).not.toHaveBeenCalled();
    expect(result.current.failed).toBe(false);
  });

  it('keeps the reload line up until every Keep server has finished, whatever else is decided meanwhile', async () => {
    const store = storeOf();
    const reload = deferred();
    store.discardLocal.mockReturnValue(reload.promise);
    const { result } = renderHook(() => useSyncDecisions(store, ids('a', 'b')));
    act(() => result.current.centre.onKeepServer('a'));
    act(() => result.current.confirm());
    expect(result.current.reloading).toBe(true);
    await act(async () => result.current.centre.onKeepMine('b'));
    expect(result.current.reloading).toBe(true);
    await act(async () => reload.resolve());
    expect(result.current.reloading).toBe(false);
  });

  it('remembers a refusal for its item only, and a later success clears the failure line', async () => {
    const store = storeOf();
    store.applyAsCorrection
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockRejectedValueOnce(new CorrectionRefusedError('set-state'));
    const { result } = renderHook(() => useSyncDecisions(store, ids('a', 'b')));
    for (const id of ['a', 'b']) {
      act(() => result.current.centre.onApplyCorrection(id));
      await act(async () => result.current.confirm());
      if (id === 'a') expect(result.current.failed).toBe(true);
    }
    expect(result.current.centre.refusals).toEqual({ b: 'set-state' });
    expect(result.current.failed).toBe(false);
  });
});
