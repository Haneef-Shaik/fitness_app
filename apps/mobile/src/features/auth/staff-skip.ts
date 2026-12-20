import { SETUP_STEPS } from '@fitlog/domain';
import type { OnboardingStep } from '@/data/onboarding';
import { loadGymAccess } from '@/shell/access';
import type { GymAccess } from '@/shell/deep-link';
import { parseStaffRole } from '@/shell/workspace';

// D19 (SC-5.staff): gym staff skip the member's own setup.
//
// The server cannot hold a staff role without an activated profile (gym_roles.user_id references profiles, and
// gym_role_of needs an active one), so a staff account has always passed the notices and the date of birth. What it has
// not done is the personal setup that follows activation (units, experience, schedule, goal, body). That setup, and only
// that, is what a staff-only account skips. The server's `setup_step` is never written to skip it: the resume point stays
// true, so an account that later becomes a linked member is still asked.

/** How long the gate waits for the account's gym roles before it gives up and shows the member setup as before. */
export const STAFF_ACCESS_WAIT_MS = 3000;

/** The steps of the member's own setup that follow activation. Not the notices, and not the app. */
export function isPersonalSetupStep(step: OnboardingStep): boolean {
  return SETUP_STEPS.some((setup) => setup !== 'done' && setup === step);
}

/**
 * True, while the account is at a personal setup step, for
 * - an account that holds an active staff role and is linked to no register row (D19), and
 * - an invited member: linked to a register row and holding no staff role (G18.app, AC07: the invite lands on the gym card
 *   "without full fitness setup"; the notices and the date of birth were already done before a claim is possible).
 * An account that is both staff and a linked member gets the setup, as before. Roles that could not be read (`null`) never skip.
 */
export function staffSkipsSetup(step: OnboardingStep, access: GymAccess | null): boolean {
  if (access === null || !isPersonalSetupStep(step)) return false;
  const holdsStaffRole = [...access.roles.values()].some((role) => parseStaffRole(role) !== null);
  const linked = access.linked.size > 0;
  return holdsStaffRole !== linked;
}

/**
 * Whether the account at `step` skips the personal setup: true, or false for an answer the server gave (not staff-only, or
 * not a setup step). `null` is "could not tell": a roles read that failed or hung. The gate then shows the member setup,
 * which is today's behaviour, but must not take back what the device remembers about the account, because the server
 * did not say it is no longer staff-only. It never throws and never waits long, so a gym lookup can never hold a new
 * member back or let anyone past setup by failing.
 */
export async function loadStaffSkip(
  userId: string,
  step: OnboardingStep,
  read: (userId: string) => Promise<GymAccess> = loadGymAccess,
  waitMs: number = STAFF_ACCESS_WAIT_MS,
): Promise<boolean | null> {
  if (!isPersonalSetupStep(step)) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const gaveUp = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), waitMs);
    });
    const access = await Promise.race([Promise.resolve().then(() => read(userId)), gaveUp]);
    return access === null ? null : staffSkipsSetup(step, access);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
