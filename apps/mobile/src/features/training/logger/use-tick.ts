import { useEffect, useState } from 'react';

/**
 * The wall clock, re-read once a second. Only a small leaf (the elapsed chip, the rest timer) calls this, so the tick
 * re-renders that leaf and nothing around the Log set button: the JS thread never spends a second's worth of logger
 * rendering in front of a press (SC-1.perf).
 */
export function useTick(periodMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), periodMs);
    return () => clearInterval(timer);
  }, [periodMs]);
  return now;
}

/** A little after the rest deadline, so the wall clock has certainly passed it when the screen re-reads it. */
const DEADLINE_SLACK_MS = 30;

/**
 * A clock reading that is refreshed once, when `deadline` (an ISO time) passes, and not before: the one moment the
 * logger's footer must change by itself. It may be older than the real time between refreshes, which is safe for the
 * rest check (a rest set after the reading is later than it), so the logger is not re-rendered every second for it.
 */
export function useClockAt(deadline: string | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return undefined;
    const wait = Math.max(0, Date.parse(deadline) - Date.now()) + DEADLINE_SLACK_MS;
    const deadlineMs = Date.parse(deadline);
    // Never store a reading before the deadline: a timer that fires early, or a wall clock stepped back, would
    // otherwise leave the rest showing with nothing to end it.
    const timer = setTimeout(() => setNow(Math.max(Date.now(), deadlineMs + 1)), wait);
    return () => clearTimeout(timer);
  }, [deadline]);
  return now;
}
