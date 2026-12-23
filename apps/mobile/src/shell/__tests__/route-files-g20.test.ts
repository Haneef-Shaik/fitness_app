import '@/features/gym/screens/__tests__/harness';

/** The route file is a one-line re-export of its screen; this ties the path `calls` to the calls screen. */
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(), loadGymAccount: jest.fn() }));

it('/gym/[gymId]/calls opens CallsScreen', () => {
  const file = jest.requireActual('@/app/gym/[gymId]/calls') as { default: unknown };
  const screen = jest.requireActual('@/features/gym/screens/CallsScreen') as {
    CallsScreen: unknown;
  };
  expect(file.default).toBeDefined();
  expect(file.default).toBe(screen.CallsScreen);
});
