import {
  ALERT_DISPOSITIONS,
  alertCommandSchema,
  alertOutcomeRefusal,
} from '@fitlog/domain';
import {
  EMPTY_DRAFT,
  EVIDENCE,
  EVIDENCE_KEYS,
  evidenceRefusal,
  outcomePayload,
  withContact,
  withEvidence,
} from '../outcome';

const ALERT = '22222222-2222-4222-8222-222222222222';

describe('the outcome draft keeps contact and absence verification apart', () => {
  it('starts with no contact result and Unknown evidence', () => {
    expect(EMPTY_DRAFT).toEqual({ disposition: null, evidence: 'unknown' });
    expect(EVIDENCE.unknown).toEqual({ verification: 'unknown', basis: 'none' });
    expect(outcomePayload(ALERT, EMPTY_DRAFT)).toBeNull();
  });

  it.each(ALERT_DISPOSITIONS)('%s never verifies anything by itself', (disposition) => {
    const draft = withContact(EMPTY_DRAFT, disposition);
    expect(draft).toEqual({ disposition, evidence: 'unknown' });
    expect(outcomePayload(ALERT, draft)).toEqual({
      alertId: ALERT,
      disposition,
      verification: 'unknown',
      basis: 'none',
    });
  });

  it('every evidence choice other than Unknown names both a verification and its basis', () => {
    expect(EVIDENCE_KEYS).toEqual([
      'unknown',
      'absence_member',
      'absence_capture',
      'alarm_member',
      'alarm_visit',
    ]);
    expect(Object.values(EVIDENCE)).toEqual([
      { verification: 'unknown', basis: 'none' },
      { verification: 'verified_absence', basis: 'member_confirmed_absence' },
      { verification: 'verified_absence', basis: 'complete_capture' },
      { verification: 'verified_false_alarm', basis: 'member_confirmed_attendance' },
      { verification: 'verified_false_alarm', basis: 'verified_visit' },
    ]);
  });

  describe.each(ALERT_DISPOSITIONS)('with contact result %s', (disposition) => {
    it.each(EVIDENCE_KEYS)('evidence %s is sent only if the shared rule allows it', (evidence) => {
      const refusal = alertOutcomeRefusal({ disposition, ...EVIDENCE[evidence] });
      expect(evidenceRefusal(disposition, evidence)).toBe(refusal);
      const draft = withEvidence(withContact(EMPTY_DRAFT, disposition), evidence);
      const payload = outcomePayload(ALERT, draft);
      if (refusal) {
        expect(draft.evidence).toBe('unknown');
        expect(payload?.verification).toBe('unknown');
      } else {
        expect(payload).toEqual({ alertId: ALERT, disposition, ...EVIDENCE[evidence] });
        expect(
          alertCommandSchema.safeParse({ id: ALERT, gymId: ALERT, kind: 'alert.outcome', payload })
            .success,
        ).toBe(true);
      }
    });
  });

  it('a new contact result that the evidence contradicts puts the evidence back to Unknown', () => {
    const confirmed = withEvidence(withContact(EMPTY_DRAFT, 'contacted'), 'absence_member');
    expect(confirmed.evidence).toBe('absence_member');
    expect(withContact(confirmed, 'no_response')).toEqual({
      disposition: 'no_response',
      evidence: 'unknown',
    });
  });

  it('a new contact result that the evidence allows keeps the evidence the person chose', () => {
    const captured = withEvidence(withContact(EMPTY_DRAFT, 'contacted'), 'absence_capture');
    expect(withContact(captured, 'no_response').evidence).toBe('absence_capture');
  });

  it('evidence cannot be chosen before the contact result', () => {
    expect(withEvidence(EMPTY_DRAFT, 'absence_member')).toEqual(EMPTY_DRAFT);
  });

  it('does not change the draft it was given', () => {
    const before = withContact(EMPTY_DRAFT, 'contacted');
    const frozen = Object.freeze({ ...before });
    withEvidence(frozen, 'absence_member');
    withContact(frozen, 'declined');
    expect(frozen).toEqual({ disposition: 'contacted', evidence: 'unknown' });
  });
});
