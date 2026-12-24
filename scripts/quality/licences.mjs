// QA-15: the licence and source inventory. `check` (the default, and part of `pnpm check` through licences.test.mjs)
// fails when a dependency, native library, asset, content source or Edge Function module is unlisted or not allowed, or
// when the committed files are stale. `write` regenerates them. `bundle <dir>` reads `expo export --source-maps` output
// and lists what is really in the JavaScript bundles. Needs an installed workspace; no network or database.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  byText,
  checkList,
  claimProblems,
  edgeSpecifiers,
  judgePackages,
  licenceOf,
  lockClosure,
  nativeCoordinates,
  nativeFileRefs,
  noticeParts,
  parseLockfile,
  podDependencies,
  sortedUnique,
} from './licences-lib.mjs';
import { renderAppData, renderMarkdown } from './licences-render.mjs';
import { seedProblems } from './licences-seeds.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const POLICY = 'scripts/quality/licences-policy.json';
const REPORT = 'docs/release/LICENCES.md';
const APP_DATA = 'apps/mobile/src/features/settings/code-licences.generated.json';
const APP_IMPORTERS = ['apps/mobile', 'packages/domain'];
const NOTICE_FILE = /^(?:licen[cs]e|copying|notice)(?:[-._].*)?$/i;

const read = (root, file) => readFileSync(join(root, file), 'utf8');
const readJson = (root, file) => JSON.parse(read(root, file));
const list = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []);
const names = (dir) =>
  list(dir)
    .map((e) => e.name)
    .sort(byText);

