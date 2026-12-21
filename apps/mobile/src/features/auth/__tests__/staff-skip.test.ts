import type { OnboardingStep } from '@/data/onboarding';
import type { GymAccess } from '@/shell/deep-link';
import { isPersonalSetupStep, loadStaffSkip, staffSkipsSetup } from '../staff-skip';

// D19 (SC-5.staff): an account whose only role is gym staff skips the member's own setup. Nothing before activation is
// skipped: the notices, the date of birth and the under-18 refusal stay, and an account that is both staff and a gym member
// does not skip. G18.app (AC07, "without full fitness setup"): an adult whose only tie to a gym is a link to a register row
// (an invited member) skips the personal setup too, so the invite lands on their gym card.

const GYM_A = '11111111-1111-4111-8111-111111111111';
const GYM_B = '22222222-2222-4222-8222-222222222222';
const access = (roles: Record<string, string>, linked: Record<string, string> = {}): GymAccess => ({
  roles: new Map(Object.entries(roles)),
  linked: new Map(Object.entries(linked)),
});

const SETUP: readonly OnboardingStep[] = ['units', 'experience', 'schedule', 'goal', 'body'];
const NOT_SETUP: readonly OnboardingStep[] = [
  'sign_in',
  'verify_email',
  'unavailable',
  'eligibility',
  'home',
];

describe('isPersonalSetupStep', () => {
  it.each(SETUP)('%s is a personal setup step', (step) => {
    expect(isPersonalSetupStep(step)).toBe(true);
  });
  it.each(NOT_SETUP)('%s is not', (step) => {
    expect(isPersonalSetupStep(step)).toBe(false);
  });
});

describe('staffSkipsSetup', () => {
  it.each(SETUP)('an owner, manager or front desk with no register link skips %s', (step) => {
    for (const role of ['owner', 'manager', 'front_desk']) {
      expect(staffSkipsSetup(step, access({ [GYM_A]: role }))).toBe(true);
    }
  });

  it('does not skip the eligibility step, whatever the roles are (age and notices stay)', () => {
    expect(staffSkipsSetup('eligibility', access({ [GYM_A]: 'owner' }))).toBe(false);
  });

  it.each(NOT_SETUP)('does not change what %s means', (step) => {
    expect(staffSkipsSetup(step, access({ [GYM_A]: 'owner' }))).toBe(false);
  });

  it('an account that is also linked to a register row (staff and member) does not skip', () => {
    expect(staffSkipsSetup('units', access({ [GYM_A]: 'owner' }, { [GYM_A]: 'row-1' }))).toBe(
      false,
    );
    // linked in another gym than the one it staffs: still a member somewhere
    expect(staffSkipsSetup('units', access({ [GYM_A]: 'owner' }, { [GYM_B]: 'row-2' }))).toBe(
      false,
    );
  });

  it('a mixed account (a retired role in one gym, staff in another) skips; linked anywhere it does not', () => {
    expect(staffSkipsSetup('units', access({ [GYM_A]: 'trainer', [GYM_B]: 'owner' }))).toBe(true);
    expect(
      staffSkipsSetup(
        'units',
        access({ [GYM_A]: 'trainer', [GYM_B]: 'owner' }, { [GYM_A]: 'row' }),
      ),
    ).toBe(false);
  });

  it.each(SETUP)(
    'a linked member with no staff role skips %s (AC07: the invite lands on the gym card)',
    (step) => {
      expect(staffSkipsSetup(step, access({}, { [GYM_A]: 'row-1' }))).toBe(true);
    },
  );

  it('a linked member is still asked for the notices and the date of birth', () => {
    expect(staffSkipsSetup('eligibility', access({}, { [GYM_A]: 'row-1' }))).toBe(false);
    expect(staffSkipsSetup('home', access({}, { [GYM_A]: 'row-1' }))).toBe(false);
  });

  it('a retired role with a link is a linked member: it skips', () => {
    expect(staffSkipsSetup('units', access({ [GYM_A]: 'trainer' }, { [GYM_A]: 'row-1' }))).toBe(
      true,
    );
  });

  it('a new member (no role, no link) does not skip', () => {
    expect(staffSkipsSetup('units', access({}))).toBe(false);
  });

  it('a retired or unknown role value never counts as staff', () => {
    expect(staffSkipsSetup('units', access({ [GYM_A]: 'trainer' }))).toBe(false);
    expect(staffSkipsSetup('units', access({ [GYM_A]: '' }))).toBe(false);
  });

  it('roles that could not be read are not a reason to skip', () => {
    expect(staffSkipsSetup('units', null)).toBe(false);
  });
});

describe('loadStaffSkip', () => {
  it('answers false (a server answer) for a staff-only roles answer that is not staff-only', async () => {
    expect(await loadStaffSkip('user', 'units', async () => access({}))).toBe(false);
  });

  it('reads the account roles only for a setup step', async () => {
    const read = jest.fn(async () => access({ [GYM_A]: 'front_desk' }));
    expect(await loadStaffSkip('user', 'home', read)).toBe(false);
    expect(await loadStaffSkip('user', 'eligibility', read)).toBe(false);
    expect(await loadStaffSkip('user', 'unavailable', read)).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(await loadStaffSkip('user', 'units', read)).toBe(true);
    expect(read).toHaveBeenCalledWith('user');
  });

  it('a failed read cannot tell (null): member setup, never skipping', async () => {
    const read = jest.fn(async () => {
      throw new Error('Network request failed');
    });
    expect(await loadStaffSkip('user', 'units', read)).toBeNull();
  });

  it('a read that throws before it returns a promise falls back too', async () => {
    const read = jest.fn(() => {
      throw new TypeError('chain.is is not a function');
    });
    expect(await loadStaffSkip('user', 'goal', read)).toBeNull();
  });

  it('a read that never answers falls back after the wait, so a hung network cannot hold setup back', async () => {
    jest.useFakeTimers();
    try {
      const read = jest.fn(() => new Promise<GymAccess>(() => {}));
      const result = loadStaffSkip('user', 'units', read, 50);
      await jest.advanceTimersByTimeAsync(60);
      expect(await result).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
