import {
  alertOutcomeRefusal,
  type AlertBasis,
  type AlertDisposition,
  type AlertRefusal,
  type AlertVerification,
} from '@fitlog/domain';

/**
 * The outcome of a follow-up, as two separate answers (PRD 15.2): what happened on the contact (the disposition), and what is known about
 * the absence itself (a verification with the evidence behind it). Evidence starts at Unknown, and no contact result ever moves it: only
 * the person choosing an evidence line does. A combination the shared rule refuses falls back to Unknown, never to a verified state.
 */
export const EVIDENCE = {
  unknown: { verification: 'unknown', basis: 'none' },
  absence_member: { verification: 'verified_absence', basis: 'member_confirmed_absence' },
  absence_capture: { verification: 'verified_absence', basis: 'complete_capture' },
  alarm_member: { verification: 'verified_false_alarm', basis: 'member_confirmed_attendance' },
  alarm_visit: { verification: 'verified_false_alarm', basis: 'verified_visit' },
} as const satisfies Record<string, { verification: AlertVerification; basis: AlertBasis }>;

export type EvidenceKey = keyof typeof EVIDENCE;
export const EVIDENCE_KEYS = Object.keys(EVIDENCE) as readonly EvidenceKey[];

export interface OutcomeDraft {
  readonly disposition: AlertDisposition | null;
  readonly evidence: EvidenceKey;
}

export const EMPTY_DRAFT: OutcomeDraft = Object.freeze({ disposition: null, evidence: 'unknown' });

export function evidenceRefusal(
  disposition: AlertDisposition,
  evidence: EvidenceKey,
): AlertRefusal | null {
  return alertOutcomeRefusal({ disposition, ...EVIDENCE[evidence] });
}

/** The draft after a contact result is chosen. Evidence the person already chose stays only if the rule still allows it. */
export function withContact(draft: OutcomeDraft, disposition: AlertDisposition): OutcomeDraft {
  const allowed = evidenceRefusal(disposition, draft.evidence) === null;
  return { disposition, evidence: allowed ? draft.evidence : 'unknown' };
}

/** The draft after an evidence line is chosen. Without a contact result, or against the rule, it stays Unknown. */
export function withEvidence(draft: OutcomeDraft, evidence: EvidenceKey): OutcomeDraft {
  if (!draft.disposition || evidenceRefusal(draft.disposition, evidence)) {
    return { disposition: draft.disposition, evidence: 'unknown' };
  }
  return { disposition: draft.disposition, evidence };
}

/** The `alert.outcome` payload, or null while there is no contact result. */
export function outcomePayload(alertId: string, draft: OutcomeDraft) {
  if (!draft.disposition) return null;
  return { alertId, disposition: draft.disposition, ...EVIDENCE[draft.evidence] };
}
