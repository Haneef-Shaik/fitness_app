import { useCallback, useEffect, useRef, useState } from 'react';
import { loadRegister } from '@/data/gym-register-api';
import { useMember } from '@/data/MemberProvider';
import type { StaffRole } from '@/shell/workspace';
import { rosterAge, type RosterFreshness } from './roster-policy';
import {
  loadRoster,
  purgeRoster,
  refreshRoster,
  sweepRoster,
  type RosterRead,
} from './roster-store';

export interface RosterView extends Omit<RosterRead, 'freshness'> {
  /** Nothing downloaded, or the roster went past its limits and was removed. */
  readonly present: boolean;
  readonly freshness: RosterFreshness | 'none';
  readonly busy: boolean;
  readonly failed: boolean;
  readonly download: () => Promise<void>;
  readonly remove: () => Promise<void>;
}

/**
 * The downloaded roster of one gym for the signed-in staff member: read it, remove it when its limits pass (72
 * hours), refresh it quietly when one was downloaded before, and download or remove it on request. The roster is
 * only ever downloaded because staff asked for it (PRD 20.1.1: explicit). One younger than `maxAgeMs` is left as it is.
 */
export function useRoster(gymId: string, role: StaffRole, maxAgeMs = 0): RosterView {
  const { store, profile } = useMember();
  const who = { userId: profile.id, gymId };
  // The clock the freshness is read against; it moves on when something changed, never during a render.
  const [now, setNow] = useState(() => ({ at: Date.now() }));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const refresh = useCallback(() => setNow({ at: Date.now() }), []);
  const userId = profile.id;

  const download = useCallback(async () => {
    setBusy(true);
    setFailed(false);
    try {
      await refreshRoster({ store, userId, gymId, role, load: loadRegister });
    } catch {
      setFailed(true);
    } finally {
      if (alive.current) {
        setBusy(false);
        refresh();
      }
    }
  }, [store, userId, gymId, role, refresh]);

  useEffect(() => {
    alive.current = true;
    void (async () => {
      const now = Date.now();
      const { roster } = await sweepRoster(store, { userId, gymId }, now);
      const age = roster ? rosterAge(roster, now) : 0;
      if (roster && (age < 0 || age >= maxAgeMs)) await download();
      else refresh();
    })();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the gym or account opens; a download is a separate action
  }, [gymId, userId]);

  const remove = useCallback(async () => {
    await purgeRoster(store, gymId);
    refresh();
  }, [store, gymId, refresh]);

  const read = loadRoster(store, who, now.at);
  return {
    ...read,
    present: read.roster !== null,
    freshness: read.roster ? read.freshness : 'none',
    busy,
    failed,
    download,
    remove,
  };
}
