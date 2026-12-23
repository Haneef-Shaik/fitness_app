/** PRD 11.3: the member's date turns over when their next local day starts, also where that day has no midnight. */
import { act, renderHook } from '@testing-library/react-native';
import { useLocalToday } from '../use-local-today';

afterEach(() => jest.useRealTimers());

describe('useLocalToday', () => {
  it.each([
    ['an ordinary midnight', 'Asia/Kolkata', '2026-12-24', '2026-12-25', '2026-12-24T18:30:00Z'],
    // Clocks jump from 00:00 to 01:00, so the next day starts at 01:00.
    [
      'a skipped midnight in Cairo',
      'Africa/Cairo',
      '2026-04-23',
      '2026-04-24',
      '2026-04-23T22:00:00Z',
    ],
    [
      'a skipped midnight in Santiago',
      'America/Santiago',
      '2026-09-05',
      '2026-09-06',
      '2026-09-06T04:00:00Z',
    ],
  ])('turns the date over at %s', (_name, zone, today, tomorrow, nextDayStarts) => {
    jest.useFakeTimers({ now: Date.parse(nextDayStarts) - 60_000 });

    const { result, unmount } = renderHook(() => useLocalToday(zone));
    expect(result.current).toBe(today);

    act(() => jest.advanceTimersByTime(59_000));
    expect(result.current).toBe(today);

    // The hook fires one second after the day starts.
    act(() => jest.advanceTimersByTime(2_000));
    expect(result.current).toBe(tomorrow);
    unmount();
  });
});
