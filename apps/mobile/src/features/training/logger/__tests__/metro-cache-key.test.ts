/**
 * The benchmark builds (SC-1 tap-to-durable, MB-3 commit timing) fold an EXPO_PUBLIC_ flag into the logger at transform time.
 * babel-preset-expo inlines those values, but they are not part of Metro's transform cache key, so a cached transform from a
 * benchmark build would ship the benchmark screen in a later normal build. The flags must change the cache key.
 */
jest.mock('expo/metro-config', () => ({
  getDefaultConfig: () => ({ cacheVersion: '1.0', transformer: {} }),
}));

type Flag = { read: () => string | undefined; write: (value: string | undefined) => void };
// Named accesses only: Expo's lint forbids reading process.env by a computed name.
const flags: Record<string, Flag> = {
  EXPO_PUBLIC_TAP_BENCHMARK: {
    read: () => process.env.EXPO_PUBLIC_TAP_BENCHMARK,
    write: (value) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_TAP_BENCHMARK;
      else process.env.EXPO_PUBLIC_TAP_BENCHMARK = value;
    },
  },
  EXPO_PUBLIC_TAP_PROBE: {
    read: () => process.env.EXPO_PUBLIC_TAP_PROBE,
    write: (value) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_TAP_PROBE;
      else process.env.EXPO_PUBLIC_TAP_PROBE = value;
    },
  },
  EXPO_PUBLIC_COMMIT_BENCHMARK: {
    read: () => process.env.EXPO_PUBLIC_COMMIT_BENCHMARK,
    write: (value) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_COMMIT_BENCHMARK;
      else process.env.EXPO_PUBLIC_COMMIT_BENCHMARK = value;
    },
  },
  // QA-3: the journey build's text-size override is inlined into ThemeProvider the same way.
  EXPO_PUBLIC_JOURNEY_FONT_SCALE: {
    read: () => process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE,
    write: (value) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE;
      else process.env.EXPO_PUBLIC_JOURNEY_FONT_SCALE = value;
    },
  },
  // PL-2: the monitoring values are inlined into lib/monitoring.ts, so a staging build must not reuse a plain build's transforms.
  EXPO_PUBLIC_SENTRY_DSN: {
    read: () => process.env.EXPO_PUBLIC_SENTRY_DSN,
    write: (value) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_SENTRY_DSN;
      else process.env.EXPO_PUBLIC_SENTRY_DSN = value;
    },
  },
  EXPO_PUBLIC_SENTRY_TEST_EVENT: {
    read: () => process.env.EXPO_PUBLIC_SENTRY_TEST_EVENT,
    write: (value) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_SENTRY_TEST_EVENT;
      else process.env.EXPO_PUBLIC_SENTRY_TEST_EVENT = value;
    },
  },
  // AP-10: the health probe flag is inlined into features/health/platform.android.ts.
  EXPO_PUBLIC_HEALTH_PROBE: {
    read: () => process.env.EXPO_PUBLIC_HEALTH_PROBE,
    write: (value) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_HEALTH_PROBE;
      else process.env.EXPO_PUBLIC_HEALTH_PROBE = value;
    },
  },
  EXPO_PUBLIC_APP_ENV: {
    read: () => process.env.EXPO_PUBLIC_APP_ENV,
    write: (value) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
      else process.env.EXPO_PUBLIC_APP_ENV = value;
    },
  },
};

function cacheVersionWith(flag: Flag, value: string | undefined): string | undefined {
  const saved = flag.read();
  flag.write(value);
  let version: string | undefined;
  jest.isolateModules(() => {
    version = jest.requireActual<{ cacheVersion?: string }>(
      '../../../../../metro.config.js',
    ).cacheVersion;
  });
  flag.write(saved);
  return version;
}

describe.each(Object.keys(flags))('the Metro cache key and %s', (name) => {
  it('differs between a benchmark build and a normal one', () => {
    const flag = flags[name]!;
    const normal = cacheVersionWith(flag, undefined);
    expect(typeof normal).toBe('string');
    expect(cacheVersionWith(flag, '1')).not.toBe(normal);
    expect(cacheVersionWith(flag, '')).toBe(normal);
  });
});
