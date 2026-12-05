#!/usr/bin/env node
/*
 * Native dependency versions and OS floors, read from the installed packages (DS-5, DEC-12 row MS-2).
 *
 * Reads what `pnpm install --frozen-lockfile` put on disk, so a version here is the lockfile's, not a range
 * from package.json and not a memory. It walks the dependency closure of apps/mobile, keeps every package
 * that carries native code (a podspec or an android/build.gradle), and reads:
 *   - the iOS deployment target each podspec declares;
 *   - the Android minSdk React Native sets for the app (gradle/libs.versions.toml) and the defaults each
 *     library falls back to when the app sets none.
 *
 * Use it two ways:
 *   node scripts/native-versions.cjs            print the markdown tables for the architecture record
 *   require('./native-versions.cjs').collect()  data for src/shell/__tests__/native-floors.test.ts
 */
const fs = require('node:fs');
const path = require('node:path');

// eslint-disable-next-line no-undef -- CommonJS script: __dirname is the scripts folder
const APP_DIR = path.resolve(__dirname, '..');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Absolute directory of `name` as seen from `fromDir`, or null when it is not installed (optional peers).
 * Walks node_modules upward by hand: `require.resolve` honours a package's `exports` map, and several
 * Expo packages do not export their package.json.
 */
function resolvePackageDir(name, fromDir) {
  let dir = fs.realpathSync(fromDir);
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate);
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Every package reachable from the app through `dependencies` and installed peers, with its directory. */
function dependencyClosure(appDir) {
  const seen = new Map();
  const queue = Object.keys(readJson(path.join(appDir, 'package.json')).dependencies ?? {}).map(
    (name) => ({
      name,
      from: appDir,
    }),
  );
  while (queue.length > 0) {
    const { name, from } = queue.shift();
    const dir = resolvePackageDir(name, from);
    if (!dir || seen.has(dir)) continue;
    const manifest = readJson(path.join(dir, 'package.json'));
    seen.set(dir, { name: manifest.name, version: manifest.version, dir });
    const next = { ...manifest.peerDependencies, ...manifest.dependencies };
    for (const dep of Object.keys(next)) queue.push({ name: dep, from: dir });
  }
  return [...seen.values()];
}

function listFiles(dir, predicate, depth) {
  if (depth < 0 || !fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'build') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, predicate, depth - 1));
    else if (predicate(entry.name)) out.push(full);
  }
  return out;
}

