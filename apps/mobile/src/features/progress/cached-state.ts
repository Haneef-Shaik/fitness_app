import type { CachedContentProps } from '@/states/CachedContent';

interface MemberState {
  offline: boolean;
  error: string | null;
  lastLoadedAt: string | null;
  profile: { timezone: string };
  store: { sync(): Promise<void> };
}

/**
 * PRD §19.3 for the screens fed by the member store (Today, Progress, Goals, body trend, analytics): saved content stays,
 * with "Last updated" from the store's last kept load. Offline says so; a refresh whose copy could not be kept (the store's
 * error) says the refresh failed and offers Try again. With neither, the content is current and no banner shows.
 */
export function cachedState(member: MemberState): CachedContentProps {
  return {
    staleReason: member.offline ? 'offline' : member.error ? 'error' : null,
    lastUpdated: member.lastLoadedAt,
    timeZone: member.profile.timezone,
    onRetry: () => {
      void member.store.sync();
    },
  };
}
