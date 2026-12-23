import { resolveDeepLink, type AccessContext, type Source } from '../deep-link';
import { ROUTES, validateRoutes } from '../routes';
import { canDo, STAFF_ACTIONS, type StaffAction } from '../staff-actions';

/**
 * G16.app: a staff route that carries an action is denied to a role the permission matrix withholds it from.
 * The denial is the same `unavailable` fallback as a route that does not exist, so a link reveals nothing
 * about what a role may not do. "Absent rather than disabled": the screen never mounts.
 */
const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const OTHER_MEMBER = '44444444-4444-4444-8444-444444444444';

const ready = <T>(value: T): Source<T> => ({ status: 'ready', value });

function ctx(roles: Map<string, string>, linked: Map<string, string>): AccessContext {
  return {
    identity: { userId: 'user-1' },
    current: { kind: 'personal', gym: 'linked' },
    gyms: ready({ roles, linked }),
    consent: ready(new Set()),
    entitlements: ready(new Set()),
    gymPilotEnabled: true,
  };
}
const asStaff = (role: string) => ctx(new Map([[GYM, role]]), new Map());
const asMember = () => ctx(new Map(), new Map([[GYM, MEMBER]]));

const link = (route: string, memberId?: string) =>
  `/gym/${GYM}/${route}${memberId ? `?memberId=${memberId}` : ''}`;
const verdict = (route: string, context: AccessContext, memberId?: string) =>
  resolveDeepLink(link(route, memberId), context).kind;

const STAFF_ROUTES = [
  'today',
  'members',
  'money',
  'visits',
  'mark-visit',
  'device-visits',
  'more',
  'plans',
  'payment',
  'membership',
] as const;
// G19.app: the device-file import is owner and manager only, as it is on the server.
const FRONT_DESK_DENIED = ['plans', 'membership', 'device-visits'];

describe('route permissions: owner and manager', () => {
  it.each(['owner', 'manager'])('%s reaches every staff route', (role) => {
    for (const route of STAFF_ROUTES) expect(verdict(route, asStaff(role))).toBe('allow');
    expect(verdict('member-edit', asStaff(role), MEMBER)).toBe('allow');
    expect(verdict('member-edit', asStaff(role), 'new')).toBe('allow');
  });
});

describe('route permissions: front desk', () => {
  it.each(FRONT_DESK_DENIED)('is denied /%s, as a route that does not exist', (route) => {
    const denied = resolveDeepLink(link(route), asStaff('front_desk'));
    expect(denied).toEqual({ kind: 'fallback', reason: 'unavailable', to: '/today' });
    const missing = resolveDeepLink(link('no-such-screen'), asStaff('front_desk'));
    expect(denied).toEqual(missing);
  });

  it('reaches every other staff route, including the register and the payment screen', () => {
    for (const route of STAFF_ROUTES.filter((r) => !FRONT_DESK_DENIED.includes(r))) {
      expect(verdict(route, asStaff('front_desk'))).toBe('allow');
    }
    expect(verdict('member-edit', asStaff('front_desk'), 'new')).toBe('allow');
  });

  it('still opens the freeze screen, where it may request a freeze but not decide one', () => {
    expect(verdict('freezes', asStaff('front_desk'), MEMBER)).toBe('allow');
  });
});

describe('route permissions: linked member and retired roles', () => {
  it('a linked member reaches only the card and their own record, receipts and freezes', () => {
    expect(verdict('card', asMember())).toBe('allow');
    expect(verdict('member', asMember(), MEMBER)).toBe('allow');
    expect(verdict('receipt', asMember(), MEMBER)).toBe('allow');
    expect(verdict('freezes', asMember(), MEMBER)).toBe('allow');
    for (const route of [...STAFF_ROUTES, 'member-edit']) {
      expect(verdict(route, asMember(), MEMBER)).toBe('fallback');
    }
    expect(verdict('member', asMember(), OTHER_MEMBER)).toBe('fallback');
  });

  it('a linked member can no longer open the issue-membership screen by link, with their own id', () => {
    expect(verdict('membership', asMember(), MEMBER)).toBe('fallback');
  });

  it.each(['trainer', 'coach', '', 'OWNER', 'front-desk'])(
    'the role %p reaches no staff route and no member record of the gym',
    (role) => {
      for (const route of [...STAFF_ROUTES, 'member-edit', 'member', 'receipt', 'freezes']) {
        expect(verdict(route, asStaff(role), MEMBER)).toBe('fallback');
      }
    },
  );

  it.each(['trainer', 'trainers', 'coach', 'schedule', 'clients', 'assignments'])(
    'no trainer route exists: /gym/<id>/%s is not found even for an owner',
    (route) => {
      expect(resolveDeepLink(link(route), asStaff('owner'))).toMatchObject({
        kind: 'fallback',
        reason: 'unavailable',
      });
    },
  );
});

