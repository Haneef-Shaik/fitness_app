import { useEffect, useState, type PropsWithChildren } from 'react';
import * as Linking from 'expo-linking';
import { markStartup } from '@/lib/startup-trace';
import { AccessPending } from './AccessPending';
import { resolveDeepLink } from './deep-link';
import { useShell, type ShellValue } from './ShellProvider';

/** How long the navigator waits for the gym roles before it mounts anyway (the gate then fails closed). */
export const WORKSPACE_WAIT_MS = 3000;

/**
 * Whether the app was opened on a member's own gym screen that the links kept on this phone already admit (G19.cold). Only the
 * member's own screens are `gym-linked`, so a staff link is never one.
 */
function opensOwnScreen({ userId, cachedLinked, gymPilotEnabled }: ShellValue): boolean {
  if (!cachedLinked) return false;
  const resolution = resolveDeepLink(Linking.getLinkingURL() ?? '', {
    identity: { userId },
    current: { kind: 'personal', gym: 'linked' },
    gyms: { status: 'loading' },
    cachedLinked,
    consent: { status: 'loading' },
    entitlements: { status: 'unavailable' },
    gymPilotEnabled,
  });
  return resolution.kind === 'allow' && resolution.route.scope === 'gym-linked';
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
 * a gym lookup for long. The gate still fails closed on roles that have not arrived.
 */
export function WorkspaceReady({ children }: PropsWithChildren) {
  const shell = useShell();
  const { gyms } = shell;
  const [gaveUp, setGaveUp] = useState(false);
  // Held once true: the navigator is never taken down again because the kept links changed.
  const [fromPhone, setFromPhone] = useState(false);
  if (!fromPhone && gyms.status === 'loading' && opensOwnScreen(shell)) setFromPhone(true);
  useEffect(() => {
    const timer = setTimeout(() => setGaveUp(true), WORKSPACE_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  if (gyms.status === 'loading' && !gaveUp && !fromPhone) return <AccessPending />;
  markStartup('navigator-mount');
  return <>{children}</>;
}
