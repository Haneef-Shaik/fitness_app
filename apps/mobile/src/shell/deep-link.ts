import type { Href } from 'expo-router';
import { ROUTES, type ConsentPurpose, type Entitlement, type RouteRule } from './routes';
import { parseStaffRole, workspaceHome, type GymTabState, type Workspace } from './workspace';

/** A piece of access data that may still be loading or may have failed to load. */
export type Source<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'ready'; readonly value: T };

export interface GymAccess {
  /** gym id to the raw `gym_roles.role` of an active, unrevoked role. */
  readonly roles: ReadonlyMap<string, string>;
  /** gym id to the id of the `gym_members` row linked to this account. */
  readonly linked: ReadonlyMap<string, string>;
}

/** Everything the resolver may look at. It reads no network and no storage: the caller supplies it. */
export interface AccessContext {
  /** Null while signed out. */
  readonly identity: { readonly userId: string } | null;
  /** The workspace the member is in now: where a denied route returns to. */
  readonly current: Workspace;
  readonly gyms: Source<GymAccess>;
  /** The purposes whose latest consent decision is `accepted`. */
  readonly consent: Source<ReadonlySet<ConsentPurpose>>;
  readonly entitlements: Source<ReadonlySet<Entitlement>>;
}

export type Resolution =
  /** Identity step failed: show sign-in, then come back to `returnTo` (a known route, or null). */
  | { readonly kind: 'sign-in'; readonly returnTo: string | null }
  /** Some data the next step needs has not loaded yet. Show nothing. */
  | { readonly kind: 'pending'; readonly waitingFor: 'tenant' | 'consent' | 'entitlement' }
  /**
   * Denied or missing. Go to `to`, the current workspace, and say nothing about why. `reason` is for tests and
   * diagnostics: tenant denial and not-found share `unavailable`, so a denial reveals nothing about the tenant.
   */
  | {
      readonly kind: 'fallback';
      readonly reason: 'unavailable' | 'consent' | 'entitlement';
      readonly to: Href;
    }
  | {
      readonly kind: 'allow';
      readonly route: RouteRule;
      /** The workspace the route belongs to: the gym in the path, or the personal workspace. */
      readonly workspace: Workspace;
    };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_SEGMENT = /^[A-Za-z0-9_~-]+$/;
