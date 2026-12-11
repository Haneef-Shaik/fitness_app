/**
 * Tap-to-durable timing through the UI (SC-1 box 3, PRD 7.2 / NF-01). Only a build made with
 * `EXPO_PUBLIC_TAP_BENCHMARK=1` reports anything; the bundler inlines the flag, so in every other build
 * `TAP_BENCHMARK` is the constant false and nothing is measured or logged.
 *
 * Clocks: on Android a touch event's `nativeEvent.timestamp` is the MotionEvent time
 * (`SystemClock.uptimeMillis`, CLOCK_MONOTONIC) and Hermes' `performance.now()` reads the same monotonic
 * clock, so the two subtract. The report also carries the handler's own start, so a run whose clocks do
 * not agree (a negative or implausible dispatch time) is visible and refused by the parser.
 */
export const TAP_BENCHMARK = process.env.EXPO_PUBLIC_TAP_BENCHMARK === '1';

export const TAP_LINE = 'FITLOG_SC1_TAP';

export interface TapTiming {
  /** The native touch time, ms on the monotonic clock. */
  touchMs: number;
  /** When the press handler started. */
  handlerMs: number;
  /** When the store acknowledged the durable local write. */
  durableMs: number;
}

/** One log line per commit: `FITLOG_SC1_TAP {"tap":…}`; the script recomputes every figure from these. */
export function tapLine(timing: TapTiming, session: string, index: number): string {
  return `${TAP_LINE} ${JSON.stringify({
    session,
    index,
    touchToDurableMs: timing.durableMs - timing.touchMs,
    touchToHandlerMs: timing.handlerMs - timing.touchMs,
    handlerToDurableMs: timing.durableMs - timing.handlerMs,
  })}`;
}

export function nowMs(): number {
  return performance.now();
}
