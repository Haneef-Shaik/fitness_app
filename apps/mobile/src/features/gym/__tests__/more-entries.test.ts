import { moreGroups } from '../more-entries';

const ids = (role: 'owner' | 'manager' | 'front_desk') =>
  moreGroups(role).map((group) => [group.id, group.entries.map((entry) => entry.id)]);

describe('More offers exactly the screens the permission matrix gives each role', () => {
  test('owner: every group and every entry', () => {
    expect(ids('owner')).toEqual([
      ['members', ['joinRequests', 'import']],
      ['grow', ['programmes', 'challenges', 'referrals']],
      ['gym', ['plans', 'staff', 'coverage', 'export']],
    ]);
  });

  test('manager: no staff, coverage or export (owner only)', () => {
    expect(ids('manager')).toEqual([
      ['members', ['joinRequests', 'import']],
      ['grow', ['programmes', 'challenges', 'referrals']],
      ['gym', ['plans']],
    ]);
  });

  test('front desk: import and referrals; a group with nothing to offer is not there', () => {
    expect(ids('front_desk')).toEqual([
      ['members', ['import']],
      ['grow', ['referrals']],
    ]);
  });

  test('an unknown or retired role is offered nothing', () => {
    expect(moreGroups('trainer' as never)).toEqual([]);
  });

  test('every entry opens a gym screen, and none is listed twice', () => {
    // route-permissions-g17.test.ts pins each route's action; here the entry's path is checked to be a gym screen.
    const paths = moreGroups('owner').flatMap((group) => group.entries.map((e) => e.pathname));
    for (const path of paths) expect(path).toMatch(/^\/gym\/\[gymId\]\/[a-z-]+$/);
    expect(new Set(paths).size).toBe(paths.length);
  });

  test('dues, reports and payments to check are in Money, not here', () => {
    const paths = moreGroups('owner').flatMap((group) => group.entries.map((e) => e.pathname));
    for (const name of ['dues', 'reports', 'reconcile'])
      expect(paths).not.toContain(`/gym/[gymId]/${name}`);
  });

  test('only a name that does not say what is inside carries a line under it', () => {
    const hinted = moreGroups('owner')
      .flatMap((group) => group.entries)
      .filter((entry) => entry.hintKey)
      .map((entry) => entry.id);
    expect(hinted).toEqual(['import', 'referrals', 'coverage', 'export']);
  });
});
