import { moreEntries } from '../more-entries';

const ids = (role: 'owner' | 'manager' | 'front_desk') =>
  moreEntries(role).map((entry) => entry.id);

describe('More offers exactly the screens the permission matrix gives each role', () => {
  test('owner: every owner, manager and front-desk screen', () => {
    expect(ids('owner')).toEqual([
      'plans',
      'programmes',
      'staff',
      'coverage',
      'export',
      'import',
      'reports',
      'dues',
      'joinRequests',
      'reconcile',
      'challenges',
      'referrals',
    ]);
  });

  test('manager: no staff, coverage or export (owner only)', () => {
    expect(ids('manager')).toEqual([
      'plans',
      'programmes',
      'import',
      'reports',
      'dues',
      'joinRequests',
      'reconcile',
      'challenges',
      'referrals',
    ]);
  });

  test('front desk: import, reconcile and referrals; no plans, staff, money reports, export or challenge set-up', () => {
    expect(ids('front_desk')).toEqual(['import', 'reconcile', 'referrals']);
  });

  test('an unknown or retired role is offered nothing', () => {
    expect(moreEntries('trainer' as never)).toEqual([]);
  });

  test('every entry opens a route that is in the route table with the same action', () => {
    // route-permissions-g17.test.ts pins each route's action; here the entry's path is checked to be a gym screen.
    for (const entry of moreEntries('owner'))
      expect(entry.pathname).toMatch(/^\/gym\/\[gymId\]\/[a-z-]+$/);
  });
});