describe('route table: actions', () => {
  it('names an action on every staff route that the matrix can answer', () => {
    for (const rule of ROUTES) {
      if (rule.action === undefined) continue;
      expect(STAFF_ACTIONS).toContain(rule.action);
      expect(rule.scope).toBe('gym-staff');
    }
    const byPattern = new Map(ROUTES.map((rule) => [rule.pattern, rule.action]));
    expect(byPattern.get('/gym/[gymId]/plans')).toBe('plan.manage');
    expect(byPattern.get('/gym/[gymId]/membership')).toBe('membership.issue');
    // The route action and the matrix agree on who is denied.
    expect(canDo('front_desk', 'plan.manage')).toBe(false);
    expect(canDo('front_desk', 'membership.issue')).toBe(false);
  });

  it('refuses a table that puts an action on a route that is not staff-only', () => {
    expect(() =>
      validateRoutes([{ pattern: '/a/[gymId]/x', scope: 'gym-either', action: 'plan.manage' }]),
    ).toThrow(/action/);
    expect(() =>
      validateRoutes([{ pattern: '/a', scope: 'personal', action: 'plan.manage' }]),
    ).toThrow(/action/);
    expect(() =>
      validateRoutes([{ pattern: '/a/[gymId]/x', scope: 'gym-staff', action: 'plan.manage' }]),
    ).not.toThrow();
  });
});

describe('route table: every staff route is pinned to its action', () => {
  // `today` and `more` are open to every staff role; the rest name the action their screen exists for.
  const EXPECTED: Record<string, StaffAction | undefined> = {
    '/gym/[gymId]/today': undefined,
    '/gym/[gymId]/more': undefined,
    '/gym/[gymId]/members': 'member.edit',
    '/gym/[gymId]/money': 'receipt.view',
    '/gym/[gymId]/visits': 'visit.view',
    '/gym/[gymId]/mark-visit': 'visit.mark',
    '/gym/[gymId]/device-visits': 'visit.import',
    '/gym/[gymId]/plans': 'plan.manage',
    '/gym/[gymId]/member-edit': 'member.edit',
    '/gym/[gymId]/payment': 'payment.record',
    '/gym/[gymId]/membership': 'membership.issue',
    // G17.app (the rule for each is pinned in route-permissions-g17.test.ts).
    '/gym/[gymId]/import': 'member.import',
    '/gym/[gymId]/dues': 'report.view',
    '/gym/[gymId]/reports': 'report.view',
    '/gym/[gymId]/staff': 'staff.manage',
    '/gym/[gymId]/export': 'export.all',
    '/gym/[gymId]/coverage': 'gym.settings',
    '/gym/[gymId]/requests': 'membership.approve',
    // G18.join: confirming an account is owner and manager.
    '/gym/[gymId]/join-requests': 'membership.approve',
    '/gym/[gymId]/request': 'membership.request',
    '/gym/[gymId]/renew': 'membership.renew',
    '/gym/[gymId]/correction': 'charge.reverse',
    '/gym/[gymId]/reconcile': 'payment.record',
    // G20.app (pinned in route-permissions-g20.test.ts).
    '/gym/[gymId]/calls': 'retention.follow_up',
    // G22.app (pinned in route-permissions-g22.test.ts).
    '/gym/[gymId]/challenges': 'challenge.setup',
    '/gym/[gymId]/referrals': 'member.edit',
    // G21.app (pinned in route-permissions-g21.test.ts).
    '/gym/[gymId]/programmes': 'programme.offer',
    '/gym/[gymId]/programme-template': 'programme.offer',
    '/gym/[gymId]/programme-offers': 'programme.offer',
    '/gym/[gymId]/programme-offer': 'programme.offer',
  };

  it('lists exactly the gym-staff routes, each with the action the author chose', () => {
    const staffRules = ROUTES.filter((rule) => rule.scope === 'gym-staff');
    expect(staffRules.map((rule) => rule.pattern).sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const rule of staffRules) expect(rule.action).toBe(EXPECTED[rule.pattern]);
  });

  it('keeps the gym a member came from when they open the switcher, create-gym or join-gym', () => {
    const keeps = ROUTES.filter((rule) => rule.keepsWorkspace).map((rule) => rule.pattern);
    expect(keeps.sort()).toEqual(['/gym-join', '/gym-new', '/gyms']);
  });
});

describe('staff never reach personal health data under a gym path (PRD 16.1, AC09)', () => {
  it.each(['owner', 'manager', 'front_desk'])(
    '%s: no route opens another member’s data',
    (role) => {
      for (const route of [
        'sessions',
        'workouts',
        'food',
        'diary',
        'body',
        'goals',
        'photos',
        'progress',
        'ai',
        'health',
      ]) {
        expect(resolveDeepLink(link(route, MEMBER), asStaff(role))).toMatchObject({
          kind: 'fallback',
          reason: 'unavailable',
        });
      }
    },
  );
});