/** Every file under a folder, relative to it, skipping node_modules and test folders. */
function filesUnder(dir, prefix = '') {
  return list(join(dir, prefix))
    .filter((e) => !['node_modules', '__tests__', '.DS_Store'].includes(e.name))
    .flatMap((e) =>
      e.isDirectory() ? filesUnder(dir, `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
    )
    .sort(byText);
}

/** name@version of every installed package, to the folder it is in. */
function installedIndex(root) {
  const index = new Map();
  const visitModules = (modules) => {
    for (const entry of list(modules)) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const dir = join(modules, entry.name);
      if (entry.name.startsWith('@') && !existsSync(join(dir, 'package.json'))) visitModules(dir);
      else visitPackage(dir);
    }
  };
  const visitPackage = (dir) => {
    if (existsSync(join(dir, 'package.json'))) {
      const { name, version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      if (name && !index.has(`${name}@${version}`)) index.set(`${name}@${version}`, dir);
    }
    visitModules(join(dir, 'node_modules'));
  };
  for (const base of ['', ...APP_IMPORTERS]) visitModules(join(root, base, 'node_modules'));
  return index;
}

/** The closure's packages with their declared licence and notice files; platform binaries are not read from disk. */
function describe(closure, index, section) {
  const problems = [];
  const licences = new Map();
  const entries = closure.map((pkg) => {
    const id = `${pkg.name}@${pkg.version}`;
    if (pkg.platformOf) return { ...pkg, id, section };
    const dir = index.get(id);
    if (!dir) {
      problems.push(`${id} is in the lockfile but not installed: run pnpm install`);
      return { ...pkg, id, section, dir: null, licence: 'UNKNOWN', files: [], texts: [] };
    }
    const licence = licenceOf(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')));
    licences.set(id, licence);
    const files = list(dir)
      .filter((e) => e.isFile() && NOTICE_FILE.test(e.name))
      .map((e) => e.name)
      .sort(byText);
    const texts = files.map((file) => readFileSync(join(dir, file), 'utf8'));
    return { ...pkg, id, section, dir, licence, files, texts };
  });
  const completed = entries.map((entry) =>
    entry.platformOf
      ? { ...entry, licence: licences.get(entry.platformOf) ?? 'UNKNOWN', files: [], texts: [] }
      : entry,
  );
  return { entries: completed, problems };
}

const MEDIA =
  /\.(?:png|jpe?g|gif|webp|svg|bmp|heic|avif|ico|ttf|otf|woff2?|mp3|mp4|m4a|wav|aac|ogg|mov|webm|lottie|pdf)$/i;
const BINARY = /\.(?:so|a|aar|jar)$/;
const NOT_SHIPPED_FOLDERS = ['node_modules', 'local-maven-repo', '.cxx', '.gradle'];

/**
 * The prebuilt libraries a package carries, found by type, with processor and build variants folded into one `*`.
 * A Gradle `build` folder is left out: it appears only after a local build, so it would differ between machines.
 */
export function vendoredBinaries(dir) {
  const walk = (folder, prefix) => {
    const entries = list(folder);
    const gradle = entries.some((e) => /^build\.gradle(?:\.kts)?$/.test(e.name));
    return entries.flatMap((e) => {
      const path = `${prefix}${e.name}`;
      if (NOT_SHIPPED_FOLDERS.includes(e.name) || (gradle && e.name === 'build')) return [];
      if (e.name.endsWith('.xcframework')) return [path];
      if (e.isDirectory()) return walk(join(folder, e.name), `${path}/`);
      return BINARY.test(e.name) && e.name !== 'gradle-wrapper.jar' ? [path] : [];
    });
  };
  return sortedUnique(
    walk(dir, '').map((path) =>
      path.replace(/(^|\/)(?:armeabi-v7a|arm64-v8a|x86_64|x86|debug|release)(?=\/)/g, '$1*'),
    ),
  );
}

/** What one package or local module declares or carries for the native build. */
function carried(dir, label) {
  const gradle = ['android/build.gradle', 'android/build.gradle.kts']
    .filter((file) => existsSync(join(dir, file)))
    .map((file) => readFileSync(join(dir, file), 'utf8'));
  const pods = ['.', 'ios', 'apple'].flatMap((folder) =>
    names(join(dir, folder))
      .filter((n) => n.endsWith('.podspec'))
      .flatMap((file) => podDependencies(readFileSync(join(dir, folder, file), 'utf8'))),
  );
  return [
    ...gradle.flatMap(nativeCoordinates),
    ...gradle.flatMap(nativeFileRefs).map((ref) => `${ref.kind}:${label}/${ref.path}`),
    ...pods.map((pod) => `pod:${pod}`),
    ...names(join(dir, 'vendor')).map((n) => `vendor:${label}/vendor/${n}`),
    ...vendoredBinaries(dir).map((file) => `binary:${label}/${file}`),
  ];
}

/** The native dependencies the app's packages and its own modules declare or carry. */
export function nativeFound(root, entries) {
  const packages = entries
    .filter((e) => e.dir)
    .flatMap((entry) => {
      if (entry.name !== 'react-native') return carried(entry.dir, entry.name);
      const specs = names(join(entry.dir, 'third-party-podspecs'))
        .filter((n) => n.endsWith('.podspec'))
        .map((n) => `rnpod:${n.slice(0, -8)}`);
      return [...carried(entry.dir, entry.name), ...specs];
    });
  const modules = join(root, 'apps/mobile/modules');
  const local = names(modules).flatMap((name) => carried(join(modules, name), `modules/${name}`));
  return sortedUnique([...packages, ...local]);
}

/** Images, fonts, sounds and documents kept outside apps/mobile/assets, where they would ship unlisted. */
function mediaInSource(root) {
  return ['src', 'modules', 'plugins'].flatMap((folder) =>
    filesUnder(join(root, 'apps/mobile', folder))
      .filter((file) => MEDIA.test(file) && !/(?:^|\/)(?:build|\.cxx)\//.test(file))
      .map((file) => `${folder}/${file}`),
  );
}

/** Repository path to text, for the files under a folder that a pattern picks. */
const textsUnder = (root, folder, pattern) =>
  Object.fromEntries(
    filesUnder(join(root, folder))
      .filter((file) => pattern.test(file) && `${folder}/${file}` !== APP_DATA)
      .map((file) => [`${folder}/${file}`, read(root, `${folder}/${file}`)]),
  );

/** Edge Function imports against the lockfile and the policy: npm modules resolved there join the inventory. */
function edgeModules(root, lock, policy) {
  const functions = 'supabase/functions';
  const sources = filesUnder(join(root, functions)).filter(
    (file) => /\.[cm]?[jt]s$/.test(file) && !/\.test\./.test(file),
  );
  const specifiers = sortedUnique(
    sources.flatMap((file) => edgeSpecifiers(read(root, `${functions}/${file}`))),
  );
  const rootDeps = {
    ...lock.importers?.['.']?.dependencies,
    ...lock.importers?.['.']?.devDependencies,
  };
  const locked = specifiers.flatMap((specifier) => {
    const match = /^npm:((?:@[^/]+\/)?[^@/]+)@([^/]+)/.exec(specifier);
    const version = match && rootDeps[match[1]]?.version.replace(/\(.*$/, '');
    return match && version === match[2] ? [{ specifier, name: match[1] }] : [];
  });
  const unlocked = specifiers.filter((s) => !locked.some((l) => l.specifier === s));
  return { specifiers, locked, unlocked, policy: policy.edgeUnverified };
}

const ART = /<svg|<path|<Path\b|\bd="[Mm] ?-?\d|'[Mm] ?-?[\d.]+[ ,]-?[\d.]+ ?[A-Za-z]/;

/** The app source files that carry drawings in the code itself. */
export function inlineArt(root) {
  return filesUnder(join(root, 'apps/mobile/src'))
    .filter((file) => /\.(?:tsx?|json)$/.test(file) && !/\.test\./.test(file))
    .map((file) => `apps/mobile/src/${file}`)
    .filter((file) => file !== APP_DATA && ART.test(read(root, file)));
}

/** The content registry's sources, and every source a content record names. */
function contentSources(root) {
  const registry = readJson(root, 'content/catalogue.json');
  const sources = Object.entries({ ...registry.sources, ...registry.foodSources }).map(
    ([id, source]) => ({ id, title: source.title, licence: source.licence }),
  );
  const named = sortedUnique(
    filesUnder(join(root, 'content'))
      .filter((file) => file.endsWith('.json'))
      .flatMap((file) =>
        [...read(root, `content/${file}`).matchAll(/"source":\s*"([^"]+)"/g)].map(([, id]) => id),
      ),
  );
  const files = filesUnder(join(root, 'content'));
  const registered = [
    'catalogue.json',
    ...Object.values(registry.files ?? {}).flat(),
    ...Object.values(registry.foodSources ?? {}).map((source) => source.contentFile),
  ].filter(Boolean);
  return { sources, named, files, registered };
}

/** A licence claim the policy says a file proves must still be in that file. */
function evidenceProblems(root, claims) {
  return claims
    .filter((claim) => claim.evidence)
    .flatMap(({ name, evidence }) => {
      const file = join(root, evidence.file);
      const holds = existsSync(file) && readFileSync(file, 'utf8').includes(evidence.contains);
      return holds ? [] : [`${name}: ${evidence.file} no longer holds "${evidence.contains}"`];
    });
}

/** Every licence claim the policy and the content registry make, for the allowed-or-flagged rule. */
function claims(policy, content) {
  const flagOf = (source) =>
    policy.data.find((d) => d.id === source.id && d.licence === source.licence)?.flag;
  return [
    ...policy.native,
    ...policy.assets,
    ...policy.vendored,
    ...policy.contentFiles.map((c) => ({ ...c, name: `content/${c.file}` })),
    ...policy.edgeUnverified.map((e) => ({ ...e, name: e.specifier })),
    ...content.sources.map((s) => ({
      name: `content source ${s.id}`,
      licence: s.licence,
      flag: flagOf(s),
    })),
  ];
}

/** Reads the repository and judges it. Returns the problems and the two generated files. */
export function buildInventory(root = ROOT) {
  const policy = readJson(root, POLICY);
  const lock = parseLockfile(read(root, 'pnpm-lock.yaml'));
  const index = installedIndex(root);
  const app = describe(lockClosure(lock, APP_IMPORTERS), index, 'app');
  const edge = edgeModules(root, lock, policy);
  const server = describe(
    lockClosure(lock, ['.'], {
      fields: ['dependencies', 'devDependencies'],
      only: (name) => edge.locked.some((l) => l.name === name),
    }),
    index,
    'edge',
  );
  const packages = [...app.entries, ...server.entries];
  const assets = filesUnder(join(root, 'apps/mobile/assets'));
  const content = contentSources(root);
  const native = nativeFound(root, app.entries);
  const problems = [
    ...app.problems,
    ...server.problems,
    ...judgePackages([...new Map(packages.map((p) => [p.id, p])).values()], policy.exceptions),
    ...checkList('native dependency', native, [
      ...policy.native.flatMap((n) => n.ids),
      ...policy.internalPods,
    ]),
    ...checkList(
      'asset',
      [...assets, ...mediaInSource(root)],
      policy.assets.flatMap((a) => a.files),
    ),
    ...checkList(
      'inline artwork file',
      inlineArt(root),
      policy.vendored.filter((v) => v.art).map((v) => v.path),
    ),
    ...checkList('content file', content.files, [
      ...content.registered,
      ...policy.contentFiles.map((c) => c.file),
    ]),
    ...checkList(
      'content source',
      sortedUnique([...content.sources.map((s) => s.id), ...content.named]),
      content.sources.map((s) => s.id),
    ),
    ...checkList(
      'Edge Function module',
      edge.unlocked,
      policy.edgeUnverified.map((e) => e.specifier),
    ),
    ...claimProblems(claims(policy, content), policy.allowances),
    ...seedProblems({
      sql: textsUnder(root, 'supabase', /\.sql$/),
      app: textsUnder(root, 'apps/mobile/src', /^(?!(?:.*\/)?__tests__\/).*\.(?:tsx?|json)$/),
      config: existsSync(join(root, 'supabase/config.toml'))
        ? read(root, 'supabase/config.toml')
        : '',
      seedFiles: policy.seedFiles,
      allowances: policy.allowances,
    }),
    ...evidenceProblems(root, [...policy.native, ...policy.vendored, ...policy.assets]),
  ];
  const inventory = { policy, packages, content, edge };
  const readText = (file) => read(root, file);
  return {
    problems,
    files: {
      [REPORT]: renderMarkdown(inventory),
      [APP_DATA]: renderAppData(inventory, readText, noticeParts),
    },
  };
}

/** Every problem, stale generated files included. */
export function checkRepository(root = ROOT) {
  const { problems, files } = buildInventory(root);
  const stale = Object.entries(files)
    .filter(([file, text]) => !existsSync(join(root, file)) || read(root, file) !== text)
    .map(([file]) => `${file} is stale: run node scripts/quality/licences.mjs write`);
  return [...problems, ...stale];
}

/** The packages whose code is in the exported bundles, from their source maps. */
export function bundledPackages(dir) {
  const maps = filesUnder(dir).filter((file) => file.endsWith('.map'));
  if (maps.length === 0)
    throw new Error(`no source maps under ${dir}: export with --source-maps first`);
  return sortedUnique(
    maps.flatMap((map) =>
      JSON.parse(readFileSync(join(dir, map), 'utf8')).sources.flatMap((source) => {
        const at = source.lastIndexOf('node_modules/');
        if (at < 0) return [];
        const [first, second] = source.slice(at + 'node_modules/'.length).split('/');
        return [first.startsWith('@') ? `${first}/${second}` : first];
      }),
    ),
  );
}

function main([command = 'check', dir]) {
  if (command === 'write') {
    const { problems, files } = buildInventory();
    for (const [file, text] of Object.entries(files)) writeFileSync(join(ROOT, file), text);
    return problems;
  }
  if (command === 'bundle') {
    const shipped = bundledPackages(dir);
    const { exceptions } = readJson(ROOT, POLICY);
    console.log(`${shipped.length} packages in the bundles:\n${shipped.join('\n')}`);
    return exceptions
      .filter((e) => !e.ships && shipped.includes(e.name))
      .map((e) => `${e.name} (${e.licence}) is recorded as not shipped, but is in a bundle`);
  }
  return checkRepository();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = main(process.argv.slice(2));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
  else console.log('licence inventory: ok');
}
