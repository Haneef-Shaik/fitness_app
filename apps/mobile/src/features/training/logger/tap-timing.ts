/**
 * Tap-to-durable timing through the UI (SC-1 box 3, PRD 7.2 / NF-01). Only a build made with
 * `EXPO_PUBLIC_TAP_BENCHMARK=1` reports anything; the bundler inlines the flag, so in every other build
 * `TAP_BENCHMARK` is the constant false and nothing is measured or logged.
 *
 * Clocks: on Android a touch event's `nativeEvent.timestamp` is the MotionEvent time
 * (`SystemClock.uptimeMillis`, CLOCK_MONOTONIC) and Hermes' `performance.now()` reads the same monotonic
 * clock, so the two subtract. The report also carries the handler's own start, so a run whose clocks do
 * not agree (a negative or implausible dispatch time) is visible and refused by the parser.
 *
 * "Durable" is the store's acknowledgement: it notifies its listeners right after the encrypted local write has
 * finished, and a benchmark listener reads the clock there. The handler's own `await` resumes later, after React
 * has re-rendered for the new snapshot; that is reported too (`touchToResumeMs`) so the render cost is visible.
 */
export const TAP_BENCHMARK = process.env.EXPO_PUBLIC_TAP_BENCHMARK === '1';

export const TAP_LINE = 'FITLOG_SC1_TAP';

export interface TapTiming {
  /** The native touch time, ms on the monotonic clock. */
  touchMs: number;
  /** When the press handler started. */
  handlerMs: number;
  /** When the store acknowledged the durable local write (its listeners are told right after the write). */
  durableMs: number;
  /** When the press handler's `await` resumed, after the re-render for the new snapshot. */
  resumedMs: number;
  /** Probe builds only: JS-thread time blocked between the touch and the handler start (js-lag-probe.ts). */
  blockedBeforeHandlerMs?: number;
  /** Probe builds only: JS-thread time blocked between the handler start and the durable acknowledgement. */
  blockedHandlerToDurableMs?: number;
}

/** One log line per commit: `FITLOG_SC1_TAP {…}`; the script recomputes every percentile from these. */
export function tapLine(timing: TapTiming, session: string, index: number): string {
  return `${TAP_LINE} ${JSON.stringify({
    session,
    index,
    touchToDurableMs: timing.durableMs - timing.touchMs,
    touchToHandlerMs: timing.handlerMs - timing.touchMs,
    handlerToDurableMs: timing.durableMs - timing.handlerMs,
    touchToResumeMs: timing.resumedMs - timing.touchMs,
    ...(timing.blockedBeforeHandlerMs === undefined
      ? {}
      : {
          blockedBeforeHandlerMs: timing.blockedBeforeHandlerMs,
          blockedHandlerToDurableMs: timing.blockedHandlerToDurableMs,
          touchAtMs: timing.touchMs,
          handlerAtMs: timing.handlerMs,
          durableAtMs: timing.durableMs,
        }),
  })}`;
}

export function nowMs(): number {
  return performance.now();
}
