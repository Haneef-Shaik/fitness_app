import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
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
import { buildInventory, bundledPackages, checkRepository, vendoredBinaries } from './licences.mjs';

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
  assert.equal(groups[1].text, '');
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

test('the CameraX notice the app shows carries libyuv’s BSD text, byte for byte as published upstream', () => {
  const root = new URL('../../', import.meta.url);
  const read = (file) => readFileSync(new URL(file, root), 'utf8');
  const notice = read('apps/mobile/assets/licenses/libyuv-BSD-3-Clause.txt');
  // The bytes fetched from libyuv's LICENSE at the revision the policy note records.
  assert.equal(
    createHash('sha256').update(notice).digest('hex'),
    '2b2cc1180c7e6988328ad2033b04b80117419db9c4c584918bbb3cfec7e9364f',
  );
  const { native } = JSON.parse(
    read('apps/mobile/src/features/settings/code-licences.generated.json'),
  );
  const camera = native.find((entry) => entry.name === 'AndroidX CameraX core');
  assert.ok(camera.text.includes('Apache License'));
  assert.ok(camera.text.includes(notice));
  assert.doesNotMatch(
    read('docs/release/LICENCES.md'),
    /BSD-3-Clause notice is to be added|add its BSD-3-Clause notice|BSD-3-Clause text is not on disk/,
  );
});

test('what the report says about the Momentum shapes is what the files show', () => {
  const root = new URL('../../', import.meta.url);
  const read = (file) => readFileSync(new URL(file, root), 'utf8');
  const report = read('docs/release/LICENCES.md');
  const quoted = '12 shapes from the expressive library';
  assert.ok(read('docs/22-UI-MOMENTUM.md').includes(quoted));
  assert.ok(report.includes(quoted), 'the report quotes what docs/22 attributes them to');
  const [, path] = / d="([^"]+)"/.exec(read('apps/mobile/assets/momentum/imgCookie12.svg'));
  assert.deepEqual([...new Set(path.match(/[a-z]/gi))].sort(), ['L', 'M', 'Z']);
  assert.equal(path.match(/L/g).length, 240);
  assert.ok(report.includes('closed path of 240 straight segments'));
  assert.ok(
    read('apps/mobile/scripts/brand/brand_art.py').includes('assets/momentum/imgCookie12.svg'),
  );
  assert.doesNotMatch(report, /nothing on disk records/);
  const folder = 'apps/mobile/assets/momentum';
  const svgs = readdirSync(new URL(folder, root)).filter((file) => file.endsWith('.svg'));
  const manifest = JSON.parse(read(`${folder}/manifest.json`));
  const listed = new Set(manifest.files.map((file) => basename(file.path)));
  const unlisted = svgs.filter((file) => !listed.has(file));
  assert.ok(unlisted.every((file) => file.endsWith('Light.svg')));
  assert.ok(
    report.includes(
      `for ${svgs.length - unlisted.length} of the ${svgs.length} SVGs and lists none of the ${unlisted.length} whose names end in Light`,
    ),
  );
  // The design file's own cover frame puts the shapes under Material 3 Expressive: an attribution, not a licence.
  const cover = 'docs/figma-archive/png/00/14-108__right-column.png';
  assert.ok(existsSync(new URL(cover, root)));
  assert.ok(report.includes(cover), 'the report cites the cover frame');
  assert.ok(report.includes('“M3 Expressive components as Google ships them”'));
  assert.match(report, /attribute the shapes to the Material 3 Expressive shape library/);
  assert.match(report, /nothing ties each exported SVG to that set or its licence/);
  assert.ok(report.includes(`calls ${unlisted.length - 1} of them`));
  assert.ok(report.includes('imgSunny1Light.svg has no bundled base'));
});

test('the Momentum groups stay UNVERIFIED and flagged until a licence for them is recorded', () => {
  const policy = JSON.parse(
    readFileSync(new URL('./licences-policy.json', import.meta.url), 'utf8'),
  );
  const momentum = [...policy.assets, ...policy.vendored].filter((group) =>
    [
      'App icons and splash mark',
      'Store graphics',
      'Momentum Figma exports (icons and badge shapes)',
      'Momentum icons and badge shapes, inlined',
    ].includes(group.name),
  );
  assert.equal(momentum.length, 4);
  for (const { name, licence, flag } of momentum) {
    assert.equal(licence, 'UNVERIFIED', name);
    assert.ok(flag, name);
  }
});

const POLICY = {
  allowances: [{ licence: 'LicenseRef-FitLog-Original', reason: 'our own' }],
  exceptions: [],
  native: [],
  internalPods: [],
  assets: [],
  vendored: [],
  data: [],
  edgeUnverified: [],
  seedFiles: [],
  contentFiles: [],
  open: [],
};

