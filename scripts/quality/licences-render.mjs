// QA-15: the two generated files, docs/release/LICENCES.md and the in-app screen's data. Sorted, with no dates read from
// the clock and no absolute paths, so every machine writes the same bytes.
import { byText, sortedUnique } from './licences-lib.mjs';

const UNVERIFIED = 'UNVERIFIED';

/** Exception names that are recorded as not shipped; a platform binary follows the package that asks for it. */
const notShipped = (policy) =>
  new Set(policy.exceptions.filter((e) => !e.ships).map((e) => e.name));

/**
 * The app's packages grouped by the licence text they travel with. Texts equal but for their copyright lines form one
 * group. A package with no licence file joins the commonest group of the licence it declares.
 */
export function licenceGroups(entries, noticeParts) {
  const groups = new Map();
  const add = (licence, key, text, row) => {
    const id = `${licence}\n${key}`;
    const group = groups.get(id) ?? { licence, key, text, packages: [] };
    groups.set(id, { ...group, packages: [...group.packages, row] });
  };
  for (const { name, version, licence, texts } of entries) {
    for (const text of texts) {
      const part = noticeParts(text);
      add(licence, part.key, part.body, { name, version, copyright: part.copyright });
    }
  }
  const largest = (licence) =>
    [...groups.values()]
      .filter((group) => group.licence === licence)
      .sort((a, b) => b.packages.length - a.packages.length || byText(a.key, b.key))[0];
  for (const { name, version, licence, texts } of entries) {
    if (texts.length > 0) continue;
    const home = largest(licence);
    const row = { name, version, copyright: [], noFile: true };
    add(licence, home?.key ?? '', home?.text ?? '', row);
  }
  const ordered = [...groups.values()].sort(
    (a, b) =>
      b.packages.length - a.packages.length || byText(a.licence, b.licence) || byText(a.key, b.key),
  );
  const seen = new Map();
  return ordered.map(({ licence, text, packages }) => {
    const nth = (seen.get(licence) ?? 0) + 1;
    seen.set(licence, nth);
    return {
      title: nth === 1 ? licence : `${licence} · ${nth}`,
      text,
      packages: [...packages].sort((a, b) =>
        byText(`${a.name}@${a.version}`, `${b.name}@${b.version}`),
      ),
    };
  });
}

export function renderAppData({ policy, packages }, readText, noticeParts) {
  const excluded = notShipped(policy);
  const shipped = packages.filter(
    (p) => p.section === 'app' && !p.platformOf && !excluded.has(p.name),
  );
  const native = policy.native
    .filter((entry) => entry.ships)
    .map((entry) => ({
      name: entry.name,
      licence:
        entry.licence === UNVERIFIED || entry.unconfirmed ? null : (entry.label ?? entry.licence),
      proprietary: Boolean(entry.proprietary),
      bsdPending: Boolean(entry.bsdPending),
      text: entry.textFile ? readText(entry.textFile) : null,
    }))
    .sort((a, b) => byText(a.name, b.name));
  return `${JSON.stringify({ groups: licenceGroups(shipped, noticeParts), native }, null, 1)}\n`;
}

const cell = (value) => String(value).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows]
    .map((row) => `| ${row.map(cell).join(' | ')} |`)
    .join('\n');
const licenceCell = (entry) =>
  entry.expected ? `${entry.licence} (expected ${entry.expected})` : entry.licence;
const yesNo = (value) => (value ? 'yes' : 'no');

function packageRows(entries) {
  return entries.map((p) => [
    p.name,
    p.version,
    p.licence,
    p.platformOf
      ? 'platform binary, licence of the package that asks for it (unverified)'
      : p.files.length > 0
        ? p.files.join(', ')
        : 'no licence file; declared in package.json only',
  ]);
}

function flagRows({ policy, content }) {
  return [
    ...policy.exceptions.map((e) => ['npm', e.name, e.licence, yesNo(e.ships), e.reason]),
    ...policy.native
      .filter((n) => n.flag)
      .map((n) => ['native', n.name, licenceCell(n), yesNo(n.ships), n.flag]),
    ...content.sources.flatMap((source) =>
      policy.data
        .filter((d) => d.id === source.id)
        .map((d) => ['content', source.id, source.licence, 'yes', d.flag]),
    ),
    ...policy.assets.filter((a) => a.flag).map((a) => ['asset', a.name, a.licence, 'yes', a.flag]),
    ...policy.edgeUnverified
      .filter((e) => e.flag)
      .map((e) => ['Edge Function', e.specifier, e.licence, 'no, server only', e.flag]),
    ...policy.vendored
      .filter((v) => v.flag)
      .map((v) => ['art in source', v.name, v.licence, 'yes', v.flag]),
  ];
}

