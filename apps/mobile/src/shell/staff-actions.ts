import { parseStaffRole, type StaffRole } from './workspace';

/**
 * The staff actions the shell can show, with the roles that may take each one: the permission matrix in
 * PRD section 9, one row per action. Gym staff receive operational data only (PRD 16.1), so no action
 * here reads or writes a member's sessions, food, body entries, goals, photos or AI results.
 *
 * "Absent" means absent from the shell's action set: a front desk user is never offered an action the
 * matrix withholds. The server still refuses it (403); this only keeps the shell from showing it.
 */
const ACTION_ROLES = {
  // Gym settings, staff roles, offboarding, export all: owner only.
  'gym.settings': ['owner'],
  'staff.manage': ['owner'],
  'gym.offboard': ['owner'],
  'export.all': ['owner'],
  // Register: front desk may touch non-financial register fields.
  'member.create': ['owner', 'manager', 'front_desk'],
  'member.edit': ['owner', 'manager', 'front_desk'],
  'member.import': ['owner', 'manager', 'front_desk'],
  'member.archive': ['owner', 'manager', 'front_desk'],
  'member.invite': ['owner', 'manager', 'front_desk'],
  // Base membership: front desk prepares a request only; owner and manager decide.
  'membership.issue': ['owner', 'manager'],
  'membership.renew': ['owner', 'manager'],
  'membership.freeze': ['owner', 'manager'],
  'membership.cancel': ['owner', 'manager'],
  'membership.approve': ['owner', 'manager'],
  'membership.request': ['front_desk'],
  // Plans, prices, tax, discount, waiver.
  'plan.manage': ['owner', 'manager'],
  // Money: front desk records received payments and sees receipts; no reversal, refund, adjustment or report.
  'payment.record': ['owner', 'manager', 'front_desk'],
  'receipt.view': ['owner', 'manager', 'front_desk'],
  'charge.reverse': ['owner', 'manager'],
  'charge.refund': ['owner', 'manager'],
  'charge.adjust': ['owner', 'manager'],
  'report.view': ['owner', 'manager'],
  // Visits.
  'visit.view': ['owner', 'manager', 'front_desk'],
  'visit.mark': ['owner', 'manager', 'front_desk'],
  // G19.api: the device-file import and the review of a time are owner and manager only (the server refuses front desk).
  'visit.import': ['owner', 'manager'],
  'visit.review': ['owner', 'manager'],
  // Gym programme templates and offers; challenges (front desk: attendance only).
  'programme.offer': ['owner', 'manager'],
  'challenge.setup': ['owner', 'manager'],
  'challenge.attendance': ['owner', 'manager', 'front_desk'],
  // Today's calls, call outcomes, snoozes and capture-day marks (PRD 9 retention outcomes): never the front desk.
  'retention.follow_up': ['owner', 'manager'],
} as const satisfies Record<string, readonly StaffRole[]>;

export type StaffAction = keyof typeof ACTION_ROLES;
export const STAFF_ACTIONS = Object.keys(ACTION_ROLES) as StaffAction[];

/** Whether a role may take an action. An unknown, retired or missing role may take none (fail closed). */
export function canDo(role: string | null | undefined, action: StaffAction): boolean {
  const staff = parseStaffRole(role);
  if (!staff) return false;
  return (ACTION_ROLES[action] as readonly StaffRole[]).includes(staff);
}
