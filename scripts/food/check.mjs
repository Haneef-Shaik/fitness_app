import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { distinctKey } from './normalise.mjs';

// G14.data's content check (docs/evidence/G14.data, PRD 9.1): the committed food records, their registry entries in
// content/catalogue.json `foodSources`, their aliases and the migration that holds them must agree. It refuses fewer than 500
// distinct records, a record without source, licence and version metadata, a missing nutrient that is not null, a portion not in
// grams, a photo or density field, an ODbL source without its credit, a licence that does not match its source, and aliases that
// point nowhere. No database or network is needed. Run: node scripts/food/check.mjs

export const MIN_DISTINCT = 500;
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCHEMA = 'fitlog.food-source.v1';
const ALIAS_SCHEMA = 'fitlog.food-aliases.v1';
const FITLOG_LICENCE = 'LicenseRef-FitLog-Original';
const SOURCE_LICENCES = { 'usda-fdc': 'CC0-1.0', 'open-food-facts': 'ODbL-1.0' };
const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'];
const COMMON = [
  'sourceRecordId',
  'sourceVersion',
  'name',
  'referenceQuantity',
  'referenceUnit',
  'nutrients',
  'portions',
  'reviewSampled',
];
const RECORD_KEYS = {
  'usda-fdc': [...COMMON, 'dataset', 'category', 'selectionRule'],
  'open-food-facts': [...COMMON, 'sourceUrl', 'lastModified', 'brand', 'packQuantity'],
};
const DEVANAGARI = /[ऀ-ॿ]/;
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const SHA256 = /^[0-9a-f]{64}$/;

function checkRecord(report, where, id, record, versions) {
  const allowed = RECORD_KEYS[id] ?? COMMON;
  for (const key of Object.keys(record))
    if (!allowed.includes(key)) report(where, `unknown field ${key}`);
  for (const key of ['sourceRecordId', 'sourceVersion', 'name'])
    if (typeof record[key] !== 'string' || record[key].trim() === '')
      report(where, `${key} is missing`);
  if (typeof record.sourceVersion === 'string' && !versions.has(record.sourceVersion))
    report(where, `sourceVersion ${record.sourceVersion} is not a registered version`);
  const name = String(record.name ?? '');
  if (
    name.length < 2 ||
    name.length > 100 ||
    /https?:|www\./i.test(name) ||
    !/\p{L}{2}/u.test(name) ||
    /\p{Cc}/u.test(name)
  )
    report(where, 'name must be 2 to 100 characters with letters and no link');
  if (record.referenceQuantity !== 100) report(where, 'referenceQuantity must be 100');
  if (record.referenceUnit !== 'g') report(where, 'referenceUnit must be g');
  if (!isObject(record.nutrients)) report(where, 'nutrients must be an object');
  else {
    for (const key of NUTRIENT_KEYS) {
      const value = record.nutrients[key];
      if (value === undefined)
        report(where, `nutrients.${key} is missing (an unknown value is null, not absent)`);
      else if (
        value !== null &&
        !(
          typeof value === 'number' &&
          Number.isFinite(value) &&
          value >= 0 &&
          value <= (key === 'kcal' ? 900 : 100)
        )
      )
        report(
          where,
          `nutrients.${key} must be null or a number from 0 to ${key === 'kcal' ? 900 : 100} per 100 g`,
        );
    }
    for (const key of Object.keys(record.nutrients))
      if (!NUTRIENT_KEYS.includes(key)) report(where, `unknown nutrient ${key}`);
    if (record.nutrients.kcal === null)
      report(where, 'nutrients.kcal must be stated for a reviewed record');
  }
  if (!Array.isArray(record.portions)) report(where, 'portions must be a list');
  else
    for (const portion of record.portions)
      if (
        !isObject(portion) ||
        typeof portion.name !== 'string' ||
        portion.name.trim() === '' ||
        !(portion.quantity > 0) ||
        portion.unit !== 'g'
      )
        report(
          where,
          'every portion needs a name and a positive weight in grams (never millilitres)',
        );
  if (typeof record.reviewSampled !== 'boolean')
    report(where, 'reviewSampled must be true or false');
}

