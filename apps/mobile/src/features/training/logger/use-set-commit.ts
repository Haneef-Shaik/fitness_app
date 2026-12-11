import { useRef, useState } from 'react';
import type { GestureResponderEvent } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { SessionInstance, WorkoutSession } from '@fitlog/domain';
import type { MemberStore } from '@/data/member-store';
import { draftToInput, type SetDraft } from './set-draft';
import type { WeightUnit } from './logger-model';
import { TAP_BENCHMARK, nowMs, tapLine } from './tap-timing';

/** Unplanned work rests this long (the store applies supersets and the plan's own rest). */
const UNPLANNED_REST_SECONDS = 90;

export type CommitProblem = 'loggerSetIncomplete' | 'loggerSetNotSaved';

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
  draft,
  unit,
  onDurable,
}: {
  store: MemberStore;
  workout: WorkoutSession;
  instance: SessionInstance | undefined;
  draft: SetDraft;
  unit: WeightUnit;
  onDurable: (setId: string | null) => void;
}) {
  const committing = useRef(false);
  const mutation = useRef(Crypto.randomUUID());
  const commits = useRef(0);
  const [problem, setProblem] = useState<CommitProblem | null>(null);

  async function commit(event?: GestureResponderEvent) {
    const touchMs = event?.nativeEvent?.timestamp;
    const handlerMs = TAP_BENCHMARK ? nowMs() : 0;
    if (committing.current || !instance) return;
    const parsed = draftToInput(draft, instance, unit);
    if (!parsed.ok) {
      setProblem('loggerSetIncomplete');
      return;
    }
    committing.current = true;
    setProblem(null);
    const id = mutation.current;
    let durableMs = 0;
    try {
      // Resolves only after the encrypted local write: the set is durable before any feedback.
      await store.logSet(
        workout.id,
        parsed.input,
        instance.prescription?.restSeconds ?? UNPLANNED_REST_SECONDS,
        id,
      );
      durableMs = TAP_BENCHMARK ? nowMs() : 0;
    } catch {
      setProblem('loggerSetNotSaved');
      return;
    } finally {
      committing.current = false;
    }
    if (TAP_BENCHMARK && typeof touchMs === 'number')
      console.info(tapLine({ touchMs, handlerMs, durableMs }, workout.id, commits.current++));
    mutation.current = Crypto.randomUUID();
    const saved = store
      .getSnapshot()
      .data.sessions.find((s) => s.id === workout.id)
      ?.sets.find((s) => s.mutationId === id && !s.deletedAt);
    // A double tap the store dropped as the same set adds nothing, so it earns no feedback either.
    onDurable(saved?.id ?? null);
  }

  return { commit, problem, clearProblem: () => setProblem(null) };
}
