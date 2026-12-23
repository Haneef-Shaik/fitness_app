import { useState } from 'react';
import { Share } from 'react-native';
import { loadMyReferrals, memberCommand } from '@/data/gym-challenges-api';
import { spokenCode } from '@/features/gym/challenges/challenge-view';
import { ErrorLine } from '@/features/gym/challenges/ErrorLine';
import { StatTiles } from '@/features/gym/challenges/StatTiles';
import { useCommand } from '@/features/gym/challenges/use-command';
import { useGym } from '@/features/gym/GymProvider';
import { LoadGate, useLoad } from '@/features/gym/screens/use-load';
import { t, tf } from '@/lib/i18n';
import { AppButton, AppText, Card, Dialog, Header, Screen, ShapeBadge } from '@/ui';

/**
 * N-08 (G22.app; PRD 17): my referral code and what became of the people who used it, as counts only. Sharing is a press of
 * mine, the code asks for nobody's phone number, and no reward is promised.
 */
export function ReferScreen() {
  const { gym } = useGym();
  const [version, setVersion] = useState(0);
  const [revoking, setRevoking] = useState(false);
  const command = useCommand();
  const { state, reload } = useLoad(() => loadMyReferrals(gym.id), [gym.id, version]);

  async function send(kind: 'referral.code' | 'referral.code.revoke') {
    const done = await command.run(kind, (id) =>
      memberCommand({ id, gymId: gym.id, kind, payload: {} }),
    );
    if (done) setVersion((n) => n + 1);
  }

  return (
    <Screen>
      <Header title={t('chlReferTitle')} back />
      <LoadGate state={state} onRetry={reload}>
        {({ code, counts }) => (
          <>
            <Card tone="accent" radius="hero">
              <ShapeBadge icon="star" shape="cookie9" tone="tonal" />
              <AppText variant="title">{tf('chlReferIntro', { gym: gym.name })}</AppText>
              {code !== null && (
                <>
                  <AppText variant="label">{t('chlReferYourCode')}</AppText>
                  <AppText variant="number" selectable>
                    {spokenCode(code)}
                  </AppText>
                </>
              )}
            </Card>
            {code !== null ? (
              <>
                <AppButton
                  label={t('chlReferShare')}
                  onPress={() =>
                    void Share.share({
                      message: tf('chlReferMessage', { gym: gym.name, code: spokenCode(code) }),
                    }).catch(() => undefined)
                  }
                />
                <AppButton
                  label={t('chlReferRevoke')}
                  variant="outline"
                  onPress={() => setRevoking(true)}
                />
              </>
            ) : (
              <AppButton
                label={t('chlReferGet')}
                loading={command.busy}
                onPress={() => void send('referral.code')}
              />
            )}
            <ErrorLine copyKey={command.error} />
            <AppText variant="title" accessibilityRole="header">
              {t('chlReferCounts')}
            </AppText>
            <StatTiles
              stats={[
                { key: 'lead', label: t('chlStageLead'), count: counts.lead },
                { key: 'joined', label: t('chlStageJoined'), count: counts.joined },
                { key: 'linked', label: t('chlStageLinked'), count: counts.linked },
              ]}
            />
            <AppText tone="muted">{t('chlReferNoReward')}</AppText>
          </>
        )}
      </LoadGate>
      <Dialog
        visible={revoking}
        title={t('chlReferRevokeTitle')}
        message={t('chlReferRevokeBody')}
        confirmLabel={t('chlReferRevokeConfirm')}
        cancelLabel={t('chlReferKeep')}
        onConfirm={() => {
          setRevoking(false);
          void send('referral.code.revoke');
        }}
        onCancel={() => setRevoking(false)}
      />
    </Screen>
  );
}
