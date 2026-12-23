/**
 * The routes a link or a navigation may open, each with what it needs before its content shows (PRD 19.1:
 * identity, then tenant, then consent, then entitlement). `deep-link.ts` applies them in that order.
 *
 * A route that is not in this table cannot be opened: it resolves as not found. A new screen file under
 * `src/app` therefore needs a rule here, and a test fails until it has one.
 */

import type { StaffAction } from './staff-actions';

/** The purposes `consent_events` accepts (check constraint in the mb1_identity migration). */
export type ConsentPurpose =
  | 'terms'
  | 'privacy'
  | 'ai_processing'
  | 'marketing'
  | 'location'
  | 'photos'
  | 'challenges';

/** What a plan grants. Entitlements arrive with the paywall (S6); a route may already name one. */
export type Entitlement = 'ai';

/**
 * Who may open a route.
 * - public: no identity needed (the auth callback).
 * - personal: any signed-in account, for its own data. Needs identity only, so it works offline.
 * - gym-staff: owner, manager or front desk of the gym in the path.
 * - gym-linked: a member linked to the gym in the path.
 * - gym-either: staff of the gym, or a linked member opening their own record.
 */
export type RouteScope = 'public' | 'personal' | 'gym-staff' | 'gym-linked' | 'gym-either';

const SCOPES: readonly RouteScope[] = [
  'public',
  'personal',
  'gym-staff',
  'gym-linked',
  'gym-either',
];

export interface RouteRule {
  /** A path with `[name]` segments for ids: `/gym/[gymId]/member`. */
  readonly pattern: string;
  readonly scope: RouteScope;
  /** The consent purpose that must be currently accepted. Never allowed on a staff route. */
  readonly consent?: ConsentPurpose;
  readonly entitlement?: Entitlement;
  /** Only while the gym pilot is enabled in this build (PRD 19.1: hide Gym before enablement). */
  readonly pilot?: boolean;
  /** The record id may be the literal `new`, for a create screen. Staff routes only. */
  readonly allowsNew?: boolean;
  /**
   * The staff action the screen exists for (G16.app). A role the permission matrix withholds it from is denied
   * the route exactly like a route that does not exist, so a restricted screen is absent, never disabled.
   * Staff routes only: a linked member's own-record routes carry no staff action.
   */
  readonly action?: StaffAction;
  /**
   * Opening this route neither enters nor leaves a gym workspace: the switcher and create-gym are reached from
   * inside a gym, and must not make it forget which gym the member came from.
   */
  readonly keepsWorkspace?: boolean;
}

const personal = (pattern: string): RouteRule => ({ pattern, scope: 'personal' });
const staff = (pattern: string, action?: StaffAction): RouteRule =>
  action ? { pattern, scope: 'gym-staff', action } : { pattern, scope: 'gym-staff' };
const either = (pattern: string): RouteRule => ({ pattern, scope: 'gym-either' });

