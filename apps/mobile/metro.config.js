// Sentry's wrapper of Expo's default config: it adds a debug id to every bundle so a release build's stack can be read back
// from uploaded source maps (PL-2). Without a Sentry auth token at build time nothing is uploaded.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

const config = getSentryExpoConfig(__dirname);

// babel-preset-expo inlines EXPO_PUBLIC_ values into each transformed file, but they are not part of
// Metro's transform cache key. The root layout folds the type-specimen flag (DS-2, D7), so a cached
// transform from a specimen build would open a later normal build on the specimen. Keying the cache
// on the flag keeps the two builds' transforms apart. The kit gallery flag (DS-4) is folded the same
// way in the root layout, so it is keyed too. The logger's benchmark flags (SC-1 tap timing, MB-3 commit
// timing) fold the same way, so they are keyed as well. So is the journey build's text-size override (QA-3): without it a
// 200% build could leak into a normal build, or the other way round. The start-up trace flag (QA-3.cold) is keyed too, and so are the three monitoring values (PL-2): a staging build's DSN must
// never be served from a cache made by a build without one.
module.exports = {
  ...config,
  cacheVersion: `${config.cacheVersion ?? ''}|type-specimen:${process.env.EXPO_PUBLIC_TYPE_SPECIMEN || ''}|kit-gallery:${process.env.EXPO_PUBLIC_KIT_GALLERY || ''}|tap-benchmark:${process.env.EXPO_PUBLIC_TAP_BENCHMARK || ''}|commit-benchmark:${process.env.EXPO_PUBLIC_COMMIT_BENCHMARK || ''}|tap-probe:${process.env.EXPO_PUBLIC_TAP_PROBE || ''}|journey-font-scale:${process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE || ''}|startup-trace:${process.env.EXPO_PUBLIC_STARTUP_TRACE || ''}|sentry:${process.env.EXPO_PUBLIC_SENTRY_DSN || ''}|sentry-test-event:${process.env.EXPO_PUBLIC_SENTRY_TEST_EVENT || ''}|app-env:${process.env.EXPO_PUBLIC_APP_ENV || ''}|health-probe:${process.env.EXPO_PUBLIC_HEALTH_PROBE || ''}`,
};
