import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  allowed,
  checkList,
  copyleftText,
  edgeSpecifiers,
  judgePackages,
  licenceOf,
  lockClosure,
  nativeCoordinates,
  noticeParts,
  parseLockfile,
  podDependencies,
} from './licences-lib.mjs';
import { licenceGroups } from './licences-render.mjs';
import { bundledPackages, checkRepository, vendoredBinaries } from './licences.mjs';

const LOCK = `lockfileVersion: '9.0'

importers:

  apps/mobile:
    dependencies:
      '@scope/a':
        specifier: ~1.0.0
        version: 1.0.0(react@19.0.0)
      '@fitlog/domain':
        specifier: workspace:*
        version: link:../../packages/domain
    devDependencies:
      devonly:
        specifier: 1.0.0
        version: 1.0.0

packages:

  '@scope/a@1.0.0':
    resolution: {integrity: sha512-x}

  native-darwin@2.0.0:
    resolution: {integrity: sha512-y}
    cpu: [arm64]
    os: [darwin]

snapshots:

  '@scope/a@1.0.0(react@19.0.0)':
    dependencies:
      react: 19.0.0
      alias: real@3.0.0
    optionalDependencies:
      native-darwin: 2.0.0

  devonly@1.0.0: {}

  native-darwin@2.0.0:
    optional: true

  react@19.0.0: {}

  real@3.0.0: {}
`;

test('the lockfile closure follows production, optional and aliased dependencies, never dev ones', () => {
  const found = lockClosure(parseLockfile(LOCK), ['apps/mobile']);
  assert.deepEqual(
    found.map((p) => `${p.name}@${p.version}`),
    ['@scope/a@1.0.0', 'native-darwin@2.0.0', 'react@19.0.0', 'real@3.0.0'],
  );
  assert.equal(found[1].platformOf, '@scope/a@1.0.0');
});

test('a licence expression passes on any OR branch and needs every AND branch', () => {
  for (const ok of ['MIT', '(BSD-3-Clause OR GPL-2.0)', '(MIT OR Apache-2.0) AND BSD-2-Clause'])
    assert.equal(allowed(ok), true, ok);
  for (const bad of ['GPL-3.0', 'AGPL-3.0-only', 'LGPL-2.1', 'MIT AND GPL-2.0', 'MPL-2.0', '', 'x'])
    assert.equal(allowed(bad), false, bad);
});

test('the declared licence is read from every package.json shape, and a missing one is unknown', () => {
  assert.equal(licenceOf({ license: 'MIT' }), 'MIT');
  assert.equal(licenceOf({ license: { type: 'ISC' } }), 'ISC');
  assert.equal(licenceOf({ licenses: [{ type: 'MIT' }, { type: 'GPL-2.0' }] }), '(MIT OR GPL-2.0)');
  assert.equal(licenceOf({}), 'UNKNOWN');
});

const entry = (name, licence, extra = {}) => ({
  name,
  version: '1.0.0',
  licence,
  texts: [],
  ...extra,
});

test('copyleft, unknown and copyleft-text packages fail unless an exception names that licence', () => {
  const gpl = 'GNU GENERAL PUBLIC LICENSE Version 2';
  assert.equal(copyleftText(gpl), true);
  assert.equal(copyleftText('GNU Lesser General Public License'), true);
  assert.equal(copyleftText('MIT License'), false);
  for (const bad of [
    entry('a', 'GPL-3.0'),
    entry('b', 'UNKNOWN'),
    entry('c', 'MIT', { texts: [gpl] }),
    entry('d', 'LGPL-3.0'),
  ])
    assert.equal(judgePackages([bad], []).length, 1, bad.name);
  const excused = { name: 'c', licence: 'MIT', reason: 'dual, MIT elected' };
  assert.deepEqual(judgePackages([entry('c', 'MIT', { texts: [gpl] })], [excused]), []);
});

test('an exception lapses when the licence changes, and a stale one fails', () => {
  const exception = { name: 'a', licence: 'MPL-2.0', reason: 'build only' };
  assert.deepEqual(judgePackages([entry('a', 'MPL-2.0')], [exception]), []);
  assert.match(judgePackages([entry('a', 'GPL-3.0')], [exception]).join('\n'), /a@1\.0\.0/);
  assert.match(judgePackages([], [exception]).join('\n'), /stale/);
});

test('an unlisted item and a listed one that is gone both fail', () => {
  assert.deepEqual(checkList('asset', ['a.png'], ['a.png']), []);
  assert.match(checkList('asset', ['a.png', 'new.png'], ['a.png'])[0], /unlisted asset: new\.png/);
  assert.match(checkList('asset', [], ['old.png'])[0], /stale asset: old\.png/);
});

