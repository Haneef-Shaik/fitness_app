import { useCallback, useEffect, useRef, useState } from 'react';
import { loadRegister } from '@/data/gym-register-api';
import { useMember } from '@/data/MemberProvider';
import type { StaffRole } from '@/shell/workspace';
import type { RosterFreshness } from './roster-policy';
import { loadRoster, purgeRoster, refreshRoster, sweepRoster, type RosterRead } from './roster-store';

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
 * only ever downloaded because staff asked for it (PRD 20.1.1: explicit).
 */
export function useRoster(gymId: string, role: StaffRole): RosterView {
  const { store, profile } = useMember();
  const who = { userId: profile.id, gymId };
  const [, bump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const refresh = useCallback(() => bump((n) => n + 1), []);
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
      const read = await sweepRoster(store, { userId, gymId }, Date.now());
      if (read.roster) await download();
      else refresh();
    })();
    return () => {
      alive.current = false;
    };
    // Runs when the gym or account opens; a download is a separate action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gymId, userId]);

  const remove = useCallback(async () => {
    await purgeRoster(store, gymId);
    refresh();
  }, [store, gymId, refresh]);

  const read = loadRoster(store, who, Date.now());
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
