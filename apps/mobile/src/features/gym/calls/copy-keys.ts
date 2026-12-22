import type {
  AbsenceConfidenceReason,
  AlertDisposition,
  AlertRouteHint,
  AlertVerification,
} from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';
import { commandErrorKey } from '../screens/command-error';
import type { EvidenceKey } from './outcome';

/** Which sentence each contract code is shown as. Each table is exhaustive: a new code in the contract fails the type check. */
export const DISPOSITION_KEYS: Readonly<Record<AlertDisposition, CopyKey>> = {
  not_contacted: 'gymCallsDisp_not_contacted',
  contacted: 'gymCallsDisp_contacted',
  already_attending: 'gymCallsDisp_already_attending',
  plans_to_return: 'gymCallsDisp_plans_to_return',
  renewed: 'gymCallsDisp_renewed',
  wrong_number: 'gymCallsDisp_wrong_number',
  declined: 'gymCallsDisp_declined',
  no_response: 'gymCallsDisp_no_response',
};

export const VERIFICATION_KEYS: Readonly<Record<AlertVerification, CopyKey>> = {
  verified_absence: 'gymCallsVer_verified_absence',
  verified_false_alarm: 'gymCallsVer_verified_false_alarm',
  unknown: 'gymCallsVer_unknown',
};

export const EVIDENCE_COPY: Readonly<Record<EvidenceKey, CopyKey>> = {
  unknown: 'gymCallsEvidence_unknown',
  absence_member: 'gymCallsEvidence_absence_member',
  absence_capture: 'gymCallsEvidence_absence_capture',
  alarm_member: 'gymCallsEvidence_alarm_member',
  alarm_visit: 'gymCallsEvidence_alarm_visit',
};

export const REASON_KEYS: Readonly<Record<AbsenceConfidenceReason, CopyKey>> = {
  gym_partial_mode: 'gymCallsReason_gym_partial_mode',
  capture_complete: 'gymCallsReason_capture_complete',
  capture_partial: 'gymCallsReason_capture_partial',
  capture_unknown: 'gymCallsReason_capture_unknown',
  prior_visits_ok: 'gymCallsReason_prior_visits_ok',
  prior_visits_few: 'gymCallsReason_prior_visits_few',
};

export const HINT_KEYS: Readonly<Record<AlertRouteHint, CopyKey>> = {
  invalid_input: 'gymCallsRefusal_invalid_input',
  coverage_mode_partial: 'gymCallsRefusal_coverage_mode_partial',
  coverage_date_invalid: 'gymCallsRefusal_coverage_date_invalid',
  coverage_days: 'gymCallsRefusal_coverage_days',
  window_invalid: 'gymCallsRefusal_window_invalid',
  capture_not_complete: 'gymCallsRefusal_capture_not_complete',
  visit_in_period: 'gymCallsRefusal_visit_in_period',
  no_verified_visit: 'gymCallsRefusal_no_verified_visit',
  outcome_not_for_praise: 'gymCallsRefusal_outcome_not_for_praise',
  alert_resolved: 'gymCallsRefusal_alert_resolved',
  basis_without_verification: 'gymCallsRefusal_basis_without_verification',
  absence_needs_evidence: 'gymCallsRefusal_absence_needs_evidence',
  false_alarm_needs_evidence: 'gymCallsRefusal_false_alarm_needs_evidence',
  no_member_confirmation: 'gymCallsRefusal_no_member_confirmation',
  contradiction: 'gymCallsRefusal_contradiction',
  plans_to_return_needs_confirmation: 'gymCallsRefusal_plans_to_return_needs_confirmation',
};

/** A refused command by its stable hint; anything else like every other gym command. The server's words are never shown. */
export function retentionErrorKey(error: unknown): CopyKey {
  const hint = (error as { hint?: unknown } | null)?.hint;
  if (typeof hint === 'string' && Object.prototype.hasOwnProperty.call(HINT_KEYS, hint)) {
    return HINT_KEYS[hint as AlertRouteHint];
  }
  return commandErrorKey(error);
}
