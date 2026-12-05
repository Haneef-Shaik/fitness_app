/** PRD 19.1: before the gym pilot is enabled, Gym is hidden. The shipped default must be off. */
function pilotFor(value: string | undefined): boolean {
  const previous = process.env.EXPO_PUBLIC_GYM_PILOT;
  if (value === undefined) delete process.env.EXPO_PUBLIC_GYM_PILOT;
  else process.env.EXPO_PUBLIC_GYM_PILOT = value;
  try {
    let enabled = false;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the flag is read when the module loads, so each case needs a fresh load
      enabled = (require('../gym-pilot') as typeof import('../gym-pilot')).GYM_PILOT_ENABLED;
    });
    return enabled;
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_GYM_PILOT;
    else process.env.EXPO_PUBLIC_GYM_PILOT = previous;
  }
}

describe('GYM_PILOT_ENABLED', () => {
  it('is off when the build does not set the flag', () => {
    expect(pilotFor(undefined)).toBe(false);
  });

  it('is on only for the exact value 1', () => {
    expect(pilotFor('1')).toBe(true);
    for (const near of ['0', '', 'true', 'yes', ' 1', '11']) expect(pilotFor(near)).toBe(false);
  });
});
