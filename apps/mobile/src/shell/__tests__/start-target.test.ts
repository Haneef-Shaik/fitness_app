import type { GymAccess, Source } from '../deep-link';
import { startTarget } from '../start-target';

const GYM_A = '11111111-1111-4111-8111-111111111111';
const MIXED = 'abcdefab-1111-4111-8111-abcdefabcdef';
const GYM_B = '22222222-2222-4222-8222-222222222222';
const ready = (roles: [string, string][], linked: [string, string][] = []): Source<GymAccess> => ({
  status: 'ready',
  value: { roles: new Map(roles), linked: new Map(linked) },
});

describe('startTarget: where a normal start opens (D19)', () => {
  it('an ordinary account starts on Today, whatever it holds in a gym', () => {
    expect(startTarget(false, ready([[GYM_A, 'owner']]))).toBe('/today');
    expect(startTarget(false, { status: 'loading' })).toBe('/today');
  });

  it('gym staff that skipped the member setup start in the one gym they staff', () => {
    for (const role of ['owner', 'manager', 'front_desk']) {
      expect(startTarget(true, ready([[GYM_A, role]]))).toBe(`/gym/${GYM_A}/today`);
    }
  });

  it('with several gyms they start on the switcher, never on a guess', () => {
    expect(
      startTarget(
        true,
        ready([
          [GYM_A, 'owner'],
          [GYM_B, 'front_desk'],
        ]),
      ),
    ).toBe('/gyms');
  });

  it('a retired role is not a gym to start in', () => {
    expect(
      startTarget(
        true,
        ready([
          [GYM_A, 'trainer'],
          [GYM_B, 'owner'],
        ]),
      ),
    ).toBe(`/gym/${GYM_B}/today`);
    expect(startTarget(true, ready([[GYM_A, 'trainer']]))).toBe('/today');
  });

  it('waits while the roles load', () => {
    expect(startTarget(true, { status: 'loading' })).toBe('wait');
  });

  it('falls back to Today when the roles cannot be read, or there is no staff role left', () => {
    expect(startTarget(true, { status: 'unavailable' })).toBe('/today');
    expect(startTarget(true, ready([]))).toBe('/today');
  });

  it('answers with the lower-case id the route gate compares, even from an upper-case role key', () => {
    expect(startTarget(true, ready([[MIXED.toUpperCase(), 'owner']]))).toBe(`/gym/${MIXED}/today`);
  });
});
