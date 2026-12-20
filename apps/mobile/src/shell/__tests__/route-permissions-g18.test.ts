import { resolveDeepLink, type AccessContext, type Source } from '../deep-link';
import { ROUTES } from '../routes';

/**
 * G18.app: Gym permissions (N-05) is for a member linked to that gym alone; the join screen is for a signed-in account, opens only
 * while the gym pilot is enabled, and never changes the workspace the member is in.
 */
const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER_GYM = '99999999-9999-4999-8999-999999999999';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const ready = <T>(value: T): Source<T> => ({ status: 'ready', value });
function ctx(
  roles: Map<string, string>,
  linked: Map<string, string>,
  pilot = true,
): AccessContext {
  return {
    identity: { userId: 'user-1' },
    current: { kind: 'personal', gym: 'unlinked' },
    gyms: ready({ roles, linked }),
    consent: ready(new Set()),
    entitlements: ready(new Set()),
    gymPilotEnabled: pilot,
  };
}
const member = () => ctx(new Map(), new Map([[GYM, MEMBER]]));
const staff = (role: string) => ctx(new Map([[GYM, role]]), new Map());

describe('/gym/<id>/permissions', () => {
  it('is a linked-member route that names no staff action', () => {
    expect(ROUTES.find((r) => r.pattern === '/gym/[gymId]/permissions')).toEqual({
      pattern: '/gym/[gymId]/permissions',
      scope: 'gym-linked',
    });
  });
  it('opens for the member of that gym', () => {
    expect(resolveDeepLink(`/gym/${GYM}/permissions`, member()).kind).toBe('allow');
  });
  it.each(['owner', 'manager', 'front_desk'])('does not open for %s who is not linked', (role) => {
    expect(resolveDeepLink(`/gym/${GYM}/permissions`, staff(role)).kind).toBe('fallback');
  });
  it('does not open for a member of another gym, and looks like a missing route', () => {
    const verdict = resolveDeepLink(`/gym/${OTHER_GYM}/permissions`, member());
    expect(verdict).toEqual(resolveDeepLink(`/gym/${OTHER_GYM}/no-such-screen`, member()));
  });
});

describe('/gym-join', () => {
  it('is a personal route that keeps the workspace and exists only with the pilot', () => {
    expect(ROUTES.find((r) => r.pattern === '/gym-join')).toEqual({
      pattern: '/gym-join',
      scope: 'personal',
      pilot: true,
      keepsWorkspace: true,
    });
  });
  it('opens for a signed-in account with the pilot on, and is not found with it off', () => {
    expect(resolveDeepLink('/gym-join', ctx(new Map(), new Map())).kind).toBe('allow');
    expect(resolveDeepLink('/gym-join', ctx(new Map(), new Map(), false)).kind).toBe('fallback');
  });
  it('needs a sign-in', () => {
    const signedOut: AccessContext = { ...ctx(new Map(), new Map()), identity: null };
    expect(resolveDeepLink('/gym-join', signedOut).kind).toBe('sign-in');
  });
});
