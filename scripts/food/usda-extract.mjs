import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parseCsv } from './csv.mjs';
import { distinctKey, sentenceCase } from './normalise.mjs';
import { selectionRule } from './usda-rules.mjs';
import { usdaNutrients, usdaPortions } from './values.mjs';

// USDA FoodData Central (CC0 1.0). Three datasets are read, each from its own download: Survey (FNDDS) for dishes with
// household portions, SR Legacy for raw and plain ingredients, and Foundation Foods (only its `foundation_food` rows: the
// sub-samples and acquisitions in that download are lab rows, not foods). Their nutrient tables are keyed differently: the
// Survey file by nutrient number, the other two by nutrient id.

export const DATASETS = Object.freeze([
  {
    dataType: 'survey_fndds_food',
    keyedBy: 'number',
    version: '2024-10-31',
    dir: 'FoodData_Central_survey_food_csv_2024-10-31',
    zip: 'FoodData_Central_survey_food_csv_2024-10-31.zip',
    rank: 0,
  },
  {
    dataType: 'sr_legacy_food',
    keyedBy: 'id',
    version: '2018-04',
    dir: 'FoodData_Central_sr_legacy_food_csv_2018-04',
    zip: 'FoodData_Central_sr_legacy_food_csv_2018-04.zip',
    rank: 1,
  },
  {
    dataType: 'foundation_food',
    keyedBy: 'id',
    version: '2026-10-29',
    dir: 'FoodData_Central_foundation_food_csv_2026-10-29',
    zip: 'FoodData_Central_foundation_food_csv_2026-10-29.zip',
    rank: 2,
  },
]);
const NUTRIENT_KEYS = new Set([
  '208',
  '203',
  '204',
  '205',
  '291',
  '1008',
  '1003',
  '1004',
  '1005',
  '1079',
  '2047',
  '2048',
]);

const readTable = (dir, name) => parseCsv(readFileSync(join(dir, `${name}.csv`), 'utf8'));
const tryTable = (dir, name) => {
  try {
    return readTable(dir, name);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
};

/** The unzipped dataset's tables, restricted to what this catalogue reads. `root` holds one folder per dataset. */
export function loadDataset(root, dataset) {
  const dir = join(root, dataset.dir, dataset.dir);
  const foods = readTable(dir, 'food').filter((food) => food.data_type === dataset.dataType);
  const wanted = new Set(foods.map((food) => food.fdc_id));
  const nutrients = new Map();
  for (const row of readTable(dir, 'food_nutrient')) {
    if (!wanted.has(row.fdc_id) || !NUTRIENT_KEYS.has(row.nutrient_id)) continue;
    const map = nutrients.get(row.fdc_id) ?? {};
    map[row.nutrient_id] = row.amount;
    nutrients.set(row.fdc_id, map);
  }
  const portions = new Map();
  for (const row of readTable(dir, 'food_portion')) {
    if (!wanted.has(row.fdc_id)) continue;
    portions.set(row.fdc_id, [...(portions.get(row.fdc_id) ?? []), row]);
  }
  const measureUnits = new Map(readTable(dir, 'measure_unit').map((row) => [row.id, row.name]));
  const categories = new Map(
    dataset.dataType === 'survey_fndds_food'
      ? tryTable(dir, 'wweia_food_category').map((row) => [
          row.wweia_food_category,
          row.wweia_food_category_description,
        ])
      : tryTable(dir, 'food_category').map((row) => [row.id, row.description]),
  );
  const surveyCategory = new Map(
    dataset.dataType === 'survey_fndds_food'
      ? tryTable(dir, 'survey_fndds_food').map((row) => [
          row.fdc_id,
          row.wweia_food_category_number,
        ])
      : [],
  );
  return { dataset, foods, nutrients, portions, measureUnits, categories, surveyCategory };
}

/** The India-relevant records of one loaded dataset, before review. Each carries the rule that selected it. */
export function buildUsdaRecords(loaded) {
  const { dataset, foods, nutrients, portions, measureUnits, categories, surveyCategory } = loaded;
  const out = [];
  for (const food of foods) {
    const name = sentenceCase(food.description);
    const rule = selectionRule(name, dataset.dataType);
    if (rule === null) continue;
    const categoryKey =
      dataset.dataType === 'survey_fndds_food'
        ? surveyCategory.get(food.fdc_id)
        : food.food_category_id;
    out.push({
      sourceRecordId: food.fdc_id,
      dataset: dataset.dataType,
      sourceVersion: dataset.version,
      name,
      category: categories.get(categoryKey) ?? null,
      referenceQuantity: 100,
      referenceUnit: 'g',
      nutrients: usdaNutrients(nutrients.get(food.fdc_id) ?? {}, dataset.keyedBy),
      portions: usdaPortions(portions.get(food.fdc_id) ?? [], measureUnits),
      selectionRule: rule,
      rank: dataset.rank,
    });
  }
  return out;
}

/** One record per distinct food: when two datasets name the same food, the lower-ranked dataset (Survey, then SR) wins. */
export function dedupeUsda(records) {
  const best = new Map();
  for (const record of [...records].sort(
    (a, b) => a.rank - b.rank || Number(a.sourceRecordId) - Number(b.sourceRecordId),
  )) {
    const key = distinctKey(record.name);
    if (!best.has(key)) best.set(key, record);
  }
  return [...best.values()].map(({ rank, ...record }) => record);
}

export const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
