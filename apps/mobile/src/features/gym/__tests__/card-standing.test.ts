import type { CardMembership } from '@/data/gym-link-api';
import { membershipStanding } from '../card-standing';

// N-01: where the member stands today. `endsOn` is the first day NOT covered, so a membership 16 Dec to 16 Jan is valid through 15 Jan.
const m = (over: Partial<CardMembership> & Pick<CardMembership, 'id'>): CardMembership => ({
  startsOn: '2026-12-16',
  endsOn: '2027-01-16',
  cancelledOn: null,
  planName: 'One month',
  ...over,
});

describe('membershipStanding', () => {
  it('none: no membership at all', () => {
    expect(membershipStanding([], '2026-12-21')).toEqual({ kind: 'none' });
  });

  it('active through the day before endsOn, on the last day and not after', () => {
    expect(membershipStanding([m({ id: 'a' })], '2026-12-21')).toEqual({
      kind: 'active',
      validThrough: '2027-01-15',
      planName: 'One month',
    });
    expect(membershipStanding([m({ id: 'a' })], '2027-01-15').kind).toBe('active');
    expect(membershipStanding([m({ id: 'a' })], '2027-01-16').kind).toBe('ended');
  });

  it('active from its first day, and upcoming the day before', () => {
    expect(membershipStanding([m({ id: 'a' })], '2026-12-16').kind).toBe('active');
    expect(membershipStanding([m({ id: 'a' })], '2026-12-15')).toEqual({
      kind: 'upcoming',
      startsOn: '2026-12-16',
      planName: 'One month',
    });
  });

  it('a cancelled membership is never active', () => {
    expect(membershipStanding([m({ id: 'a', cancelledOn: '2026-12-18' })], '2026-12-21')).toEqual({
      kind: 'cancelled',
    });
  });

  it('prefers the active one over an ended one and an upcoming one', () => {
    const list = [
      m({ id: 'old', startsOn: '2026-01-01', endsOn: '2026-02-01' }),
      m({ id: 'now' }),
      m({ id: 'next', startsOn: '2027-01-16', endsOn: '2027-02-16' }),
    ];
    expect(membershipStanding(list, '2026-12-21')).toMatchObject({ kind: 'active' });
  });

  it('with none active, the next upcoming wins over an ended one; else the latest ended', () => {
    const ended = m({ id: 'old', startsOn: '2026-01-01', endsOn: '2026-02-01' });
    const older = m({ id: 'older', startsOn: '2025-01-01', endsOn: '2025-02-01' });
    const next = m({ id: 'next', startsOn: '2027-03-01', endsOn: '2027-04-01' });
    expect(membershipStanding([ended, next], '2026-12-21')).toMatchObject({
      kind: 'upcoming',
      startsOn: '2027-03-01',
    });
    expect(membershipStanding([older, ended], '2026-12-21')).toEqual({
      kind: 'ended',
      validThrough: '2026-01-31',
      planName: 'One month',
    });
  });

  it('a plan with no name is a membership all the same', () => {
    expect(membershipStanding([m({ id: 'a', planName: null })], '2026-12-21')).toMatchObject({
      kind: 'active',
      planName: null,
    });
  });
});
