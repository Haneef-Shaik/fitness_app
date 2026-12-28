import { View } from 'react-native';
import type { EligibilityReason } from '@fitlog/domain';
import type { StaffVisit } from '@/data/gym-visits-api';
import { formatDateTime, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText } from '@/ui';
import { reasonKey, standingOfVisit } from './visit-standing';

const SOURCE: Readonly<Record<StaffVisit['source'], CopyKey>> = {
  staff: 'visitSourceStaff',
  self: 'visitSourceSelf',
  device: 'visitSourceDevice',
};
const BAND: Readonly<Record<'inside' | 'outside' | 'unknown', CopyKey>> = {
  inside: 'visitBandInside',
  outside: 'visitBandOutside',
  unknown: 'visitBandUnknown',
};
const CAUSE: Readonly<Record<StaffVisit['versions'][number]['cause'], CopyKey>> = {
  occurrence: 'visitCauseOccurrence',
  backdated_freeze: 'visitCauseBackdatedFreeze',
  backdated_cancellation: 'visitCauseBackdatedCancellation',
  age_correction: 'visitCauseAgeCorrection',
  membership_correction: 'visitCauseMembershipCorrection',
  link_correction: 'visitCauseLinkCorrection',
  review_accepted: 'visitCauseReviewAccepted',
  review_rejected: 'visitCauseReviewRejected',
};
const reasonsText = (reasons: readonly EligibilityReason[]) =>
  reasons.map((reason) => t(reasonKey(reason))).join('. ');

/**
 * The evidence of one visit for staff (O-12): when it happened and when it reached the gym, where it came from, what the phone
 * said (a band, never a place), why it does or does not count, and every eligibility version with its cause. A time under review
 * is accepted or rejected here by whoever may (owner and manager). Nothing staff typed about the member is shown or read.
 */
export function VisitDetail(props: {
  readonly visit: StaffVisit;
  readonly timezone: string;
  readonly canReview: boolean;
  readonly reviewing: boolean;
  readonly onReview: (decision: 'accept' | 'reject') => void;
}) {
  const { visit, timezone, canReview, reviewing, onReview } = props;
  const { theme } = useTheme();
  const happened = formatDateTime(visit.occurredAt, timezone);
  const received = formatDateTime(visit.receivedAt, timezone);
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText>
        {t('visitDetailHappened')}: {happened}
      </AppText>
      {happened !== received && (
        <AppText>
          {t('visitDetailReceived')}: {received}
        </AppText>
      )}
      <AppText>{t(SOURCE[visit.source])}</AppText>
      {visit.source === 'self' && (
        <>
          <AppText tone="muted">{t('visitDetailBand')}</AppText>
          <AppText>{t(BAND[visit.locationBand ?? 'unknown'])}</AppText>
        </>
      )}
      {visit.posterVersion !== null && (
        <AppText>{tf('visitDetailPoster', { version: visit.posterVersion })}</AppText>
      )}
      {visit.deviceId !== null && (
        <AppText>{tf('visitDetailDevice', { device: visit.deviceId })}</AppText>
      )}
      {visit.reconciledFrom !== null && <AppText>{t('visitDetailReconciled')}</AppText>}
      <AppText tone="muted">{t(visit.counted ? 'visitCounted' : 'visitNotCounted')}</AppText>
      <AppText variant="label">
        {t(visit.eligible ? 'visitEligibleYes' : 'visitEligibleNo')}
      </AppText>
      {!visit.eligible && <AppText tone="muted">{reasonsText(visit.reasons)}</AppText>}
      {/* The first version is the visit itself; only what came after it is a change. */}
      {visit.versions.length > 1 && <AppText variant="label">{t('visitDetailHistory')}</AppText>}
      {visit.versions.slice(1).map((version) => (
        <AppText key={version.version}>
          {tf('visitVersionLine', {
            cause: t(CAUSE[version.cause]),
            time: formatDateTime(version.at, timezone),
          })}
        </AppText>
      ))}
      {canReview && standingOfVisit(visit) === 'toCheck' && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppButton
            label={t('visitReviewAccept')}
            loading={reviewing}
            onPress={() => onReview('accept')}
          />
          <AppButton
            label={t('visitReviewReject')}
            variant="secondary"
            disabled={reviewing}
            onPress={() => onReview('reject')}
          />
        </View>
      )}
    </View>
  );
}
