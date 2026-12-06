import '@/features/gym/screens/__tests__/harness';

/**
 * Each new route file is a one-line re-export of its screen. The permission pins in `routes.ts` are tested per route
 * name; this ties each name to the screen that opens on it, so swapping two files (renew for request, say) fails here.
 */
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(), loadGymAccount: jest.fn() }));
jest.mock('@/data/gym-register-api', () => ({}));

const SCREENS: readonly (readonly [string, string])[] = [
  ['import', 'ImportScreen'],
  ['dues', 'DuesScreen'],
  ['reports', 'ReportsScreen'],
  ['staff', 'StaffScreen'],
  ['export', 'ExportScreen'],
  ['coverage', 'CoverageScreen'],
  ['requests', 'RequestsScreen'],
  ['request', 'RequestScreen'],
  ['renew', 'RenewScreen'],
  ['correction', 'CorrectionScreen'],
  ['reconcile', 'ReconcileScreen'],
];

describe('route files open their own screen', () => {
  test.each(SCREENS)('/gym/[gymId]/%s opens %s', (route, screenName) => {
    const file = jest.requireActual(`@/app/gym/[gymId]/${route}`) as { default: { name: string } };
    const screen = jest.requireActual(`@/features/gym/screens/${screenName}`) as Record<
      string,
      { name: string }
    >;
    expect(file.default).toBeDefined();
    expect(file.default).toBe(screen[screenName] ?? screen.default);
  });
});
