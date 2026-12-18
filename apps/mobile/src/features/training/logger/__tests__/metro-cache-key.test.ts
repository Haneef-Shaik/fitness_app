/**
 * The benchmark builds (SC-1 tap-to-durable, MB-3 commit timing) fold an EXPO_PUBLIC_ flag into the logger at transform time.
 * babel-preset-expo inlines those values, but they are not part of Metro's transform cache key, so a cached transform from a
 * benchmark build would ship the benchmark screen in a later normal build. The flags must change the cache key.
 */
jest.mock('expo/metro-config', () => ({
  getDefaultConfig: () => ({ cacheVersion: '1.0', transformer: {} }),
}));

function cacheVersionWith(name: string, value: string | undefined): string | undefined {
  const saved = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  let version: string | undefined;
  jest.isolateModules(() => {
    version = jest.requireActual<{ cacheVersion?: string }>(
      '../../../../../metro.config.js',
    ).cacheVersion;
  });
  if (saved === undefined) delete process.env[name];
  else process.env[name] = saved;
  return version;
}

describe.each(['EXPO_PUBLIC_TAP_BENCHMARK', 'EXPO_PUBLIC_COMMIT_BENCHMARK'])(
  'the Metro cache key and %s',
  (flag) => {
    it('differs between a benchmark build and a normal one', () => {
      const normal = cacheVersionWith(flag, undefined);
      expect(typeof normal).toBe('string');
      expect(cacheVersionWith(flag, '1')).not.toBe(normal);
      expect(cacheVersionWith(flag, '')).toBe(normal);
    });
  },
);
