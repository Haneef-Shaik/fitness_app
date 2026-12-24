// QA-15: the pure half of the licence inventory. No file system here; licences.mjs does the reading.

/** Licences a closed, paid app may ship with notices alone. Anything else needs a named exception. */
export const ALLOWED = Object.freeze([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'blessing',
  'BSL-1.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'OFL-1.1',
  'Unlicense',
]);

/** Code-point order, so the generated files are the same on every machine and locale. */
export const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const sortedUnique = (values) => [...new Set(values)].sort(byText);

const unquote = (text) => text.replace(/^(['"])(.*)\1$/, '$2');

/** Reads the subset of YAML that pnpm writes: nested maps by indentation, scalars and inline values. */
export function parseLockfile(text) {
  const root = {};
  const stack = [{ indent: -1, node: root }];
  for (const line of text.split('\n')) {
    const match = /^( *)('(?:[^']|'')*'|[^\s'-][^:]*(?::[^ ][^:]*)*):(?: (.*))?$/.exec(line);
    if (!match) continue;
    const [, spaces, rawKey, value] = match;
    while (stack.at(-1).indent >= spaces.length) stack.pop();
    const node = value === undefined ? {} : unquote(value);
    stack.at(-1).node[unquote(rawKey)] = node;
    if (value === undefined) stack.push({ indent: spaces.length, node });
  }
  return root;
}

