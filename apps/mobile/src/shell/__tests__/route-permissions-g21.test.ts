import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { resolveDeepLink, type AccessContext, type Source } from '../deep-link';
import { ROUTES } from '../routes';
import { moreGroups } from '@/features/gym/more-entries';

/** G21.app: programmes and offers are for the owner and managers (PRD 16.2); a linked member opens their own offer. */
const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const STAFF = ['programmes', 'programme-template', 'programme-offers', 'programme-offer'];
const ready = <T>(value: T): Source<T> => ({ status: 'ready', value });
const ctx = (roles: Map<string, string>, linked: Map<string, string>): AccessContext => ({
  identity: { userId: 'user-1' },
  current: { kind: 'personal', gym: 'linked' },
  gyms: ready({ roles, linked }),
  consent: ready(new Set()),
  entitlements: ready(new Set()),
  gymPilotEnabled: true,
});
const asStaff = (role: string) => ctx(new Map([[GYM, role]]), new Map());
const asMember = () => ctx(new Map(), new Map([[GYM, MEMBER]]));
const open = (route: string, context: AccessContext) =>
  resolveDeepLink(`/gym/${GYM}/${route}`, context);

describe('the programme routes', () => {
  it.each(STAFF)('%s is a staff route for programme offers', (route) => {
    expect(ROUTES.find((r) => r.pattern === `/gym/[gymId]/${route}`)).toEqual({
      pattern: `/gym/[gymId]/${route}`,
      scope: 'gym-staff',
      action: 'programme.offer',
    });
  });

  it.each(STAFF)(
    'owner and manager open %s; everyone else gets what a missing route shows',
    (route) => {
      for (const role of ['owner', 'manager'])
        expect(open(route, asStaff(role)).kind).toBe('allow');
      for (const context of [
        asStaff('front_desk'),
        asStaff('trainer'),
        asMember(),
        ctx(new Map(), new Map()),
      ]) {
        expect(open(route, context).kind).toBe('fallback');
      }
      expect(open(route, asStaff('front_desk'))).toEqual(
        open('no-such-screen', asStaff('front_desk')),
      );
    },
  );

  it('the member offer is the linked member only', () => {
    expect(ROUTES.find((r) => r.pattern === '/gym/[gymId]/offer')).toEqual({
      pattern: '/gym/[gymId]/offer',
      scope: 'gym-linked',
    });
    expect(open('offer', asMember()).kind).toBe('allow');
    for (const role of ['owner', 'manager', 'front_desk', 'trainer'])
      expect(open('offer', asStaff(role)).kind).toBe('fallback');
  });

  it('More offers Programmes to the owner and manager only', () => {
    for (const role of ['owner', 'manager'] as const)
      expect(
        moreGroups(role)
          .flatMap((group) => group.entries)
          .map((e) => e.pathname),
      ).toContain('/gym/[gymId]/programmes');
    expect(
      moreGroups('front_desk')
        .flatMap((group) => group.entries)
        .map((e) => e.pathname),
    ).not.toContain('/gym/[gymId]/programmes');
  });
});

/**
 * No T-route, trainer roster, coaching dashboard or measurement editor exists (G21.app Done-when 2). Every route the app can open and
 * every file under src/app is checked. The one route whose name holds "body" is a member's own body screen, never under a gym.
 */
const FORBIDDEN =
  /(^|[/-])(t-?\d\d?|trainers?|coach(es|ing)?|roster|clients?|assignments?|schedules?|measurements?|body|health)([/-]|$|\[)/i;

function appFiles(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? appFiles(path, root)
      : [`/${relative(root, path).replace(/\.tsx?$/, '')}`];
  });
}
const PERSONAL_OWN = ['/body-add', '/body-fields', '/body/[metric]', '/body/[id]', '/schedule'];

describe('no trainer, roster, coaching or measurement surface', () => {
  const patterns = [
    ...ROUTES.map((r) => r.pattern),
    ...appFiles(join(__dirname, '..', '..', 'app')),
  ];

  it('finds the app files and the route table', () => {
    expect(patterns.length).toBeGreaterThan(150);
    expect(patterns).toContain('/gym/[gymId]/programmes');
  });

  it('has no such route or file, apart from a member\u2019s own body screens and schedule', () => {
    const found = patterns.filter(
      (p) => FORBIDDEN.test(p.replace(/\([^)]*\)\//g, '')) && !PERSONAL_OWN.includes(p),
    );
    expect(found).toEqual([]);
  });

  it('every gym route names a staff action or is the linked member\u2019s own, and none reads a measurement', () => {
    for (const rule of ROUTES.filter((r) => r.pattern.startsWith('/gym/'))) {
      expect(rule.pattern).not.toMatch(FORBIDDEN);
      expect(rule.scope === 'personal' && rule.pattern.includes('[gymId]')).toBe(false);
    }
  });
});