/** Returns { problems, distinct, perSource }. Pure: the caller supplies every input. */
export function checkFoodContent({ registry, files, aliases, migrations, exists }) {
  const problems = [];
  const report = (where, message) => problems.push(`${where}: ${message}`);
  const tables = new Map();
  const keys = new Map();
  const perSource = {};
  for (const [id, entry] of Object.entries(registry ?? {})) {
    const at = `foodSources.${id}`;
    if (entry.kind !== 'licensed-data') report(at, 'kind must be licensed-data');
    const expected = SOURCE_LICENCES[id];
    if (!expected)
      report(at, `unknown food source; add its licence rule to scripts/food/check.mjs`);
    else if (entry.licence !== expected) report(at, `licence must be ${expected}`);
    if (entry.licence === 'ODbL-1.0') {
      if (entry.creditRequired !== true)
        report(at, 'creditRequired must be true for an ODbL source');
      if (entry.contentsLicence !== 'DbCL-1.0')
        report(at, 'contentsLicence must be DbCL-1.0 for Open Food Facts');
      if (!entry.attribution?.name || !/^https:\/\//.test(entry.attribution?.url ?? ''))
        report(at, 'an ODbL source needs an attribution name and https URL');
    }
    if (entry.photos !== 'not bundled') report(at, 'photos must be "not bundled"');
    if (tables.has(entry.table)) report(at, `two sources share the table ${entry.table}`);
    tables.set(entry.table, id);
    if (!new RegExp(`create table public\\.${entry.table}\\b`).test(migrations))
      report(at, `no migration creates public.${entry.table}`);
    if (!/^docs\/evidence\/G14\.data\/[A-Za-z0-9._-]+$/.test(entry.evidence ?? ''))
      report(at, 'evidence must be a file under docs/evidence/G14.data/');
    else if (!exists(entry.evidence)) report(at, `evidence file ${entry.evidence} does not exist`);
    const file = files?.[id];
    if (!file) {
      report(at, `no content file for ${id}`);
      continue;
    }
    if (file.schema !== SCHEMA) report(at, `content file schema must be ${SCHEMA}`);
    if (file.source !== id) report(at, 'content file names a different source');
    const meta = id === 'usda-fdc' ? (file.datasets ?? []) : [file.dump ?? {}];
    if (meta.length === 0 || meta.some((m) => !SHA256.test(m.sha256 ?? '')))
      report(at, 'every downloaded file needs its sha256');
    const versions = new Set(entry.versions ?? []);
    const used = new Set();
    const seen = new Map();
    (file.records ?? []).forEach((record, index) => {
      const where = `${id} record ${index + 1} (${record?.sourceRecordId})`;
      if (!isObject(record)) return report(where, 'must be an object');
      checkRecord(report, where, id, record, versions);
      used.add(record.sourceVersion);
      const key = distinctKey(record.name, record.brand ?? '');
      if (seen.has(key)) report(where, `is the same food as ${seen.get(key)}`);
      else seen.set(key, record.sourceRecordId);
      keys.set(`${id}:${record.sourceRecordId}`, true);
    });
    for (const version of versions)
      if (!used.has(version)) report(at, `registry lists version ${version} but no record uses it`);
    perSource[id] = seen.size;
  }
  const distinct = Object.values(perSource).reduce((a, b) => a + b, 0);
  if (distinct < MIN_DISTINCT)
    report(
      'foods',
      `only ${distinct} distinct reviewed records; at least ${MIN_DISTINCT} are required`,
    );
  if (aliases?.schema !== ALIAS_SCHEMA) report('aliases', `schema must be ${ALIAS_SCHEMA}`);
  if (aliases?.licence !== FITLOG_LICENCE)
    report('aliases', `aliases licence must be ${FITLOG_LICENCE}`);
  for (const [key, forms] of Object.entries(aliases?.aliases ?? {})) {
    if (!keys.has(key)) {
      report('aliases', `alias key ${key} names no record`);
      continue;
    }
    for (const [language, list] of Object.entries(forms)) {
      if (!['en', 'hinglish', 'hi'].includes(language))
        report('aliases', `${key}: unknown language ${language}`);
      for (const alias of list) {
        if (typeof alias !== 'string' || alias.trim() === '' || alias.length > 100)
          report('aliases', `${key}: ${language} alias must be 1 to 100 characters`);
        else if (language === 'hi' && !DEVANAGARI.test(alias))
          report('aliases', `${key}: hi alias ${alias} must contain Devanagari`);
        else if (language !== 'hi' && DEVANAGARI.test(alias))
          report('aliases', `${key}: ${language} alias ${alias} must be Latin script`);
      }
    }
  }
  return { problems, distinct, perSource };
}

/** Reads the committed files. */
export function readFoodContent(root = ROOT) {
  const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const registry = json('content/catalogue.json').foodSources;
  const files = Object.fromEntries(
    Object.entries(registry).map(([id, entry]) => [id, json(`content/${entry.contentFile}`)]),
  );
  const dir = join(root, 'supabase/migrations');
  const migrations = readdirSync(dir)
    .filter((n) => n.endsWith('.sql'))
    .map((n) => readFileSync(join(dir, n), 'utf8'))
    .join('\n');
  return {
    registry,
    files,
    aliases: json('content/foods/aliases.json'),
    migrations,
    exists: (path) => existsSync(join(root, path)),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { problems, distinct, perSource } = checkFoodContent(readFoodContent());
  if (problems.length) {
    console.error(`G14.data food content check failed:\n- ${problems.join('\n- ')}`);
    process.exitCode = 1;
  } else
    console.log(
      `G14.data food content valid: ${distinct} distinct reviewed records (${Object.entries(
        perSource,
      )
        .map(([id, n]) => `${id} ${n}`)
        .join(', ')})`,
    );
}