const MAX_LINK_LENGTH = 2048;
const WEB_LINK = /^https?:\/\/[^/?#]+(\/[^?#]*)?/i;
const APP_LINK = /^fitlog:\/\/([^?#]*)/i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

interface ParsedLink {
  readonly segments: readonly string[];
  readonly memberId: string | null | 'invalid';
}

function parseMemberId(query: string): string | null | 'invalid' {
  const raw = new URLSearchParams(query).get('memberId');
  if (raw === null) return null;
  return UUID.test(raw) ? raw.toLowerCase() : 'invalid';
}

/** The path segments of an app link, an https link or a bare path; null for anything that is not one. */
function parseLink(link: unknown): ParsedLink | null {
  if (typeof link !== 'string') return null;
  const text = link.trim();
  if (text === '' || text.length > MAX_LINK_LENGTH) return null;
  let path: string;
  if (ANY_SCHEME.test(text)) {
    const app = APP_LINK.exec(text);
    const web = WEB_LINK.exec(text);
    if (app) path = `/${app[1] ?? ''}`;
    else if (web) path = web[1] ?? '/';
    else return null;
  } else if (text.startsWith('/') && !text.startsWith('//')) {
    path = text.split(/[?#]/, 1)[0] ?? '';
  } else {
    return null;
  }
  const queryStart = text.indexOf('?');
  const query = queryStart >= 0 ? (text.slice(queryStart + 1).split('#', 1)[0] ?? '') : '';
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  const segments = trimmed === '/' ? [] : trimmed.slice(1).split('/');
  // Encoded characters, empty segments (`//`) and dot segments are never part of a route.
  if (!segments.every((part) => SAFE_SEGMENT.test(part))) return null;
  return { segments, memberId: parseMemberId(query) };
}

interface Match {
  readonly rule: RouteRule;
  readonly gymId: string | null;
}

function matchRule(rule: RouteRule, segments: readonly string[]): Match | null {
  const pattern = rule.pattern === '/' ? [] : rule.pattern.slice(1).split('/');
  if (pattern.length !== segments.length) return null;
  let gymId: string | null = null;
  for (let i = 0; i < pattern.length; i += 1) {
    const want = pattern[i] ?? '';
    const got = segments[i] ?? '';
    if (!want.startsWith('[')) {
      if (want !== got) return null;
    } else if (want === '[gymId]') {
      if (!UUID.test(got)) return null;
      gymId = got.toLowerCase();
    } else if (!SAFE_ID.test(got)) {
      return null;
    }
  }
  return { rule, gymId };
}

function matchRoute(segments: readonly string[], rules: readonly RouteRule[]): Match | null {
  for (const rule of rules) {
    const match = matchRule(rule, segments);
    if (match) return match;
  }
  return null;
}

/**
 * The workspace a path sits in: the gym when it is one of that gym's staff routes, else the personal one.
 * A linked member's own card and receipts are personal-workspace screens, not a staff workspace.
 */
export function workspaceFromPath(path: string, personalGym: GymTabState): Workspace {
  const parsed = parseLink(path);
  const match = parsed ? matchRoute(parsed.segments, ROUTES) : null;
  if (match?.rule.scope === 'gym-staff' && match.gymId) return { kind: 'gym', gymId: match.gymId };
  return { kind: 'personal', gym: personalGym };
}

function returnPath(segments: readonly string[], memberId: ParsedLink['memberId']): string {
  const path = `/${segments.join('/')}`;
  return memberId && memberId !== 'invalid' ? `${path}?memberId=${memberId}` : path;
}

/** The workspace a denied route returns to: the current one, unless it is a gym the account no longer holds. */
function fallbackTarget(ctx: AccessContext): Href {
  const { current } = ctx;
  if (current.kind === 'gym' && ctx.gyms.status === 'ready') {
    const stillStaff = parseStaffRole(ctx.gyms.value.roles.get(current.gymId)) !== null;
    if (!stillStaff) return workspaceHome({ kind: 'personal', gym: 'linked' });
  }
  return workspaceHome(current.kind === 'gym' ? current : { kind: 'personal', gym: 'linked' });
}

const deny = (
  ctx: AccessContext,
  reason: 'unavailable' | 'consent' | 'entitlement',
): Resolution => ({
  kind: 'fallback',
  reason,
  to: fallbackTarget(ctx),
});

type TenantVerdict = 'pending' | 'denied' | 'ok';

function tenantVerdict(match: Match, parsed: ParsedLink, ctx: AccessContext): TenantVerdict {
  const { scope } = match.rule;
  if (scope !== 'gym-staff' && scope !== 'gym-linked' && scope !== 'gym-either') return 'ok';
  if (ctx.gyms.status === 'loading') return 'pending';
  if (ctx.gyms.status === 'unavailable' || match.gymId === null) return 'denied';
  const { roles, linked } = ctx.gyms.value;
  const isStaff = parseStaffRole(roles.get(match.gymId)) !== null;
  const ownRecord = linked.get(match.gymId);
  if (scope === 'gym-staff') return isStaff ? 'ok' : 'denied';
  if (scope === 'gym-linked') return ownRecord ? 'ok' : 'denied';
  if (isStaff) return 'ok';
  if (!ownRecord || parsed.memberId === 'invalid') return 'denied';
  // A linked member opens only their own record: the id must be present and be theirs.
  return parsed.memberId === ownRecord.toLowerCase() ? 'ok' : 'denied';
}

function workspaceOf(match: Match): Workspace {
  return match.gymId === null
    ? { kind: 'personal', gym: 'linked' }
    : { kind: 'gym', gymId: match.gymId };
}

/**
 * Decides whether a link or an in-app route may open, in the order PRD 19.1 gives:
 *
 *   1. identity: signed out goes to sign-in, whatever the route and whatever else is known;
 *   2. route and tenant: a route that does not exist, or a gym the account holds no role or link for, both
 *      return to the current workspace with the same answer;
 *   3. consent: the route's purpose must be currently accepted;
 *   4. entitlement: the route's entitlement must be held.
 *
 * Staff routes carry no consent or entitlement and no route exists for a member's personal data under a
 * gym path, so no consent or sharing flag can open a staff read of private health data (PRD 16.1).
 * Personal routes need identity only, so logging works offline. Data still loading yields `pending`; data
 * that failed to load denies (fail closed).
 */
export function resolveDeepLink(
  link: string,
  ctx: AccessContext,
  rules: readonly RouteRule[] = ROUTES,
): Resolution {
  const parsed = parseLink(link);
  const match = parsed ? matchRoute(parsed.segments, rules) : null;
  if (match?.rule.scope === 'public')
    return { kind: 'allow', route: match.rule, workspace: workspaceOf(match) };

  if (!ctx.identity) {
    return {
      kind: 'sign-in',
      returnTo: parsed && match ? returnPath(parsed.segments, parsed.memberId) : null,
    };
  }
  if (!parsed || !match || parsed.memberId === 'invalid') return deny(ctx, 'unavailable');

  const { rule } = match;
  const isStaffRoute = rule.scope === 'gym-staff' || rule.scope === 'gym-either';
  if (isStaffRoute && (rule.consent || rule.entitlement)) return deny(ctx, 'unavailable');

  const tenant = tenantVerdict(match, parsed, ctx);
  if (tenant === 'pending') return { kind: 'pending', waitingFor: 'tenant' };
  if (tenant === 'denied') return deny(ctx, 'unavailable');

  if (rule.consent) {
    if (ctx.consent.status === 'loading') return { kind: 'pending', waitingFor: 'consent' };
    if (ctx.consent.status === 'unavailable' || !ctx.consent.value.has(rule.consent))
      return deny(ctx, 'consent');
  }
  if (rule.entitlement) {
    if (ctx.entitlements.status === 'loading')
      return { kind: 'pending', waitingFor: 'entitlement' };
    if (
      ctx.entitlements.status === 'unavailable' ||
      !ctx.entitlements.value.has(rule.entitlement)
    ) {
      return deny(ctx, 'entitlement');
    }
  }
  return { kind: 'allow', route: rule, workspace: workspaceOf(match) };
}
