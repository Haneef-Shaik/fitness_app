import { refusedForStaleBase, type CorrectionRefusal } from '@/data/correction';
import type { CopyKey } from '@/lib/i18n';

/**
 * What the sync centre offers for one review item (SC-1, SC-1.review; MB-3 review API §4). Keep server
 * (`discardLocal`) is always possible. Two ways to keep the member's version exist:
 * - Keep mine (`retryOperation`) resends the operation unchanged, so it is offered only where the cause can go
 *   away outside the operation: a workout start refused because another workout was active.
 * - Apply as correction (`applyAsCorrection`, MB-3.merge) writes the operation again on the server's current
 *   revision, after review. It is offered for a stale base of a set edit or delete, a finish or a workout update
 *   (PRD 20.3: same-set changes need a matching revision). The store may still refuse, for a reason the screen
 *   shows (`refusalCopy`), and then only Keep server is left.
 * A reused id, a closed workout or a rejection would fail again the same way: Keep server only.
 * The server's `error` text is read only to tell these apart; it is never shown.
 */
export interface ReviewSubject {
  kind: string;
  status: 'conflict' | 'rejected';
  error?: string | null | undefined;
}

export type ReviewReason = 'anotherActive' | 'correctable' | 'changed' | 'rejected';

const ANOTHER_ACTIVE = 'Another workout is active';
/** The kinds `rebaseReviewedOperation` can write again (packages/domain/src/rebase.ts). */
const CORRECTABLE_KINDS: ReadonlySet<string> = new Set([
  'set.edit',
  'set.delete',
  'session.finish',
  'session.update',
]);

export function canApplyCorrection(item: ReviewSubject): boolean {
  return (
    CORRECTABLE_KINDS.has(item.kind) &&
    // The store's own test of "refused because the base was stale", so the two cannot drift apart.
    refusedForStaleBase({ status: item.status, error: item.error ?? null })
  );
}

export function reviewReason(item: ReviewSubject): ReviewReason {
  if (item.status === 'rejected') return 'rejected';
  if (canApplyCorrection(item)) return 'correctable';
  return item.kind === 'session.create' && item.error?.includes(ANOTHER_ACTIVE)
    ? 'anotherActive'
    : 'changed';
}

export function canKeepMine(item: ReviewSubject): boolean {
  return reviewReason(item) === 'anotherActive';
}

const refusalKeys = {
  unsupported: 'syncRefusedOther',
  'not-stale': 'syncRefusedOther',
  'workout-used': 'syncRefusedOther',
  'workout-missing': 'syncRefusedWorkoutMissing',
  'workout-closed': 'syncRefusedWorkoutClosed',
  'set-missing': 'syncRefusedSetMissing',
  'set-state': 'syncRefusedSetState',
} as const satisfies Record<CorrectionRefusal, CopyKey>;

/** The sentence for a refusal of `applyAsCorrection`; the reason code itself is never shown. */
export function refusalCopy(reason: CorrectionRefusal): CopyKey {
  return refusalKeys[reason];
}
