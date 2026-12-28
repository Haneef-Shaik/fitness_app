import { ELIGIBILITY_REASONS } from '@fitlog/domain';
import {
  standingOfEntry,
  standingOfVerification,
  standingOfVisit,
  usualStanding,
  reasonKey,
  STANDING_KEYS,
} from '../visit-standing';
import { en } from '@/lib/i18n/en';
import { hi } from '@/lib/i18n/hi';

// G19.app: the app never says more than it knows. A visit is saved on this phone, confirmed by the gym, a phone check-in (the band
// is a phone's word), one whose time is unclear, or not accepted. "Verified" never describes any of them.
describe('what a stored verification means to a member', () => {
  test.each([
    ['staff_verified', 'staff'],
    ['self_verified', 'self'],
    ['unverified', 'unverified'],
    ['needs_review', 'timeUnclear'],
  ] as const)('%s is %s', (verification, standing) => {
    expect(standingOfVerification(verification)).toBe(standing);
  });

  test('a word the app does not know is not confirmed, and never a time problem it cannot know of', () => {
    expect(standingOfVerification('quantum_verified')).toBe('unknown');
    expect(standingOfVerification('')).toBe('unknown');
  });
});

describe('what a check-in kept on this phone means', () => {
  const base = { result: null } as const;
  test('queued is pending', () => {
    expect(standingOfEntry({ ...base, status: 'pending' })).toBe('pending');
  });
  test('refused is not accepted, which is not the same as a time to check', () => {
    expect(standingOfEntry({ ...base, status: 'needs_attention' })).toBe('refused');
  });
  test('answered takes the answer of the server', () => {
    expect(standingOfEntry({ status: 'synced', result: { verification: 'unverified' } })).toBe(
      'unverified',
    );
    expect(standingOfEntry({ status: 'synced', result: { verification: 'needs_review' } })).toBe(
      'timeUnclear',
    );
  });
  test('answered with no result is not confirmed, not success', () => {
    expect(standingOfEntry({ status: 'synced', result: null })).toBe('unknown');
  });
});

describe('a visit staff read, whose review is known', () => {
  test.each([
    ['needs_review', null, 'toCheck'],
    ['needs_review', 'accepted', 'timeAccepted'],
    ['needs_review', 'rejected', 'refused'],
    ['unverified', null, 'unverified'],
    ['staff_verified', null, 'staff'],
  ] as const)('%s reviewed %s is %s', (verification, review, standing) => {
    expect(standingOfVisit({ verification, review })).toBe(standing);
  });

  test('only what the gym itself recorded goes without a word', () => {
    expect(usualStanding('staff')).toBe(true);
    for (const other of ['self', 'unverified', 'toCheck', 'refused', 'unknown'] as const)
      expect(usualStanding(other)).toBe(false);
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

  test('no standing says "verified", and a phone check-in is called one', () => {
    for (const key of STANDING_KEYS) expect(en[key]).not.toMatch(/verified/i);
    const self = String((en as Record<string, string>)['visitStandingSelf']);
    expect(self).toMatch(/check-?in/i);
  });
});
