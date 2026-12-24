import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { uuidv5 } from '../content/ids.mjs';

// Builds the idempotent seed that loads content/foods/*.json into the three catalogue tables of
// supabase/migrations/20261217090000_g14_food_sources.sql. Like the exercise seed (scripts/content/build-seed.mjs) it is generated
// on demand and never placed in supabase/migrations/: the migration makes the tables, the seed fills them. Records go in as one
// JSON document per table through jsonb_to_recordset, inside a dollar-quote whose tag no record may contain.
//   node scripts/food/seed-sql.mjs --out <file.sql>

const TAG = '$g14$';
const LANGUAGE = { en: 'en', hinglish: 'hi-Latn', hi: 'hi' };
const ROOT = new URL('../../content/foods/', import.meta.url);

export const foodId = (source, sourceRecordId) =>
  uuidv5(`fitlog:catalogue:food-source:${source}:${sourceRecordId}`);

export function seedRows({ usda, off, aliases }) {
  if (!usda.retrievedOn)
    throw new Error('the USDA retrieval date (catalogue.json foodSources) is missing');
  const datasets = new Map(usda.datasets.map((d) => [d.dataset, d]));
  const usdaRows = usda.records.map((r) => ({
    id: foodId('usda-fdc', r.sourceRecordId),
    fdc_id: Number(r.sourceRecordId),
    dataset: r.dataset,
    name: r.name,
    category: r.category,
    nutrients: r.nutrients,
    portions: r.portions,
    selection_rule: r.selectionRule,
    review_rules: usda.reviewRules ?? 'g14-scripted-review-v1',
    review_sampled: r.reviewSampled,
    source_version: r.sourceVersion,
    source_url: `https://fdc.nal.usda.gov/food-details/${r.sourceRecordId}/nutrients`,
    retrieved_on: usda.retrievedOn,
    source_checksum: datasets.get(r.dataset).sha256,
  }));
  const offRows = off.records.map((r) => ({
    id: foodId('open-food-facts', r.sourceRecordId),
    barcode: r.sourceRecordId,
    name: r.name,
    brand: r.brand,
    pack_quantity: r.packQuantity,
    last_modified: r.lastModified,
    nutrients: r.nutrients,
    portions: r.portions,
    review_rules: off.reviewRules ?? 'g14-scripted-review-v1',
    review_sampled: r.reviewSampled,
    source_version: r.sourceVersion,
    source_url: r.sourceUrl,
    retrieved_on: off.dump.retrievedOn,
    source_checksum: off.dump.sha256,
  }));
  const aliasRows = Object.entries(aliases.aliases).flatMap(([key, forms]) => {
    const [source, recordId] = key.split(':');
    const id = foodId(source, recordId);
    return Object.entries(forms).flatMap(([language, list]) =>
      list.map((alias) => ({
        usda_id: source === 'usda-fdc' ? id : null,
        off_id: source === 'open-food-facts' ? id : null,
        language: LANGUAGE[language],
        alias,
      })),
    );
  });
  return { usda: usdaRows, off: offRows, aliasRows };
}

/** The rows as one dollar-quoted jsonb literal. Throws when a record holds the quote's own tag. */
export const literal = (rows) => {
  const json = JSON.stringify(rows);
  if (json.includes(TAG))
    throw new Error(`a record contains the dollar-quote tag ${TAG}; refusing to build the seed`);
  return `${TAG}${json}${TAG}::jsonb`;
};

/** Rows in runs whose JSON stays within maxBytes. A row that is larger on its own goes alone; no rows is one empty run. */
export function runs(rows, maxBytes) {
  const out = [[]];
  let size = 0;
  for (const row of rows) {
    const bytes = Buffer.byteLength(JSON.stringify(row)) + 1;
    if (out.at(-1).length && size + bytes > maxBytes) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(row);
    size += bytes;
  }
  return out;
}

/** `name type, name type` as the pairs a table description holds. */
export const columnsOf = (list) => list.split(', ').map((column) => column.split(' '));

/** An `insert ... on conflict do nothing` of the jsonb `payload` (a literal, or a variable's name) into the table. */
export function insertSql({ table, columns, conflict }, payload) {
  const names = columns.map(([name]) => name);
  return `insert into ${table}(${names.join(', ')})
select ${names.map((name) => `x.${name}`).join(', ')}
  from jsonb_to_recordset(${payload}) as x(${columns.map((column) => column.join(' ')).join(', ')})
on conflict ${conflict}do nothing;
`;
}

const USDA_COLUMNS = columnsOf(
  'id uuid, fdc_id integer, dataset text, name text, category text, nutrients jsonb, portions jsonb, selection_rule text, review_rules text, review_sampled boolean, source_version text, source_url text, retrieved_on date, source_checksum text',
);
const OFF_COLUMNS = columnsOf(
  'id uuid, barcode text, name text, brand text, pack_quantity text, last_modified date, nutrients jsonb, portions jsonb, review_rules text, review_sampled boolean, source_version text, source_url text, retrieved_on date, source_checksum text',
);
const ALIAS_COLUMNS = columnsOf('usda_id uuid, off_id uuid, language text, alias text');

/** The three catalogue tables with their rows, in the order their foreign keys need. */
export function catalogueTables(content) {
  const { usda, off, aliasRows } = seedRows(content);
  return [
    { table: 'public.food_source_usda', columns: USDA_COLUMNS, conflict: '(id) ', rows: usda },
    { table: 'public.food_source_off', columns: OFF_COLUMNS, conflict: '(id) ', rows: off },
    {
      table: 'public.food_catalogue_aliases',
      columns: ALIAS_COLUMNS,
      conflict: '',
      rows: aliasRows,
    },
  ];
}

export function seedSql(content) {
  const [usda, off, aliases] = catalogueTables(content);
  return `-- G14.data seed: ${usda.rows.length} USDA FoodData Central records (CC0-1.0), ${off.rows.length} Open Food Facts products (ODbL-1.0) and ${aliases.rows.length} FitLog aliases.
-- Generated by scripts/food/seed-sql.mjs from content/foods/*.json. Idempotent: a second run inserts nothing.
begin;
${[usda, off, aliases].map((part) => insertSql(part, literal(part.rows))).join('')}commit;
`;
}

/** The committed content, from content/foods/ (or another repository's, as a directory URL). */
export function readContent(dir = ROOT) {
  const read = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(name, dir)), 'utf8'));
  const registry = read('../catalogue.json').foodSources;
  return {
    usda: { ...read('usda-fdc.json'), retrievedOn: registry['usda-fdc'].retrievedOn },
    off: read('open-food-facts.json'),
    aliases: read('aliases.json'),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const at = process.argv.indexOf('--out');
  if (at < 0 || !process.argv[at + 1])
    throw new Error('usage: node scripts/food/seed-sql.mjs --out <file.sql>');
  const sql = seedSql(readContent());
  writeFileSync(process.argv[at + 1], sql);
  console.log(`wrote ${process.argv[at + 1]} (${sql.length} bytes)`);
}
