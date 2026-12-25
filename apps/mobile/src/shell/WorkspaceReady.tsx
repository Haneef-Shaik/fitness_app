import { useEffect, useState, type PropsWithChildren } from 'react';
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { markStartup } from '@/lib/startup-trace';
import { AccessPending } from './AccessPending';
import { resolveDeepLink, type Resolution } from './deep-link';
import { useShell, type ShellValue } from './ShellProvider';

/** How long the navigator waits for the gym roles before it mounts anyway (the gate then fails closed). */
export const WORKSPACE_WAIT_MS = 3000;
/** The same wait for an app opened on a gym screen: nothing can be shown there until the roles are known. */
export const GYM_LINK_WAIT_MS = 15_000;

/** The link the app was opened with. On the web it is the page's own address, so only its path names the screen. */
function openedLink(): string {
  const link = Linking.getLinkingURL() ?? '';
  if (Platform.OS !== 'web' || !link) return link;
  const { pathname, search } = new URL(link);
  return `${pathname}${search}`;
}

function resolveOpened({ userId, cachedLinked, gymPilotEnabled }: ShellValue): Resolution {
  return resolveDeepLink(openedLink(), {
    identity: { userId },
    current: { kind: 'personal', gym: 'linked' },
    gyms: { status: 'loading' },
    cachedLinked,
    consent: { status: 'loading' },
    entitlements: { status: 'unavailable' },
    gymPilotEnabled,
  });
}

/**
 * Whether the app was opened on a member's own gym screen that the links kept on this phone already admit (G19.cold). Only the
 * member's own screens are `gym-linked`, so a staff link is never one.
 */
function opensOwnScreen(shell: ShellValue): boolean {
  if (!shell.cachedLinked) return false;
  const resolution = resolveOpened(shell);
  return resolution.kind === 'allow' && resolution.route.scope === 'gym-linked';
}

/** Whether the screen the app was opened on can only be decided by the gym roles. */
function needsRoles(shell: ShellValue): boolean {
  const resolution = resolveOpened(shell);
  return resolution.kind === 'pending' && resolution.waitingFor === 'tenant';
}

/**
 * Holds the navigator back until the account's gym roles are known (G16.app, MS-2 finding 1).
 *
 * A cold-start link into a staff workspace names a nested route. If the navigator mounted while the roles were
 * still loading, the route gate would stand a loading panel in for the gym layout; the nested route is then
 * gone from the navigation state, the path reads as the bare gym, and the gate sends the member to Today. So
 * the router resolves the workspace first: the navigator mounts with the link intact and the gate then admits
 * or denies the real route. A link to the member's own screen that the kept links admit does not wait: the gate
 * allows it while the roles load, so nothing is lost (G19.cold, NF-03).
 *
 * The wait is short. An unreadable answer is not waited on, and a slow network gives up after
 * `WORKSPACE_WAIT_MS`: personal logging needs identity only (it must work offline), so it is never held behind
 * a gym lookup for long. A start on a gym screen has nothing else to show, so it waits `GYM_LINK_WAIT_MS` and keeps its link.
 * The gate still fails closed on roles that have not arrived.
 */
export function WorkspaceReady({ children }: PropsWithChildren) {
  const shell = useShell();
  const { gyms } = shell;
  const [gaveUp, setGaveUp] = useState(false);
  // Held once true: the navigator is never taken down again because the kept links changed.
  const [fromPhone, setFromPhone] = useState(false);
  if (!fromPhone && gyms.status === 'loading' && opensOwnScreen(shell)) setFromPhone(true);
  const [wait] = useState(() => (needsRoles(shell) ? GYM_LINK_WAIT_MS : WORKSPACE_WAIT_MS));
  useEffect(() => {
    const timer = setTimeout(() => setGaveUp(true), wait);
    return () => clearTimeout(timer);
  }, [wait]);
  if (gyms.status === 'loading' && !gaveUp && !fromPhone) return <AccessPending />;
  markStartup('navigator-mount');
  return <>{children}</>;
}
