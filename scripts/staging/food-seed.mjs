import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MIN_DISTINCT } from '../food/check.mjs';
import {
  catalogueTables,
  columnsOf,
  foodId,
  insertSql,
  literal,
  readContent,
  runs,
} from '../food/seed-sql.mjs';

// What staging is loaded with so it has foods (content/foods, G14.data):
//   1. every record and alias into the three catalogue tables (public.food_source_usda, food_source_off, aliases), and
//   2. the USDA records (CC0-1.0) again as rows of public.foods with no owner, which is what the app's food search reads; no
//      app code reads the catalogue tables yet. Open Food Facts rows are never copied there: G14.data keeps ODbL data in its
//      own table, apart from members' foods.
// Each part is one block: it adds the rows that are missing, then fails unless the database holds every one of its rows as
// content/foods has it. Like the exercise seed it never changes a row, so corrected content stops the deploy until the old
// rows are dealt with, instead of being skipped unnoticed.

/** The JSON a part carries, so that a whole part stays about the size of the exercise seed staging already takes. */
const MAX_ROW_BYTES = 120_000;
export const MAX_PART_BYTES = 150_000;

/** The quote around a part's block; no record may contain it. */
const BLOCK = '$staging_food$';
const FOOD_COLUMNS = columnsOf(
  'id uuid, version integer, name text, aliases text[], brand text, reference_quantity numeric, reference_unit text, nutrients jsonb, servings jsonb, source text, source_version text',
);

/** The aliases without repeats and without the food's own name, ignoring case. */
function searchAliases(name, forms = {}) {
  const seen = new Map();
  for (const alias of Object.values(forms).flat()) {
    const key = alias.toLowerCase();
    if (key !== name.toLowerCase() && !seen.has(key)) seen.set(key, alias);
  }
  return [...seen.values()];
}

/** The USDA records as catalogue rows of public.foods (no owner), under the same ids as their source records. */
export function searchableFoods({ usda, aliases }) {
  return usda.records.map((record) => ({
    id: foodId('usda-fdc', record.sourceRecordId),
    version: 1,
    name: record.name,
    aliases: searchAliases(record.name, aliases.aliases[`usda-fdc:${record.sourceRecordId}`]),
    brand: '',
    reference_quantity: 100,
    reference_unit: 'g',
    nutrients: record.nutrients,
    servings: record.portions,
    source: `USDA FoodData Central ${record.sourceRecordId}; licence CC0-1.0; https://fdc.nal.usda.gov/food-details/${record.sourceRecordId}/nutrients`,
    source_version: record.sourceVersion,
  }));
}

/** When a stored row `t` is the seeded row `x`: aliases by their unique key, every other table by id and every column. */
function sameRow({ table, columns }) {
  if (table === 'public.food_catalogue_aliases')
    return 'coalesce(t.usda_id, t.off_id) = coalesce(x.usda_id, x.off_id) and t.language = x.language and lower(t.alias) = lower(x.alias)';
  const names = columns.map(([name]) => name).filter((name) => name !== 'id');
  const row = (from) => `row(${names.map((name) => `${from}.${name}`).join(', ')})`;
  const catalogueRow = table === 'public.foods' ? ' and t.owner_id is null and not t.archived' : '';
  return `t.id = x.id${catalogueRow} and ${row('t')} is not distinct from ${row('x')}`;
}

/** One part: add the missing rows of one run, then fail by name if a row of it is absent or differs. */
function loadBlock(target, rows) {
  const payload = literal(rows);
  if (payload.includes(BLOCK))
    throw new Error(`a record contains the block quote ${BLOCK}; refusing to build the load`);
  const types = target.columns.map((column) => column.join(' ')).join(', ');
  return `do ${BLOCK}
declare
  seed jsonb := ${payload};
begin
${insertSql(target, 'seed')}if exists (
  select 1 from jsonb_to_recordset(seed) as x(${types})
   where not exists (select 1 from ${target.table} t where ${sameRow(target)})
) then
  raise exception 'food catalogue: ${target.table} does not hold these records as content/foods has them';
end if;
end ${BLOCK};
`;
}

/** The load for the given content: the SQL parts in order, and what they hold. Throws on fewer than MIN_DISTINCT records. */
export function buildFoodSeed(content) {
  const catalogue = catalogueTables(content);
  const records = content.usda.records.length + content.off.records.length;
  if (records < MIN_DISTINCT)
    throw new Error(`content/foods holds ${records} food records, fewer than ${MIN_DISTINCT}`);
  const searchable = searchableFoods(content);
  const foods = {
    table: 'public.foods',
    columns: FOOD_COLUMNS,
    conflict: '(id) ',
    rows: searchable,
  };
  return {
    parts: [...catalogue, foods].flatMap((target) =>
      runs(target.rows, MAX_ROW_BYTES).map((run) => loadBlock(target, run)),
    ),
    records,
    searchable: searchable.length,
  };
}

/** The load for the repository at `root`. */
export const foodSeed = (root) =>
  buildFoodSeed(readContent(pathToFileURL(join(root, 'content/foods/'))));