test('native coordinates come from Gradle and podspec declarations, not from test ones', () => {
  const gradle = `
    implementation 'com.example:one:1.0'
    api("org.demo:two:\${v}") { transitive = false }
    add(config, "com.google.mlkit:barcode-scanning:17.3.0")
    testImplementation 'junit:junit:4.0'
    androidTestImplementation "x.y:z:1"
    // implementation 'com.commented:out:1'
  `;
  assert.deepEqual(nativeCoordinates(gradle), [
    'com.example:one',
    'com.google.mlkit:barcode-scanning',
    'org.demo:two',
  ]);
  const podspec = `
    s.dependency 'ZXingObjC/OneD'
    s.dependency "Sentry/HybridSDK", '8.0.0'
    test_spec.dependency 'ExpoModulesTestCore'
  `;
  assert.deepEqual(podDependencies(podspec), ['Sentry', 'ZXingObjC']);
});

test('Edge Function specifiers include static, dynamic and type imports', () => {
  const source = `
    import type A from 'npm:@anthropic-ai/sdk@1.24.0';
    export { b } from "jsr:@std/b@1";
    const c = await import('https://esm.sh/c@2');
    const url = fetch('https://api.example.com');
    import './local.ts';
  `;
  assert.deepEqual(edgeSpecifiers(source), [
    'https://esm.sh/c@2',
    'jsr:@std/b@1',
    'npm:@anthropic-ai/sdk@1.24.0',
  ]);
});

test('a notice splits into its copyright lines and a body shared by equal licences', () => {
  const a = noticeParts('MIT License\n\nCopyright (c) 2020 A\n\nPermission is hereby granted.\n');
  const b = noticeParts('The MIT License\nCopyright © 2021 B\nPermission is  hereby granted.\n');
  assert.deepEqual(a.copyright, ['Copyright (c) 2020 A']);
  assert.equal(a.key, b.key);
  const wrapped = noticeParts('the above\ncopyright notice and this permission notice');
  assert.deepEqual(wrapped.copyright, []);
});

test('equal texts share a group, and a package with no licence file joins its licence', () => {
  const mit = (who) => `MIT License\n\nCopyright (c) 2020 ${who}\n\nPermission is hereby granted.`;
  const groups = licenceGroups(
    [
      entry('b', 'MIT', { texts: [mit('B')] }),
      entry('a', 'MIT', { texts: [mit('A')] }),
      entry('c', 'MIT'),
      entry('d', 'ISC'),
    ],
    noticeParts,
  );
  assert.deepEqual(
    groups.map((g) => [g.title, g.packages.map((p) => p.name)]),
    [
      ['MIT', ['a', 'b', 'c']],
      ['ISC', ['d']],
    ],
  );
  assert.equal(groups[0].packages[2].noFile, true);
  assert.equal(groups[1].text, 'This package ships no licence file.');
});

test('the bundled packages are read from source maps, and no map is an error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'licences-'));
  try {
    assert.throws(() => bundledPackages(dir), /no source maps/);
    const sources = [
      '/x/node_modules/a/i.js',
      '/x/node_modules/@s/b/node_modules/c/i.js',
      '/x/y.js',
    ];
    writeFileSync(join(dir, 'i.map'), JSON.stringify({ sources }));
    assert.deepEqual(bundledPackages(dir), ['a', 'c']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a prebuilt library is found by its type, wherever the package keeps it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'licences-'));
  try {
    for (const folder of ['ios/New.xcframework', 'android/jni/x86', 'android/jni/arm64-v8a'])
      mkdirSync(join(dir, folder), { recursive: true });
    mkdirSync(join(dir, 'android/build'), { recursive: true });
    mkdirSync(join(dir, 'local-maven-repo'), { recursive: true });
    for (const file of [
      'android/build.gradle',
      'android/build/output.aar',
      'local-maven-repo/own.aar',
      'gradle-wrapper.jar',
      'android/jni/x86/a.so',
      'android/jni/arm64-v8a/a.so',
    ])
      writeFileSync(join(dir, file), '');
    const found = vendoredBinaries(dir);
    assert.deepEqual(found, ['android/jni/*/a.so', 'ios/New.xcframework']);
    assert.match(checkList('native dependency', found, [found[0]])[0], /New\.xcframework/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the SQLCipher notice the app shows is the one in the source that is built', () => {
  const root = new URL('../../', import.meta.url);
  const read = (file) => readFileSync(new URL(file, root), 'utf8');
  const source = read('node_modules/expo-sqlite/vendor/sqlcipher/sqlite3.c').replace(
    /^\*\* ?/gm,
    '',
  );
  assert.ok(source.includes(read('apps/mobile/assets/licenses/sqlcipher-BSD-3-Clause.txt')));
});

test('the repository inventory is complete, allowed and matches the committed files', () => {
  assert.deepEqual(checkRepository(), []);
});
