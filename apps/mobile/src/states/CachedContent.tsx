import type { PropsWithChildren } from 'react';
import { View } from 'react-native';
import { t, tf } from '@/lib/i18n';
import { safeDateTime } from './safe-date-time';
import { useTheme } from '@/theme';
import { Banner, WavyProgress } from '@/ui';

export type StaleReason = 'offline' | 'error' | null;

export interface CachedContentProps {
  /** Why the saved content may be out of date; null when it is fresh. */
  staleReason: StaleReason;
  /** When the saved content was last fetched from the server; null when that is not known. */
  lastUpdated: string | number | Date | null;
  /** The account's time zone, for the "Last updated" time. */
  timeZone: string;
  /** Nothing has ever been downloaded here: the banner says so instead of calling what is below saved data. */
  neverSynced?: boolean;
  /** A refresh is running: a thin bar shows above the content, which stays. */
  refreshing?: boolean;
  /** Offered when a refresh failed. */
  onRetry?: () => void;
}

/**
 * PRD §19.3 and L-02a: valid cached content is never replaced by a spinner or an empty state when a
 * refresh fails or the phone is offline. The content stays; a banner above it says why and when it was
 * last updated, and a refresh shows a bar beside it.
 */
export function CachedContent({
  staleReason,
  lastUpdated,
  timeZone,
  neverSynced = false,
  refreshing = false,
  onRetry,
  children,
}: PropsWithChildren<CachedContentProps>) {
  const { theme } = useTheme();
  const time = lastUpdated === null ? null : safeDateTime(lastUpdated, timeZone);
  const message = neverSynced
    ? t('stateNeverSynced')
    : time === null
      ? t('stateSavedData')
      : tf('stateSavedDataUpdated', { time });
  return (
    <View style={{ gap: theme.spacing.md }}>
      {staleReason === 'offline' && (
        <Banner kind="offline" title={t('stateOfflineTitle')} message={message} />
      )}
      {staleReason === 'error' && (
        <Banner
          kind="error"
          title={t('stateRefreshFailedTitle')}
          message={message}
          actionLabel={onRetry ? t('tryAgain') : undefined}
          onAction={onRetry}
        />
      )}
      {refreshing && <WavyProgress variant="linear" value={null} label={t('stateRefreshing')} />}
      {children}
    </View>
  );
}
