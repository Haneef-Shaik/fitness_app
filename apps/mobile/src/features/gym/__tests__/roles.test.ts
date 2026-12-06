import type { GymAccess } from '@/shell/deep-link';
import { en } from '@/lib/i18n/en';
import { hi } from '@/lib/i18n/hi';
import { gymRoleFor, roleLabelKey, type GymRole } from '../roles';

const GYM = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const access = (roles: [string, string][], linked: [string, string][] = []): GymAccess => ({
  roles: new Map(roles),
  linked: new Map(linked),
});

describe('gymRoleFor', () => {
  it.each(['owner', 'manager', 'front_desk'] as const)('reads the staff role %s', (role) => {
    expect(gymRoleFor(access([[GYM, role]]), GYM)).toBe(role);
  });

  it('matches an upper-case gym id against the lower-case key', () => {
    expect(gymRoleFor(access([[GYM, 'owner']]), GYM.toUpperCase())).toBe('owner');
  });

  it('is member only for an account linked to that gym', () => {
    expect(gymRoleFor(access([], [[GYM, 'm1']]), GYM)).toBe('member');
    expect(gymRoleFor(access([], [['other', 'm1']]), GYM)).toBeNull();
  });

  it.each(['trainer', 'coach', '', 'OWNER', 'front-desk'])(
    'a raw %p is not staff: a stray value never reads as a staff role',
    (raw) => {
      expect(gymRoleFor(access([[GYM, raw]]), GYM)).toBeNull();
    },
  );

  it('a retired role on a gym the account is also linked to leaves it a plain member', () => {
    expect(gymRoleFor(access([[GYM, 'trainer']], [[GYM, 'm1']]), GYM)).toBe('member');
  });

  it('staff outranks a link in the same gym', () => {
    expect(gymRoleFor(access([[GYM, 'front_desk']], [[GYM, 'm1']]), GYM)).toBe('front_desk');
  });
});

describe('roleLabelKey', () => {
  it.each(['owner', 'manager', 'front_desk', 'member'] as const)(
    '%s has a plain-words label in both languages, with no database word in it',
    (role: GymRole) => {
      const key = roleLabelKey(role);
      for (const copy of [en[key], hi[key]]) {
        expect(copy).not.toMatch(/_/);
        expect(copy.length).toBeGreaterThan(2);
      }
    },
  );
});
