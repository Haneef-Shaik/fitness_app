import { useEffect } from 'react';
import { View } from 'react-native';
import type { CheckinEntry, CheckinHint } from '@/data/gym-checkin-outbox';
import { formatDateTime, t, tf, type CopyKey } from '@/lib/i18n';
import { Pop } from '@/motion';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ShapeBadge } from '@/ui';
import { standingKey, standingOfEntry } from '../visits/visit-standing';
import { markCheckinProbe } from './checkin-probe';

export const HINT_COPY: Readonly<Record<CheckinHint, CopyKey>> = {
  poster_invalid: 'checkinHintPosterInvalid',
  poster_revoked: 'checkinHintPosterRevoked',
  link_revoked: 'checkinHintLinkRevoked',
  too_many_checkins: 'checkinHintTooMany',
  future_time: 'checkinHintFutureTime',
  invalid_input: 'checkinHintOther',
  other: 'checkinHintOther',
};

/** What the gym answered, in words that claim no more than the answer does. */
function sentNote(entry: CheckinEntry): CopyKey {
  const result = entry.result;
  if (result?.verification === 'needs_review') return 'checkinSentReview';
  if (result?.duplicate) return 'checkinSentDuplicate';
  if (result?.eligible && result.counted) return 'checkinSentCounted';
  if (result?.verification === 'unverified') return 'checkinSentUnverified';
  return 'visitStandingSelfNote';
}

/**
 * N-03: the result of a check-in. It is drawn from the record on the phone: first "saved on this phone" (the record is durable,
 * the network has not been asked or has not answered), then what the gym answered, or Needs attention with a reason in the app's
 * own words. A self check-in is "Self check-in" or "Unverified", never plain "verified" (PRD 15.1).
 */
export function CheckinResult(props: {
  readonly entry: CheckinEntry;
  readonly gymName: string;
  readonly timezone: string;
  readonly onDone: () => void;
  readonly onRemove: () => void;
  /** Given only for a refused check-in this account may send again. */
  readonly onResend?: (() => void) | undefined;
}) {
  const { entry, gymName, timezone, onDone, onRemove, onResend } = props;
  const { theme } = useTheme();
  const standing = standingOfEntry(entry);
  useEffect(() => {
    markCheckinProbe('drawn');
  }, []);
  if (entry.status === 'needs_attention') {
    return (
      <View style={{ gap: theme.spacing.lg }}>
        <Card tone="surface" radius="hero">
          <ShapeBadge icon="warning" shape="clover4" tone="neutral" />
          <AppText variant="headline" accessibilityRole="header">
            {t('checkinAttentionTitle')}
          </AppText>
          <AppText>{t(HINT_COPY[entry.hint ?? 'other'])}</AppText>
          <AppText tone="muted">{formatDateTime(entry.occurredAt, timezone)}</AppText>
        </Card>
        {onResend && <AppButton label={t('visitSendAgain')} onPress={onResend} />}
        <AppButton label={t('checkinRemove')} variant="secondary" onPress={onRemove} />
        <AppButton label={t('checkinDone')} variant="outline" onPress={onDone} />
      </View>
    );
  }
  const saved = entry.status === 'pending';
  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Card tone="accent" radius="hero">
        <Pop from={0.4}>
          <ShapeBadge
            icon={saved ? 'schedule' : 'check_circle'}
            shape="cookie12"
            tone="tonal"
            size={theme.dimensions.heroArt}
          />
        </Pop>
        <AppText variant="headline" accessibilityRole="header">
          {saved ? t('checkinSavedTitle') : tf('checkinSentTitle', { gym: gymName })}
        </AppText>
        <AppText variant="title">{t(standingKey(standing))}</AppText>
        <AppText>{saved ? tf('checkinSavedBody', { gym: gymName }) : t(sentNote(entry))}</AppText>
        <AppText tone="muted">{formatDateTime(entry.occurredAt, timezone)}</AppText>
      </Card>
      <AppText tone="muted">{t('checkinOwnWorkout')}</AppText>
      <AppButton label={t('checkinDone')} onPress={onDone} />
    </View>
  );
}
