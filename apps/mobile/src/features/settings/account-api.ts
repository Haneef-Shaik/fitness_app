import {
  accountJobSchema,
  consentEventSchema,
  deletionPreviewSchema,
  memberSessionSchema,
  preferencesSchema,
  type AccountJob,
  type ConsentEvent,
  type DeletionPreview,
  type MemberSession,
  type Preferences,
  type PreferencesUpdate,
} from '@fitlog/domain';
import { z } from 'zod';
import { isNetworkFailure } from '@/features/auth/auth-rules';
import { storedPassword } from '@/features/auth/password-notice';
import { requireBackend } from '@/lib/supabase';

/**
 * The settings screens' calls (SC-6): MB-1's preferences, sessions and consent reads, and MB-7's export and deletion
 * RPCs. Every answer is parsed with the domain schema before a screen sees it, and every failure becomes one of a few
 * kinds, so no server or database text ever reaches the member (PRD 19.3).
 */
export type Backend = ReturnType<typeof requireBackend>;

export type FailureKind =
  | 'offline'
  | 'reauth'
  | 'soleOwner'
  | 'expired'
  | 'notFound'
  | 'denied'
  | 'invalid'
  | 'unknown';

export class SettingsFailure extends Error {
  constructor(
    readonly kind: FailureKind,
    readonly cause?: unknown,
  ) {
    super(kind);
    this.name = 'SettingsFailure';
  }
}

interface Raw {
  code?: unknown;
  message?: unknown;
}

/** Sorts a failure by its code; the message is read only to tell reauthentication from any other refusal. */
export function failureKind(error: unknown): FailureKind {
  if (error instanceof SettingsFailure) return error.kind;
  if (isNetworkFailure(error)) return 'offline';
  if (typeof error !== 'object' || error === null) return 'unknown';
  const { code, message } = error as Raw;
  const text = typeof message === 'string' ? message : '';
  if (code === '42501' && /reauthenticat/i.test(text)) return 'reauth';
  if (code === 'PT409' && /ownership/i.test(text)) return 'soleOwner';
  if (code === 'PT410') return 'expired';
  if (code === 'PT404') return 'notFound';
  if (code === '42501') return 'denied';
  if (code === '22023') return 'invalid';
  return 'unknown';
}

const fail = (error: unknown): never => {
  throw new SettingsFailure(failureKind(error), error);
};

const PG_TIMESTAMP =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|([+-]\d{2}):?(\d{2})?)?$/;

function isoTimestamp(m: RegExpExecArray): string {
  const [, date, time, fraction, zone, hours, minutes] = m;
  const ms = fraction ? `.${fraction.slice(0, 3).padEnd(3, '0')}` : '';
  const offset = hours ? `${hours}:${minutes ?? '00'}` : (zone ?? '');
  return `${date}T${time}${ms}${offset}`;
}

/** A timestamp from the server as ISO, or a failure kind when it cannot be read (never a raw RangeError). */
function isoOrFail(value: string): string {
  const millis = Date.parse(hermesTimestamps(value) as string);
  if (Number.isNaN(millis)) throw new SettingsFailure('unknown', new Error('unreadable timestamp'));
  return new Date(millis).toISOString();
}

/**
 * Postgres sends microseconds (`…31.780933+00:00`), which the phone's JS engine (Hermes) cannot parse: `new Date` gives
 * an invalid date there, although Node accepts it. Every timestamp string in an answer is cut to milliseconds, in ISO
 * form, before anything reads it. Other strings are left as they are.
 */
export function hermesTimestamps(value: unknown): unknown {
  if (typeof value === 'string') {
    const m = PG_TIMESTAMP.exec(value);
    return m ? isoTimestamp(m) : value;
  }
  if (Array.isArray(value)) return value.map(hermesTimestamps);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, hermesTimestamps(item)]),
    );
  return value;
}

