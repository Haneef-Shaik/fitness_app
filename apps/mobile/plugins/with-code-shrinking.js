// R8 removes the Android and library code nothing uses from every release build, and shortens the names of what is left.
//
// The generated app/build.gradle reads this property. It is set here and not in one build script, so that the journeys
// (scripts/journeys) test the same kind of build that testers get. Resource shrinking stays off: React Native finds images
// by name at run time, which R8 cannot see. R8 does not touch the app's own JavaScript, which Hermes compiles.
// R8 runs inside Gradle and needs more memory than the React Native template allows (2 GB of heap, 512 MB of metaspace):
// the hosted journeys build ran out of both on 28 December 2026. So the limits are raised here too, for every build.
// A library that needs a class R8 removed gets a keep rule: docs/release/CODE-SHRINKING.md.
const { withGradleProperties } = require('expo/config-plugins');

const SETTINGS = Object.freeze({
  'android.enableMinifyInReleaseBuilds': 'true',
  'org.gradle.jvmargs': '-Xmx4096m -XX:MaxMetaspaceSize=1024m',
});

/** gradle.properties with R8 on and the memory it needs, replacing any earlier values. */
const withShrinking = (properties) => [
  ...properties.filter(({ type, key }) => type !== 'property' || !Object.hasOwn(SETTINGS, key)),
  ...Object.entries(SETTINGS).map(([key, value]) => ({ type: 'property', key, value })),
];

module.exports = (config) =>
  withGradleProperties(config, (made) => ({
    ...made,
    modResults: withShrinking(made.modResults),
  }));
module.exports.withShrinking = withShrinking;
