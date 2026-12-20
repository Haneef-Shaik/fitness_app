import { useEffect, useState, type PropsWithChildren } from 'react';
import { markStartup } from '@/lib/startup-trace';
import { AccessPending } from './AccessPending';
import { useShell } from './ShellProvider';

/** How long the navigator waits for the gym roles before it mounts anyway (the gate then fails closed). */
export const WORKSPACE_WAIT_MS = 3000;

/**
 * Holds the navigator back until the account's gym roles are known (G16.app, MS-2 finding 1).
 *
 * A cold-start link into a staff workspace names a nested route. If the navigator mounted while the roles were
 * still loading, the route gate would stand a loading panel in for the gym layout; the nested route is then
 * gone from the navigation state, the path reads as the bare gym, and the gate sends the member to Today. So
 * the router resolves the workspace first: the navigator mounts with the link intact and the gate then admits
 * or denies the real route.
 *
 * The wait is short. An unreadable answer is not waited on, and a slow network gives up after
 * `WORKSPACE_WAIT_MS`: personal logging needs identity only (it must work offline), so it is never held behind
 * a gym lookup for long. The gate still fails closed on roles that have not arrived.
 */
export function WorkspaceReady({ children }: PropsWithChildren) {
  const { gyms } = useShell();
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGaveUp(true), WORKSPACE_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  if (gyms.status === 'loading' && !gaveUp) return <AccessPending />;
  markStartup('navigator-mount');
  return <>{children}</>;
}
