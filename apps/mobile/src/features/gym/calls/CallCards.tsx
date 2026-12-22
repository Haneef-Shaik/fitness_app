import type { RetentionAlert, RetentionCalls } from '@fitlog/domain';
import { formatDate, formatNumber, t, tf } from '@/lib/i18n';
import { AppButton, AppText, Card } from '@/ui';
import type { CallMember } from './calls-api';
import { ContactActions } from './ContactActions';
import { DISPOSITION_KEYS, REASON_KEYS, VERIFICATION_KEYS } from './copy-keys';
import { PersonHeader } from './PersonHeader';

type Renewal = RetentionCalls['overdueRenewals'][number];

export function RenewalCard({
  renewal,
  member,
  onOpenMember,
}: {
  readonly renewal: Renewal;
  readonly member: CallMember | undefined;
  readonly onOpenMember: () => void;
}) {
  return (
    <Card>
      <PersonHeader
        member={member}
        line={tf('gymCallsTermEnded', {
          date: formatDate(renewal.lastIncluded),
          days: formatNumber(renewal.daysOverdue),
        })}
      />
      <ContactActions member={member} contactAllowed={renewal.contactAllowed} />
      <AppButton label={t('gymCallsMember')} variant="outline" onPress={onOpenMember} />
    </Card>
  );
}

export interface AlertActions {
  readonly busy: boolean;
  readonly onSnooze: () => void;
  readonly onClose: () => void;
  readonly onOpenMember: () => void;
}

/** The interval an absence alert was raised for. It says what was counted, never that the member stayed away. */
export const noVisitLine = (alert: RetentionAlert): string =>
  tf('gymCallsNoVisit', {
    from: formatDate(alert.periodStart),
    to: formatDate(alert.periodEnd),
  });

function praiseLine(alert: RetentionAlert): string {
  return alert.rule === 'praise_streak' && alert.milestone !== null
    ? tf('gymCallsPraiseStreak', { weeks: formatNumber(alert.milestone) })
    : t('gymCallsPraiseWeek');
}

/** Why an absence is as sure as it is: the reasons, and the open days that were not marked fully captured. */
function ConfidenceLines({ alert }: { readonly alert: RetentionAlert }) {
  return (
    <>
      {alert.confidence === 'low' && <AppText>{t('gymCallsLowWarning')}</AppText>}
      {alert.confidenceReasons.length > 0 && (
        <AppText variant="caption" tone="muted">
          {alert.confidenceReasons.map((reason) => t(REASON_KEYS[reason])).join(' · ')}
        </AppText>
      )}
      {alert.coverageGaps.length > 0 && (
        <AppText variant="caption" tone="muted">
          {tf('gymCallsGaps', {
            dates: alert.coverageGaps.map((date) => formatDate(date, 'dayMonth')).join(', '),
          })}
        </AppText>
      )}
    </>
  );
}

/** The last recorded outcome, as two lines: what the contact did, and separately what is known about the absence. */
function LatestOutcome({ alert }: { readonly alert: RetentionAlert }) {
  const latest = alert.latestOutcome;
  if (!latest) return null;
  return (
    <>
      <AppText variant="label">
        {tf('gymCallsLatestContact', { value: t(DISPOSITION_KEYS[latest.disposition]) })}
      </AppText>
      <AppText variant="label">
        {tf('gymCallsLatestEvidence', { value: t(VERIFICATION_KEYS[latest.verification]) })}
      </AppText>
    </>
  );
}

function CloseButtons({ busy, onSnooze, onClose, onOpenMember }: AlertActions) {
  return (
    <>
      <AppButton label={t('gymCallsSnooze')} variant="outline" disabled={busy} onPress={onSnooze} />
      <AppButton
        label={t('gymCallsCloseAlert')}
        variant="outline"
        disabled={busy}
        onPress={onClose}
      />
      <AppButton label={t('gymCallsMember')} variant="outline" onPress={onOpenMember} />
    </>
  );
}

export function AbsenceCard({
  alert,
  member,
  onLog,
  ...actions
}: AlertActions & {
  readonly alert: RetentionAlert;
  readonly member: CallMember | undefined;
  readonly onLog: () => void;
}) {
  return (
    <Card>
      <PersonHeader member={member} line={noVisitLine(alert)} />
      <ConfidenceLines alert={alert} />
      <LatestOutcome alert={alert} />
      <ContactActions member={member} contactAllowed={alert.contactAllowed} />
      <AppButton label={t('gymCallsLog')} variant="secondary" onPress={onLog} />
      <CloseButtons {...actions} />
    </Card>
  );
}

/** Praise has no outcome: there is no absence to verify (the server refuses one). */
export function PraiseCard({
  alert,
  member,
  ...actions
}: AlertActions & {
  readonly alert: RetentionAlert;
  readonly member: CallMember | undefined;
}) {
  return (
    <Card tone="tonal">
      <PersonHeader member={member} line={praiseLine(alert)} />
      <ContactActions member={member} contactAllowed={alert.contactAllowed} />
      <CloseButtons {...actions} />
    </Card>
  );
}
