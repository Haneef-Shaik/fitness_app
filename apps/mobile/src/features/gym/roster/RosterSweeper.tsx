import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { parseStaffRole } from '@/shell/workspace';
import { useShell } from '@/shell/ShellProvider';
import { sweepAllRosters } from './roster-store';

/**
 * Renders nothing. Mounted at the shell, so it runs whichever screen is showing: it removes downloaded gym copies that
 * are past their limits when the app opens, whenever the account's roles are read again, and each time the app returns
 * to the foreground. A roster 72 hours old or belonging to another account is deleted here, and for a gym where the
 * account's staff role is gone, its roster, member edit forms and sent commands (PRD 20.1.1). It never purges on a guess: while the roles are loading or
 * cannot be read it only applies the age and account rules.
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
