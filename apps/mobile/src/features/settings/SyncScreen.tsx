import { useState } from 'react';
import { useMember } from '@/data/MemberProvider';
import { SyncCentre } from '@/states/SyncCentre';
import { t } from '@/lib/i18n';
import { AppText, Dialog, Header, Screen } from '@/ui';

export function SyncScreen() {
  const { operations, syncing, store, offline, profile } = useMember();
  // SC-1: the decision for a conflict or rejection (MB-3 review API). Keep server drops local work, so it is confirmed first.
  const [discarding, setDiscarding] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [failed, setFailed] = useState(false);
  const decide = (action: () => Promise<void>, reload: boolean) => {
    setFailed(false);
    // After Keep server the workout reloads from the server: say so until that finishes (review API §4).
    setReloading(reload);
    action()
      .catch(() => setFailed(true))
      .finally(() => setReloading(false));
  };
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
        onKeepServer={setDiscarding}
        onKeepMine={(id) => decide(() => store.retryOperation(id), false)}
      />
      {reloading && (
        <AppText tone="muted" accessibilityLiveRegion="polite">
          {t('loggerLoadingServer')}
        </AppText>
      )}
      {failed && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {t('syncReviewFailed')}
        </AppText>
      )}
      <Dialog
        visible={discarding !== null}
        title={t('syncKeepServerTitle')}
        message={t('syncKeepServerBody')}
        confirmLabel={t('syncKeepServer')}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          const id = discarding;
          setDiscarding(null);
          if (id) decide(() => store.discardLocal(id), true);
        }}
        onCancel={() => setDiscarding(null)}
      />
    </Screen>
  );
}
