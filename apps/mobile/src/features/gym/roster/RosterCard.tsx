import { formatDateTime, t, tf } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card } from '@/ui';
import { useGym } from '../GymProvider';
import type { RosterView } from './use-roster';

/** Offline list status and controls: what is on this phone, how old it is, and the way to refresh or remove it. */
export function RosterCard({ roster }: { readonly roster: RosterView }) {
  const { gym } = useGym();
  return (
    <Card>
      <AppText variant="title">{t('ownRosterTitle')}</AppText>
      <AppText tone="muted">{t('ownRosterContents')}</AppText>
      {roster.roster ? (
        <AppText>
          {tf('ownRosterSynced', { time: formatDateTime(roster.roster.syncedAt, gym.timezone) })}
        </AppText>
      ) : (
        <AppText tone="muted">{t('ownRosterNever')}</AppText>
      )}
      {roster.freshness === 'stale' && <Banner kind="warning" message={t('ownRosterStale')} />}
      {roster.failed && <Banner kind="error" message={t('ownErrOffline')} />}
      <AppButton
        label={t(roster.busy ? 'ownRosterDownloading' : 'ownRosterDownload')}
        variant="secondary"
        loading={roster.busy}
        onPress={() => {
          void roster.download();
        }}
      />
      {roster.present && (
        <AppButton
          label={t('ownRosterRemove')}
          variant="outline"
          onPress={() => {
            void roster.remove();
          }}
        />
      )}
    </Card>
  );
}
