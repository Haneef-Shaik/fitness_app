/**
 * What the sync centre offers for one review item (SC-1, MB-3 review API §4). Keep server
 * (`discardLocal`) is always possible. Keep mine (`retryOperation`) resends the operation unchanged, so
 * it is offered only where the cause can go away outside the operation: a workout start refused because
 * another workout was active, which the member can finish or discard first. A stale base, a reused id, a
 * closed workout or a rejection would fail again the same way; the store has no rebase for them yet.
 * The server's `error` text is read only to tell these apart; it is never shown.
 */
export interface ReviewSubject {
  kind: string;
  status: 'conflict' | 'rejected';
  error?: string | null | undefined;
}

export type ReviewReason = 'anotherActive' | 'changed' | 'rejected';

const ANOTHER_ACTIVE = 'Another workout is active';

export function reviewReason(item: ReviewSubject): ReviewReason {
  if (item.status === 'rejected') return 'rejected';
  return item.kind === 'session.create' && item.error?.includes(ANOTHER_ACTIVE)
    ? 'anotherActive'
    : 'changed';
}

export function canKeepMine(item: ReviewSubject): boolean {
  return reviewReason(item) === 'anotherActive';
}