/** Calls an RPC and hands its answer on untouched. Only the export file uses this directly: it is the member's own data. */
async function rpcRaw(
  backend: Backend,
  name: string,
  args?: Record<string, unknown>,
): Promise<unknown> {
  // The RPC names are fixed strings in this file; the generated types cannot narrow a name chosen at run time.
  const call = backend.rpc as unknown as (
    this: Backend,
    fn: string,
    params?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
  // Called as a method: supabase-js reads `this.rest`, so a detached call throws on the phone.
  // Started inside `then`, so a client that throws on the call itself is a failure kind too, not a raw error.
  const { data, error } = await Promise.resolve()
    .then(() => call.call(backend, name, args))
    .then(
      (result) => result,
      (thrown: unknown) => ({ data: null, error: thrown }),
    );
  if (error) fail(error);
  return data;
}

async function rpc(
  backend: Backend,
  name: string,
  args?: Record<string, unknown>,
): Promise<unknown> {
  return hermesTimestamps(await rpcRaw(backend, name, args));
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new SettingsFailure('unknown', result.error);
  return result.data;
}

/** The member's saved preferences (profiles.preferences). Unknown keys a later contract adds are dropped, not refused. */
export async function loadPreferences(backend: Backend = requireBackend()): Promise<Preferences> {
  const { data, error } = await backend.from('profiles').select('preferences').maybeSingle();
  if (error) fail(error);
  if (!data) throw new SettingsFailure('notFound');
  const known = Object.fromEntries(
    Object.entries((data.preferences ?? {}) as Record<string, unknown>).filter(([key]) =>
      Object.keys(preferencesSchema.shape).includes(key),
    ),
  );
  return parse(preferencesSchema, known);
}

/** One update_preferences_v1 call. The server validates again; the answer is the saved profile row. */
export async function savePreferences(
  update: PreferencesUpdate,
  backend: Backend = requireBackend(),
): Promise<Preferences> {
  const row = (await rpc(backend, 'update_preferences_v1', { p: update })) as {
    preferences?: unknown;
  } | null;
  const saved = (row?.preferences ?? {}) as Record<string, unknown>;
  return parse(
    preferencesSchema,
    Object.fromEntries(
      Object.entries(saved).filter(([key]) => Object.keys(preferencesSchema.shape).includes(key)),
    ),
  );
}

const sessionRow = z.object({
  id: z.string(),
  created_at: z.string(),
  refreshed_at: z.string().nullable(),
  user_agent: z.string().nullable(),
  current: z.boolean(),
});

/** my_sessions_v1: the account's signed-in devices, this one marked. */
export async function listSessions(backend: Backend = requireBackend()): Promise<MemberSession[]> {
  const rows = parse(z.array(sessionRow), (await rpc(backend, 'my_sessions_v1')) ?? []);
  return rows.map((row) =>
    parse(memberSessionSchema, {
      id: row.id,
      createdAt: isoOrFail(row.created_at),
      refreshedAt: row.refreshed_at ? isoOrFail(row.refreshed_at) : null,
      userAgent: row.user_agent,
      current: row.current,
    }),
  );
}

/** revoke_session_v1: signs one other device out. The server refuses the current session. */
export async function revokeSession(
  id: string,
  backend: Backend = requireBackend(),
): Promise<void> {
  const done = await rpc(backend, 'revoke_session_v1', { p_session: id });
  if (done !== true) throw new SettingsFailure('notFound');
}

/** Signs every other device out and keeps this one, with its unsynced work. */
export async function signOutOtherDevices(backend: Backend = requireBackend()): Promise<void> {
  const { error } = await backend.auth.signOut({ scope: 'others' });
  if (error) fail(error);
}

/** The latest decision for one consent purpose, or null when the member never made one. */
export async function latestConsent(
  purpose: ConsentEvent['purpose'],
  backend: Backend = requireBackend(),
): Promise<ConsentEvent | null> {
  const { data, error } = await backend
    .from('consent_events')
    .select('id, purpose, version, decision, source, recorded_at')
    .eq('purpose', purpose)
    .order('recorded_at', { ascending: false })
    .limit(1);
  if (error) fail(error);
  const row = data?.[0];
  if (!row) return null;
  return parse(consentEventSchema, {
    id: row.id,
    purpose: row.purpose,
    version: row.version,
    decision: row.decision,
    source: row.source,
    recordedAt: isoOrFail(row.recorded_at),
  });
}

/** account_exports_v1: the account's export jobs, newest first. */
export async function listExports(backend: Backend = requireBackend()): Promise<AccountJob[]> {
  return parse(z.array(accountJobSchema), (await rpc(backend, 'account_exports_v1')) ?? []);
}

/** account_export_request_v1. A retry with the same operation ID returns the same job. */
export async function requestExport(
  operationId: string,
  backend: Backend = requireBackend(),
): Promise<AccountJob> {
  return parse(
    accountJobSchema,
    await rpc(backend, 'account_export_request_v1', { p_operation_id: operationId }),
  );
}

const manifestEntity = z.object({
  entity: z.string(),
  file: z.string(),
  rows: z.number().int().min(0),
  sha256: z.string(),
});
export const exportBundleSchema = z.object({
  exportId: z.string(),
  status: z.enum(['ready', 'expired']),
  createdAt: z.string(),
  expiresAt: z.string(),
  manifest: z.object({ entities: z.array(manifestEntity) }).passthrough(),
  files: z.array(z.string()).nullable(),
});
export type ExportBundle = z.infer<typeof exportBundleSchema>;

/** account_export_get_v1: one finished export, with its manifest and file names. */
export async function getExport(
  id: string,
  backend: Backend = requireBackend(),
): Promise<ExportBundle> {
  return parse(exportBundleSchema, await rpc(backend, 'account_export_get_v1', { p_export: id }));
}

const exportFileSchema = z.object({
  name: z.string(),
  content: z.unknown(),
  sha256: z.string(),
});
export type ExportFile = z.infer<typeof exportFileSchema>;

/** account_export_file_v1: one file of a bundle (manifest.json included). Every read is audited on the server. */
export async function getExportFile(
  id: string,
  file: string,
  backend: Backend = requireBackend(),
): Promise<ExportFile> {
  return parse(
    exportFileSchema,
    // Not cut for Hermes: the file is written into the zip as sent, and nothing here parses its dates.
    await rpcRaw(backend, 'account_export_file_v1', { p_export: id, p_file: file }),
  );
}

/** account_deletion_preview_v1: what deleting would do, shown before the member confirms. */
export async function deletionPreview(
  backend: Backend = requireBackend(),
): Promise<DeletionPreview> {
  return parse(deletionPreviewSchema, await rpc(backend, 'account_deletion_preview_v1'));
}

const deletionReceiptSchema = z.object({
  requestId: z.string(),
  requestedAt: z.string(),
  dueBy: z.string(),
});
export type DeletionReceipt = z.infer<typeof deletionReceiptSchema>;

/** account_deletion_request_v1 from the app. A retry with the same operation ID returns the same request. */
export async function requestDeletion(
  operationId: string,
  backend: Backend = requireBackend(),
): Promise<DeletionReceipt> {
  return parse(
    deletionReceiptSchema,
    await rpc(backend, 'account_deletion_request_v1', {
      p_operation_id: operationId,
      p_confirmed: true,
      p_source: 'app',
    }),
  );
}

/** A fresh password sign-in: the server accepts a deletion only within ten minutes of one. */
export async function reauthenticate(
  email: string,
  password: string,
  backend: Backend = requireBackend(),
): Promise<void> {
  const { error } = await backend.auth.signInWithPassword({ email, password });
  if (!error) return;
  const code = (error as Raw).code;
  throw new SettingsFailure(code === 'invalid_credentials' ? 'invalid' : failureKind(error), error);
}

/** A code to the account's own address, to confirm it is the member. It never creates an account. */
export async function sendOwnCode(email: string, backend: Backend = requireBackend()) {
  const { error } = await backend.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false },
  });
  if (error) fail(error);
}

