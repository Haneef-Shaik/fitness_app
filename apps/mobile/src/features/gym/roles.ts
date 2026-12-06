import type { CopyKey } from '@/lib/i18n';
import type { GymAccess } from '@/shell/deep-link';
import { parseStaffRole, type StaffRole } from '@/shell/workspace';

/** What an account is in one gym: a staff role, or a member linked to a register row. */
export type GymRole = StaffRole | 'member';

/**
 * The account's role in a gym, from the shell's own access data: the one answer the route gate admitted the
 * route on. A raw `gym_roles.role` that is not a staff role (a retired trainer value, a typo) never counts as
 * staff, and falls through to member only for an account linked to that gym. Null: no role here at all.
 */
export function gymRoleFor(access: GymAccess, gymId: string): GymRole | null {
  const key = gymId.toLowerCase();
  const staff = parseStaffRole(access.roles.get(key));
  if (staff) return staff;
  return access.linked.has(key) ? 'member' : null;
}

const ROLE_LABELS: Readonly<Record<GymRole, CopyKey>> = {
  owner: 'roleOwner',
  manager: 'roleManager',
  front_desk: 'roleFrontDesk',
  member: 'roleMember',
};

/** The copy key for a role's name: the person reads "Front desk", never `front_desk`. */
export function roleLabelKey(role: GymRole): CopyKey {
  return ROLE_LABELS[role];
}
