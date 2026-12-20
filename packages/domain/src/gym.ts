import { z } from 'zod';
import { id, localDate, timestamp, timezone } from './models.ts';

// The gym tenancy, staff-role and job contract (G16.api; docs/architecture/003 §3.5, §4.3, §6 and PRD §12.1, §16.1).
// The server (supabase/migrations/20261210090000_g16_gym_tenancy.sql and 20261210090100_g16_gym_jobs.sql) is the authority;
// these schemas let the app refuse before a round trip what the RPCs would refuse. Gym staff have no health-data surface at
// all, so no schema here carries a field for sessions, food, body entries, goals, photos or AI results.

/** The three operational staff roles. `trainer` is retired: the server rejects it and so does `staffRoleSchema`. */
export const GYM_STAFF_ROLES = ['owner', 'manager', 'front_desk'] as const;
/** Roles an owner may hand out; ownership moves only by a transfer. */
export const GYM_ASSIGNABLE_ROLES = ['manager', 'front_desk'] as const;
export const GYM_RETIRED_ROLES = ['trainer'] as const;
export const staffRoleSchema = z.enum(GYM_STAFF_ROLES);
export const assignableRoleSchema = z.enum(GYM_ASSIGNABLE_ROLES);
/** The role a caller holds in one gym: staff, or `member` for a person linked to a gym member record. */
export const gymScopeSchema = z.enum([...GYM_STAFF_ROLES, 'member']);
export type StaffRole = z.infer<typeof staffRoleSchema>;
export type GymScope = z.infer<typeof gymScopeSchema>;

const gymId = id;
const commandId = id;
/** The server lower-cases and trims an invitation email; the app does the same before it sends (a schema transform would not reach the contract snapshot). */
export const normaliseGymEmail = (value: string): string => value.trim().toLowerCase();
const email = z
  .string()
  .max(254)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter a valid email address');
const staffRevision = z.number().int().min(1);

const envelope = <Kind extends string, Payload extends z.ZodType>(kind: Kind, payload: Payload) =>
  z.object({ id: commandId, gymId, kind: z.literal(kind), payload }).strict();

/**
 * The kinds gym_command_v1 serves: the finance, register and plan commands in the permission table below, and `gym.create`,
 * which any signed-in member may send for a gym that does not exist yet.
 */
export const GYM_COMMAND_KINDS = [
  'gym.create',
  'member.save',
  'member.archive',
  'plan.save',
  'membership.issue',
  'membership.cancel',
  'payment.record',
  'credit.apply',
  'charge.waive',
  'payment.refund',
  'payment.reverse',
  'visit.record',
  'visit.review',
  'visit.rebuild',
  'visit.reconcile',
  'visit.import',
  'finance.group',
  'request.prepare',
  'request.approve',
  'request.reject',
  'request.cancel',
] as const;

/**
 * gym_command_v1 (G17.owner, decision D16). `ownerId` is the id of the account that queued the command. The server refuses
 * a command whose `ownerId` is not the signed-in account (HTTP 412, hint `owner_mismatch`) or that carries none (HTTP 412,
 * hint `owner_missing`), so a sign-out and a new sign-in between the app's account check and the network send can never
 * record a payment under another staff member's name. The payload is checked by the server per kind; the owner id is not
 * part of the replay fingerprint, so a command sent before this field existed replays as the same command.
 */
