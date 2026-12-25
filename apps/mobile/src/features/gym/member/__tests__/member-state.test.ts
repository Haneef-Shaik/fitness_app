import { mainAction, membershipNow, visitedOn } from '../member-state';

const today = '2026-12-25';
const term = (
  id: string,
  starts_on: string,
  ends_on: string,
  cancelled_on: string | null = null,
) => ({
  id,
  starts_on,
  ends_on,
  cancelled_on,
  snapshot: { name: 'One month' },
});
const freeze = (status: string, starts_on: string, ends_on: string) => ({
  status,
  starts_on,
  ends_on,
});
const account = (over: object = {}) => ({ memberships: [], freezes: [], ...over });

describe('membershipNow: what a member holds today', () => {
  test('an active term runs through the day before it ends, with its plan name', () => {
    expect(
      membershipNow(account({ memberships: [term('a', '2026-12-01', '2027-01-01')] }), today),
    ).toEqual({ kind: 'active', validThrough: '2026-12-31', planName: 'One month' });
  });

  test('an approved pause that covers today wins over the dates; the return day is not paused', () => {
    const memberships = [term('a', '2026-12-01', '2027-01-01')];
    expect(
      membershipNow(
        account({ memberships, freezes: [freeze('approved', '2026-12-20', '2026-12-28')] }),
        today,
      ),
    ).toEqual({ kind: 'paused', until: '2026-12-28' });
    for (const freezes of [
      [freeze('pending', '2026-12-20', '2026-12-28')],
      [freeze('approved', '2026-12-20', '2026-12-25')],
    ])
      expect(membershipNow(account({ memberships, freezes }), today).kind).toBe('active');
  });

  test('nothing, a cancelled term and an ended one are told apart', () => {
    expect(membershipNow(account(), today).kind).toBe('none');
    expect(
      membershipNow(
        account({ memberships: [term('a', '2026-12-01', '2027-01-01', '2026-12-10')] }),
        today,
      ).kind,
    ).toBe('cancelled');
    expect(
      membershipNow(account({ memberships: [term('a', '2026-10-01', '2026-11-01')] }), today).kind,
    ).toBe('ended');
  });
});

describe('mainAction: the one thing to do next', () => {
  const base = {
    archived: false,
    membership: 'active' as const,
    hasEarlierTerm: true,
    due: 0,
    requestWaiting: false,
    canIssue: true,
    canRequest: false,
  };
  test.each([
    ['archived first of all', { archived: true, due: 100 }, 'restore'],
    ['no membership ever', { membership: 'none', hasEarlierTerm: false }, 'start'],
    ['a membership that ended', { membership: 'ended', due: 100 }, 'renew'],
    [
      'a cancelled one, with nothing left to renew',
      { membership: 'cancelled', hasEarlierTerm: false },
      'start',
    ],
    ['dues', { due: 100 }, 'payment'],
    ['nothing pending', {}, 'visit'],
    ['a pause is not a missing membership', { membership: 'paused' }, 'visit'],
    ['one that starts later is not missing either', { membership: 'upcoming' }, 'visit'],
  ] as const)('%s', (_name, over, expected) => {
    expect(mainAction({ ...base, ...over })).toBe(expected);
  });

  test('front desk asks for a renewal instead, and only once', () => {
    const desk = { ...base, membership: 'ended' as const, canIssue: false, canRequest: true };
    expect(mainAction(desk)).toBe('request');
    expect(mainAction({ ...desk, requestWaiting: true })).toBe('visit');
    expect(mainAction({ ...desk, requestWaiting: true, due: 100 })).toBe('payment');
  });
});

test('visitedOn: a visit the gym counts as real, on that day; an unverified one can still be marked', () => {
  const visit = (verification: string, local_date = today) => ({ verification, local_date });
  expect(visitedOn([visit('staff_verified')], today)).toBe(true);
  expect(visitedOn([visit('self_verified')], today)).toBe(true);
  expect(visitedOn([visit('unverified')], today)).toBe(false);
  expect(visitedOn([visit('staff_verified', '2026-12-24')], today)).toBe(false);
});