/** Checks that code with Auth. A right one is a new sign-in on this phone. */
export async function verifyOwnCode(
  email: string,
  token: string,
  backend: Backend = requireBackend(),
): Promise<void> {
  const { error } = await backend.auth.verifyOtp({ email, token, type: 'email' });
  if (!error) return;
  const code = (error as Raw).code;
  throw new SettingsFailure(code === 'otp_expired' ? 'invalid' : failureKind(error), error);
}

export interface Identity {
  readonly email: string | null;
  readonly emailVerified: boolean;
  /** E.164 with the plus sign, as the member reads it. */
  /** An email identity means the account has a password (PRD 5.1). */
  readonly hasPassword: boolean;
  /** An email account that stores no password: none is asked for, and an emailed code stands in (QA-12). */
  readonly passwordMissing?: true;
  readonly provider: string;
  /** Every sign-in method linked to the account (email, google, apple), in Auth's order. */
  readonly providers: readonly string[];
}

interface AuthUser {
  email?: string | null;
  email_confirmed_at?: string | null;
  identities?: { provider?: string }[] | null;
  app_metadata?: { provider?: string } | null;
}

/** The signed-in account's own identity, read from Auth (never from another member). */
export async function currentIdentity(backend: Backend = requireBackend()): Promise<Identity> {
  const { data, error } = await backend.auth.getUser();
  if (error) fail(error);
  const user = (data?.user ?? null) as AuthUser | null;
  if (!user) throw new SettingsFailure('denied');
  const byEmail = (user.identities ?? []).some((identity) => identity.provider === 'email');
  const missing = byEmail && (await storedPassword(backend)) === false;
  return {
    email: user.email || null,
    emailVerified: Boolean(user.email && user.email_confirmed_at),
    hasPassword: byEmail && !missing,
    ...(missing ? { passwordMissing: true as const } : {}),
    provider: user.app_metadata?.provider ?? 'email',
    providers: (user.identities ?? []).flatMap((identity) =>
      typeof identity.provider === 'string' ? [identity.provider] : [],
    ),
  };
}

