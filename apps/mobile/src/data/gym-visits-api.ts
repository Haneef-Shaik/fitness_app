import type { z } from 'zod';
import {
  checkinCommandSchema,
  checkinResultSchema,
  myVisitsSchema,
  posterReadSchema,
  staffVisitsSchema,
  visitImportPreviewSchema,
} from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';
import type { Json } from './database.types';

// G19.app: the RPCs of G19.api (contract 0.16.0), each answer parsed against the published schema. Nothing here takes or sends a
// coordinate: the only location word is the band the phone chose (inside, outside or unknown). Failures keep the HTTP status, code
// and hint of the server's answer on the error, so callers decide on those and never on the words.

export type CheckinResult = z.infer<typeof checkinResultSchema>;
export type MyVisits = z.infer<typeof myVisitsSchema>;
export type StaffVisits = z.infer<typeof staffVisitsSchema>;
export type StaffVisit = StaffVisits['visits'][number];
export type PosterRead = z.infer<typeof posterReadSchema>;
export type ImportPreview = z.infer<typeof visitImportPreviewSchema>;

function failure(response: {
  readonly error: { readonly message: string; readonly code?: string; readonly hint?: string };
  readonly status?: number;
}): Error {
  return Object.assign(new Error(response.error.message), {
    code: response.error.code,
    hint: response.error.hint,
    status: response.status,
  });
}

/** Sends one self check-in (`gym_checkin_v1`). The command is parsed first: a coordinate or an unknown key can not leave the phone. */
export async function gymCheckin(command: unknown): Promise<CheckinResult> {
  const parsed = checkinCommandSchema.parse(command);
  const { data, error, status } = await requireBackend().rpc('gym_checkin_v1', {
    p_command: parsed as unknown as Json,
  });
  if (error) throw failure({ error, status });
  return checkinResultSchema.parse(data);
}

/** The signed-in member's own visits at one gym: no device, actor or staff-typed text. */
export async function loadMyVisits(gymId: string, limit = 50): Promise<MyVisits> {
  const { data, error, status } = await requireBackend().rpc('gym_my_visits_v1', {
    p_gym: gymId,
    p_limit: limit,
  });
  if (error) throw failure({ error, status });
  return myVisitsSchema.parse(data);
}

export interface StaffVisitQuery {
  readonly status?: 'needs_review' | 'counted' | 'all';
  readonly member?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit?: number;
}

/** Staff view of a gym's visits with the evidence and the version history. */
export async function loadStaffVisits(
  gymId: string,
  query: StaffVisitQuery = {},
): Promise<StaffVisits> {
  const { data, error, status } = await requireBackend().rpc('gym_visits_v1', {
    p_gym: gymId,
    ...(query.status && query.status !== 'all' ? { p_status: query.status } : {}),
    ...(query.member ? { p_member: query.member } : {}),
    ...(query.from ? { p_from: query.from } : {}),
    ...(query.to ? { p_to: query.to } : {}),
    p_limit: query.limit ?? 50,
  });
  if (error) throw failure({ error, status });
  return staffVisitsSchema.parse(data);
}

/** The gym's current poster text and its versions (owner and manager). */
export async function loadPoster(gymId: string): Promise<PosterRead> {
  const { data, error, status } = await requireBackend().rpc('gym_poster_v1', { p_gym: gymId });
  if (error) throw failure({ error, status });
  return posterReadSchema.parse(data);
}

/** What the file would do, before anything is stored (reads only). */
export async function previewVisitImport(
  gymId: string,
  deviceId: string,
  rows: readonly Record<string, unknown>[],
): Promise<ImportPreview> {
  const { data, error, status } = await requireBackend().rpc('gym_visit_import_preview_v1', {
    p_gym: gymId,
    p_device: deviceId,
    p_rows: rows as unknown as Json,
  });
  if (error) throw failure({ error, status });
  return visitImportPreviewSchema.parse(data);
}

export interface MemberLabel {
  readonly id: string;
  readonly name: string;
  readonly number: number;
}

/** The names and numbers of the members a page of visits is about. Nothing else of the register row is read. */
export async function loadMemberLabels(
  gymId: string,
  ids: readonly string[],
): Promise<ReadonlyMap<string, MemberLabel>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await requireBackend()
    .from('gym_members')
    .select('id,name,number')
    .eq('gym_id', gymId)
    .in('id', [...new Set(ids)]);
  if (error) throw error;
  return new Map((data ?? []).map((row) => [row.id, row] as const));
}
