import { z } from 'zod';

// The wire shapes of the G17.api register, import, front-desk request, correction group and lifecycle commands (PRD 12.2, 12.3,
// 13.3, 13.5; architecture 003 sections 4.3 and 5). The server is the authority; these schemas are what a client sends and
// reads. Money is integer paise throughout. Nothing here carries a member's personal fitness data: a gym command has no route to it.

const id = z.uuid();
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates are YYYY-MM-DD');
const paiseAmount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
// No trim() here: it would be a transform the contract snapshot drops. The server trims; this schema refuses a blank reason.
const reason = z.string().max(2000).regex(/\S/);

export const GYM_REGISTER_PAGE_DEFAULT = 50;
export const GYM_REGISTER_PAGE_MAX = 100;
export const GYM_IMPORT_ROW_MAX = 2000;
export const GYM_IMPORT_BYTES_MAX = 10_000_000;
export const GYM_IMPORT_CELL_MAX = 500;
export const GYM_EXPORT_HOURS = 48;
/** The template columns of the CSV/XLSX import (PRD 12.3), in file order. */
export const GYM_IMPORT_COLUMNS = [
  'external_member_id',
  'name',
  'phone',
  'email',
  'age_status',
  'joined_on',
  'plan_code',
  'starts_on',
  'ends_on',
  'opening_due',
  'tags',
] as const;
export const GYM_MEMBERSHIP_STATUSES = [
  'active',
  'frozen',
  'scheduled',
  'lapsed',
  'cancelled',
  'none',
] as const;
export const gymMembershipStatusSchema = z.enum(GYM_MEMBERSHIP_STATUSES);

// --- Register list: search, filters and a keyset cursor on the gym-scoped member number (default 50, at most 100).
export const gymRegisterQuerySchema = z
  .object({
    q: z.string().max(100).optional(),
    status: gymMembershipStatusSchema.optional(),
    due: z.enum(['any', 'overdue']).optional(),
    tag: z.string().max(100).optional(),
    link: z.enum(['linked', 'unlinked']).optional(),
    joinedFrom: localDate.optional(),
    joinedTo: localDate.optional(),
    archived: z.enum(['active', 'archived', 'all']).optional(),
    limit: z.number().int().min(1).max(GYM_REGISTER_PAGE_MAX).optional(),
    after: z.number().int().min(0).max(999_999_999).optional(),
  })
  .strict();
export type GymRegisterQuery = z.infer<typeof gymRegisterQuerySchema>;

