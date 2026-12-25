import { useCallback, useSyncExternalStore } from 'react';
import { localDateAt } from '@fitlog/domain';
import { scheduleProgramme } from '@/data/api';
import { useMember } from '@/data/MemberProvider';
import type { MemberStore } from '@/data/member-store';
import { withDeadline } from '@/features/auth/deadline';

/**
 * Puts a saved plan's days on the calendar from `from` on. A plan still waiting to be sent goes first, then the version the
 * member now has is the one scheduled.
 */
export function putOnCalendar(
  store: Pick<MemberStore, 'onlineWrite' | 'sync' | 'getSnapshot'>,
  programmeId: string,
  from: string,
  timezone: string,
): Promise<void> {
  return store.onlineWrite(async () => {
    await store.sync();
    const saved = store.getSnapshot().data.programmes.find((p) => p.id === programmeId);
    if (!saved) throw new Error('Programme missing');
    await scheduleProgramme(saved.id, saved.version, from, timezone);
  });
}

// The plans being put on the calendar right now. Shared by every screen: the member moves on to the plan's page while it runs,
// and that page must say so, not offer to do it a second time.
let adopting: ReadonlyMap<string, Promise<boolean>> = new Map();
const listeners = new Set<() => void>();
const setAdopting = (next: ReadonlyMap<string, Promise<boolean>>) => {
  adopting = next;
  listeners.forEach((notify) => notify());
};
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

/** Whether this plan is on its way to the calendar. */
export const useAdopting = (programmeId: string): boolean =>
  useSyncExternalStore(
    subscribe,
    () => adopting.has(programmeId),
    () => false,
  );

/** One attempt per plan at a time: asking again while one runs gets that one's answer. */
function adoptOnce(programmeId: string, work: () => Promise<void>): Promise<boolean> {
  const running = adopting.get(programmeId);
  if (running) return running;
  const attempt = withDeadline(work())
    .then(
      () => true,
      () => false,
    )
    .finally(() =>
      setAdopting(new Map([...adopting].filter(([planId]) => planId !== programmeId))),
    );
  setAdopting(new Map([...adopting, [programmeId, attempt]]));
  return attempt;
}

/**
 * What happens when a member starts using a plan, wherever they do it (docs/24, T1): its workouts go on the calendar from
 * today, so Today can offer them. That needs a connection. Without one the plan is kept and this answers false; the plan's
 * calendar notice then offers to finish it. It outlives the screen that asked, so no one has to wait for it.
 */
export function useAdoptPlan() {
  const { store, profile } = useMember();
  return useCallback(
    (programmeId: string): Promise<boolean> =>
      adoptOnce(programmeId, () =>
        putOnCalendar(
          store,
          programmeId,
          localDateAt(new Date(), profile.timezone),
          profile.timezone,
        ),
      ),
    [store, profile.timezone],
  );
}
