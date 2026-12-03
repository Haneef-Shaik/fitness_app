import {
  activationSchema,
  setupStepSchema,
  type AccountStatus,
  type Activation,
  type SetupStep,
} from '@fitlog/domain';
import { z } from 'zod';

// Where onboarding resumes after the app is killed (MB-1, PRD 5.2). Before activation nothing may be written to the
// cloud, so the eligibility answers live in a device-local draft; after activation the server's profile.setup_step is
// the only resume point, so a reinstall or a second device resumes at the same step.

export type OnboardingStep =
  | 'sign_in'
  | 'verify_email'
  | 'unavailable'
  | 'eligibility'
  | Exclude<SetupStep, 'done'>
  | 'home';
export type { AccountStatus };
export interface OnboardingState {
  readonly session: null | { readonly userId: string; readonly emailVerified: boolean };
  readonly accountStatus: AccountStatus;
  /** null when the account has no profile yet (not activated). */
  readonly profile: null | { readonly setupStep: SetupStep };
}

export function resumeStep({ session, accountStatus, profile }: OnboardingState): OnboardingStep {
  if (!session) return 'sign_in';
  if (!session.emailVerified) return 'verify_email';
  if (accountStatus === 'disabled' || accountStatus === 'deletion_pending') return 'unavailable';
  // No readable profile on an account the server calls active (a ban or revocation in flight) is not a new member.
  if (!profile) return accountStatus === 'none' ? 'eligibility' : 'unavailable';
  const step = setupStepSchema.parse(profile.setupStep);
  return step === 'done' ? 'home' : step;
}

/** A device key-value store. The app passes encrypted storage (expo-secure-store): the draft holds a date of birth. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
/** The unfinished eligibility form. Notice versions are kept only once the member ticks acceptance. */
export const eligibilityDraftSchema = activationSchema.partial().strict();
export type EligibilityDraft = z.infer<typeof eligibilityDraftSchema>;

const draftKey = (userId: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('Invalid account');
  return `fitlog.onboarding.${userId}`;
};

/** Per-account draft of the eligibility step. Every save is durable before it resolves, so a kill loses nothing saved. */
export function createEligibilityDrafts(store: KeyValueStore) {
  return {
    async load(userId: string): Promise<EligibilityDraft> {
      const text = await store.getItem(draftKey(userId));
      if (!text) return {};
      try {
        const parsed = eligibilityDraftSchema.safeParse(JSON.parse(text));
        return parsed.success ? parsed.data : {};
      } catch {
        return {}; // an unreadable draft is dropped rather than blocking onboarding
      }
    },
    async save(userId: string, draft: EligibilityDraft): Promise<EligibilityDraft> {
      const next = eligibilityDraftSchema.parse(draft);
      await store.setItem(draftKey(userId), JSON.stringify(next));
      return next;
    },
    /** Called once activation succeeds: the server now holds the answers. */
    clear: (userId: string) => store.removeItem(draftKey(userId)),
    /** The complete_onboarding_v1 arguments, or the first field that is missing or invalid. */
    toActivation(
      draft: EligibilityDraft,
    ): { ok: true; value: Activation } | { ok: false; field: string } {
      const parsed = activationSchema.safeParse(draft);
      return parsed.success
        ? { ok: true, value: parsed.data }
        : { ok: false, field: String(parsed.error.issues[0]?.path[0] ?? 'form') };
    },
  };
}