const bare = (key) => key.replace(/\(.*$/, '');
const nameOf = (key) => bare(key).slice(0, bare(key).lastIndexOf('@'));
const versionOf = (key) => bare(key).slice(bare(key).lastIndexOf('@') + 1);
/** A dependency's snapshot key: an alias already names its package, a plain version does not. */
const snapshotKey = (name, version) =>
  /^@?[^@(]+@/.test(version) ? version : `${name}@${version}`;

/**
 * Every package the importers reach, from the lockfile alone, so the answer does not depend on the machine. A package
 * built for one platform carries `platformOf`, the package that asks for it.
 */
export function lockClosure(
  lock,
  importers,
  { fields = ['dependencies', 'optionalDependencies'], only = () => true } = {},
) {
  const seen = new Set();
  const found = new Map();
  const queue = importers.flatMap((importer) =>
    fields.flatMap((field) =>
      Object.entries(lock.importers?.[importer]?.[field] ?? {})
        .filter(([name, entry]) => only(name) && !entry.version.startsWith('link:'))
        .map(([name, entry]) => ({ key: snapshotKey(name, entry.version), parent: null })),
    ),
  );
  while (queue.length > 0) {
    const { key, parent } = queue.pop();
    if (seen.has(key)) continue;
    seen.add(key);
    const id = bare(key);
    const info = lock.packages?.[id] ?? {};
    const platform = Boolean(info.cpu || info.os || info.libc);
    found.set(id, {
      name: nameOf(key),
      version: versionOf(key),
      ...(platform ? { platformOf: parent } : {}),
    });
    const snapshot = lock.snapshots?.[key] ?? {};
    for (const deps of [snapshot.dependencies, snapshot.optionalDependencies]) {
      for (const [name, version] of Object.entries(deps ?? {})) {
        if (!version.startsWith('link:'))
          queue.push({ key: snapshotKey(name, version), parent: id });
      }
    }
  }
  return [...found.keys()].sort(byText).map((id) => found.get(id));
}

/** The licence a package.json declares, as an SPDX expression, or UNKNOWN. */
export function licenceOf(manifest) {
  const one = (value) => (typeof value === 'string' ? value : value?.type);
  if (manifest.license) return one(manifest.license) ?? 'UNKNOWN';
  const list = (manifest.licenses ?? []).map(one).filter(Boolean);
  if (list.length === 0) return 'UNKNOWN';
  return list.length === 1 ? list[0] : `(${list.join(' OR ')})`;
}

/** Whether an SPDX expression can be met with allowed licences only. */
export function allowed(expression) {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const atom = () => {
    const token = tokens[at++];
    if (token !== '(') return ALLOWED.includes(token);
    const value = either();
    at += 1;
    return value;
  };
  const both = () => {
    let value = atom();
    while (tokens[at] === 'AND') {
      at += 1;
      value = atom() && value;
    }
    return value;
  };
  const either = () => {
    let value = both();
    while (tokens[at] === 'OR') {
      at += 1;
      value = both() || value;
    }
    return value;
  };
  const result = either();
  return result && at === tokens.length;
}

/** Whether a licence file holds or names a GNU copyleft licence, whatever its package.json says. */
export const copyleftText = (text) =>
  /GNU\s+(?:AFFERO\s+|LESSER\s+|LIBRARY\s+)?GENERAL\s+PUBLIC\s+LICEN[CS]E/i.test(text);

/**
 * Fails every package that is not plainly allowed and has no exception for its exact licence, and every exception that
 * no longer excuses anything. A platform binary is excused with the package that asks for it.
 */
export function judgePackages(entries, exceptions) {
  const used = new Set();
  const problems = entries.flatMap((entry) => {
    if (allowed(entry.licence) && !entry.texts.some(copyleftText)) return [];
    const name = entry.platformOf ? nameOf(entry.platformOf) : entry.name;
    const exception = exceptions.find((e) => e.name === name && e.licence === entry.licence);
    if (exception) {
      used.add(exception);
      return [];
    }
    return [
      `${entry.name}@${entry.version}: licence ${entry.licence} is not allowed, or its licence file names a GNU ` +
        'licence. Replace it, or add a reasoned exception to scripts/quality/licences-policy.json.',
    ];
  });
  const stale = exceptions
    .filter((exception) => !used.has(exception))
    .map((e) => `stale exception: ${e.name} (${e.licence}) excuses nothing now`);
  return [...problems, ...stale];
}

/**
 * The one rule for a claim the policy makes about something shipped or run: its licence is allowed, is one of the
 * project's own named allowances, or the entry carries a flag, which puts it in the report's Flags section.
 */
export function claimProblems(entries, allowances = []) {
  const own = new Set(allowances.map((a) => a.licence));
  return entries
    .filter(({ licence = 'UNKNOWN', flag }) => !allowed(licence) && !own.has(licence) && !flag)
    .map(({ name, licence = 'UNKNOWN' }) => `${name}: ${licence} is not allowed and has no flag`);
}

/** What is in the repository must be in the policy, and the other way round. */
export function checkList(kind, found, listed) {
  const known = new Set(listed);
  const present = new Set(found);
  return [
    ...sortedUnique(found.filter((item) => !known.has(item))).map(
      (item) => `unlisted ${kind}: ${item}`,
    ),
    ...sortedUnique(listed.filter((item) => !present.has(item))).map(
      (item) => `stale ${kind}: ${item} is listed but no longer there`,
    ),
  ];
}

/** The Gradle configurations whose dependencies can reach a release build. Debug and test ones do not. */
const CONFIGURATIONS =
  '(?:release)?(?:[Aa]pi|[Ii]mplementation|[Cc]ompileOnly|[Rr]untimeOnly)|fullImplementation|add';

const withoutComments = (text) => text.replace(/^\s*(?:\/\/|#).*$/gm, '');

/** The local files and folders a Gradle file takes dependencies from, with files() and fileTree(). */
export function nativeFileRefs(gradle) {
  const lines = withoutComments(gradle).split('\n');
  return lines
    .filter((line) => new RegExp(`^\\s*(?:${CONFIGURATIONS})\\b`).test(line))
    .flatMap((line) => {
      const tree = /\bfileTree\s*\(\s*(?:dir\s*:\s*)?["']([^"']+)["']/.exec(line);
      if (tree) return [{ kind: 'filetree', path: tree[1] }];
      const files = /\bfiles\s*\(([^)]*)\)/.exec(line)?.[1] ?? '';
      return [...files.matchAll(/["']([^"']+)["']/g)].map(([, path]) => ({ kind: 'file', path }));
    });
}

/** The `group:artifact` of every dependency a Gradle file declares for a release build. */
export function nativeCoordinates(gradle) {
  const declared = new RegExp(
    `\\b(?:${CONFIGURATIONS})\\b[^"'\\n]*["']([A-Za-z][\\w.-]*):([\\w.-]+)`,
    'g',
  );
  const mapped = /\bgroup\s*:\s*["']([\w.-]+)["']\s*,\s*name\s*:\s*["']([\w.-]+)["']/g;
  const code = withoutComments(gradle);
  return sortedUnique(
    [declared, mapped].flatMap((pattern) =>
      [...code.matchAll(pattern)].map(([, group, name]) => `${group}:${name}`),
    ),
  );
}

/** The pods a podspec depends on, outside its test specs. */
export function podDependencies(podspec) {
  const declared = /(\w+)\.dependency\s*\(?\s*["']([^"'/]+)/g;
  return sortedUnique(
    [...withoutComments(podspec).matchAll(declared)]
      .filter(([, receiver]) => !/test/i.test(receiver))
      .map(([, , pod]) => pod),
  );
}

/** Every remote module an Edge Function source imports. */
export function edgeSpecifiers(source) {
  const imported = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']((?:npm|jsr|https?):[^"']+)["']/g;
  return sortedUnique([...source.matchAll(imported)].map(([, specifier]) => specifier));
}

const COPYRIGHT =
  /^\s*(?:[#*]\s*)?(?:portions\s+)?(?:copyright\s*(?:\(c\)|©|\d{4})|\(c\)\s*\d{4}|©)/i;
const TITLE = /^\s*#*\s*(?:the\s+)?(?:mit|isc)(?:\s+licen[cs]e)?(?:\s+\((?:mit|isc)\))?\s*:?\s*$/i;

/** A licence file as its copyright lines and the rest, with a key equal for texts that differ only in those. */
export function noticeParts(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const copyright = lines.filter((line) => COPYRIGHT.test(line)).map((line) => line.trim());
  const body = lines
    .filter((line) => !COPYRIGHT.test(line) && !TITLE.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { copyright, body, key: body.replace(/\s+/g, ' ').toLowerCase() };
}
