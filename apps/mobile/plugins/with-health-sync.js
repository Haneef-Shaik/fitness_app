// AP-10: the native settings body weight sync needs, kept in one plugin so app.config.ts gains one line.
//
// Android (Health Connect, react-native-health-connect): the two weight permissions and no other type, the permission
// rationale intent the library's plugin adds, and minSdk 26, which androidx.health.connect:connect-client needs. The
// supported floor is Android 10, API 29 (docs/architecture/004), so no supported phone is dropped.
// iOS (HealthKit, @kingstinct/react-native-healthkit): the entitlement and the two usage reasons, with no background
// delivery: weight syncs while the app is open. The device proof is OW-17.
const {
  AndroidConfig,
  withGradleProperties,
  withPlugins,
} = require('expo/config-plugins');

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

const withHealthSync = (config) =>
  withPlugins(AndroidConfig.Permissions.withPermissions(config, [...HEALTH_PERMISSIONS]), [
    'react-native-health-connect',
    withHealthMinSdk,
    ['@kingstinct/react-native-healthkit', healthKitOptions],
  ]);

module.exports = withHealthSync;
module.exports.HEALTH_PERMISSIONS = HEALTH_PERMISSIONS;
module.exports.MIN_SDK = MIN_SDK;
module.exports.healthKitOptions = healthKitOptions;
module.exports.withMinSdk = withMinSdk;
