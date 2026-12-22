import { resolveDeepLink, type AccessContext, type Source } from '../deep-link';
import { ROUTES } from '../routes';
import { canDo } from '../staff-actions';

/** G20.app: O-14 today's calls is for the owner and managers (PRD 9 retention outcomes; the server refuses the front desk with 403). */
const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const ready = <T>(value: T): Source<T> => ({ status: 'ready', value });
const ctx = (roles: Map<string, string>, linked: Map<string, string>): AccessContext => ({
  identity: { userId: 'user-1' },
  current: { kind: 'personal', gym: 'linked' },
  gyms: ready({ roles, linked }),
  consent: ready(new Set()),
  entitlements: ready(new Set()),
  gymPilotEnabled: true,
});
const open = (context: AccessContext) => resolveDeepLink(`/gym/${GYM}/calls`, context);

it('the rule is a staff route for retention follow-up', () => {
  expect(ROUTES.find((r) => r.pattern === '/gym/[gymId]/calls')).toEqual({
    pattern: '/gym/[gymId]/calls',
    scope: 'gym-staff',
    action: 'retention.follow_up',
  });
});

it.each(['owner', 'manager'])('%s opens it', (role) => {
  expect(canDo(role, 'retention.follow_up')).toBe(true);
  expect(open(ctx(new Map([[GYM, role]]), new Map())).kind).toBe('allow');
});

it('front desk, a trainer, a linked member and a stranger get what a missing route shows', () => {
  const missing = resolveDeepLink(
    `/gym/${GYM}/no-such-screen`,
    ctx(new Map([[GYM, 'front_desk']]), new Map()),
  );
  for (const context of [
    ctx(new Map([[GYM, 'front_desk']]), new Map()),
    ctx(new Map([[GYM, 'trainer']]), new Map()),
    ctx(new Map(), new Map([[GYM, MEMBER]])),
    ctx(new Map(), new Map()),
  ]) {
    expect(open(context).kind).toBe('fallback');
  }
  expect(open(ctx(new Map([[GYM, 'front_desk']]), new Map()))).toEqual(missing);
  for (const role of ['front_desk', 'trainer', null])
    expect(canDo(role, 'retention.follow_up')).toBe(false);
});
