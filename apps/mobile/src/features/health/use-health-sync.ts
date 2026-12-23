import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import { currentUserId, saveBody } from '@/data/api';
import { useMember } from '@/data/MemberProvider';
import { syncWeight, type SyncOutcome } from './sync';
import type { HealthStore } from './types';

/** AP-10: binds a sync to the signed-in member, and keeps the last result for the screen. It holds counts, no weights. */

const outcomes = new Map<string, SyncOutcome>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const changedSomething = (o: SyncOutcome) =>
  o.state === 'done' && o.imported + o.written + o.removed + o.failed > 0;
const nothingToSay = (o: SyncOutcome) =>
  o.state === 'done' && !changedSomething(o) && !o.offline && !o.revoked.read && !o.revoked.write;

export function clearHealthOutcome(ownerId: string) {
  outcomes.delete(ownerId);
  notify();
}
export function resetHealthOutcomes() {
  outcomes.clear();
  notify();
}

export function useHealthSync(health: HealthStore | null) {
  const member = useMember();
  const latest = useRef(member);
  useEffect(() => {
    latest.current = member;
  });
  const ownerId = member.profile.id;
  const outcome = useSyncExternalStore(subscribe, () => outcomes.get(ownerId) ?? null);

  /**
   * `asked` is a press on "Sync now": its result is always shown. A background run that found nothing does not wipe what
   * the run before it reported.
   */
  const sync = useCallback(
    async ({ asked = false }: { asked?: boolean } = {}) => {
      const { profile, offline, lastLoadedAt } = latest.current;
      // Before the first load the history looks empty, and everything in the health app would look new.
      if (!health || lastLoadedAt === null) return null;
      const result = await syncWeight({
        store: health,
        ownerId: profile.id,
        timezone: profile.timezone,
        now: Date.now,
        newId: () => Crypto.randomUUID(),
        online: !offline,
        entries: () => latest.current.data.body,
        // The phone's own session, not the store's check: that one waits for the server, or refuses, on a cold start.
        signedInId: currentUserId,
        commit: (work) => latest.current.store.onlineWrite(work),
        importEntry: (entry) =>
          saveBody(entry, { baseRevision: 0, operationId: Crypto.randomUUID() }),
      });
      const before = outcomes.get(profile.id);
      if (asked || !nothingToSay(result) || !before || !changedSomething(before)) {
        outcomes.set(profile.id, result);
        notify();
      }
      return result;
    },
    [health],
  );

  return { sync, outcome };
}
