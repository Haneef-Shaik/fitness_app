import type { RetentionAlert, RetentionCalls } from '@fitlog/domain';
import { formatDay, formatNumber, t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card } from '@/ui';
import { SideButton, SideButtons } from '../SideButtons';
import type { CallMember } from './calls-api';
import { ContactActions } from './ContactActions';
import { DISPOSITION_KEYS, REASON_KEYS, VERIFICATION_KEYS } from './copy-keys';
import { PersonHeader } from './PersonHeader';
import { endedLine } from './renewal-words';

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
      <PersonHeader member={member} line={endedLine(renewal)} onOpen={onOpenMember} />
      <ContactActions member={member} contactAllowed={renewal.contactAllowed} />
    </Card>
  );
}

export interface AlertActions {
  readonly busy: boolean;
  /** Why the last command about this alert failed, shown on its own card. */
  readonly problem: CopyKey | null;
  readonly onSnooze: () => void;
  readonly onClose: () => void;
  readonly onOpenMember: () => void;
}

/** The interval an absence alert was raised for. It says what was counted, never that the member stayed away. */
export const noVisitLine = (alert: RetentionAlert, today: string): string =>
  tf('gymCallsNoVisit', {
    from: formatDay(alert.periodStart, today),
    to: formatDay(alert.periodEnd, today),
  });

function praiseLine(alert: RetentionAlert): string {
  return alert.rule === 'praise_streak' && alert.milestone !== null
    ? tf('gymCallsPraiseStreak', { weeks: formatNumber(alert.milestone) })
    : t('gymCallsPraiseWeek');
}

/** Why an absence is as sure as it is: the reasons, and the open days that were not marked fully captured. */
function ConfidenceLines({
  alert,
  today,
  partialGym,
}: {
  readonly alert: RetentionAlert;
  readonly today: string;
  readonly partialGym: boolean;
}) {
  // The reasons were fixed when the alert was raised and the gaps are read now: a day re-marked since takes the full-capture claim away.
  const reasons = alert.confidenceReasons.filter(
    (reason) =>
      (reason !== 'capture_complete' || alert.coverageGaps.length === 0) &&
      // Said once above the list for a gym that never records every visit.
      (reason !== 'gym_partial_mode' || !partialGym),
  );
  return (
    <>
      {reasons.length > 0 && (
        <AppText variant="caption" tone="muted">
          {reasons.map((reason) => t(REASON_KEYS[reason])).join(' · ')}
        </AppText>
      )}
      {alert.coverageGaps.length > 0 && (
        <AppText variant="caption" tone="muted">
          {tf('gymCallsGaps', {
            dates: alert.coverageGaps.map((date) => formatDay(date, today)).join(', '),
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

function CloseButtons({ busy, problem, onSnooze, onClose }: Omit<AlertActions, 'onOpenMember'>) {
  return (
    <>
      {problem && <Banner kind="error" message={t(problem)} />}
      <SideButtons>
        <SideButton label={t('gymCallsSnooze')} kind="outline" disabled={busy} onPress={onSnooze} />
        <SideButton
          label={t('gymCallsCloseAlert')}
          kind="outline"
          disabled={busy}
          onPress={onClose}
        />
      </SideButtons>
    </>
  );
}

export function AbsenceCard({
  alert,
  member,
  today,
  partialGym,
  onLog,
  ...actions
}: AlertActions & {
  readonly alert: RetentionAlert;
  readonly member: CallMember | undefined;
  /** The gym's own day, as the server read the lists. */
  readonly today: string;
  readonly partialGym: boolean;
  readonly onLog: () => void;
}) {
  return (
    <Card testID={`call-alert-${alert.id}`}>
      <PersonHeader
        member={member}
        line={noVisitLine(alert, today)}
        onOpen={actions.onOpenMember}
      />
      <ConfidenceLines alert={alert} today={today} partialGym={partialGym} />
      <LatestOutcome alert={alert} />
      <ContactActions member={member} contactAllowed={alert.contactAllowed} />
      <AppButton
        label={t('gymCallsLog')}
        variant="secondary"
        disabled={actions.busy}
        onPress={onLog}
      />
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
    <Card testID={`call-alert-${alert.id}`}>
      <PersonHeader member={member} line={praiseLine(alert)} onOpen={actions.onOpenMember} />
      <ContactActions member={member} contactAllowed={alert.contactAllowed} />
      <CloseButtons {...actions} />
    </Card>
  );
}
