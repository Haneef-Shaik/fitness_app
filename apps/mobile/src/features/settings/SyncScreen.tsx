import { useMember } from '@/data/MemberProvider';
import { SyncCentre } from '@/states/SyncCentre';
import { t } from '@/lib/i18n';
import { Header, Screen } from '@/ui';

export function SyncScreen() {
  const { operations, syncing, store, offline, profile } = useMember();
  return (
    <Screen>
      <Header title={t('syncCentre')} back />
      <SyncCentre
        items={operations}
        syncing={syncing}
        offline={offline}
        lastUpdated={null}
        timeZone={profile.timezone}
        onSync={() => {
          void store.sync();
        }}
      />
    </Screen>
  );
}
