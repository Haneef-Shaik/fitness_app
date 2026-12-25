import { daysBetween, moveStart, pauseProblem, pauseRoom } from '../pause-form';

const term = {
  id: 'ms1',
  starts_on: '2026-12-01',
  ends_on: '2027-01-01',
  snapshot: { freeze_days: 10 },
};
const freeze = (
  starts_on: string,
  ends_on: string,
  status = 'approved',
  membership_id = 'ms1',
) => ({
  membership_id,
  status,
  starts_on,
  ends_on,
});
const rules = {
  term,
  left: 10,
  today: '2026-12-10',
  manager: false,
  startsOn: '2026-12-12',
  endsOn: '2026-12-15',
};

describe('pauseRoom', () => {
  it('takes approved pauses of this membership off what was sold', () => {
    expect(
      pauseRoom(term, [
        freeze('2026-12-02', '2026-12-05'),
        freeze('2026-12-08', '2026-12-20', 'pending'),
        freeze('2026-12-08', '2026-12-20', 'approved', 'another'),
      ]),
    ).toEqual({ total: 10, left: 7 });
  });
  it('is nothing for a plan sold without pauses, and never below zero', () => {
    expect(pauseRoom({ id: 'ms1', snapshot: {} }, [])).toEqual({ total: 0, left: 0 });
    expect(pauseRoom(term, [freeze('2026-12-01', '2026-12-20')]).left).toBe(0);
  });
});

describe('pauseProblem', () => {
  it('accepts days inside the membership and the allowance', () => {
    expect(pauseProblem(rules)).toBeNull();
    expect(pauseProblem({ ...rules, startsOn: '2026-12-12', endsOn: '2026-12-22' })).toBeNull();
  });
  it.each([
    [{ left: 0 }, 'deskPauseNoneLeft'],
    [{ startsOn: '2027-01-01', endsOn: '2027-01-02' }, 'deskPauseOutside'],
    [{ startsOn: '2026-11-30' }, 'deskPauseOutside'],
    [{ startsOn: '2026-12-09' }, 'deskPausePast'],
    [{ endsOn: '2026-12-12' }, 'deskPauseBackAfter'],
    [{ endsOn: '2026-12-23' }, 'deskPauseTooLong'],
  ])('%j is refused with %s', (change, key) => {
    expect(pauseProblem({ ...rules, ...change })).toBe(key);
  });
  it('lets an owner or manager record one that has begun', () => {
    expect(pauseProblem({ ...rules, startsOn: '2026-12-09', manager: true })).toBeNull();
  });
});

it('a new first day keeps the length, and is at least one day', () => {
  expect(moveStart(rules, '2026-12-30')).toEqual({ startsOn: '2026-12-30', endsOn: '2027-01-02' });
  expect(moveStart({ startsOn: '2026-12-12', endsOn: '2026-12-12' }, '2026-12-20').endsOn).toBe(
    '2026-12-21',
  );
  expect(daysBetween('2026-12-31', '2027-01-02')).toBe(2);
});
