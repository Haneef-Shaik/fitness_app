// Reanimated needs its native worklets runtime, which Jest does not have, so every test draws the kit's
// motion through DS-3's deterministic fake (src/motion/__tests__/reanimated-fake.ts). A test that needs
// to inspect what was scheduled imports the same fake; how motion feels is judged on a release build.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('./src/motion/__tests__/reanimated-fake'),
);
