import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * DS-5 box 3 / DEC-12 row MS-2: the minimum OS versions and the native dependency versions are in the
 * architecture record, and the record is true of the installed packages. The numbers come from
 * scripts/native-versions.cjs, which reads the installed podspecs and React Native's Gradle catalog, so a
 * dependency bump that raises a floor or changes a version fails here until the record is updated.
 */
type NativePackage = {
  name: string;
  version: string;
  ios: string | null;
};
type NativeData = {
  expo: string;
  reactNative: { version: string; minSdk: number; targetSdk: number; compileSdk: number };
  native: NativePackage[];
  iosFloor: string;
  androidFloor: number;
  androidLibraryDefaults: number[];
};
type NativeVersions = {
  collect: () => NativeData;
  markdown: (data: NativeData) => string;
  compareVersions: (a: string, b: string) => number;
  podspecIosFloor: (text: string) => string | null;
  gradleMinSdkDefaults: (files: string[]) => number[];
};

// eslint-disable-next-line @typescript-eslint/no-require-imports -- a Node script, not app code
const nativeVersions = require('../../../scripts/native-versions.cjs') as NativeVersions;
const { collect, markdown, compareVersions, podspecIosFloor } = nativeVersions;

const repoRoot = join(__dirname, '..', '..', '..', '..', '..');
const recordPath = join(repoRoot, 'docs', 'architecture', '004-minimum-os-and-native-versions.md');
const record = existsSync(recordPath) ? readFileSync(recordPath, 'utf8') : '';
const data = collect();

/** PRD §23.1 and DEC-12 select Android 10 and iOS 16 as the target, pending this feasibility check. */
const PRODUCT_ANDROID_API = 29;

function recordedBlock(): string {
  const match = /<!-- native-versions:start -->\n([\s\S]*?)\n<!-- native-versions:end -->/.exec(
    record,
  );
  return match?.[1] ?? '';
}

describe('architecture record 004: minimum OS and native versions', () => {
  it('exists and states the supported minimums', () => {
    expect(record).not.toBe('');
    expect(record).toMatch(/Minimum supported iOS: \*\*16\.4\*\*/);
    expect(record).toMatch(/Minimum supported Android: \*\*Android 10 \(API 29\)\*\*/);
  });

  it('embeds the installed native versions verbatim, so any drift fails', () => {
    expect(recordedBlock()).toBe(markdown(data));
  });

  it('lists every native package the app reaches, at its installed version', () => {
    expect(data.native.length).toBeGreaterThan(20);
    for (const pkg of data.native) {
      expect(recordedBlock()).toContain(`| \`${pkg.name}\` | ${pkg.version} |`);
    }
  });

  it('pins the Expo SDK and React Native lines it describes', () => {
    expect(record).toContain(`Expo SDK package \`expo\` ${data.expo}`);
    expect(record).toContain(`React Native ${data.reactNative.version}`);
    expect(record).toContain(`minSdk ${data.reactNative.minSdk}`);
    expect(record).toContain(`targetSdk ${data.reactNative.targetSdk}`);
    expect(record).toContain(`compileSdk ${data.reactNative.compileSdk}`);
  });

  it('holds the iOS minimum at what the stack needs, not at the PRD target of 16.0', () => {
    const recorded = /Minimum supported iOS: \*\*([\d.]+)\*\*/.exec(record)?.[1] ?? '0';
    // No native package may need more than the recorded minimum; the recorded minimum is the real floor.
    expect(compareVersions(data.iosFloor, recorded)).toBe(0);
    expect(compareVersions(data.iosFloor, '16.0')).toBeGreaterThan(0);
    for (const pkg of data.native) {
      if (pkg.ios) expect(compareVersions(pkg.ios, recorded)).toBeLessThanOrEqual(0);
    }
  });

  it('keeps the Android build floor at or below the supported Android 10', () => {
    expect(data.androidFloor).toBeLessThanOrEqual(PRODUCT_ANDROID_API);
    expect(data.androidLibraryDefaults.length).toBeGreaterThan(0);
    for (const fallback of data.androidLibraryDefaults) {
      expect(fallback).toBeLessThanOrEqual(PRODUCT_ANDROID_API);
    }
  });

  it('catches a record that has drifted: a bumped version or a raised iOS floor no longer matches the record', () => {
    const first = data.native[0];
    if (!first) throw new Error('no native packages collected');
    const bumpedVersion = {
      ...data,
      native: data.native.map((pkg, i) =>
        i === 0 ? { ...pkg, version: `${pkg.version}-next` } : pkg,
      ),
    };
    expect(markdown(bumpedVersion)).not.toBe(recordedBlock());
    const raisedFloor = { ...data, iosFloor: '17.0' };
    expect(markdown(raisedFloor)).not.toBe(recordedBlock());
  });

  it('agrees with the merged release manifest kept as evidence: its minSdk is the recorded build floor', () => {
    const manifest = readFileSync(
      join(repoRoot, 'docs', 'evidence', 'DS-5', 'merged-release-manifest.xml'),
      'utf8',
    );
    const minSdk = Number(/minSdkVersion="(\d+)"/.exec(manifest)?.[1]);
    const targetSdk = Number(/targetSdkVersion="(\d+)"/.exec(manifest)?.[1]);
    expect(minSdk).toBe(data.reactNative.minSdk);
    expect(targetSdk).toBe(data.reactNative.targetSdk);
    expect(record).toContain(`minSdk ${minSdk}`);
  });
});

describe('native-versions script helpers', () => {
  it('compares dotted versions numerically', () => {
    expect(compareVersions('16.4', '16.1')).toBeGreaterThan(0);
    expect(compareVersions('15.1', '16')).toBeLessThan(0);
    expect(compareVersions('16.0', '16')).toBe(0);
    expect(compareVersions('9.0', '16.4')).toBeLessThan(0);
  });

  it.each([
    ["s.platforms = { :ios => '16.4' }", '16.4'],
    ['s.platforms = { ios: "15.1", tvos: "15.1" }', '15.1'],
    ['s.ios.deployment_target = "12.4"', '12.4'],
    ["min_supported_ios_version = '15.1'", '15.1'],
    ["ios_min_version = '13.4'", '13.4'],
    ['s.platforms = min_supported_versions', null],
  ])('reads the iOS floor from a podspec line: %s', (text, expected) => {
    expect(podspecIosFloor(text)).toBe(expected);
  });

  it('changes the generated block when a native package is added (a planted package is caught)', () => {
    const bumped = { ...data, native: [...data.native, { name: 'x', version: '1', ios: '17.0' }] };
    expect(markdown(bumped)).not.toBe(recordedBlock());
  });
});
