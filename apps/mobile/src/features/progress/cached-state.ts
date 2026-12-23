import type { CachedContentProps } from '@/states/CachedContent';

interface MemberState {
  offline: boolean;
  error: string | null;
  authPaused: boolean;
  lastLoadedAt: string | null;
  /** The member's lists; with no sync time and nothing in any of them, nothing is here to call saved data. */
  data?: object;
  profile: { timezone: string };
  store: { sync(): Promise<void> };
}

/**
 * PRD §19.3 for the screens fed by the member store (Today, Progress, Goals, body trend, analytics): saved content stays,
 * with "Last updated" from the store's last kept load.
 * - Offline says so.
 * - A refresh that failed says so: the loaded copy could not be kept (the store's error), with Try again; or the sign-in
 *   expired (authPaused), with no Try again, because a retry would only pause again until the member signs in.
 * - With none of these the content is current and no banner shows.
 * A phone that was never synced and holds nothing says that, so an empty screen is not read as "no records" (AP-6).
 */
function holdsNothing(data: object | undefined): boolean {
  return data !== undefined && Object.values(data).every((list: unknown[]) => list.length === 0);
}

export function cachedState(member: MemberState): CachedContentProps {
  const failed = member.authPaused || Boolean(member.error);
  const state: CachedContentProps = {
    staleReason: member.offline ? 'offline' : failed ? 'error' : null,
    lastUpdated: member.lastLoadedAt,
    timeZone: member.profile.timezone,
    ...(member.lastLoadedAt === null && holdsNothing(member.data) ? { neverSynced: true } : {}),
  };
  if (member.authPaused) return state;
  return {
    ...state,
    onRetry: () => {
      void member.store.sync();
    },
  };
}
