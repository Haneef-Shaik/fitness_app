import { useState } from 'react';
import { ALERT_DISPOSITIONS, type AlertRefusal, type RetentionAlert } from '@fitlog/domain';
import { formatDay, t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Choice, Sheet } from '@/ui';
import type { CallMember } from './calls-api';
import { noVisitLine } from './CallCards';
import { DISPOSITION_KEYS, EVIDENCE_COPY, HINT_KEYS } from './copy-keys';
import {
  EMPTY_DRAFT,
  EVIDENCE_KEYS,
  evidenceRefusal,
  outcomePayload,
  withContact,
  withEvidence,
  type EvidenceKey,
  type OutcomeDraft,
} from './outcome';

/**
 * O-14a: the contact result and the absence check, chosen apart. Capture evidence is offered only when every open day of the period is
 * marked fully captured.
 */
export function OutcomeSheet({
  alert,
  member,
  today,
  captureComplete,
  busy,
  problem,
  onSave,
  onDismiss,
}: {
  readonly alert: RetentionAlert;
  readonly member: CallMember | undefined;
  /** The gym's own day, as the server read the lists. */
  readonly today: string;
  readonly captureComplete: boolean;
  readonly busy: boolean;
  readonly problem: CopyKey | null;
  readonly onSave: (payload: NonNullable<ReturnType<typeof outcomePayload>>) => void;
  readonly onDismiss: () => void;
}) {
  const [draft, setDraft] = useState<OutcomeDraft>(EMPTY_DRAFT);
  const [refused, setRefused] = useState<AlertRefusal | 'contact_first' | null>(null);
  // A capture gap that appears while the sheet is open takes the capture line away; the choice behind it goes too, for good.
  if (!captureComplete && draft.evidence === 'absence_capture') {
    setDraft({ ...draft, evidence: 'unknown' });
  }
  const payload = outcomePayload(alert.id, draft);
  const choices = EVIDENCE_KEYS.filter((key) => key !== 'absence_capture' || captureComplete);

  function chooseContact(disposition: (typeof ALERT_DISPOSITIONS)[number]) {
    setRefused(evidenceRefusal(disposition, draft.evidence));
    setDraft(withContact(draft, disposition));
  }

  function chooseEvidence(evidence: EvidenceKey) {
    setRefused(
      evidence === 'unknown'
        ? null
        : draft.disposition
          ? evidenceRefusal(draft.disposition, evidence)
          : 'contact_first',
    );
    setDraft(withEvidence(draft, evidence));
  }

  return (
    <Sheet
      visible
      title={t('gymCallsOutcomeTitle')}
      closeLabel={t('gymCallsSheetClose')}
      onDismiss={onDismiss}
    >
      <AppText tone="muted">
        {member ? `${member.name} · ${noVisitLine(alert, today)}` : noVisitLine(alert, today)}
      </AppText>
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('gymCallsContactQuestion')}
      </AppText>
      {ALERT_DISPOSITIONS.map((disposition) => (
        <Choice
          key={disposition}
          label={t(DISPOSITION_KEYS[disposition])}
          selected={draft.disposition === disposition}
          onPress={() => chooseContact(disposition)}
        />
      ))}
      <AppText variant="titleMedium" accessibilityRole="header">
        {tf('gymCallsEvidenceQuestion', {
          from: formatDay(alert.periodStart, today),
          to: formatDay(alert.periodEnd, today),
        })}
      </AppText>
      {choices.map((key) => (
        <Choice
          key={key}
          label={t(EVIDENCE_COPY[key])}
          selected={draft.evidence === key}
          onPress={() => chooseEvidence(key)}
        />
      ))}
      {refused && (
        <Banner
          kind="warning"
          message={t(refused === 'contact_first' ? 'gymCallsContactFirst' : HINT_KEYS[refused])}
        />
      )}
      <AppText variant="caption" tone="muted">
        {t('gymCallsEvidenceNote')}
      </AppText>
      {problem && <Banner kind="error" message={t(problem)} />}
      <AppButton
        label={t('gymCallsSave')}
        loading={busy}
        disabled={!payload}
        onPress={() => {
          if (payload) onSave(payload);
        }}
      />
    </Sheet>
  );
}
