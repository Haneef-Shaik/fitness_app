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
  const { data, error, status } = await requireBackend()
    .from('notice_versions')
    .select('notice, version, published_at')
    .order('published_at', { ascending: false });
  if (error) throw withStatus(error, status);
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
  if (typeof status !== 'number') return error;
  // Keeps the prototype and every own property, the non-enumerable message of an Error included.
  const copy = Object.create(
    Object.getPrototypeOf(error) as object | null,
    Object.getOwnPropertyDescriptors(error),
  ) as E;
  return Object.defineProperty(copy, 'status', {
    value: status,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/**
 * A reply the app cannot read (an unknown status or step) is still a reply: it carries status 200 and fixed text, so its
 * wording, which can quote what the server sent, is never taken for "the server could not be reached".
 */
function parsed<T>(read: () => T): T {
  try {
    return read();
  } catch {
    throw Object.assign(new Error('The reply could not be read'), { status: 200 });
  }
}

/** What `resumeStep` needs, from the live session: the account status and, once activated, the saved setup step. */
export async function loadAccountSnapshot(session: {
  readonly userId: string;
  readonly emailVerified: boolean;
}): Promise<AccountSnapshot> {
  const client = requireBackend();
  // Both reads need only the session, so they go out together: a cold start waits one round trip, not two. The status stays the
  // answer that decides (its failure is thrown first); a profile read that fails after it is never left unhandled.
  const statusCall = Promise.resolve(client.rpc('account_status_v1'));
  const profileCall = (async () =>
    client
      .from('profiles')
      .select('setup_step, setup_answers, display_name, date_of_birth')
      .eq('id', session.userId)
      // the gate's own wait (deadline.ts) is the only waiting policy: no hidden retries with their own back-off
      .retry(false)
      .maybeSingle())();
  profileCall.catch(() => undefined);
  const status = await statusCall;
  if (status.error) throw withStatus(status.error, status.status);
  const accountStatus = parsed(() => accountStatusSchema.parse(status.data));
  const profile = await profileCall;
  if (profile.error) throw withStatus(profile.error, profile.status);
  const row = profile.data;
  return {
    state: {
      session,
      accountStatus,
      profile: row ? { setupStep: parsed(() => setupStepSchema.parse(row.setup_step)) } : null,
    },
    answers: row ? parsed(() => setupAnswersSchema.parse(row.setup_answers)) : {},
    displayName: row?.display_name ?? null,
    dateOfBirth: row?.date_of_birth ?? null,
  };
}

/** The longest name a profile takes. */
const NAME_MAX = 100;

/**
 * The name the sign-in provider gave (Google sends `full_name` and `name`), to pre-fill the eligibility form; the member can
 * change it. Null for an email account. Google's basic sign-in sends no date of birth, so that one is always typed.
 */
export async function providerName(): Promise<string | null> {
  const { data } = await requireBackend().auth.getSession();
  const metadata: Record<string, unknown> = data.session?.user.user_metadata ?? {};
  const given = [metadata.full_name, metadata.name].find(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  );
  return given ? given.trim().slice(0, NAME_MAX) : null;
}

/** Adult activation. The server re-checks the age on the member's local date and that the notice versions are current. */
export async function activateMember(activation: Activation): Promise<void> {
  const { error, status } = await requireBackend().rpc('complete_onboarding_v1', {
    p_name: activation.name,
    p_dob: activation.dateOfBirth,
    p_timezone: activation.timezone,
    p_locale: activation.locale,
    p_terms: activation.termsVersion,
    p_privacy: activation.privacyVersion,
  });
  if (error) throw withStatus(error, status);
}

/** Saves one setup step; the server moves the resume point on. Returns the step to show next. */
export async function saveSetupStep(
  step: Exclude<SetupStep, 'done'>,
  answers: Record<string, unknown>,
): Promise<SetupStep> {
  const { data, error, status } = await requireBackend().rpc('save_setup_step_v1', {
    p_step: step,
    p_answers: JSON.parse(JSON.stringify(answers)) as never,
  });
  if (error) throw withStatus(error, status);
  return setupStepSchema.parse((data as { setup_step?: unknown } | null)?.setup_step);
}
