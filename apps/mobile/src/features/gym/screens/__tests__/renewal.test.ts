import { defaultRenewalStart, renewalTarget } from '../renewal';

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
