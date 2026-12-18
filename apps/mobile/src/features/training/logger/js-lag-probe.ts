/**
 * A JS-thread stall recorder for the tap benchmark (SC-1.perf box 2, benchmark builds only, never in a normal build).
 *
 * A timer that asks to run every `periodMs` runs late whenever the JS thread is busy with something else (a re-render, the
 * clock tick, a store write). The gap between two runs, minus the period, is how long the thread was blocked. A press that
 * arrives during a stall waits for it, so the stalls that overlap the span from the touch to the press handler explain that
 * span, and a run with no overlapping stall shows the logger's own JS work did not delay the press handler.
 *
 * The recorder is a pure object over a clock so it is unit tested; `startLagProbe` wires it to `setInterval` and
 * `performance.now()` (the clock the touch timestamps share).
 */
import { TAP_BENCHMARK } from './tap-timing';

export interface Stall {
  /** When the timer last ran before the stall (ms, monotonic). */
  startMs: number;
  /** When it ran again. */
  endMs: number;
}

export interface LagProbe {
  /** Call from the timer: records a stall when the gap since the last call is longer than the period plus the threshold. */
  tick: (nowMs: number) => void;
  /** The summed time the JS thread was blocked inside [fromMs, toMs]. */
  blockedWithin: (fromMs: number, toMs: number) => number;
  /** Every recorded stall, oldest first. */
  stalls: () => readonly Stall[];
}

const KEPT = 512;

export function createLagProbe({
  periodMs,
  thresholdMs,
  startMs,
}: {
  periodMs: number;
  thresholdMs: number;
  startMs: number;
}): LagProbe {
  let last = startMs;
  let recorded: readonly Stall[] = [];
  return {
    tick(nowMs) {
      if (nowMs - last > periodMs + thresholdMs)
        recorded = [...recorded, { startMs: last + periodMs, endMs: nowMs }].slice(-KEPT);
      last = nowMs;
    },
    blockedWithin(fromMs, toMs) {
      return recorded.reduce(
        (sum, s) => sum + Math.max(0, Math.min(s.endMs, toMs) - Math.max(s.startMs, fromMs)),
        0,
      );
    },
    stalls: () => recorded,
  };
}

/** Tap-benchmark builds that also ask for the stall trace (`EXPO_PUBLIC_TAP_PROBE=1`, inlined at bundle time). */
export const TAP_PROBE = TAP_BENCHMARK && process.env.EXPO_PUBLIC_TAP_PROBE === '1';

const PERIOD_MS = 8;
const THRESHOLD_MS = 4;

let shared: LagProbe | null = null;

/** Shown in the log for every stall at least this long (probe builds only). */
const REPORT_STALL_MS = 20;
const STALL_LINE = 'FITLOG_SC1_TAP_STALL';
const MARK_LINE = 'FITLOG_SC1_TAP_MARK';

/** A named point on the monotonic clock in the log, so a stall can be matched to what the logger was doing (probe builds only). */
export function probeMark(label: string): void {
  if (TAP_PROBE) console.info(`${MARK_LINE} ${label} ${performance.now().toFixed(1)}`);
}

/** The one probe of a probing benchmark build; started on first use, null in every other build. */
export function lagProbe(): LagProbe | null {
  if (!TAP_PROBE) return null;
  if (!shared) {
    const probe = createLagProbe({
      periodMs: PERIOD_MS,
      thresholdMs: THRESHOLD_MS,
      startMs: performance.now(),
    });
    setInterval(() => {
      const before = probe.stalls().at(-1);
      probe.tick(performance.now());
      const latest = probe.stalls().at(-1);
      if (latest && latest !== before && latest.endMs - latest.startMs >= REPORT_STALL_MS)
        console.info(`${STALL_LINE} ${latest.startMs.toFixed(1)} ${latest.endMs.toFixed(1)}`);
    }, PERIOD_MS);
    shared = probe;
  }
  return shared;
}