/** Signs out on this phone only: after a deletion request the server has already ended every session. */
export async function signOutThisDevice(backend: Backend = requireBackend()): Promise<void> {
  const { error } = await backend.auth.signOut({ scope: 'local' });
  if (error) fail(error);
}

/** Changes the password of the signed-in account. Auth applies the password rules again. */
export async function changePassword(
  password: string,
  backend: Backend = requireBackend(),
): Promise<void> {
  const { error } = await backend.auth.updateUser({ password });
  if (!error) return;
  throw new SettingsFailure(
    (error as Raw).code === 'weak_password' ? 'invalid' : failureKind(error),
    error,
  );
}

export interface NoticePair {
  readonly terms: string | null;
  readonly privacy: string | null;
}

/** The newest published terms and privacy versions, beside the versions this account accepted (PRD 5.2, 22.2). */
export async function loadNotices(
  backend: Backend = requireBackend(),
  now: Date = new Date(),
): Promise<{ current: NoticePair; accepted: NoticePair }> {
  const [notices, profile] = await Promise.all([
    backend
      .from('notice_versions')
      .select('notice, version, published_at')
      .order('published_at', { ascending: false }),
    backend.from('profiles').select('terms_version, privacy_version').maybeSingle(),
  ]);
  if (notices.error) fail(notices.error);
  if (profile.error) fail(profile.error);
  const published = (notices.data ?? []).filter(
    (row) => Date.parse(hermesTimestamps(row.published_at) as string) <= now.getTime(),
  );
  const newest = (notice: string) =>
    published.find((row) => row.notice === notice)?.version ?? null;
  return {
    current: { terms: newest('terms'), privacy: newest('privacy') },
    accepted: {
      terms: profile.data?.terms_version ?? null,
      privacy: profile.data?.privacy_version ?? null,
    },
  };
}
