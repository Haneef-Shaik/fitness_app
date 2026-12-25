import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { gymCommand } from '@/data/gym-api';
import {
  loadMemberLabels,
  loadStaffVisits,
  type MemberLabel,
  type StaffVisit,
} from '@/data/gym-visits-api';

const PAGE = 50;
export type VisitFilter = 'all' | 'needs_review';
type Decision = 'accept' | 'reject';

/** The gym's visits, read again whenever the screen comes back into view, and the decision on a time under review. */
export function useVisits(gymId: string) {
  const [filter, setFilter] = useState<VisitFilter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [attempt, setAttempt] = useState(0);
  const [visits, setVisits] = useState<readonly StaffVisit[] | null>(null);
  const [labels, setLabels] = useState<ReadonlyMap<string, MemberLabel>>(new Map());
  const [failure, setFailure] = useState<{ error: unknown; referenceId: string } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewFailed, setReviewFailed] = useState(false);
  const operation = useRef<{ visit: string; decision: Decision; id: string } | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        try {
          const page = await loadStaffVisits(gymId, { status: filter, limit });
          const names = await loadMemberLabels(
            gymId,
            page.visits.map((v) => v.memberId),
          ).catch(() => new Map<string, MemberLabel>());
          if (!active) return;
          setVisits(page.visits);
          setLabels(names);
          setFailure(null);
        } catch (error) {
          if (active) setFailure({ error, referenceId: Crypto.randomUUID() });
        }
      })();
      return () => {
        active = false;
      };
      // `attempt` is the retry: a press runs the load again.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `attempt` is the retry trigger, not a value the effect reads
    }, [gymId, filter, limit, attempt]),
  );

  /** True once the server has taken the decision. */
  async function review(visit: StaffVisit, decision: Decision): Promise<boolean> {
    if (reviewing) return false;
    setReviewing(true);
    setReviewFailed(false);
    // One operation id per visit and decision while it is being decided, so a retry of the same press replays on the server and the
    // other decision is a new command (the same id with other contents is refused as reused).
    const now = operation.current;
    if (now?.visit !== visit.id || now.decision !== decision)
      operation.current = { visit: visit.id, decision, id: Crypto.randomUUID() };
    try {
      const payload = { visitId: visit.id, decision };
      await gymCommand(gymId, 'visit.review', payload, operation.current!.id);
      operation.current = null;
      setAttempt((n) => n + 1);
      return true;
    } catch {
      setReviewFailed(true);
      return false;
    } finally {
      setReviewing(false);
    }
  }

  return {
    filter,
    choose: (next: VisitFilter) => {
      if (next === filter) return;
      setVisits(null);
      setFilter(next);
    },
    visits,
    labels,
    failure,
    retry: () => {
      setFailure(null);
      setAttempt((n) => n + 1);
    },
    hasMore: visits !== null && visits.length >= limit,
    loadMore: () => setLimit((n) => n + PAGE),
    reviewing,
    reviewFailed,
    forgetFailure: () => setReviewFailed(false),
    review,
  };
}
