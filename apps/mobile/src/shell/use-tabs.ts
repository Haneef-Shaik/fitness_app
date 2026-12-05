import { useLocalSearchParams } from 'expo-router';
import { useShell } from './ShellProvider';
import { tabsFor, type ShellTab } from './tabs';

/** Every route file the member tab group holds. A route `tabsFor` leaves out is hidden, not auto-added. */
export const MEMBER_TAB_ROUTES = ['today', 'train', 'food', 'progress', 'gym'] as const;

/** The route files of a tab group that the shell is not showing, so the layout can hide them explicitly. */
export function hiddenTabRoutes(all: readonly string[], shown: readonly ShellTab[]): string[] {
  const visible = new Set(shown.map((tab) => tab.route));
  return all.filter((route) => !visible.has(route));
}

/** The member shell's tabs: Gym is hidden until the pilot is enabled and reads Join gym when unlinked. */
export function useMemberTabs(): readonly ShellTab[] {
  const { gymTab } = useShell();
  return tabsFor({ kind: 'personal', gym: gymTab }, 'member');
}

/**
 * True while the account's gym roles are still being read (a cold start). A staff layout waits then: no tabs yet
 * means "not known", not "no staff role", so it must not send the member back to Today on that account.
 */
export function useStaffAccessPending(): boolean {
  return useShell().gyms.status === 'loading';
}

/**
 * The staff shell's tabs for the gym in the path. The role is the shell's own, the one the route gate admitted
 * the route on, so the gate and the tabs never read two answers. Empty when the account holds no staff role
 * there, or when its gym memberships are loading or unreadable.
 */
export function useStaffTabs(): readonly ShellTab[] {
  const { gymId } = useLocalSearchParams<{ gymId: string }>();
  const { gyms } = useShell();
  const role = gyms.status === 'ready' ? gyms.value.roles.get(gymId.toLowerCase()) : undefined;
  return tabsFor({ kind: 'gym', gymId }, role ?? '');
}
