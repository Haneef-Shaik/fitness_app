import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { parseStaffRole } from '@/shell/workspace';
import { useShell } from '@/shell/ShellProvider';
import { sweepAllRosters } from './roster-store';

/**
 * Renders nothing. While any staff workspace is open it removes downloaded rosters that are past their limits: on
 * open, whenever the account's roles change, and each time the app returns to the foreground. A roster 72 hours old,
 * one that belongs to another account, and one for a gym where the account's staff role is gone are deleted here,
 * whichever screen is showing (PRD 20.1.1). It never purges on a guess: while the roles are still loading it only
 * applies the age and account rules.
 */
export function RosterSweeper() {
  const { store, profile } = useMember();
  const { gyms } = useShell();
  const userId = profile.id;
  const roles = gyms.status === 'ready' ? gyms.value.roles : null;

  useEffect(() => {
    const staffGyms = roles
      ? new Set([...roles].filter(([, role]) => parseStaffRole(role) !== null).map(([id]) => id))
      : undefined;
    const sweep = () => {
      void sweepAllRosters(store, { userId, now: Date.now(), staffGyms }).catch(() => {});
    };
    sweep();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sweep();
    });
    return () => subscription.remove();
  }, [store, userId, roles]);

  return null;
}
