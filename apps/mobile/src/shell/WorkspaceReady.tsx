import type { PropsWithChildren } from 'react';
import { AccessPending } from './AccessPending';
import { useShell } from './ShellProvider';

/**
 * Holds the navigator back until the account's gym roles are known (G16.app, MS-2 finding 1).
 *
 * A cold-start link into a staff workspace names a nested route. If the navigator mounted while the roles were
 * still loading, the route gate would stand a loading panel in for the gym layout; the nested route is then
 * gone from the navigation state, the path reads as the bare gym, and the gate sends the member to Today. So
 * the router resolves the workspace first: the navigator mounts with the link intact and the gate then admits
 * or denies the real route. An unreadable answer is not waited on (the gate fails closed on it).
 */
export function WorkspaceReady({ children }: PropsWithChildren) {
  const { gyms } = useShell();
  if (gyms.status === 'loading') return <AccessPending />;
  return <>{children}</>;
}