/** One register line. No staff note and no account ID of a linked member is ever part of it. */
export const gymRegisterRowSchema = z
  .object({
    id,
    number: z.number().int().min(1),
    name: z.string(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    ageStatus: z.enum(['adult', 'unknown']),
    joinedOn: localDate,
    tags: z.array(z.string()),
    archived: z.boolean(),
    linkState: z.enum(['linked', 'unlinked']),
    externalId: z.string().nullable(),
    revision: z.number().int().min(1),
    status: gymMembershipStatusSchema,
    validThrough: localDate.nullable(),
    dueAmountPaise: paiseAmount,
    overdueAmountPaise: paiseAmount,
    creditAmountPaise: paiseAmount,
    pendingRequest: z.boolean(),
  })
  .strict();
export const gymRegisterPageSchema = z
  .object({
    rows: z.array(gymRegisterRowSchema).max(GYM_REGISTER_PAGE_MAX),
    limit: z.number().int().min(1).max(GYM_REGISTER_PAGE_MAX),
    nextCursor: z.number().int().min(1).nullable(),
    today: localDate,
  })
  .strict();
export type GymRegisterPage = z.infer<typeof gymRegisterPageSchema>;

/** The query to fetch the page after this one, or null at the end of the list. */
export function nextRegisterQuery(
  query: GymRegisterQuery,
  page: GymRegisterPage,
): GymRegisterQuery | null {
  return page.nextCursor === null ? null : { ...query, after: page.nextCursor };
}

// --- Import: preview (nothing is saved), then commit of the selected rows only. No invite, payment or receipt is ever created.
export const gymImportRowSchema = z
  .object({
    row: z.number().int().min(1),
    external_member_id: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    name: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    phone: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    email: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    age_status: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    joined_on: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    plan_code: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    starts_on: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    ends_on: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    opening_due: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
    tags: z.string().max(GYM_IMPORT_CELL_MAX).optional(),
  })
  .strict();
export const gymImportPreviewPayloadSchema = z
  .object({
    batchId: id,
    mode: z.enum(['create', 'create_update']),
    fileName: z.string().max(200).optional(),
    rows: z.array(gymImportRowSchema).min(1).max(GYM_IMPORT_ROW_MAX),
  })
  .strict();
export const gymImportCommitPayloadSchema = z
  .object({
    batchId: id,
    previewHash: z.string().min(1),
    selectedRows: z.array(z.number().int().min(1)).min(1).max(GYM_IMPORT_ROW_MAX),
    noticeVersion: z.string().min(1),
    reviewedDuplicates: z.array(z.number().int().min(1)).max(GYM_IMPORT_ROW_MAX).optional(),
  })
  .strict();
export const gymImportCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('import.preview'), payload: gymImportPreviewPayloadSchema }),
  z.object({ kind: z.literal('import.commit'), payload: gymImportCommitPayloadSchema }),
]);
export const gymImportRowStatusSchema = z.enum(['valid', 'error', 'duplicate', 'update']);
export const gymImportSummarySchema = z
  .object({
    rows: z.number().int().min(0),
    valid: z.number().int().min(0),
    errors: z.number().int().min(0),
    duplicates: z.number().int().min(0),
    updates: z.number().int().min(0),
  })
  .strict();
export const gymImportRowResultSchema = z.object({
  row: z.number().int().min(1),
  status: gymImportRowStatusSchema,
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  normalized: z.record(z.string(), z.unknown()),
  duplicate: z.record(z.string(), z.unknown()).nullable(),
  outcome: z.enum(['saved', 'updated', 'skipped', 'error']).nullable().optional(),
});
export const gymImportPreviewSchema = z.object({
  batchId: id,
  status: z.literal('previewed'),
  mode: z.enum(['create', 'create_update']),
  summary: gymImportSummarySchema,
  previewHash: z.string(),
  rows: z.array(gymImportRowResultSchema),
});
export const gymImportCommitResultSchema = z.object({
  batchId: id,
  status: z.literal('committed'),
  saved: z.number().int().min(0),
  updated: z.number().int().min(0),
  skipped: z.number().int().min(0),
  errors: z.number().int().min(0),
  rows: z.array(
    z.object({
      row: z.union([z.string(), z.number()]),
      outcome: z.string(),
      memberId: z.string().nullable().optional(),
      errors: z.array(z.string()).nullable().optional(),
    }),
  ),
});

// --- Front-desk requests (PRD 12.1: a request is not a charge and not an activation) and atomic correction groups (PRD 13.3).
export const gymRequestPrepareSchema = z.discriminatedUnion('type', [
  z.object({
    requestId: id,
    memberId: id,
    type: z.literal('membership.issue'),
    planId: id,
    planVersion: z.number().int().min(1),
    startsOn: localDate,
    reason,
  }),
  z.object({
    requestId: id,
    memberId: id,
    type: z.literal('membership.renew'),
    planId: id,
    planVersion: z.number().int().min(1),
    startsOn: localDate,
    renewalOf: id,
    reason,
  }),
  z.object({
    requestId: id,
    memberId: id,
    type: z.literal('membership.cancel'),
    membershipId: id,
    effectiveOn: localDate,
    reason,
  }),
]);
export const gymRequestApproveSchema = z
  .object({
    requestId: id,
    expectedRevision: z.number().int().min(1),
    previewHash: z.string().min(1),
    reason: z.string().max(2000).optional(),
  })
  .strict();