export const ROUTES: readonly RouteRule[] = [
  { pattern: '/auth/callback', scope: 'public' },
  personal('/'),
  personal('/today'),
  personal('/train'),
  personal('/food'),
  personal('/food-ai-describe'),
  personal('/food-ai-photo'),
  personal('/food-ai-analysis'),
  personal('/food-ai-history'),
  // G15.app: FitLog Pro, the paywall and its states (P-01 to P-03).
  personal('/pro'),
  personal('/progress'),
  { pattern: '/gym', scope: 'personal', pilot: true },
  personal('/settings'),
  personal('/profile'),
  personal('/appearance'),
  personal('/sync'),
  // SC-6: the settings, privacy and account screens.
  personal('/account-security'),
  personal('/units-language'),
  personal('/logging-preferences'),
  personal('/notification-settings'),
  personal('/ai-permission'),
  personal('/data-privacy'),
  // AP-10: weight sync with Health Connect and Apple Health (K-09).
  personal('/connected-apps'),
  // AP-5: bring history over from another app.
  personal('/import-history'),
  // AP-8: the home-screen widget's preview and lock-screen choice.
  personal('/widgets'),
  personal('/account-exports'),
  personal('/account-export/[id]'),
  personal('/account-delete'),
  personal('/about'),
  personal('/licences'),
  personal('/design-system'),
  personal('/history'),
  personal('/exercises'),
  personal('/exercise-detail'),
  personal('/exercise-new'),
  personal('/programme/[id]'),
  personal('/workout/[id]'),
  personal('/set-edit'),
  // SC-2: Train, history, compare, repeat, start and programme screens.
  personal('/session/[id]'),
  personal('/session-edit'),
  personal('/previous'),
  personal('/repeat'),
  personal('/compare'),
  personal('/workout-start'),
  personal('/programmes'),
  personal('/programme-edit'),
  personal('/schedule'),
  personal('/plates'),
  personal('/food-quick'),
  personal('/food-search'),
  personal('/food-barcode'),
  personal('/food-custom'),
  personal('/food-meal'),
  personal('/food-recipes'),
  personal('/food-recipe-edit'),
  personal('/food-analytics'),
  personal('/food-categories'),
  personal('/nutrition-targets'),
  personal('/body-add'),
  personal('/goals'),
  personal('/goal-new'),
  // SC-3: Today, Progress, body, goals and analytics.
  personal('/today-customize'),
  personal('/body/[metric]'),
  personal('/body-fields'),
  personal('/goal/[id]'),
  personal('/analytics'),
  personal('/analytics/[view]'),
  personal('/search'),
  personal('/notifications'),
  personal('/photos'),
  { pattern: '/gyms', scope: 'personal', keepsWorkspace: true },
  { pattern: '/gym-new', scope: 'personal', keepsWorkspace: true },
  // G18.app: A-13a/b, join a gym with an invite code. Only while the gym pilot is enabled (PRD 19.1: hide Gym before it).
  { pattern: '/gym-join', scope: 'personal', pilot: true, keepsWorkspace: true },
  staff('/gym/[gymId]/today'),
  staff('/gym/[gymId]/members', 'member.edit'),
  staff('/gym/[gymId]/money', 'receipt.view'),
  staff('/gym/[gymId]/visits', 'visit.view'),
  // G19.app: marking a visit from the downloaded list, and O-13, the device-file import.
  staff('/gym/[gymId]/mark-visit', 'visit.mark'),
  staff('/gym/[gymId]/device-visits', 'visit.import'),
  staff('/gym/[gymId]/more'),
  staff('/gym/[gymId]/plans', 'plan.manage'),
  {
    pattern: '/gym/[gymId]/member-edit',
    scope: 'gym-staff',
    allowsNew: true,
    action: 'member.edit',
  },
  staff('/gym/[gymId]/payment', 'payment.record'),
  // Issuing a membership is owner and manager (PRD 9). Front desk prepares a request, which is its own screen.
  staff('/gym/[gymId]/membership', 'membership.issue'),
  // G17.app: the owner, manager and front-desk screens. Each is pinned to the one action it exists for.
  staff('/gym/[gymId]/import', 'member.import'),
  staff('/gym/[gymId]/dues', 'report.view'),
  staff('/gym/[gymId]/reports', 'report.view'),
  staff('/gym/[gymId]/staff', 'staff.manage'),
  staff('/gym/[gymId]/export', 'export.all'),
  staff('/gym/[gymId]/coverage', 'gym.settings'),
  staff('/gym/[gymId]/requests', 'membership.approve'),
  // G18.join: owner and manager confirm accounts that have no verified phone (the same pair that approves requests).
  staff('/gym/[gymId]/join-requests', 'membership.approve'),
  // Front desk prepares a renewal request here; it never issues one (PRD 9, AC43).
  staff('/gym/[gymId]/request', 'membership.request'),
  staff('/gym/[gymId]/renew', 'membership.renew'),
  staff('/gym/[gymId]/correction', 'charge.reverse'),
  staff('/gym/[gymId]/reconcile', 'payment.record'),
  // G20.app: O-14, today's calls and follow-up outcomes.
  staff('/gym/[gymId]/calls', 'retention.follow_up'),
  // G21.app: O-23 and O-24, gym programme templates and offers (owner and manager), and N-06, the linked member's own offer.
  staff('/gym/[gymId]/programmes', 'programme.offer'),
  staff('/gym/[gymId]/programme-template', 'programme.offer'),
  staff('/gym/[gymId]/programme-offers', 'programme.offer'),
  staff('/gym/[gymId]/programme-offer', 'programme.offer'),
  { pattern: '/gym/[gymId]/offer', scope: 'gym-linked' },
  { pattern: '/gym/[gymId]/card', scope: 'gym-linked' },
  // G18.app: N-05, a linked member's own gym permissions. Never a staff route, and it names no staff action.
  { pattern: '/gym/[gymId]/permissions', scope: 'gym-linked' },
  // G19.app: N-02 and N-03, a linked member's own check-in. It names no staff action.
  { pattern: '/gym/[gymId]/checkin', scope: 'gym-linked' },
  // G22.app: N-07 and N-08, a linked member's own challenge, streak and referral code; O-18 and referrals for staff.
  { pattern: '/gym/[gymId]/challenge', scope: 'gym-linked' },
  { pattern: '/gym/[gymId]/refer', scope: 'gym-linked' },
  staff('/gym/[gymId]/challenges', 'challenge.setup'),
  staff('/gym/[gymId]/referrals', 'member.edit'),
  either('/gym/[gymId]/member'),
  either('/gym/[gymId]/receipt'),
  either('/gym/[gymId]/freezes'),
];

/** Throws on a table the resolver must not trust: a duplicate, an unknown scope, or consent on a staff route. */
export function validateRoutes(rules: readonly RouteRule[]): void {
  const seen = new Set<string>();
  for (const rule of rules) {
    if (seen.has(rule.pattern)) throw new Error(`duplicate route pattern ${rule.pattern}`);
    seen.add(rule.pattern);
    if (!SCOPES.includes(rule.scope))
      throw new Error(`unknown scope ${String(rule.scope)} on ${rule.pattern}`);
    if (rule.action && rule.scope !== 'gym-staff') {
      throw new Error(`only a staff-only route may name a staff action: ${rule.pattern}`);
    }
    if (rule.allowsNew && rule.scope !== 'gym-staff') {
      throw new Error(`only a staff route may accept a new record: ${rule.pattern}`);
    }
    const isStaffRoute = rule.scope === 'gym-staff' || rule.scope === 'gym-either';
    if (isStaffRoute && (rule.consent || rule.entitlement)) {
      // PRD 16.1: consent, sharing and entitlement flags never open a staff route.
      throw new Error(`staff route ${rule.pattern} must not be gated on consent or entitlement`);
    }
  }
}
