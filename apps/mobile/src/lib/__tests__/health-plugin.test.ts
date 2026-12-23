import { join } from 'node:path';
import config from '../../../app.config';

/**
 * AP-10: the native settings weight sync needs. Health Connect permissions are the two weight ones and nothing else, the
 * install floor is the one Health Connect's library needs, and HealthKit gets its reasons without background delivery.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the config plugin is CommonJS, as Expo loads it
const plugin = require('../../../plugins/with-health-sync') as {
  (input: Record<string, unknown>): Record<string, unknown>;
  HEALTH_PERMISSIONS: readonly string[];
  MIN_SDK: number;
  healthKitOptions: Record<string, unknown>;
  withMinSdk: (properties: readonly Record<string, string>[]) => readonly Record<string, string>[];
};

describe('the health sync config plugin', () => {
  it('is listed once in the app config', () => {
    const names = (config.plugins ?? []).map((entry) => (Array.isArray(entry) ? entry[0] : entry));
    expect(names.filter((name) => name === './plugins/with-health-sync')).toHaveLength(1);
  });

  it('asks Health Connect for weight and no other type', () => {
    expect([...plugin.HEALTH_PERMISSIONS]).toEqual([
      'android.permission.health.READ_WEIGHT',
      'android.permission.health.WRITE_WEIGHT',
    ]);
  });

  it('adds those permissions to the Android config', () => {
    const made = plugin({
      name: 'FitLog',
      slug: 'fitlog',
      android: {},
      // What `expo prebuild` sets before it runs plugins named by package.
      _internal: { projectRoot: join(__dirname, '..', '..', '..') },
    }) as {
      android: { permissions: string[] };
    };
    expect(made.android.permissions.filter((p) => p.includes('.health.'))).toEqual([
      ...plugin.HEALTH_PERMISSIONS,
    ]);
  });

  it('raises the install floor to the Health Connect minimum, once, without lowering a higher one', () => {
    expect(plugin.MIN_SDK).toBe(26);
    const set = plugin.withMinSdk([{ type: 'property', key: 'other', value: 'x' }]);
    expect(set.filter((p) => p.key === 'android.minSdkVersion')).toEqual([
      { type: 'property', key: 'android.minSdkVersion', value: '26' },
    ]);
    expect(set).toHaveLength(2);
    const higher = [{ type: 'property', key: 'android.minSdkVersion', value: '29' }];
    expect(plugin.withMinSdk(higher)).toEqual(higher);
    const lower = [{ type: 'property', key: 'android.minSdkVersion', value: '24' }];
    expect(plugin.withMinSdk(lower)).toEqual([
      { type: 'property', key: 'android.minSdkVersion', value: '26' },
    ]);
  });

  it('gives Apple Health a reason for reading and for writing weight, with no background delivery', () => {
    expect(plugin.healthKitOptions.background).toBe(false);
    expect(String(plugin.healthKitOptions.NSHealthShareUsageDescription)).toMatch(/weight/i);
    expect(String(plugin.healthKitOptions.NSHealthUpdateUsageDescription)).toMatch(/weight/i);
  });
});

describe('native linking on Android', () => {
  it('leaves HealthKit and Nitro out of the Android build', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- React Native reads this CommonJS file
    const rn = require('../../../react-native.config') as {
      dependencies: Record<string, { platforms: { android: null } }>;
    };
    expect(rn.dependencies['@kingstinct/react-native-healthkit']?.platforms.android).toBeNull();
    expect(rn.dependencies['react-native-nitro-modules']?.platforms.android).toBeNull();
  });
});
