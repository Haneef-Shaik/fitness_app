import { ELIGIBILITY_REASONS } from '@fitlog/domain';
import {
  standingOfEntry,
  standingOfVerification,
  reasonKey,
  STANDING_KEYS,
} from '../visit-standing';
import { en } from '@/lib/i18n/en';
import { hi } from '@/lib/i18n/hi';

// G19.app: the app never says more than it knows. A visit is Pending (only on this phone), Staff marked, Self check-in (QR; the
// band is a phone's word), Unverified, or Needs attention. The word "verified" alone never describes a self check-in.
describe('what a stored verification means to a member', () => {
  test.each([
    ['staff_verified', 'staff'],
    ['self_verified', 'self'],
    ['unverified', 'unverified'],
    ['needs_review', 'attention'],
  ] as const)('%s is %s', (verification, standing) => {
    expect(standingOfVerification(verification)).toBe(standing);
  });

  test('a word the app does not know is Needs attention, never a verified state', () => {
    expect(standingOfVerification('quantum_verified')).toBe('attention');
    expect(standingOfVerification('')).toBe('attention');
  });
});

describe('what a check-in kept on this phone means', () => {
  const base = { result: null } as const;
  test('queued is pending', () => {
    expect(standingOfEntry({ ...base, status: 'pending' })).toBe('pending');
  });
  test('refused is Needs attention', () => {
    expect(standingOfEntry({ ...base, status: 'needs_attention' })).toBe('attention');
  });
  test('answered takes the answer of the server', () => {
    expect(standingOfEntry({ status: 'synced', result: { verification: 'unverified' } })).toBe(
      'unverified',
    );
    expect(standingOfEntry({ status: 'synced', result: { verification: 'needs_review' } })).toBe(
      'attention',
    );
  });
  test('answered with no result is Needs attention, not success', () => {
    expect(standingOfEntry({ status: 'synced', result: null })).toBe('attention');
  });
});

describe('the words', () => {
  test('every standing and every eligibility reason has text in English and Hindi', () => {
    for (const key of STANDING_KEYS) {
      expect(en[key]).toBeTruthy();
      expect(hi[key]).toBeTruthy();
    }
    for (const reason of ELIGIBILITY_REASONS) {
      expect(en[reasonKey(reason)]).toBeTruthy();
      expect(hi[reasonKey(reason)]).toBeTruthy();
    }
  });

  test('no member-facing standing says plain "verified" for a self check-in', () => {
    const text = String(en[STANDING_KEYS[0]!]);
    expect(text).toBeTruthy();
    const self = String((en as Record<string, string>)['visitStandingSelf']);
    expect(self).not.toMatch(/^verified$/i);
    expect(self).toMatch(/check-?in/i);
  });
});