export const gymRequestDeclineSchema = z
  .object({ requestId: id, expectedRevision: z.number().int().min(1), reason })
  .strict();
export const GYM_FINANCE_STEP_KINDS = [
  'payment.record',
  'payment.reverse',
  'payment.refund',
  'charge.waive',
  'credit.apply',
] as const;
export const gymFinanceGroupSchema = z
  .object({
    groupId: id,
    reason,
    members: z
      .array(z.object({ memberId: id, expectedRevision: z.number().int().min(1) }).strict())
      .min(1)
      .max(2),
    steps: z
      .array(
        z
          .object({
            id,
            kind: z.enum(GYM_FINANCE_STEP_KINDS),
            payload: z.object({ memberId: id }).passthrough(),
          })
          .strict(),
      )
      .min(1)
      .max(6),
  })
  .strict();

// --- Lifecycle: export, offboarding, closure and erasure requests (owner only; PRD 13.5, 22.3).
export const gymLifecycleCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('export.request'), payload: z.object({}).strict() }),
  z.object({
    kind: z.literal('offboard.confirm'),
    payload: z.object({ previewHash: z.string().min(1), exportId: id }).strict(),
  }),
  z.object({
    kind: z.literal('close.confirm'),
    payload: z.object({ confirm: z.literal('close') }).strict(),
  }),
  z.object({
    kind: z.literal('erasure.request'),
    payload: z.object({ memberId: id, reason }).strict(),
  }),
]);
export const gymExportFileSchema = z.object({
  name: z.string().regex(/^[a-z_]+\.csv$/),
  table: z.string().nullable(),
  rows: z.number().int().min(0),
  columns: z.array(z.string()),
  bytes: z.number().int().min(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export const gymExportManifestSchema = z.object({
  schemaVersion: z.literal(1),
  format: z.literal('csv'),
  encoding: z.literal('UTF-8'),
  newline: z.literal('CRLF'),
  generatedAt: z.string(),
  gymId: id,
  gymCode: z.string(),
  timezone: z.string(),
  currency: z.literal('INR'),
  moneyUnit: z.literal('paise'),
  dataFingerprint: z.string(),
  files: z.array(gymExportFileSchema).min(1),
  notes: z.array(z.string()),
});
export const gymExportViewSchema = z.object({
  exportId: id,
  status: z.enum(['ready', 'expired']),
  createdAt: z.string(),
  expiresAt: z.string(),
  schemaVersion: z.literal(1),
  manifest: gymExportManifestSchema.optional(),
});
export const gymExportFileResultSchema = z.object({
  name: z.string(),
  contentType: z.string().startsWith('text/csv'),
  content: z.string(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  expiresAt: z.string(),
});
export const gymOffboardImpactSchema = z.object({
  gymId: id,
  name: z.string(),
  state: z.enum(['open', 'read_only', 'closed']),
  members: z.number().int().min(0),
  linkedMembers: z.number().int().min(0),
  activeMemberships: z.number().int().min(0),
  receipts: z.number().int().min(0),
  totalDuePaise: z.number().int(),
  queuedJobs: z.number().int().min(0),
  pendingStaffInvites: z.number().int().min(0),
  pendingRequests: z.number().int().min(0),
  exportCurrent: z.boolean(),
  exportId: id.nullable(),
  ledgerRetention: z.object({
    provisional: z.boolean(),
    months: z.number().int().min(0).nullable(),
    rule: z.string(),
  }),
  personalHistory: z.literal('kept'),
  willHappen: z.array(z.string()),
  previewHash: z.string().regex(/^[0-9a-f]{32}$/),
});

/** Neutralises a spreadsheet formula the way the export does: a leading = + - @ tab or carriage return gets an apostrophe. */
export function neutraliseFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}
