import { useRef, useState } from 'react';
import type { GestureResponderEvent } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { SessionInstance, WorkoutSession } from '@fitlog/domain';
import type { MemberStore } from '@/data/member-store';
import { draftToInput, type DraftProblem, type SetDraft } from './set-draft';
import type { WeightUnit } from './logger-model';
import { lagProbe } from './js-lag-probe';
import { TAP_BENCHMARK, nowMs, tapLine } from './tap-timing';

/** Unplanned work rests this long (the store applies supersets and the plan's own rest). */
const UNPLANNED_REST_SECONDS = 90;

/**
 * After a durable commit the footer changes under the same finger (End rest, Keep going, or Log set for a superset
 * partner), so the second tap of a double tap would act on something the member never meant. Footer presses this soon
 * after a commit are ignored (the store's own double-tap window).
 */
export const DOUBLE_TAP_WINDOW_MS = 1000;

/** Probe builds only: how long the JS thread was blocked before the handler and while the write ran. */
function stallsOf(touchMs: number, handlerMs: number, durableMs: number) {
  const probe = lagProbe();
  return probe
    ? {
        blockedBeforeHandlerMs: probe.blockedWithin(touchMs, handlerMs),
        blockedHandlerToDurableMs: probe.blockedWithin(handlerMs, durableMs),
      }
    : {};
}

export type CommitProblem = DraftProblem | 'loggerSetNotSaved';

/**
 * The Log set path (PRD 7.2, 20.2). The ref refuses a second tap while one is being written; the
 * mutation id is kept across a failed attempt (a retry is the same command) and renewed only after
 * the durable acknowledgement. Nothing is shown, animated or buzzed before `logSet` resolves: the
 * caller's `onDurable` runs only after the local write. No network call is awaited on this path.
 */
export function useSetCommit({
  store,
  workout,
  instance,
  readDraft,
  unit,
  onDurable,
}: {
  store: MemberStore;
  workout: WorkoutSession;
  instance: SessionInstance | undefined;
  /** The draft as the member has typed it at this instant: a tap can land before React has rendered the last keystroke. */
  readDraft: () => SetDraft;
  unit: WeightUnit;
  onDurable: (setId: string | null) => void;
}) {
  const committing = useRef(false);
  const mutation = useRef(Crypto.randomUUID());
  const commits = useRef(0);
  const committedAt = useRef(0);
  // A wall clock stepped backwards (NTP, or the member changing it) makes the gap negative: treat that as outside the window.
  const justCommitted = () => {
    const gap = Date.now() - committedAt.current;
    return gap >= 0 && gap < DOUBLE_TAP_WINDOW_MS;
  };
  // Kept with the exercise it is about, so another exercise never shows it.
  const [failed, setFailed] = useState<{ instanceId: string; problem: CommitProblem } | null>(null);
  const problem = failed && failed.instanceId === instance?.id ? failed.problem : null;

  async function commit(event?: GestureResponderEvent) {
    const touchMs = event?.nativeEvent?.timestamp;
    const handlerMs = TAP_BENCHMARK ? nowMs() : 0;
    if (committing.current || !instance || justCommitted()) return;
    const parsed = draftToInput(readDraft(), instance, unit);
    if (!parsed.ok) {
      setFailed({ instanceId: instance.id, problem: parsed.problem });
      return;
    }
    committing.current = true;
    setFailed(null);
    const id = mutation.current;
    let durableMs = 0;
    let resumedMs = 0;
    // Benchmark builds only: the store tells its listeners right after the durable write; read the clock there.
    const stopTiming = TAP_BENCHMARK
      ? store.subscribe(() => {
          if (!durableMs && store.getSnapshot().operations.some((o) => o.id === id))
            durableMs = nowMs();
        })
      : null;
    try {
      // Resolves only after the encrypted local write: the set is durable before any feedback.
      await store.logSet(
        workout.id,
        parsed.input,
        instance.prescription?.restSeconds ?? UNPLANNED_REST_SECONDS,
        id,
      );
      resumedMs = TAP_BENCHMARK ? nowMs() : 0;
    } catch {
      setFailed({ instanceId: instance.id, problem: 'loggerSetNotSaved' });
      return;
    } finally {
      committing.current = false;
      stopTiming?.();
    }
    if (TAP_BENCHMARK && typeof touchMs === 'number' && durableMs > 0)
      console.info(
        tapLine(
          {
            touchMs,
            handlerMs,
            durableMs,
            resumedMs,
            ...stallsOf(touchMs, handlerMs, durableMs),
          },
          workout.id,
          commits.current++,
        ),
      );
    mutation.current = Crypto.randomUUID();
    committedAt.current = Date.now();
    const saved = store
      .getSnapshot()
      .data.sessions.find((s) => s.id === workout.id)
      ?.sets.find((s) => s.mutationId === id && !s.deletedAt);
    // A double tap the store dropped as the same set adds nothing, so it earns no feedback either.
    onDurable(saved?.id ?? null);
  }

  // End rest also swaps the footer under the finger (to Log set), so it opens the same window.
  const markFooterChange = () => {
    committedAt.current = Date.now();
  };

  return {
    commit,
    problem,
    justCommitted,
    markFooterChange,
    clearProblem: () => setFailed(null),
  };
}
