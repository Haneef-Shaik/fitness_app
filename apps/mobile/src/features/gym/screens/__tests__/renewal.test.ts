import { defaultRenewalStart, overlapping, renewalTarget } from '../renewal';

const ms = (id: string, starts: string, ends: string, cancelled: string | null = null) => ({
  id,
  starts_on: starts,
  ends_on: ends,
  cancelled_on: cancelled,
});

describe('renewalTarget: the membership a renewal continues', () => {
  test('is the latest-ending membership that was not cancelled', () => {
    expect(
      renewalTarget([
        ms('a', '2026-01-01', '2026-02-01'),
        ms('b', '2026-02-01', '2026-03-01'),
        ms('c', '2026-03-01', '2026-04-01', '2026-03-05'),
      ]),
    ).toMatchObject({ id: 'b' });
  });
  test('is null for a member who never had one, or only cancelled ones', () => {
    expect(renewalTarget([])).toBeNull();
    expect(renewalTarget([ms('a', '2026-01-01', '2026-02-01', '2026-01-10')])).toBeNull();
  });
});

describe('defaultRenewalStart (the server refuses a renewal that does not start where the open term ends)', () => {
  test('starts where the current term ends while that is still ahead or today', () => {
    expect(defaultRenewalStart(ms('a', '2026-12-01', '2027-01-01'), '2026-12-06')).toBe(
      '2027-01-01',
    );
    expect(defaultRenewalStart(ms('a', '2026-11-06', '2026-12-06'), '2026-12-06')).toBe(
      '2026-12-06',
    );
  });
  test('starts today once the term has ended, or when there is none', () => {
    expect(defaultRenewalStart(ms('a', '2026-10-01', '2026-11-01'), '2026-12-06')).toBe(
      '2026-12-06',
    );
    expect(defaultRenewalStart(null, '2026-12-06')).toBe('2026-12-06');
  });
});

describe('overlapping: the membership that already covers part of the days', () => {
  const held = [
    ms('a', '2026-01-01', '2026-02-01'),
    ms('b', '2026-03-01', '2026-04-01', '2026-03-02'),
  ];
  test.each([
    ['2025-12-15', '2026-01-02', 'a'],
    ['2026-01-31', '2026-02-28', 'a'],
    ['2025-12-01', '2026-06-01', 'a'],
  ])('%s to %s meets it', (from, to, id) => {
    expect(overlapping(held, from, to)?.id).toBe(id);
  });
  test('the day it ends is free, and a cancelled one takes no days', () => {
    expect(overlapping(held, '2026-02-01', '2026-03-31')).toBeUndefined();
    expect(overlapping(held, '2025-12-01', '2026-01-01')).toBeUndefined();
  });
});
