import { resolveDeepLink, type AccessContext, type Source } from '../deep-link';
import { ROUTES } from '../routes';
import { canDo, type StaffAction } from '../staff-actions';

/**
 * G17.app: the owner, manager and front-desk screens (O-06, O-08, O-11, O-15, O-17, O-19, O-20 and the request,
 * correction and reconciliation screens) are staff routes pinned to the action each exists for. A role the
 * matrix withholds the action from gets the same fallback as a route that does not exist.
 */
const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER_GYM = '99999999-9999-4999-8999-999999999999';
const MEMBER = '33333333-3333-4333-8333-333333333333';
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
const open = (route: string, context: AccessContext, gym = GYM) =>
  resolveDeepLink(`/gym/${gym}/${route}`, context);

/** route file -> the action it needs -> the roles the PRD section 9 matrix gives it. */
const SCREENS: ReadonlyArray<readonly [string, StaffAction, readonly string[]]> = [
  ['import', 'member.import', ['owner', 'manager', 'front_desk']],
  ['dues', 'report.view', ['owner', 'manager']],
  ['reports', 'report.view', ['owner', 'manager']],
  ['staff', 'staff.manage', ['owner']],
  ['export', 'export.all', ['owner']],
  ['coverage', 'gym.settings', ['owner']],
  ['requests', 'membership.approve', ['owner', 'manager']],
  ['request', 'membership.request', ['front_desk']],
  ['renew', 'membership.renew', ['owner', 'manager']],
  ['correction', 'charge.reverse', ['owner', 'manager']],
  ['reconcile', 'payment.record', ['owner', 'manager', 'front_desk']],
];
const ROLES = ['owner', 'manager', 'front_desk'] as const;

describe.each(SCREENS)('/gym/<id>/%s needs %s', (route, action, allowed) => {
  test('the rule names that action', () => {
    expect(ROUTES.find((rule) => rule.pattern === `/gym/[gymId]/${route}`)).toMatchObject({
      scope: 'gym-staff',
      action,
    });
  });

  test.each(ROLES)('%s: opens only if the matrix allows it', (role) => {
    const verdict = open(route, asStaff(role));
    expect(verdict.kind).toBe(allowed.includes(role) ? 'allow' : 'fallback');
    expect(canDo(role, action)).toBe(allowed.includes(role));
  });

  test('a denied role sees exactly what a missing route shows', () => {
    const missing = open('no-such-screen', asStaff('front_desk'));
    for (const role of ROLES.filter((r) => !allowed.includes(r))) {
      expect(open(route, asStaff(role))).toEqual(missing);
    }
  });

  test('a linked member, a retired trainer and a stranger never open it', () => {
    expect(open(route, asMember()).kind).toBe('fallback');
    expect(open(route, asStaff('trainer')).kind).toBe('fallback');
    expect(open(route, asStaff('owner'), OTHER_GYM).kind).toBe('fallback');
  });
});

test('the register routes keep working for owner and manager (they were reached by link before G17)', () => {
  for (const role of ['owner', 'manager'] as const) {
    for (const route of ['members', 'money', 'visits', 'more', 'plans', 'payment']) {
      expect(open(route, asStaff(role)).kind).toBe('allow');
    }
  }
});