export function renderMarkdown(inventory) {
  const { policy, packages, content, edge } = inventory;
  const app = packages.filter((p) => p.section === 'app');
  const server = packages.filter((p) => p.section === 'edge');
  const counts = sortedUnique(packages.map((p) => p.licence)).map((licence) => [
    licence,
    app.filter((p) => p.licence === licence).length,
    server.filter((p) => p.licence === licence).length,
  ]);
  const sections = [
    '# Licence and source inventory (QA-15)',
    'Generated by `node scripts/quality/licences.mjs write` from `pnpm-lock.yaml`, the installed packages, `content/catalogue.json` and `scripts/quality/licences-policy.json`. Do not edit it by hand. `pnpm check` fails when something is unlisted, not allowed, or this file is stale. This is an engineering record, not legal advice.',
    '**Status words.** `checked`: a file in the repository or `node_modules` holds the claim, and the check reads it again. `declared`: package or podspec metadata names it, with no licence text on disk. `pom`: read once from the local Gradle cache, which the check does not read. `unverified`: nothing on disk confirms it.',
    '## Flags',
    'No npm package in the lockfile closure is under a GNU licence only (`node-forge` is dual licensed and BSD-3-Clause is elected). This says nothing about the native libraries marked `unverified` below, or about the transitive Gradle and CocoaPods graphs, which are not resolved. The entries below are not plainly permissive, or are not confirmed.',
    table(['Kind', 'Item', 'Licence', 'Shipped', 'Why it is flagged'], flagRows(inventory)),
    '## Open items',
    policy.open.map((item) => `- ${item}`).join('\n'),
    '## Content and data sources',
    table(
      ['Source', 'Title', 'Licence'],
      content.sources.map((s) => [s.id, s.title, s.licence]),
    ),
    '## Content files outside the registry',
    table(
      ['File', 'Licence', 'What it is'],
      policy.contentFiles.map((c) => [`content/${c.file}`, c.licence, c.note]),
    ),
    '## Seed SQL',
    'Each file is pinned by its hash, so a change needs its sources reviewed again. A source marked excluded must not be in a migration or the app.',
    table(
      ['File', 'Sources', 'Licence', 'Release'],
      policy.seedFiles.map((s) => [
        s.file,
        s.sources.map((source) => source.id).join(', ') || 'none',
        sortedUnique(s.sources.map((source) => source.licence)).join(', ') || 'none',
        s.excluded ?? 'included',
      ]),
    ),
    '## Allowances for the project’s own material',
    table(
      ['Licence', 'Why it is allowed'],
      (policy.allowances ?? []).map((a) => [a.licence, a.reason]),
    ),
    '## Assets (`apps/mobile/assets`, and any media in the app source)',
    table(
      ['Group', 'Files', 'Licence', 'Status', 'Source'],
      policy.assets.map((a) => [a.name, a.files.join(', '), a.licence, a.status, a.source]),
    ),
    '## Third-party material converted into source',
    table(
      ['Item', 'File', 'Licence', 'Status', 'Source'],
      policy.vendored.map((v) => [v.name, v.path, v.licence, v.status, v.source]),
    ),
    '## Native libraries',
    table(
      ['Library', 'Licence', 'Status', 'Shipped', 'Declared as', 'Note'],
      policy.native.map((n) => [
        n.name,
        licenceCell(n),
        n.status,
        yesNo(n.ships),
        n.ids.join(', ') || 'transitive',
        n.note,
      ]),
    ),
    `Pods that are part of an npm package listed below, or of React Native: ${policy.internalPods.map((p) => p.slice(4)).join(', ')}.`,
    '## Edge Function modules',
    'Server code. It runs on the hosted platform and is never distributed to users.',
    table(
      ['Import', 'Record'],
      edge.specifiers.map((specifier) => [
        specifier,
        policy.edgeUnverified.find((e) => e.specifier === specifier)?.note ??
          'In pnpm-lock.yaml; listed under Edge Function packages below. Deno resolves its own dependencies at run time, so their versions may differ (unverified).',
      ]),
    ),
    '## Package licences in total',
    table(['Licence', 'App', 'Edge Functions'], counts),
    `## App packages (${app.length})`,
    'Everything the lockfile reaches from the production dependencies of `apps/mobile` and `packages/domain`. Through resolved peer dependencies that includes build and test tools that never reach a phone; the in-app screen lists them too, except those recorded above as not shipped. On 24 December 2026 the exported Android and iOS JavaScript bundles held 111 of these packages.',
    table(['Package', 'Version', 'Licence', 'Notice files'], packageRows(app)),
    `## Edge Function packages (${server.length})`,
    table(['Package', 'Version', 'Licence', 'Notice files'], packageRows(server)),
  ];
  return `${sections.join('\n\n')}\n`;
}
