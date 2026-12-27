// R8 removes the Android and library code nothing uses from every release build, and shortens the names of what is left.
//
// The generated app/build.gradle reads this property. It is set here and not in one build script, so that the journeys
// (scripts/journeys) test the same kind of build that testers get. Resource shrinking stays off: React Native finds images
// by name at run time, which R8 cannot see. R8 does not touch the app's own JavaScript, which Hermes compiles.
// A library that needs a class R8 removed gets a keep rule: docs/release/CODE-SHRINKING.md.
const { withGradleProperties } = require('expo/config-plugins');

const KEY = 'android.enableMinifyInReleaseBuilds';

/** gradle.properties with R8 on, replacing any earlier value. */
const withShrinking = (properties) => [
  ...properties.filter(({ type, key }) => type !== 'property' || key !== KEY),
  { type: 'property', key: KEY, value: 'true' },
];

module.exports = (config) =>
  withGradleProperties(config, (made) => ({
    ...made,
    modResults: withShrinking(made.modResults),
  }));
module.exports.withShrinking = withShrinking;
