import '@/features/gym/challenges/__tests__/harness';
import { resolveDeepLink, type AccessContext, type Source } from '../deep-link';
import { ROUTES } from '../routes';
import { moreGroups } from '@/features/gym/more-entries';

// G22.app: challenge and referral routes. A member opens only their own two screens; set-up and standings are owner and manager;
// recording a referral is every staff role.

const GYM = '11111111-1111-4111-8111-111111111111';
const ready = <T>(value: T): Source<T> => ({ status: 'ready', value });
const ctx = (roles: [string, string][], linked: [string, string][]): AccessContext => ({
  identity: { userId: 'user-1' },
  current: { kind: 'personal', gym: 'linked' },
  gyms: ready({ roles: new Map(roles), linked: new Map(linked) }),
  consent: ready(new Set()),
  entitlements: ready(new Set()),
  gymPilotEnabled: true,
});
const staff = (role: string) => ctx([[GYM, role]], []);
const member = () => ctx([], [[GYM, '33333333-3333-4333-8333-333333333333']]);
const opens = (route: string, context: AccessContext) =>
  resolveDeepLink(`/gym/${GYM}/${route}`, context).kind === 'allow';

describe('G22 routes', () => {
  it.each(['challenge', 'refer'])('/%s is a linked member’s own screen only', (route) => {
    expect(opens(route, member())).toBe(true);
    for (const role of ['owner', 'manager', 'front_desk'])
      expect(opens(route, staff(role))).toBe(false);
    expect(opens(route, ctx([], []))).toBe(false);
  });

  it.each([
    ['challenges', { owner: true, manager: true, front_desk: false }],
    ['referrals', { owner: true, manager: true, front_desk: true }],
  ] as const)('/%s opens for the roles the matrix names', (route, roles) => {
    for (const [role, allowed] of Object.entries(roles))
      expect([role, opens(route, staff(role))]).toEqual([role, allowed]);
    expect(opens(route, member())).toBe(false);
  });

  it('More offers each staff screen to exactly the roles its route admits', () => {
    for (const role of ['owner', 'manager', 'front_desk'] as const) {
      for (const id of ['challenges', 'referrals'] as const) {
        const entry = moreGroups(role)
          .flatMap((group) => group.entries)
          .find((e) => e.id === id);
        expect([role, id, entry !== undefined]).toEqual([role, id, opens(id, staff(role))]);
        if (entry) {
          const rule = ROUTES.find((r) => r.pattern === entry.pathname);
          expect(rule?.action).toBe(entry.action);
        }
      }
    }
  });

  it('each route has its screen file', () => {
    expect(
      [
        jest.requireActual('@/app/gym/[gymId]/challenge'),
        jest.requireActual('@/app/gym/[gymId]/refer'),
        jest.requireActual('@/app/gym/[gymId]/challenges'),
        jest.requireActual('@/app/gym/[gymId]/referrals'),
      ].map((file) => (file as { default: { name: string } }).default.name),
    ).toEqual([
      'MemberChallengeScreen',
      'ReferScreen',
      'StaffChallengesScreen',
      'StaffReferralsScreen',
    ]);
  });
});
