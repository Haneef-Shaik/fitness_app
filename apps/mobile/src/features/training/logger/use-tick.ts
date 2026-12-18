import { useEffect, useReducer, useState } from 'react';

/**
 * The wall clock, re-read once a second while `active`. Only a small leaf (the elapsed chip, the rest timer) calls this, so
 * the tick re-renders that leaf and nothing around the Log set button: the JS thread never spends a second's worth of
 * logger rendering in front of a press (SC-1.perf).
 */
export function useTick(active = true, periodMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), periodMs);
    return () => clearInterval(timer);
  }, [active, periodMs]);
  return now;
}

/** A little after the rest deadline, so the wall clock has certainly passed it when the screen re-reads it. */
const DEADLINE_SLACK_MS = 30;

/** Re-renders the caller once, when `deadline` (an ISO time) passes: the one moment the logger's footer must change by itself. */
export function useRerenderAt(deadline: string | null | undefined): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!deadline) return undefined;
    const wait = Date.parse(deadline) - Date.now();
    if (!(wait > 0)) return undefined;
    const timer = setTimeout(bump, wait + DEADLINE_SLACK_MS);
    return () => clearTimeout(timer);
  }, [deadline]);
}
