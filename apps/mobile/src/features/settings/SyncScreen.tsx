import { useMemo } from 'react';
import { useMember } from '@/data/MemberProvider';
import { SyncCentre } from '@/states/SyncCentre';
import { SyncDecisionNotices, useSyncDecisions } from '@/states/use-sync-decisions';
import { t } from '@/lib/i18n';
import { Header, Screen } from '@/ui';

export function SyncScreen() {
  const { operations, syncing, store, offline, profile } = useMember();
  // SC-1, SC-1.review: the decision for a conflict or rejection (MB-3 review API): confirmed, one at a time, with its refusals.
  const reviewIds = useMemo(
    () =>
      new Set(
        operations
          .filter((o) => o.status === 'conflict' || o.status === 'rejected')
          .map((o) => o.id),
      ),
    [operations],
  );
  const decisions = useSyncDecisions(store, reviewIds);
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
        {...decisions.centre}
      />
      <SyncDecisionNotices decisions={decisions} />
    </Screen>
  );
}
