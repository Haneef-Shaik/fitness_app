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
const memory = {
  type: 'property',
  key: 'org.gradle.jvmargs',
  value: '-Xmx4096m -XX:MaxMetaspaceSize=1024m',
};

describe('the code shrinking config plugin', () => {
  it('is listed once in the app config', () => {
    const names = (config.plugins ?? []).map((entry) => (Array.isArray(entry) ? entry[0] : entry));
    expect(names.filter((name) => name === './plugins/with-code-shrinking')).toHaveLength(1);
  });

  it('turns R8 on once, whatever the template says, and keeps every other line', () => {
    const other = { type: 'property', key: 'other', value: 'x' };
    const comment = { type: 'comment', value: ' kept' };
    expect(plugin.withShrinking([other, comment])).toEqual([other, comment, on, memory]);
    expect(plugin.withShrinking([{ ...on, value: 'false' }, other])).toEqual([other, on, memory]);
    expect(plugin.withShrinking([on])).toEqual([on, memory]);
  });

  it('gives Gradle the memory R8 needs, in place of the limits the template sets', () => {
    const template = { ...memory, value: '-Xmx2048m -XX:MaxMetaspaceSize=512m' };
    expect(plugin.withShrinking([template])).toEqual([on, memory]);
    expect(plugin.withShrinking([on, memory])).toEqual([on, memory]);
  });

  it('changes the gradle.properties that prebuild writes', async () => {
    const input = { name: 'FitLog', slug: 'fitlog' };
    const made = await plugin(input).mods.android.gradleProperties({
      ...input,
      modResults: [{ ...on, value: 'false' }],
      modRequest: {},
    });
    expect(made.modResults).toEqual([on, memory]);
  });
});