export const gymCommandSchema = z
  .object({
    id: commandId,
    gymId,
    ownerId: id,
    kind: z.enum(GYM_COMMAND_KINDS),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();
export type GymCommand = z.infer<typeof gymCommandSchema>;

/** gym_admin_command_v1: owner only. The staff role revision is what a stale screen is refused on. */
export const gymAdminCommandSchema = z.discriminatedUnion('kind', [
  envelope('staff.invite', z.object({ inviteId: id, email, role: assignableRoleSchema }).strict()),
  envelope('staff.invite_revoke', z.object({ inviteId: id }).strict()),
  envelope(
    'staff.change_role',
    z.object({ userId: id, role: assignableRoleSchema, expectedRevision: staffRevision }).strict(),
  ),
  envelope('staff.revoke', z.object({ userId: id, expectedRevision: staffRevision }).strict()),
  envelope('staff.transfer_owner', z.object({ toUserId: id }).strict()),
  envelope(
    'gym.update',
    z
      .object({
        expectedRevision: staffRevision,
        name: z.string().min(1).max(100).regex(/\S/, 'A gym name is required').optional(),
        address: z.string().max(500).optional(),
        contact: z.string().max(200).optional(),
        timezone: timezone.optional(),
        openingDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
        coverageMode: z.enum(['partial', 'complete']).optional(),
      })
      .strict(),
  ),
]);
export type GymAdminCommand = z.infer<typeof gymAdminCommandSchema>;

/** The five background jobs a gym can request (architecture 003 §3.5). The payload carries only gym data and a dedupe key. */
export const GYM_JOB_KINDS = [
  'gym.export',
  'gym.offboard',
  'gym.import',
  'gym.message',
  'gym.retention',
] as const;
export const gymJobKindSchema = z.enum(GYM_JOB_KINDS);
const jobPayload = z
  .object({ dedupeKey: z.string().min(1).max(200).optional() })
  .catchall(z.union([z.string().max(2000), z.number().finite(), z.boolean(), z.null()]));
export const gymJobCommandSchema = z
  .object({ id: commandId, gymId, kind: gymJobKindSchema, payload: jobPayload })
  .strict();
export type GymJobCommand = z.infer<typeof gymJobCommandSchema>;

export const jobStatusSchema = z.enum([
  'queued',
  'running',
  'succeeded',
  'failed',
  'needs_attention',
  'cancelled',
]);
/** What gym_job_get_v1 and gym_jobs_v1 return for a job the caller's role may see. */
export const gymJobViewSchema = z.object({
  id,
  kind: gymJobKindSchema,
  status: jobStatusSchema,
  attempts: z.number().int().min(0),
  maxAttempts: z.number().int().min(1),
  lastErrorCode: z.string().nullable(),
  result: z.record(z.string(), z.unknown()).nullable(),
  runAfter: timestamp,
  createdAt: timestamp,
  updatedAt: timestamp,
});
export const gymJobEnqueueResultSchema = z.object({
  id,
  kind: gymJobKindSchema,
  status: jobStatusSchema,
  deduped: z.boolean(),
});
export type GymJobView = z.infer<typeof gymJobViewSchema>;

/** gym_workspaces_v1: the caller's gyms, as staff, as a linked member, or both. */
export const gymWorkspaceSchema = z.object({
  gymId,
  name: z.string(),
  code: z.string(),
  timezone,
  role: staffRoleSchema.nullable(),
  linkedMemberId: id.nullable(),
});
export const gymWorkspacesSchema = z.array(gymWorkspaceSchema);

/** gym_my_invites_v1: pending invitations addressed to the caller's verified email. */
export const gymInviteSchema = z.object({
  id,
  gymId,
  gymName: z.string(),
  role: assignableRoleSchema,
  expiresAt: timestamp,
});
export const gymMyInvitesSchema = z.array(gymInviteSchema);

/** gym_staff_list_v1: the owner's staff roster, with the revisions the role commands need. */
export const gymStaffListSchema = z.object({
  staff: z.array(
    z.object({
      userId: id,
      displayName: z.string().nullable(),
      role: staffRoleSchema,
      status: z.enum(['active', 'revoked']),
      revision: staffRevision,
      since: timestamp,
    }),
  ),
  invites: z.array(
    z.object({ id, email: z.string(), role: assignableRoleSchema, expiresAt: timestamp }),
  ),
});

/** gym_dashboard_v1: front desk receives the first three fields only; money totals are for owner and manager. */
export const gymDashboardSchema = z.object({
  date: localDate,
  activeMembers: z.number().int().min(0),
  visitsToday: z.number().int().min(0),
  collections: z.unknown().optional(),
  dueToday: z.unknown().optional(),
  overdue: z.unknown().optional(),
  totalDue: z.unknown().optional(),
  recentPayments: z.unknown().optional(),
});

/** Who may do what, as the server decides it. The same table is packages/domain/fixtures/gym-permissions.v1.json. */
export const gymPermissions = Object.freeze({
  gym_command_v1: {
    'member.save': ['owner', 'manager', 'front_desk'],
    'member.archive': ['owner', 'manager', 'front_desk'],
    'plan.save': ['owner', 'manager'],
    'membership.issue': ['owner', 'manager'],
    'membership.cancel': ['owner', 'manager'],
    'payment.record': ['owner', 'manager', 'front_desk'],
    'credit.apply': ['owner', 'manager', 'front_desk'],
    'charge.waive': ['owner', 'manager'],
    'payment.refund': ['owner', 'manager'],
    'payment.reverse': ['owner', 'manager'],
    'visit.record': ['owner', 'manager', 'front_desk'],
    'visit.review': ['owner', 'manager'],
    'visit.rebuild': ['owner', 'manager'],
    'visit.reconcile': ['owner', 'manager'],
    'visit.import': ['owner', 'manager'],
    'finance.group': ['owner', 'manager'],
    'request.prepare': ['owner', 'manager', 'front_desk'],
    'request.approve': ['owner', 'manager'],
    'request.reject': ['owner', 'manager'],
    'request.cancel': ['owner', 'manager', 'front_desk'],
  },
  gym_import_command_v1: {
    'import.preview': ['owner', 'manager', 'front_desk'],
    'import.commit': ['owner', 'manager', 'front_desk'],
  },
  gym_lifecycle_command_v1: {
    'export.request': ['owner'],
    'offboard.confirm': ['owner'],
    'close.confirm': ['owner'],
    'erasure.request': ['owner'],
  },
  freeze_command_v1: {
    request: ['owner', 'manager', 'front_desk', 'member'],
    approve: ['owner', 'manager'],
    reject: ['owner', 'manager'],
    unfreeze: ['owner', 'manager'],
  },
  freeze_preview_v1: {
    approve: ['owner', 'manager'],
    unfreeze: ['owner', 'manager'],
  },
  gym_admin_command_v1: {
    'staff.invite': ['owner'],
    'staff.invite_revoke': ['owner'],
    'staff.change_role': ['owner'],
    'staff.revoke': ['owner'],
    'staff.transfer_owner': ['owner'],
    'gym.update': ['owner'],
  },
  gym_job_enqueue_v1: {
    'gym.export': ['owner'],
    'gym.offboard': ['owner'],
    'gym.import': ['owner', 'manager', 'front_desk'],
    'gym.message': ['owner', 'manager'],
    'gym.retention': ['owner', 'manager'],
  },
} as const satisfies Record<string, Record<string, readonly GymScope[]>>);

/** Whether the app should offer an action to a role. The server still decides; this only hides buttons that would be refused. */
export function gymCanRun(
  surface: keyof typeof gymPermissions,
  kind: string,
  role: GymScope,
): boolean {
  const kinds: Readonly<Record<string, readonly string[]>> = gymPermissions[surface];
  return kinds[kind]?.includes(role) ?? false;
}
