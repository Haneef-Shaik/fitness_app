import { join } from 'node:path';
import config from '../../../app.config';
import { PRIVACY_POLICY_URL } from '../legal-links';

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
  withPrivacyActivity: (manifest: Manifest) => Manifest;
  privacyActivitySource: (packageName: string, url: string) => string;
};
interface Filter {
  action?: { $: Record<string, string> }[];
}
interface Component {
  $: Record<string, string>;
  'intent-filter'?: Filter[];
}
interface Manifest {
  manifest: { application: { activity?: Component[]; 'activity-alias'?: Component[] }[] };
}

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

/** Health Connect shows a "privacy policy" link in its own dialog and in the phone's settings; it opens the app by these. */
describe('the privacy policy Health Connect links to', () => {
  const RATIONALE = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
  const action = (name: string) => ({ action: [{ $: { 'android:name': name } }] });
  /** The manifest as the Health Connect library's own plugin leaves it. */
  const libraryManifest = (): Manifest => ({
    manifest: {
      application: [
        {
          activity: [
            {
              $: { 'android:name': '.MainActivity' },
              'intent-filter': [action('android.intent.action.MAIN'), action(RATIONALE)],
            },
          ],
          'activity-alias': [
            {
              $: {
                'android:name': 'ViewPermissionUsageActivity',
                'android:targetActivity': '.MainActivity',
              },
              'intent-filter': [action('android.intent.action.VIEW_PERMISSION_USAGE')],
            },
          ],
        },
      ],
    },
  });
  const actions = (component?: Component) =>
    (component?.['intent-filter'] ?? []).flatMap((filter) =>
      (filter.action ?? []).map((entry) => entry.$['android:name']),
    );

  it('goes to the policy, on every Android version, and not to the first screen of the app', () => {
    const app = plugin.withPrivacyActivity(libraryManifest()).manifest.application[0]!;
    const find = (name: string) => app.activity?.find((one) => one.$['android:name'] === name);
    expect(actions(find('.MainActivity'))).toEqual(['android.intent.action.MAIN']);
    expect(actions(find('.PrivacyPolicyActivity'))).toEqual([RATIONALE]);
    expect(find('.PrivacyPolicyActivity')?.$['android:exported']).toBe('true');
    expect(app['activity-alias']?.[0]?.$['android:targetActivity']).toBe('.PrivacyPolicyActivity');
  });

  it('changes nothing the second time, and never the manifest it was given', () => {
    const given = libraryManifest();
    const once = plugin.withPrivacyActivity(given);
    expect(given).toEqual(libraryManifest());
    expect(plugin.withPrivacyActivity(once)).toEqual(once);
  });

  it('stops the build when the library no longer declares the intent it used to', () => {
    const changed = libraryManifest();
    changed.manifest.application[0]!['activity-alias'] = [];
    expect(() => plugin.withPrivacyActivity(changed)).toThrow(/ViewPermissionUsageActivity/);
  });

  it('opens the same address as the link inside the app', () => {
    const source = plugin.privacyActivitySource('com.fitlog.app', PRIVACY_POLICY_URL);
    expect(source).toContain('package com.fitlog.app');
    expect(source).toContain(`"${PRIVACY_POLICY_URL}"`);
    expect(PRIVACY_POLICY_URL).toMatch(/^https:\/\/[^\s"$\\]+\/$/);
    expect(() => plugin.privacyActivitySource('com.fitlog.app', 'https://x.test/"$')).toThrow();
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
