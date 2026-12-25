import { useRef, useState, useSyncExternalStore } from 'react';
import { gymOperations, type GymAuthority, type GymOperation } from '@/data/gym-outbox';
import { useMember } from '@/data/MemberProvider';
import type { CopyKey } from '@/lib/i18n';
import { useGym } from '../GymProvider';
import { RosterStaleError } from '../roster/roster-store';
import { commandErrorKey } from '../screens/command-error';
import { markVisit } from './mark-visit';
import { markedToday } from './visit-mark-state';

export interface MarkVisit {
  /** The mark made on this phone for a member today, or null. One the server refused may be made again. */
  readonly markOf: (memberId: string) => GymOperation | null;
  readonly isMarked: (memberId: string) => boolean;
  readonly saving: boolean;
  readonly problem: CopyKey | null;
  readonly mark: (memberId: string, source: GymAuthority['source']) => Promise<void>;
}

/** Marks a visit once: while one is being saved, and once one is marked for the day, another tap adds nothing. */
export function useMarkVisit(): MarkVisit {
  const { gym } = useGym();
  const { store, profile } = useMember();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const sending = useRef(false);
  useSyncExternalStore(store.subscribe, store.getSnapshot);

  const markOf = (memberId: string) =>
    markedToday(gymOperations(store), {
      gymId: gym.id,
      memberId,
      timezone: gym.timezone,
      now: new Date().getTime(),
    });
  const isMarked = (memberId: string) => {
    const status = markOf(memberId)?.status;
    return status === 'pending' || status === 'confirmed';
  };

  async function mark(memberId: string, source: GymAuthority['source']) {
    if (sending.current || isMarked(memberId)) return;
    sending.current = true;
    setSaving(true);
    setProblem(null);
    try {
      await markVisit(store, {
        gymId: gym.id,
        memberId,
        authority: source === 'server' ? { source } : { source, userId: profile.id },
      });
    } catch (error) {
      setProblem(error instanceof RosterStaleError ? 'ownRosterStopped' : commandErrorKey(error));
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }
  return { markOf, isMarked, saving, problem, mark };
}