/** Runs the whole checker over a throwaway repository holding only what a case needs. */
function inFixture(policy, files, run) {
  const root = mkdtempSync(join(tmpdir(), 'licences-repo-'));
  const all = {
    'scripts/quality/licences-policy.json': JSON.stringify({ ...POLICY, ...policy }),
    'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
    'content/catalogue.json': JSON.stringify({ sources: {}, foodSources: {} }),
    ...files,
  };
  try {
    for (const [file, text] of Object.entries(all)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    return run(buildInventory(root));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const problemsOf = (policy, files = {}) =>
  inFixture(policy, files, ({ problems }) => problems.join('\n'));

const art = 'apps/mobile/src/art.ts';
const claims = (licence, flag) => ({
  assets: [{ name: 'An asset', files: ['a.png'], licence, flag, status: 'x', source: 'x' }],
  vendored: [{ name: 'Some art', path: art, art: true, licence, flag, status: 'x', source: 'x' }],
  edgeUnverified: [{ specifier: 'npm:thing@1', licence, flag, note: 'x' }],
});
const claimed = {
  'apps/mobile/assets/a.png': '',
  [art]: 'export const a = "<svg></svg>";',
  'supabase/functions/f/index.ts': "import 'npm:thing@1';",
};

test('a copyleft asset, vendored file or Edge module fails unless it is flagged', () => {
  for (const licence of ['GPL-3.0', 'AGPL-3.0', undefined]) {
    const problems = problemsOf(claims(licence), claimed);
    for (const name of ['An asset', 'Some art', 'npm:thing@1'])
      assert.match(problems, new RegExp(`${name}: .*not allowed`), `${name} ${licence}`);
  }
});

test('a flagged one passes and is in the Flags section, the Edge module too', () => {
  inFixture(claims('GPL-3.0', 'to confirm with counsel'), claimed, ({ problems, files }) => {
    assert.deepEqual(problems, []);
    const flags = files['docs/release/LICENCES.md'].split('## Flags')[1].split('## Open')[0];
    for (const name of ['An asset', 'Some art', 'npm:thing@1'])
      assert.match(flags, new RegExp(`${name} \\| GPL-3\\.0`), name);
  });
  assert.equal(problemsOf(claims('LicenseRef-FitLog-Original'), claimed), '');
});

test('a local module’s pods, binaries and file dependencies must be listed', () => {
  const module = 'apps/mobile/modules/m';
  const problems = problemsOf(
    {},
    {
      [`${module}/ios/M.podspec`]: "s.dependency 'SomePod'",
      [`${module}/android/libs/dropped.aar`]: '',
      [`${module}/android/build.gradle`]: [
        "implementation files('libs/x.jar')",
        'implementation fileTree(dir: "more", include: ["*.jar"])',
        "implementation group: 'g.h', name: 'art', version: '1'",
        "releaseImplementation 'r.i:one:1'",
        "releaseApi 'r.a:two:1'",
        "releaseRuntimeOnly files('libs/release.jar')",
      ].join('\n'),
    },
  );
  for (const id of [
    'pod:SomePod',
    'binary:modules/m/android/libs/dropped.aar',
    'file:modules/m/libs/x.jar',
    'filetree:modules/m/more',
    'g.h:art',
    'r.i:one',
    'r.a:two',
    'file:modules/m/libs/release.jar',
  ])
    assert.ok(problems.includes(`unlisted native dependency: ${id}`), id);
});

const seed = {
  file: 'supabase/dev.sql',
  sha256: '',
  sources: [{ id: 'dev-v1', licence: 'LicenseRef-FitLog-Original' }],
  excluded: 'development only',
};
const sql = "insert into public.exercises(source) values ('dev-v1');";
const hashed = { ...seed, sha256: createHash('sha256').update(sql).digest('hex') };

test('seed SQL must be listed, unchanged and allowed, wherever the config loads it from', () => {
  assert.equal(problemsOf({ seedFiles: [hashed] }, { [seed.file]: sql }), '');
  assert.match(
    problemsOf({}, { 'supabase/new.sql': sql }),
    /unlisted seed file: supabase\/new\.sql/,
  );
  assert.match(
    problemsOf({}, { 'supabase/config.toml': '[db.seed]\nsql_paths = ["../data/x.sql"]\n' }),
    /unlisted seed file: data\/x\.sql/,
  );
  assert.match(problemsOf({ seedFiles: [seed] }, { [seed.file]: sql }), /dev\.sql changed/);
  const gpl = { ...hashed, sources: [{ id: 'dev-v1', licence: 'GPL-3.0' }] };
  assert.match(problemsOf({ seedFiles: [gpl] }, { [seed.file]: sql }), /dev-v1: .*not allowed/);
});

test('an excluded seed source, and any content a migration inserts, are caught', () => {
  const migration = (text) => ({ [seed.file]: sql, 'supabase/migrations/1.sql': text });
  assert.match(
    problemsOf({ seedFiles: [hashed] }, migration("select 'dev-v1';")),
    /dev-v1 is excluded from release but is in supabase\/migrations\/1\.sql/,
  );
  assert.match(
    problemsOf(
      { seedFiles: [hashed] },
      migration("insert into public.foods(source) values ('x');"),
    ),
    /unlisted seed file: supabase\/migrations\/1\.sql/,
  );
  const inFunction =
    'create function f() returns void as $body$ insert into public.foods default values; $body$;';
  assert.equal(problemsOf({ seedFiles: [hashed] }, migration(inFunction)), '');
});

test('an image or font in the app source must be listed; test fixtures are not shipped', () => {
  const problems = problemsOf(
    {},
    {
      'apps/mobile/src/features/new.png': '',
      'apps/mobile/src/features/__tests__/fixture.jpg': '',
    },
  );
  assert.match(problems, /unlisted asset: src\/features\/new\.png/);
  assert.doesNotMatch(problems, /fixture/);
});

test('a new content file must be in the registry or the policy, with or without a source key', () => {
  const extra = { 'content/foods/x.json': '{"licence":"GPL-3.0"}' };
  assert.match(problemsOf({}, extra), /unlisted content file: foods\/x\.json/);
  const listed = {
    contentFiles: [{ file: 'foods/x.json', licence: 'LicenseRef-FitLog-Original' }],
  };
  assert.equal(problemsOf(listed, extra), '');
});

test('the published report keeps its legal remarks neutral', () => {
  const report = readFileSync(new URL('../../docs/release/LICENCES.md', import.meta.url), 'utf8');
  assert.doesNotMatch(
    report,
    /looks wrong|cleared|does not fit|counsel|registrability|which FitLog is not/i,
  );
});

test('the repository inventory is complete, allowed and matches the committed files', () => {
  assert.deepEqual(checkRepository(), []);
});
