import type { Href } from 'expo-router';

/**
 * The roles the database allows in `gym_roles` (check constraint in the gym_operations migration). There is
 * no trainer role (PRD 19.1); a retired or unknown value is not a staff role.
 */
export const STAFF_ROLES = ['owner', 'manager', 'front_desk'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** A staff role, or null for anything else: a member, a retired role, a typo or a non-string. */
export function parseStaffRole(raw: unknown): StaffRole | null {
  return STAFF_ROLES.find((role) => role === raw) ?? null;
}

/**
 * What the member shell shows for Gym (PRD 19.1, DEC-01): hidden until the pilot is enabled; once enabled,
 * a member with no linked gym gets Join gym rather than an empty card.
 */
export type GymTabState = 'hidden' | 'unlinked' | 'linked';

/** The workspace the shell is showing: the account's own, or one gym it is authorised for. */
export type Workspace =
  | { readonly kind: 'personal'; readonly gym: GymTabState }
  | { readonly kind: 'gym'; readonly gymId: string };

/** Where a denied or missing route lands: the home of the workspace the member is in. */
export function workspaceHome(workspace: Workspace): Href {
  return workspace.kind === 'gym'
    ? { pathname: '/gym/[gymId]/today', params: { gymId: workspace.gymId } }
    : '/today';
}