const IOS_PATTERNS = [
  /:ios\s*=>\s*['"]([\d.]+)['"]/,
  /\bios:\s*['"]([\d.]+)['"]/,
  /ios\.deployment_target\s*=\s*['"]([\d.]+)['"]/,
  /min_supported_ios_version\s*=\s*['"]([\d.]+)['"]/,
  /ios_min_version\s*=\s*['"]([\d.]+)['"]/,
];

/** The first iOS floor a podspec declares, or null (React Native's own pods use a Ruby helper). */
function podspecIosFloor(text) {
  for (const pattern of IOS_PATTERNS) {
    const match = pattern.exec(text);
    if (match) return match[1];
  }
  return null;
}

/** Compare dotted versions numerically: "16.4" > "16.1", "15.1" < "16". */
function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function maxVersion(versions) {
  return versions.reduce(
    (best, v) => (best === null || compareVersions(v, best) > 0 ? v : best),
    null,
  );
}

/** Numbers a library's gradle files give as the minSdk fallback (`safeExtGet('minSdkVersion', 24)`). */
function gradleMinSdkDefaults(files) {
  const found = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const named = /DefaultMinSdkVersion\s*=\s*(\d+)/.exec(text);
    for (const line of text.split('\n')) {
      if (!/minSdk/.test(line) || /DefaultMinSdkVersion\s*=/.test(line)) continue;
      const literal = /(\d+)\s*\)\s*$/.exec(line.trim());
      if (literal) found.push(Number(literal[1]));
      else if (named && /DefaultMinSdkVersion/.test(line)) found.push(Number(named[1]));
    }
  }
  return found;
}

function nativeInfo(pkg) {
  const podspecs = listFiles(pkg.dir, (n) => n.endsWith('.podspec'), 2);
  const gradles = listFiles(path.join(pkg.dir, 'android'), (n) => n === 'build.gradle', 1);
  if (podspecs.length === 0 && gradles.length === 0) return null;
  const iosFloors = podspecs
    .map((file) => podspecIosFloor(fs.readFileSync(file, 'utf8')))
    .filter(Boolean);
  const androidDefaults = gradleMinSdkDefaults(gradles);
  return {
    name: pkg.name,
    version: pkg.version,
    ios: maxVersion(iosFloors),
    hasPodspec: podspecs.length > 0,
    androidDefault: androidDefaults.length > 0 ? Math.max(...androidDefaults) : null,
    hasGradle: gradles.length > 0,
  };
}

/** `key = "value"` from a Gradle version catalog. */
function catalogValue(text, key) {
  const match = new RegExp(`^${key}\\s*=\\s*"([^"]+)"`, 'm').exec(text);
  return match ? match[1] : null;
}

function readReactNative(reactNativeDir) {
  const catalog = fs.readFileSync(
    path.join(reactNativeDir, 'gradle', 'libs.versions.toml'),
    'utf8',
  );
  const helpers = fs.readFileSync(
    path.join(reactNativeDir, 'scripts', 'cocoapods', 'helpers.rb'),
    'utf8',
  );
  const ruby = (name) =>
    new RegExp(`def self\\.${name}\\s+return '([\\d.]+)'`).exec(helpers)?.[1] ?? null;
  const hermesFile = path.join(reactNativeDir, 'sdks', '.hermesversion');
  return {
    version: readJson(path.join(reactNativeDir, 'package.json')).version,
    minSdk: Number(catalogValue(catalog, 'minSdk')),
    targetSdk: Number(catalogValue(catalog, 'targetSdk')),
    compileSdk: Number(catalogValue(catalog, 'compileSdk')),
    buildTools: catalogValue(catalog, 'buildTools'),
    ndk: catalogValue(catalog, 'ndkVersion'),
    kotlin: catalogValue(catalog, 'kotlin'),
    agp: catalogValue(catalog, 'agp'),
    minIos: ruby('min_ios_version_supported'),
    minXcode: ruby('min_xcode_version_supported'),
    hermes: fs.existsSync(hermesFile) ? fs.readFileSync(hermesFile, 'utf8').trim() : null,
  };
}

function collect(appDir = APP_DIR) {
  const closure = dependencyClosure(appDir);
  const native = closure
    .map(nativeInfo)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  const reactNativeDir = resolvePackageDir('react-native', appDir);
  const reactNative = readReactNative(reactNativeDir);
  const expo = closure.find((p) => p.name === 'expo');
  const packageIosFloors = native.map((p) => p.ios).filter(Boolean);
  return {
    expo: expo ? expo.version : null,
    reactNative,
    native,
    // The iOS floor of the stack: the highest of any native package's podspec and React Native's own.
    iosFloor: maxVersion([...packageIosFloors, reactNative.minIos]),
    androidFloor: reactNative.minSdk,
    androidLibraryDefaults: native.map((p) => p.androidDefault).filter((n) => n !== null),
    directDependencies: readJson(path.join(appDir, 'package.json')).dependencies,
  };
}

function markdown(data) {
  const rn = data.reactNative;
  const rows = data.native.map(
    (p) =>
      `| \`${p.name}\` | ${p.version} | ${p.ios ?? 'RN helper'} | ${p.androidDefault ?? 'app'} |`,
  );
  return [
    `Expo SDK package \`expo\` ${data.expo}; React Native ${rn.version}.`,
    '',
    '| Package | Installed | iOS floor in its podspec | Android minSdk fallback |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    `iOS floor of the stack: ${data.iosFloor}. Android minSdk React Native sets for the app: ${data.androidFloor}.`,
  ].join('\n');
}

module.exports = { collect, markdown, compareVersions, podspecIosFloor, gradleMinSdkDefaults };

if (require.main === module) {
  const data = collect();
  process.stdout.write(
    `${process.argv.includes('--json') ? JSON.stringify(data, null, 2) : markdown(data)}\n`,
  );
}
