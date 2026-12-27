// AP-10: the native settings body weight sync needs, kept in one plugin so app.config.ts gains one line.
//
// Android (Health Connect, react-native-health-connect): the two weight permissions and no other type, the permission
// rationale intent the library's plugin adds, and minSdk 26, which androidx.health.connect:connect-client needs. The
// supported floor is Android 10, API 29 (docs/architecture/004), so no supported phone is dropped.
// iOS (HealthKit, @kingstinct/react-native-healthkit): the entitlement and the two usage reasons, with no background
// delivery: weight syncs while the app is open. The device proof is OW-17.
//
// Health Connect links to an app's privacy policy, in its permission dialog and in the phone's settings. The library points
// both links at the main activity, which only opens the app; here they open the policy itself (PrivacyPolicyActivity).
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withGradleProperties,
  withPlugins,
} = require('expo/config-plugins');
const { privacyPolicyUrl } = require('../src/lib/legal-links.json');

const HEALTH_PERMISSIONS = Object.freeze([
  'android.permission.health.READ_WEIGHT',
  'android.permission.health.WRITE_WEIGHT',
]);
const MIN_SDK = 26;
const MIN_SDK_KEY = 'android.minSdkVersion';

const healthKitOptions = Object.freeze({
  background: false,
  NSHealthShareUsageDescription:
    'FitLog reads your body weight from Apple Health only if you turn that on, to add it to your progress.',
  NSHealthUpdateUsageDescription:
    'FitLog writes the body weight you log to Apple Health only if you turn that on.',
});

/** gradle.properties with minSdk at least MIN_SDK; a higher value already set is kept. */
function withMinSdk(properties) {
  const current = properties.find((p) => p.type === 'property' && p.key === MIN_SDK_KEY);
  if (current && Number(current.value) >= MIN_SDK) return properties;
  return [
    ...properties.filter((p) => p !== current),
    { type: 'property', key: MIN_SDK_KEY, value: String(MIN_SDK) },
  ];
}

const withHealthMinSdk = (config) =>
  withGradleProperties(config, (made) => {
    made.modResults = withMinSdk(made.modResults);
    return made;
  });

const RATIONALE_ACTION = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const USAGE_ALIAS = 'ViewPermissionUsageActivity';
const PRIVACY_ACTIVITY = 'PrivacyPolicyActivity';
const nameOf = (component) => component.$['android:name'];
const hasAction = (filter, name) => (filter.action ?? []).some((action) => nameOf(action) === name);

/** The activity both Health Connect links open: it shows the policy in the browser and closes. */
function privacyActivitySource(packageName, url) {
  if (!/^https:\/\/[^\s"$\\]+$/.test(url))
    throw new Error('The privacy policy address must be plain https');
  return `package ${packageName}

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log

/** Made by plugins/with-health-sync.js. */
class ${PRIVACY_ACTIVITY} : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("${url}")))
    } catch (error: ActivityNotFoundException) {
      Log.w("FitLog", "No browser can open the privacy policy")
    }
    finish()
  }
}
`;
}

/** The manifest with both Health Connect links pointed at the policy, as a new object. */
function withPrivacyActivity(manifest) {
  const [app, ...others] = manifest.manifest.application;
  const aliases = app['activity-alias'] ?? [];
  if (!aliases.some((alias) => nameOf(alias) === USAGE_ALIAS))
    throw new Error(`react-native-health-connect no longer declares ${USAGE_ALIAS}`);
  const kept = (app.activity ?? [])
    .filter((activity) => nameOf(activity) !== `.${PRIVACY_ACTIVITY}`)
    .map((activity) =>
      activity['intent-filter']
        ? {
            ...activity,
            'intent-filter': activity['intent-filter'].filter(
              (filter) => !hasAction(filter, RATIONALE_ACTION),
            ),
          }
        : activity,
    );
  const privacy = {
    $: {
      'android:name': `.${PRIVACY_ACTIVITY}`,
      'android:exported': 'true',
      'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
    },
    'intent-filter': [{ action: [{ $: { 'android:name': RATIONALE_ACTION } }] }],
  };
  const application = {
    ...app,
    activity: [...kept, privacy],
    'activity-alias': aliases.map((alias) =>
      nameOf(alias) === USAGE_ALIAS
        ? { ...alias, $: { ...alias.$, 'android:targetActivity': `.${PRIVACY_ACTIVITY}` } }
        : alias,
    ),
  };
  return { ...manifest, manifest: { ...manifest.manifest, application: [application, ...others] } };
}

const withPrivacyManifest = (config) =>
  withAndroidManifest(config, (made) => {
    made.modResults = withPrivacyActivity(made.modResults);
    return made;
  });

const withPrivacySource = (config) =>
  withDangerousMod(config, [
    'android',
    (made) => {
      const packageName = AndroidConfig.Package.getPackage(made);
      if (!packageName) throw new Error('The Android package name is not set');
      const folder = join(
        made.modRequest.platformProjectRoot,
        'app/src/main/java',
        ...packageName.split('.'),
      );
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        join(folder, `${PRIVACY_ACTIVITY}.kt`),
        privacyActivitySource(packageName, privacyPolicyUrl),
      );
      return made;
    },
  ]);

const withHealthSync = (config) =>
  withPlugins(AndroidConfig.Permissions.withPermissions(config, [...HEALTH_PERMISSIONS]), [
    // Before the library's plugin in this list, because the manifest change added first is made last.
    withPrivacyManifest,
    withPrivacySource,
    'react-native-health-connect',
    withHealthMinSdk,
    ['@kingstinct/react-native-healthkit', healthKitOptions],
  ]);

module.exports = withHealthSync;
module.exports.HEALTH_PERMISSIONS = HEALTH_PERMISSIONS;
module.exports.MIN_SDK = MIN_SDK;
module.exports.healthKitOptions = healthKitOptions;
module.exports.withMinSdk = withMinSdk;
module.exports.withPrivacyActivity = withPrivacyActivity;
module.exports.privacyActivitySource = privacyActivitySource;
