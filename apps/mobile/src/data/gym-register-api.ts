import * as Crypto from 'expo-crypto';
import { z } from 'zod';
import {
  gymExportFileResultSchema,
  gymExportViewSchema,
  gymImportCommitResultSchema,
  gymImportPreviewSchema,
  gymOffboardImpactSchema,
  gymRegisterPageSchema,
  gymStaffListSchema,
  type GymRegisterQuery,
} from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';
import type { Json } from './database.types';
import { gymCommand } from './gym-api';

/**
 * The G17.api reads and commands, each answer checked against its contract schema. Nothing here is trusted
 * because the server sent it: an answer that does not parse is an error, never a half-filled screen.
 */

const asJson = (value: unknown): Json => JSON.parse(JSON.stringify(value)) as Json;

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  // The RPC names are a closed list below; `requireBackend` is the typed client and refuses unknown names at build time.
  const db = requireBackend() as unknown as {
    rpc(
      fn: string,
      params: Record<string, unknown>,
    ): PromiseLike<{ data: unknown; error: unknown }>;
  };
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
}

export async function loadRegister(gymId: string, query: GymRegisterQuery = {}) {
  return gymRegisterPageSchema.parse(
    await rpc('gym_register_v1', { p_gym: gymId, p_query: asJson(query) }),
  );
}

export interface ImportPreviewInput {
  readonly batchId: string;
  readonly mode: 'create' | 'create_update';
  readonly fileName?: string;
  readonly rows: readonly Record<string, unknown>[];
}

export async function previewImport(
  gymId: string,
  input: ImportPreviewInput,
  id = Crypto.randomUUID(),
) {
  const data = await rpc('gym_import_command_v1', {
    p_command: asJson({ id, gymId, kind: 'import.preview', payload: input }),
  });
  return gymImportPreviewSchema.parse(data);
}

export interface ImportCommitInput {
  readonly batchId: string;
  readonly previewHash: string;
  readonly selectedRows: readonly number[];
  readonly noticeVersion: string;
  readonly reviewedDuplicates?: readonly number[];
}

export async function commitImport(
  gymId: string,
  input: ImportCommitInput,
  id = Crypto.randomUUID(),
) {
  const data = await rpc('gym_import_command_v1', {
    p_command: asJson({ id, gymId, kind: 'import.commit', payload: input }),
  });
  return gymImportCommitResultSchema.parse(data);
}

const requestPreviewSchema = z
  .object({
    requestId: z.uuid(),
    type: z.enum(['membership.issue', 'membership.renew', 'membership.cancel']),
    status: z.string(),
    requestRevision: z.number().int().min(1),
    reason: z.string(),
    member: z.object({
      id: z.uuid(),
      name: z.string(),
      number: z.number().int(),
      revision: z.number().int(),
    }),
    conflicts: z.array(z.string()),
    receivedCreditPaise: z.number().int(),
    previewHash: z.string().min(1),
    plan: z
      .object({
        id: z.uuid(),
        version: z.number().int(),
        code: z.string(),
        name: z.string(),
        feePaise: z.number().int(),
        durationValue: z.number().int(),
        durationUnit: z.string(),
      })
      .nullish(),
    proposedFeePaise: z.number().int().nullish(),
    feeChanged: z.boolean().nullish(),
    startsOn: z.string().nullish(),
    endsOn: z.string().nullish(),
    validThrough: z.string().nullish(),
    effectiveOn: z.string().nullish(),
  })
  .loose();
export type RequestPreview = z.infer<typeof requestPreviewSchema>;

/** The owner or manager's view of a front-desk request: the price, the dates, the money already received and conflicts. */
export async function previewRequest(gymId: string, requestId: string): Promise<RequestPreview> {
  return requestPreviewSchema.parse(
    await rpc('gym_request_preview_v1', { p_gym: gymId, p_request: requestId }),
  );
}

export const requestListSchema = z.array(z.object({ id: z.uuid() }).loose());

export async function staffList(gymId: string) {
  return gymStaffListSchema.parse(await rpc('gym_staff_list_v1', { p_gym: gymId }));
}

export async function adminCommand(
  gymId: string,
  kind: string,
  payload: Record<string, unknown>,
  id = Crypto.randomUUID(),
): Promise<unknown> {
  return rpc('gym_admin_command_v1', { p_command: asJson({ id, gymId, kind, payload }) });
}

export async function lifecycleCommand(
  gymId: string,
  kind: string,
  payload: Record<string, unknown>,
  id = Crypto.randomUUID(),
): Promise<unknown> {
  return rpc('gym_lifecycle_command_v1', { p_command: asJson({ id, gymId, kind, payload }) });
}

export async function listExports(gymId: string) {
  return z.array(gymExportViewSchema).parse(await rpc('gym_export_list_v1', { p_gym: gymId }));
}

export async function getExport(gymId: string, exportId: string) {
  return gymExportViewSchema.parse(
    await rpc('gym_export_get_v1', { p_gym: gymId, p_export: exportId }),
  );
}

export async function exportFile(gymId: string, exportId: string, file: string) {
  return gymExportFileResultSchema.parse(
    await rpc('gym_export_file_v1', { p_gym: gymId, p_export: exportId, p_file: file }),
  );
}

export async function offboardPreview(gymId: string) {
  return gymOffboardImpactSchema.parse(await rpc('gym_offboard_preview_v1', { p_gym: gymId }));
}

/** A money correction (reversal, refund, waiver) or a front-desk request, sent through the one command wrapper. */
export const financeCommand = gymCommand;
