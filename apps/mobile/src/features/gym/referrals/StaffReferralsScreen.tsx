import { useState } from 'react';
import { loadMemberNames, loadReferrals, type Referral } from '@/data/gym-challenges-api';
import { useGym } from '@/features/gym/GymProvider';
import { LoadGate, useLoad } from '@/features/gym/screens/use-load';
import { formatDateTime, t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Card, Chip, Header, Screen } from '@/ui';
import { CorrectReferralSheet } from './CorrectReferralSheet';
import { RecordReferral } from './RecordReferral';

const STAGES: Readonly<Record<Referral['stage'], CopyKey>> = {
  lead: 'chlStageLead',
  joined: 'chlStageJoined',
  linked: 'chlStageLinked',
};

async function loadAttribution(gymId: string) {
  const referrals = await loadReferrals(gymId);
  const names = await loadMemberNames(
    gymId,
    referrals.flatMap((r) => [r.memberId, r.referrerMemberId]),
  );
  return { referrals, names };
}

function Attribution({
  gymId,
  timezone,
  version,
  onChanged,
}: {
  readonly gymId: string;
  readonly timezone: string;
  readonly version: number;
  readonly onChanged: () => void;
}) {
  const { state, reload } = useLoad(() => loadAttribution(gymId), [gymId, version]);
  const [correcting, setCorrecting] = useState<string | null>(null);
  return (
    <LoadGate state={state} onRetry={reload}>
      {({ referrals, names }) => {
        const named = (id: string) => names.get(id) ?? t('chlUnknownMember');
        return (
          <>
            {referrals.length === 0 && <AppText tone="muted">{t('chlReferralsNone')}</AppText>}
            {referrals.map((referral) => (
              <Card key={referral.id}>
                <AppText variant="titleMedium">
                  {tf('chlReferredBy', {
                    name: named(referral.memberId),
                    by: named(referral.referrerMemberId),
                  })}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {formatDateTime(referral.recordedAt, timezone)}
                </AppText>
                <Chip
                  label={referral.voided ? t('chlVoided') : t(STAGES[referral.stage])}
                  tone={referral.voided ? 'neutral' : 'tonal'}
                />
                {!referral.voided && (
                  <AppButton
                    label={t('chlCorrect')}
                    variant="outline"
                    onPress={() => setCorrecting(referral.id)}
                  />
                )}
              </Card>
            ))}
            {correcting !== null && (
              <CorrectReferralSheet
                gymId={gymId}
                referralId={correcting}
                onDismiss={() => setCorrecting(null)}
                onDone={() => {
                  setCorrecting(null);
                  onChanged();
                }}
              />
            )}
          </>
        );
      }}
    </LoadGate>
  );
}

/**
 * The staff side of referrals (G22.app; PRD 17): every role records one; the owner and managers also see who referred whom and
 * correct mistakes. There is no payout figure anywhere.
 */
export function StaffReferralsScreen() {
  const { gym, can } = useGym();
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((n) => n + 1);
  return (
    <Screen>
      <Header title={t('chlReferrals')} back />
      <RecordReferral gymId={gym.id} onRecorded={changed} />
      {can('challenge.setup') && (
        <Attribution gymId={gym.id} timezone={gym.timezone} version={version} onChanged={changed} />
      )}
    </Screen>
  );
}
