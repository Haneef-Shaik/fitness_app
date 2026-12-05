/**
 * The routes a link or a navigation may open, each with what it needs before its content shows (PRD 19.1:
 * identity, then tenant, then consent, then entitlement). `deep-link.ts` applies them in that order.
 *
 * A route that is not in this table cannot be opened: it resolves as not found. A new screen file under
 * `src/app` therefore needs a rule here, and a test fails until it has one.
 */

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
}

const personal = (pattern: string): RouteRule => ({ pattern, scope: 'personal' });
const staff = (pattern: string): RouteRule => ({ pattern, scope: 'gym-staff' });
const either = (pattern: string): RouteRule => ({ pattern, scope: 'gym-either' });

export const ROUTES: readonly RouteRule[] = [
  { pattern: '/auth/callback', scope: 'public' },
  personal('/'),
  personal('/today'),
  personal('/train'),
  personal('/food'),
  personal('/progress'),
  { pattern: '/gym', scope: 'personal', pilot: true },
  personal('/settings'),
  personal('/profile'),
  personal('/appearance'),
  personal('/sync'),
  personal('/design-system'),
  personal('/history'),
  personal('/exercises'),
  personal('/exercise-detail'),
  personal('/exercise-new'),
  personal('/programme/[id]'),
  personal('/workout/[id]'),
  personal('/set-edit'),
  personal('/schedule'),
  personal('/plates'),
  personal('/food-quick'),
  personal('/food-search'),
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
  personal('/gyms'),
  personal('/gym-new'),
  staff('/gym/[gymId]/today'),
  staff('/gym/[gymId]/members'),
  staff('/gym/[gymId]/money'),
  staff('/gym/[gymId]/visits'),
  staff('/gym/[gymId]/more'),
  staff('/gym/[gymId]/plans'),
  { pattern: '/gym/[gymId]/member-edit', scope: 'gym-staff', allowsNew: true },
  staff('/gym/[gymId]/payment'),
  { pattern: '/gym/[gymId]/card', scope: 'gym-linked' },
  either('/gym/[gymId]/member'),
  either('/gym/[gymId]/membership'),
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
