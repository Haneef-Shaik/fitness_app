import { act, renderHook } from '@testing-library/react-native';
import { useClockAt, useTick } from '../use-tick';

const iso = (ms: number) => new Date(ms).toISOString();

beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
afterEach(() => jest.useRealTimers());

describe('useTick', () => {
  it('re-reads the clock every period and stops when unmounted', () => {
    const { result, unmount } = renderHook(() => useTick());
    expect(result.current).toBe(1_000_000);
    act(() => void jest.advanceTimersByTime(3000));
    expect(result.current).toBe(1_003_000);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('re-arms when the period changes', () => {
    const { result, rerender } = renderHook(({ ms }: { ms: number }) => useTick(ms), {
      initialProps: { ms: 1000 },
    });
    rerender({ ms: 250 });
    act(() => void jest.advanceTimersByTime(250));
    expect(result.current).toBe(1_000_250);
  });
});

describe('useClockAt', () => {
  it('keeps its first reading until the deadline has passed, then reads the clock once', () => {
    const { result } = renderHook(() => useClockAt(iso(1_010_000)));
    act(() => void jest.advanceTimersByTime(9_000));
    expect(result.current).toBe(1_000_000);
    act(() => void jest.advanceTimersByTime(1_100));
    expect(result.current).toBeGreaterThan(1_010_000);
    expect(jest.getTimerCount()).toBe(0); // one shot, not a clock
  });

  it('a deadline exactly now, or already past, refreshes at once (within the slack)', () => {
    const { result } = renderHook(() => useClockAt(iso(1_000_000)));
    act(() => void jest.advanceTimersByTime(40));
    expect(result.current).toBeGreaterThan(1_000_000);
    const past = renderHook(() => useClockAt(iso(900_000)));
    act(() => void jest.advanceTimersByTime(40));
    expect(past.result.current).toBeGreaterThan(900_000);
  });

  it('sets no timer without a deadline, and drops it when the rest ends (deadline null)', () => {
    const { rerender } = renderHook(({ d }: { d: string | null }) => useClockAt(d), {
      initialProps: { d: null as string | null },
    });
    expect(jest.getTimerCount()).toBe(0);
    rerender({ d: iso(1_060_000) });
    expect(jest.getTimerCount()).toBe(1);
    rerender({ d: null });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a moved deadline replaces the old timer: the old refresh never fires', () => {
    const { result, rerender } = renderHook(({ d }: { d: string }) => useClockAt(d), {
      initialProps: { d: iso(1_010_000) },
    });
    rerender({ d: iso(1_100_000) }); // +15 s or more on the rest
    act(() => void jest.advanceTimersByTime(20_000));
    expect(result.current).toBe(1_000_000);
    expect(jest.getTimerCount()).toBe(1);
    rerender({ d: iso(1_030_000) }); // and a shortened one re-arms too
    act(() => void jest.advanceTimersByTime(11_000));
    expect(result.current).toBeGreaterThan(1_030_000);
  });

  it('never stores a reading before the deadline, even if the wall clock stepped back', () => {
    const { result } = renderHook(() => useClockAt(iso(1_010_000)));
    const real = Date.now.bind(Date);
    const spy = jest.spyOn(Date, 'now').mockImplementation(() => real() - 60_000);
    act(() => void jest.advanceTimersByTime(10_100));
    spy.mockRestore();
    expect(result.current).toBeGreaterThan(1_010_000);
  });

  it('clears its timer on unmount', () => {
    const { unmount } = renderHook(() => useClockAt(iso(1_060_000)));
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});
