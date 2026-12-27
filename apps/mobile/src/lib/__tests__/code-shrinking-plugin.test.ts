import config from '../../../app.config';

/** R8 is on for every Android release build, so the journeys run on the same kind of build that testers get. */
type Property = Record<string, string>;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the config plugin is CommonJS, as Expo loads it
const plugin = require('../../../plugins/with-code-shrinking') as {
  (input: Record<string, unknown>): {
    mods: { android: { gradleProperties: (made: unknown) => Promise<{ modResults: Property[] }> } };
  };
  withShrinking: (properties: readonly Property[]) => readonly Property[];
};
const KEY = 'android.enableMinifyInReleaseBuilds';
const on = { type: 'property', key: KEY, value: 'true' };

describe('the code shrinking config plugin', () => {
  it('is listed once in the app config', () => {
    const names = (config.plugins ?? []).map((entry) => (Array.isArray(entry) ? entry[0] : entry));
    expect(names.filter((name) => name === './plugins/with-code-shrinking')).toHaveLength(1);
  });

  it('turns R8 on once, whatever the template says, and keeps every other line', () => {
    const other = { type: 'property', key: 'other', value: 'x' };
    const comment = { type: 'comment', value: ' kept' };
    expect(plugin.withShrinking([other, comment])).toEqual([other, comment, on]);
    expect(plugin.withShrinking([{ ...on, value: 'false' }, other])).toEqual([other, on]);
    expect(plugin.withShrinking([on])).toEqual([on]);
  });

  it('changes the gradle.properties that prebuild writes', async () => {
    const input = { name: 'FitLog', slug: 'fitlog' };
    const made = await plugin(input).mods.android.gradleProperties({
      ...input,
      modResults: [{ ...on, value: 'false' }],
      modRequest: {},
    });
    expect(made.modResults).toEqual([on]);
  });
});
