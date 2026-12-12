import type { CachedContentProps } from '@/states/CachedContent';

interface MemberState {
  offline: boolean;
  error: string | null;
  authPaused: boolean;
  lastLoadedAt: string | null;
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
 */
export function cachedState(member: MemberState): CachedContentProps {
  const failed = member.authPaused || Boolean(member.error);
  const state: CachedContentProps = {
    staleReason: member.offline ? 'offline' : failed ? 'error' : null,
    lastUpdated: member.lastLoadedAt,
    timeZone: member.profile.timezone,
  };
  if (member.authPaused) return state;
  return {
    ...state,
    onRetry: () => {
      void member.store.sync();
    },
  };
}
