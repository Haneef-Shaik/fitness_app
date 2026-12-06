import {
  accountStatusSchema,
  noticeVersionSchema,
  setupAnswersSchema,
  setupStepSchema,
  type Activation,
  type SetupAnswers,
  type SetupStep,
} from '@fitlog/domain';
import { requireBackend } from '@/lib/supabase';
import type { OnboardingState } from '@/data/onboarding';

// The server calls the onboarding screens make (MB-1). Every function throws the server's own error object, and the
// screens map it with authFailureKey: no server text is shown as it came.

export interface CurrentNotices {
  readonly terms: string;
  readonly privacy: string;
}

/** The newest published terms and privacy versions: the only ones the server accepts for activation. */
export async function loadCurrentNotices(): Promise<CurrentNotices> {
  const { data, error } = await requireBackend()
    .from('notice_versions')
    .select('notice, version, published_at')
    .order('published_at', { ascending: false });
  if (error) throw error;
  const notices = (data ?? []).map((row) =>
    noticeVersionSchema.parse({
      notice: row.notice,
      version: row.version,
      publishedAt: row.published_at,
    }),
  );
  const terms = notices.find((notice) => notice.notice === 'terms');
  const privacy = notices.find((notice) => notice.notice === 'privacy');
  if (!terms || !privacy) throw new Error('No current notices are published');
  return { terms: terms.version, privacy: privacy.version };
}

export interface AccountSnapshot {
  readonly state: OnboardingState;
  readonly answers: SetupAnswers;
  readonly displayName: string | null;
  readonly dateOfBirth: string | null;
}

/**
 * The error of a failed call with the HTTP status of its response on it. supabase-js keeps the status on the response and
 * not on the error, and a call that got no answer at all (status 0) looks like a server error without it: a failure to
 * reach the server is the only thing that may open the app from the device cache (`isNetworkFailure`). A copy, never a
 * change to the error it was given; an error with no status beside it is thrown as it came.
 */
function withStatus<E extends object>(error: E, status: unknown): E {
  return typeof status === 'number' ? { ...error, status } : error;
}

/** What `resumeStep` needs, from the live session: the account status and, once activated, the saved setup step. */
export async function loadAccountSnapshot(session: {
  readonly userId: string;
  readonly emailVerified: boolean;
}): Promise<AccountSnapshot> {
  const client = requireBackend();
  const status = await client.rpc('account_status_v1');
  if (status.error) throw withStatus(status.error, status.status);
  const accountStatus = accountStatusSchema.parse(status.data);
  const profile = await client
    .from('profiles')
    .select('setup_step, setup_answers, display_name, date_of_birth')
    .eq('id', session.userId)
    .maybeSingle();
  if (profile.error) throw withStatus(profile.error, profile.status);
  const row = profile.data;
  return {
    state: {
      session,
      accountStatus,
      profile: row ? { setupStep: setupStepSchema.parse(row.setup_step) } : null,
    },
    answers: row ? setupAnswersSchema.parse(row.setup_answers) : {},
    displayName: row?.display_name ?? null,
    dateOfBirth: row?.date_of_birth ?? null,
  };
}

/** Adult activation. The server re-checks the age on the member's local date and that the notice versions are current. */
export async function activateMember(activation: Activation): Promise<void> {
  const { error } = await requireBackend().rpc('complete_onboarding_v1', {
    p_name: activation.name,
    p_dob: activation.dateOfBirth,
    p_timezone: activation.timezone,
    p_locale: activation.locale,
    p_terms: activation.termsVersion,
    p_privacy: activation.privacyVersion,
  });
  if (error) throw error;
}

/** Saves one setup step; the server moves the resume point on. Returns the step to show next. */
export async function saveSetupStep(
  step: Exclude<SetupStep, 'done'>,
  answers: Record<string, unknown>,
): Promise<SetupStep> {
  const { data, error } = await requireBackend().rpc('save_setup_step_v1', {
    p_step: step,
    p_answers: JSON.parse(JSON.stringify(answers)) as never,
  });
  if (error) throw error;
  return setupStepSchema.parse((data as { setup_step?: unknown } | null)?.setup_step);
}
