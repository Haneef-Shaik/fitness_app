import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { AP12_API_URL } from './replay-ap12.mjs';
import { localDatabase, REPO_ROOT } from './local-stack.mjs';

// Mutation checks for AP-12's database guards, on the disposable replay only (never the shared stack): each break is applied
// to the live function or trigger, the suite must fail by a named check, and the original is put back.
//   node scripts/backend/mutate-ap12.mjs <directory of a started replay-ap12>

const FUNCTION = (name) => `select pg_get_functiondef('private.${name}'::regproc)`;
const MUTATIONS = [
  [
    'a-recipe-adds-up-a-partial-sum',
    'recipe_item_micronutrients',
    'and sums.stated = (select count(*) from parts)',
    '',
  ],
  [
    'recipe-units-are-added-as-if-equal',
    'recipe_item_micronutrients',
    "case e.value ->> 'unit' when 'g' then 1 when 'mg' then 0.001 else 0.000001 end",
    '1',
  ],
  [
    'a-portion-is-not-scaled',
    'food_item_micronutrients',
    "* p_quantity / (r.snapshot ->> 'reference_quantity')::numeric",
    '',
  ],
  [
    'stale-values-survive-a-new-reference',
    'food_save',
    "then current.micronutrients else '{}'::jsonb end",
    'then current.micronutrients else current.micronutrients end',
  ],
  [
    'an-omitted-key-clears-them',
    'food_save',
    'v_micro := coalesce(v_micro, case',
    "v_micro := coalesce(v_micro, '{}'::jsonb, case",
  ],
  [
    'a-new-reference-unit-keeps-old-values',
    'food_save',
    'current.reference_quantity = refq and current.reference_unit = refu\n      then current.micronutrients',
    'current.reference_quantity = refq\n      then current.micronutrients',
  ],
  [
    'microgram-recipes-are-added-as-milligrams',
    'recipe_item_micronutrients',
    "when 'mg' then 0.001 else 0.000001 end) grams",
    "when 'mg' then 0.001 else 0.001 end) grams",
  ],
  [
    'a-restore-recomputes-the-snapshot',
    'meal_item_micronutrients',
    "if tg_op = 'UPDATE' and",
    "if tg_op = 'NEVER' and",
  ],
  [
    'an-international-unit-is-accepted',
    'micronutrients_valid',
    "not in ('g', 'mg', 'ug')",
    "not in ('g', 'mg', 'ug', 'IU')",
  ],
  [
    'a-meal-states-its-own-values',
    'meal_item_micronutrients',
    'new.micronutrients := case',
    "if new.micronutrients = '{}'::jsonb then new.micronutrients := case",
    ["else '{}'::jsonb end;", "else '{}'::jsonb end; end if;"],
  ],
];

const projectDir = resolve(process.argv[2] ?? '');
const db = localDatabase({ projectDir, expectedApiUrl: AP12_API_URL });
if (!db.container.includes('fitlog_ap12_replay'))
  throw new Error(`Refusing to mutate ${db.container}`);

async function psql(sql) {
  const out = await db.psql(['-At', '-c', sql]);
  if (out.status !== 0) throw new Error(`psql: ${out.stderr}`);
  return out.stdout;
}
const suite = () =>
  spawnSync(
    process.execPath,
    ['scripts/backend/verify-micronutrients.mjs', projectDir, AP12_API_URL],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    },
  );

let survived = 0;
for (const [name, fn, from, to, ...more] of MUTATIONS) {
  const original = await psql(FUNCTION(fn));
  const broken = [[from, to], ...more].reduce((sql, [find, put]) => {
    if (sql.split(find).length !== 2)
      throw new Error(`${name}: the text to break is not there exactly once`);
    return sql.replace(find, () => put);
  }, original);
  await psql(broken);
  try {
    const run = suite();
    const caught = run.stdout.split('\n').filter((line) => line.startsWith('not ok'));
    if (run.status === 0 || !caught.length) survived += 1;
    process.stdout.write(
      `${caught.length ? 'caught' : 'SURVIVED'} ${name}\n${caught.map((l) => `    ${l}\n`).join('')}`,
    );
  } finally {
    await psql(original);
  }
}
// The column's own check, which no function replacement reaches.
const CHECK = 'foods_micronutrients_valid';
await psql(`alter table public.foods drop constraint ${CHECK}`);
try {
  const caught = suite()
    .stdout.split('\n')
    .filter((line) => line.startsWith('not ok'));
  if (!caught.length) survived += 1;
  process.stdout.write(
    `${caught.length ? 'caught' : 'SURVIVED'} the-column-check-is-dropped\n${caught.map((l) => `    ${l}\n`).join('')}`,
  );
} finally {
  // The broken run may have stored what the check refuses, so those rows are put right before it returns.
  await psql(
    `update public.foods set micronutrients = '{}', version = version + 1 where not private.micronutrients_valid(micronutrients)`,
  );
  await psql(
    `alter table public.foods add constraint ${CHECK} check (private.micronutrients_valid(micronutrients))`,
  );
}
const after = suite();
process.stdout.write(`restored: the suite ${after.status === 0 ? 'passes' : 'FAILS'}\n`);
process.exitCode = survived || after.status !== 0 ? 1 : 0;
