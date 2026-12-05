import { spawnSync } from 'node:child_process';
import { REPO_ROOT, invokedDirectly } from './local-stack.mjs';
import { REPLAY_API_URL, REPLAY_PROJECT_ID, REPLAY_SUITES } from './replay-food.mjs';

// MB-5 mutation checks. Each one breaks a guard on the disposable replay (never the shared stack), runs the suite that owns
// it, requires a check whose title contains `expect` to fail (a failure elsewhere, a timeout or a hiccup does not count),
// restores the original, proves the restore is identical and runs the same suite again.
// usage: node scripts/backend/mutate-food.mjs <replay directory> [text in the mutation name, to run only those]
const DB = `supabase_db_${REPLAY_PROJECT_ID}`;
const SUITE_SCRIPTS = {
  food: 'verify-food.mjs',
  diary: 'verify-diary.mjs',
  guards: 'verify-food-guards.mjs',
};

function psql(sql) {
  const run = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'],
    { input: sql, encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error(`psql failed: ${run.stderr || run.stdout}`);
  return run.stdout.trim();
}

const definitionOf = (signature) =>
  psql(`select pg_get_functiondef('${signature}'::regprocedure);`);

/** Rewrites one function body: `from` must occur, so a mutation that no longer matches the source fails loudly. */
function fn(name, suite, expect, signature, from, to) {
  return {
    name,
    suite,
    expect,
    apply: () => {
      const original = definitionOf(signature);
      if (!original.includes(from))
        throw new Error(`${name}: the text to break is not in ${signature}`);
      psql(`${original.split(from).join(to)};`);
    },
    snapshot: () => definitionOf(signature),
    restoreFrom: (original) => void psql(`${original};`),
    current: () => definitionOf(signature),
  };
}

/** Breaks a policy, grant or trigger with SQL; `probe` reads the state back so the restore can be compared. */
function sql(name, suite, expect, breakSql, fixSql, probe) {
  return {
    name,
    suite,
    expect,
    apply: () => void psql(breakSql),
    snapshot: () => psql(probe),
    restoreFrom: () => void psql(fixSql),
    current: () => psql(probe),
  };
}

const TITLE = {
  foodVersions:
    'an edit creates the next version, keeps the older one readable and refuses a stale or future base',
  foodScaled:
    'a food logged by quantity is scaled on the server, unknown values stay unknown, and the version is recorded',
  density: 'no unknown density turns millilitres into grams, in either direction',
  badAmount: 'a bad quantity, an unknown portion or an oversized amount stores nothing',
  energy: 'a macro-energy mismatch warns and never changes the stated kcal',
  archive:
    'archiving a food hides it from the default search, keeps it findable, and blocks new logs until restored',
  quick: 'a quick add keeps blank macros unknown, is an estimate, and needs at least one value',
  replay: 'replaying a create returns the original outcome and a changed replay is refused',
  itemEdit:
    'an item edit needs the current revision, recomputes from the logged food version and keeps it',
  deleteRestore:
    'delete and restore take a base revision, a deleted item cannot be edited, and rows are never removed',
  copy: 'copy appends new confirmed items with new ids, provenance, category and time of day kept, and never copies a deleted item',
  copyRetry:
    'retrying one copy creates no duplicates, a changed retry is refused, and a second copy appends with a warning',
  copyDay:
    'a whole day copies with a destination category, and food items copy their snapshot not a live link',
  favourites:
    'favourites are set and cleared idempotently and need a food or recipe the member can see',
  foreign:
    'another member cannot edit, delete, restore, copy from or favourite the data of a member',
  direct: 'a member cannot write the food tables directly, or take a version of another id',
  reads: 'another member and an anonymous caller read none of the food tables or food reads',
  recipeRules:
    'a recipe refuses a bad yield, no ingredients, a foreign food, an archived food and an unsupported unit',
  recipeLogged:
    'a recipe logged by servings or by cooked weight counts the snapshot and records its version',
  ac18: 'AC18 fixture: unknown is not zero, an unlogged day is not logged, remaining may be negative',
  recipeEdit: 'a complete recipe is not flagged incomplete and an edit makes the next version',
  nullQuick:
    'a null-macro quick add is unknown in the diary, never zero, and an over-target item is allowed',
  targetDirect: 'a target never changes logged intake, and another member cannot touch it',
  copySnapshot:
    'a copy keeps the logged snapshot after the food changes, never repricing from the live food',
  dayCap: 'a day holds at most 500 meal items, so a copy cannot multiply a day',
  recipeAmount: 'a recipe stores only the validated fields of an ingredient amount',
  envelope: 'an oversized command or an endless dependency list is refused',
  noChange: 'a save that changes nothing keeps the version and adds no revision',
  ac15: 'AC15 food part: editing or archiving a food or recipe leaves logged meals unchanged',
  targetReplace:
    'a second target on the same date needs an explicit replace, which keeps the id and counts a revision',
  targetBackdate: 'a backdated target needs confirmation, and a future target does not',
};

const SAVE = 'private.food_save(uuid, uuid, integer, jsonb)';
const RESOLVE = 'private.meal_resolve(uuid, jsonb, public.meal_items)';
const MEAL_SAVE = 'private.meal_save(uuid, uuid, integer, text, jsonb)';
const MEAL_STATE = 'private.meal_state(uuid, uuid, integer, text)';
const COPY = 'private.meal_copy(uuid, uuid, uuid, integer, jsonb)';
const TARGET = 'private.target_save(uuid, uuid, integer, jsonb)';
const ROUTER = 'private.apply_food_operation(jsonb)';
const NUTRIENT = 'private.diary_nutrient(numeric, bigint, bigint, numeric)';
const SUMMARY = 'public.diary_summary_v1(date, date)';

export const MUTATIONS = [
  fn(
    'food.save ignores the base version',
    'food',
    TITLE.foodVersions,
    SAVE,
    'if current.version <> p_base then',
    'if false and current.version <> p_base then',
  ),
  fn(
    "food.save edits another member's food",
    'food',
    TITLE.foreign,
    SAVE,
    'if current.owner_id is distinct from p_uid then',
    'if false and current.owner_id is distinct from p_uid then',
  ),
  fn(
    'food.archive ignores the base version',
    'food',
    TITLE.archive,
    'private.food_archive(uuid, uuid, integer, jsonb)',
    'if current.version <> p_base then',
    'if false and current.version <> p_base then',
  ),
  fn(
    'a meal logs the latest food version, not the one it names',
    'food',
    TITLE.itemEdit,
    RESOLVE,
    'snap := private.food_snapshot(p_uid, fid, ver);',
    'snap := private.food_snapshot(p_uid, fid, null);',
  ),
  fn(
    'an item edit without a version prices from the latest food, not the one it logged',
    'food',
    TITLE.itemEdit,
    RESOLVE,
    "then p_stored.food_version\n               else private.plan_int(p_meal -> 'foodVersion'",
    "then null\n               else private.plan_int(p_meal -> 'foodVersion'",
  ),
  fn(
    'scaling turns an unknown nutrient into zero',
    'food',
    TITLE.foodScaled,
    'private.scale_nutrients(jsonb, numeric)',
    "private.nutrient_num(p_nutrients, 'fibre') * p_ratio",
    "coalesce(private.nutrient_num(p_nutrients, 'fibre'), 0) * p_ratio",
  ),
  fn(
    'millilitres log as grams for a gram-based food',
    'food',
    TITLE.density,
    'private.food_amount(jsonb, jsonb)',
    'if unit <> refu then',
    'if false and unit <> refu then',
  ),
  fn(
    'a household portion in another unit converts without a density',
    'food',
    TITLE.density,
    'private.food_amount(jsonb, jsonb)',
    "if entry ->> 'unit' <> refu then",
    "if false and entry ->> 'unit' <> refu then",
  ),
  fn(
    'an oversized amount is accepted',
    'food',
    TITLE.badAmount,
    'private.food_amount(jsonb, jsonb)',
    "else 100000 end) then raise exception 'Invalid portion'",
    "else 100000000 end) then raise exception 'Invalid portion'",
  ),
  fn(
    'any gap between stated and derived energy warns',
    'food',
    TITLE.energy,
    'private.energy_mismatch(jsonb)',
    'return gap > 20 and gap > 0.2 * greatest(stated, derived);',
    'return gap > 0;',
  ),
  fn(
    'an archived food can still be logged',
    'food',
    TITLE.archive,
    RESOLVE,
    "if (snap ->> 'archived_now')::boolean and (p_stored.id is null or",
    "if false and (snap ->> 'archived_now')::boolean and (p_stored.id is null or",
  ),
  fn(
    'a quick add with no value is stored',
    'food',
    TITLE.quick,
    RESOLVE,
    "if not private.has_any_nutrient(n) then raise exception 'Give at least one value'",
    "if false and not private.has_any_nutrient(n) then raise exception 'Give at least one value'",
  ),
  fn(
    'a quick add is not marked an estimate',
    'food',
    TITLE.quick,
    RESOLVE,
    "'source', 'member-quick-add:v1', 'estimate', true)",
    "'source', 'member-quick-add:v1', 'estimate', false)",
  ),
  fn(
    'a meal edit ignores the base revision',
    'food',
    TITLE.itemEdit,
    MEAL_SAVE,
    'if stored.revision <> p_base then',
    'if false and stored.revision <> p_base then',
  ),
  fn(
    'a deleted meal item can be edited',
    'food',
    TITLE.deleteRestore,
    MEAL_SAVE,
    'if stored.deleted_at is not null then raise exception',
    'if false and stored.deleted_at is not null then raise exception',
  ),
  fn(
    'delete and restore ignore the base revision',
    'food',
    TITLE.deleteRestore,
    MEAL_STATE,
    'if stored.revision <> p_base then',
    'if false and stored.revision <> p_base then',
  ),
  fn(
    'a copy includes deleted items',
    'food',
    TITLE.copy,
    COPY,
    'for src in select * from public.meal_items where owner_id = p_uid and local_date = sd and deleted_at is null and',
    'for src in select * from public.meal_items where owner_id = p_uid and local_date = sd and',
  ),
  fn(
    'a copy ignores the destination category',
    'food',
    TITLE.copyDay,
    COPY,
    'coalesce(dc, src.category)',
    'src.category',
  ),
  fn(
    'a copy id is no longer derived from the operation and the source item',
    'food',
    TITLE.copy,
    'private.copied_item_id(uuid, uuid)',
    "md5(p_operation::text || ':' || p_source::text)",
    'md5(random()::text)',
  ),
  fn(
    'a favourite may name a food the member cannot see',
    'food',
    TITLE.favourites,
    'private.favourite_set(uuid, uuid, integer, jsonb)',
    "if subject = 'food' and not exists",
    "if false and subject = 'food' and not exists",
  ),
  fn(
    'a recipe edit ignores the base version',
    'food',
    TITLE.recipeEdit,
    'private.recipe_save(uuid, uuid, integer, jsonb)',
    'if current.version <> p_base then',
    'if false and current.version <> p_base then',
  ),
  fn(
    'a recipe with an unknown ingredient value sums the rest and reports a figure',
    'food',
    TITLE.recipeLogged,
    'private.recipe_save(uuid, uuid, integer, jsonb)',
    'if unk then any_unknown := true; per := per || jsonb_build_object(k, null); else',
    'if false then any_unknown := true; per := per || jsonb_build_object(k, null); else',
  ),
  fn(
    'a second target on a date replaces the first without confirmation',
    'diary',
    TITLE.targetReplace,
    TARGET,
    'if found and not do_replace then',
    'if found and false then',
  ),
  fn(
    'a backdated target needs no confirmation',
    'diary',
    TITLE.targetBackdate,
    TARGET,
    'and not do_backdate then',
    'and false then',
  ),
  fn(
    'a reused operation id with other input returns the old outcome',
    'food',
    TITLE.replay,
    ROUTER,
    'previous.request_hash <> fingerprint',
    'false',
  ),
  fn(
    "another member's operation id is replayed",
    'food',
    TITLE.foreign,
    ROUTER,
    'previous.owner_id <> uid or',
    'false and previous.owner_id <> uid or',
  ),
  fn(
    'the diary counts an unknown value as zero',
    'diary',
    TITLE.ac18,
    NUTRIENT,
    "jsonb_build_object('known', p_sum,",
    "jsonb_build_object('known', coalesce(p_sum, 0),",
  ),
  fn(
    'a negative remaining is clamped to zero',
    'diary',
    TITLE.ac18,
    NUTRIENT,
    'else p_target - p_sum end',
    'else greatest(p_target - p_sum, 0) end',
  ),
  fn(
    'an incomplete value still gets a progress ratio',
    'diary',
    TITLE.nullQuick,
    NUTRIENT,
    'or p_target <= 0 or p_items - p_known > 0 then null',
    'or p_target <= 0 then null',
  ),
  fn(
    'the average divides by every calendar day, not the days with a value',
    'diary',
    TITLE.ac18,
    SUMMARY,
    "'average', case when with_known > 0 then total / with_known end",
    "'average', case when with_known > 0 then total / calendar end",
  ),
  fn(
    'the earliest target is in force, not the latest',
    'diary',
    TITLE.ac18,
    SUMMARY,
    'order by nt.effective_date desc limit 1) t on true',
    'order by nt.effective_date asc limit 1) t on true',
  ),
  fn(
    'the diary counts deleted items',
    'diary',
    TITLE.ac18,
    SUMMARY,
    'where m.local_date = g.d and m.deleted_at is null and m.confirmed',
    'where m.local_date = g.d and m.confirmed',
  ),
  fn(
    'a copy reprices a food item from the live food',
    'food',
    TITLE.copySnapshot,
    COPY,
    'src.quantity, src.unit, src.portion, src.kcal,',
    "src.quantity, src.unit, src.portion, coalesce((select (f.nutrients ->> 'kcal')::numeric from public.foods f where f.id = src.food_id), src.kcal),",
  ),
  fn(
    'a copy may multiply a day without a limit',
    'food',
    TITLE.dayCap,
    COPY,
    'where owner_id = p_uid and local_date = sd and deleted_at is null and (sc is null or category = sc)) > 500 then',
    'where owner_id = p_uid and local_date = sd and deleted_at is null and (sc is null or category = sc)) > 500000 then',
  ),
  fn(
    'a recipe ingredient keeps whatever its amount carried',
    'food',
    TITLE.recipeAmount,
    'private.recipe_save(uuid, uuid, integer, jsonb)',
    "'amount', case when ing -> 'amount' ->> 'kind' = 'portion' then",
    "'amount', ing -> 'amount', 'unused', case when ing -> 'amount' ->> 'kind' = 'portion' then",
  ),
  fn(
    'a command may be any size',
    'food',
    TITLE.envelope,
    ROUTER,
    'length(p_operation::text) > 1000000',
    'length(p_operation::text) > 1000000000',
  ),
  fn(
    'a save that changes nothing is treated as a new version',
    'food',
    TITLE.noChange,
    SAVE,
    'if (current.name, current.aliases,',
    'if false and (current.name, current.aliases,',
  ),
  sql(
    'authenticated may insert foods directly (the grant and an insert policy are both open)',
    'food',
    TITLE.direct,
    `grant insert on public.foods to authenticated;
     create policy mutation_probe_insert on public.foods for insert to authenticated with check (owner_id = (select auth.uid()));`,
    `drop policy mutation_probe_insert on public.foods;
     revoke insert on public.foods from authenticated;`,
    `select has_table_privilege('authenticated', 'public.foods', 'insert')::text
       || (select count(*)::text from pg_policies where policyname = 'mutation_probe_insert');`,
  ),
  sql(
    'authenticated may update meal items directly (the grant and an update policy are both open)',
    'food',
    TITLE.direct,
    `grant update on public.meal_items to authenticated;
     create policy mutation_probe_update on public.meal_items for update to authenticated using (owner_id = (select auth.uid()));`,
    `drop policy mutation_probe_update on public.meal_items;
     revoke update on public.meal_items from authenticated;`,
    `select has_table_privilege('authenticated', 'public.meal_items', 'update')::text
       || (select count(*)::text from pg_policies where policyname = 'mutation_probe_update');`,
  ),
  sql(
    'authenticated may insert nutrition targets directly (the grant and an insert policy are both open)',
    'diary',
    TITLE.targetDirect,
    `grant insert on public.nutrition_targets to authenticated;
     create policy mutation_probe_insert on public.nutrition_targets for insert to authenticated with check (owner_id = (select auth.uid()));`,
    `drop policy mutation_probe_insert on public.nutrition_targets;
     revoke insert on public.nutrition_targets from authenticated;`,
    `select has_table_privilege('authenticated', 'public.nutrition_targets', 'insert')::text
       || (select count(*)::text from pg_policies where policyname = 'mutation_probe_insert');`,
  ),
  sql(
    'the food snapshot trigger is off',
    'diary',
    TITLE.ac15,
    'alter table public.foods disable trigger snapshot_food_revision;',
    'alter table public.foods enable trigger snapshot_food_revision;',
    "select tgenabled from pg_trigger where tgname = 'snapshot_food_revision';",
  ),
  sql(
    'the recipe snapshot trigger is off',
    'guards',
    'trigger snapshot_recipe_revision is missing or disabled',
    'alter table public.recipes disable trigger snapshot_recipe_revision;',
    'alter table public.recipes enable trigger snapshot_recipe_revision;',
    "select tgenabled from pg_trigger where tgname = 'snapshot_recipe_revision';",
  ),
  sql(
    'food revisions may be rewritten (the append-only trigger is off)',
    'guards',
    'trigger guard_food_revision is missing or disabled',
    'alter table public.food_revisions disable trigger guard_food_revision;',
    'alter table public.food_revisions enable trigger guard_food_revision;',
    "select tgenabled from pg_trigger where tgname = 'guard_food_revision';",
  ),
  sql(
    'a food version may change in place (the version guard is off)',
    'guards',
    'trigger guard_food_version is missing or disabled',
    'alter table public.foods disable trigger guard_food_version;',
    'alter table public.foods enable trigger guard_food_version;',
    "select tgenabled from pg_trigger where tgname = 'guard_food_version';",
  ),
  sql(
    'a meal item may change its source (the meal guard is off)',
    'guards',
    'trigger guard_meal_item is missing or disabled',
    'alter table public.meal_items disable trigger guard_meal_item;',
    'alter table public.meal_items enable trigger guard_meal_item;',
    "select tgenabled from pg_trigger where tgname = 'guard_meal_item';",
  ),
  sql(
    'the food revision policy stops checking the owner',
    'food',
    TITLE.reads,
    'alter policy food_revisions_read on public.food_revisions using (true);',
    `alter policy food_revisions_read on public.food_revisions
       using ((owner_id is null or owner_id = (select auth.uid())) and (select private.member_active()));`,
    "select qual from pg_policies where policyname = 'food_revisions_read';",
  ),
  sql(
    'the recipe policy lets any member read every recipe',
    'guards',
    'does not require the owner and a live session',
    'alter policy recipes_read on public.recipes using (true);',
    `alter policy recipes_read on public.recipes
       using (owner_id = (select auth.uid()) and (select private.member_active()));`,
    "select qual from pg_policies where policyname = 'recipes_read';",
  ),
  sql(
    'authenticated may truncate food revisions',
    'guards',
    'holds TRUNCATE on public.food_revisions',
    'grant truncate on public.food_revisions to authenticated;',
    'revoke truncate on public.food_revisions from authenticated;',
    "select has_table_privilege('authenticated', 'public.food_revisions', 'truncate')::text;",
  ),
  sql(
    'anon may read the food favourites',
    'guards',
    'anon holds SELECT on public.food_favourites',
    'grant select on public.food_favourites to anon;',
    'revoke select on public.food_favourites from anon;',
    "select has_table_privilege('anon', 'public.food_favourites', 'select')::text;",
  ),
  sql(
    'anon may run the food command',
    'guards',
    'is executable by anon or PUBLIC',
    'grant execute on function private.food_save(uuid, uuid, integer, jsonb) to anon;',
    'revoke execute on function private.food_save(uuid, uuid, integer, jsonb) from anon;',
    "select has_function_privilege('anon', 'private.food_save(uuid, uuid, integer, jsonb)', 'execute')::text;",
  ),
  sql(
    'the diary summary runs as its owner, not the caller',
    'guards',
    'is security definer, but a read',
    'alter function public.diary_summary_v1(date, date) security definer;',
    'alter function public.diary_summary_v1(date, date) security invoker;',
    "select prosecdef::text from pg_proc where oid = 'public.diary_summary_v1(date, date)'::regprocedure;",
  ),
  sql(
    'a meal item may name a food version that does not exist (the revision foreign key is gone)',
    'guards',
    'meal_items has no foreign key to',
    'alter table public.meal_items drop constraint meal_items_food_revision;',
    'alter table public.meal_items add constraint meal_items_food_revision foreign key (food_id, food_version) references public.food_revisions(food_id, version);',
    "select count(*)::text from pg_constraint where conname = 'meal_items_food_revision';",
  ),
];

/** The non-passing lines of a suite run: the failed check titles and their reasons. */
const failingLines = (run) =>
  `${run.stdout}\n${run.stderr}`
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('ok - '));

function runSuite(dir, suite) {
  const entry = REPLAY_SUITES.find(([script]) => script.endsWith(SUITE_SCRIPTS[suite]));
  if (!entry) throw new Error(`no suite named ${suite}`);
  const [script, ...rest] = entry;
  const run = spawnSync(process.execPath, [script, dir, ...rest], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return { status: run.status, lines: failingLines(run) };
}

export function runMutation(mutation, dir, run = runSuite) {
  const original = mutation.snapshot();
  let broken;
  let problem = null;
  try {
    mutation.apply();
    broken = run(dir, mutation.suite);
  } catch (error) {
    problem = String(error.message ?? error).slice(0, 300);
  } finally {
    mutation.restoreFrom(original);
  }
  const restoredExactly = mutation.current() === original;
  const caught =
    !problem && broken.status !== 0 && broken.lines.some((line) => line.includes(mutation.expect));
  const after = restoredExactly && !problem ? run(dir, mutation.suite) : { status: 1 };
  return {
    mutation: mutation.name,
    suite: mutation.suite,
    expect: mutation.expect,
    caught,
    problem,
    firstFailures: problem ? [] : (broken.lines ?? []).slice(0, 3),
    restoredExactly,
    greenAfterRestore: after.status === 0,
  };
}

function main(dir, only) {
  if (!dir)
    throw new Error(
      'usage: node scripts/backend/mutate-food.mjs <replay directory> [names to run: parts of mutation names joined by |]',
    );
  for (const suite of Object.keys(SUITE_SCRIPTS)) {
    const baseline = runSuite(dir, suite);
    if (baseline.status !== 0)
      throw new Error(
        `the ${suite} suite is not green before any mutation: ${baseline.lines.join(' | ')}`,
      );
  }
  process.stdout.write(`baseline: all ${REPLAY_SUITES.length} suites pass on ${REPLAY_API_URL}\n`);
  const rows = [];
  for (const mutation of MUTATIONS.filter(
    (one) => !only || only.split('|').some((part) => one.name.includes(part)),
  )) {
    const row = runMutation(mutation, dir);
    rows.push(row);
    process.stdout.write(`${JSON.stringify(row)}\n`);
  }
  const bad = rows.filter((row) => !row.caught || !row.restoredExactly || !row.greenAfterRestore);
  process.stdout.write(
    bad.length
      ? `\n${bad.length} of ${rows.length} mutations were not caught by the named check or not restored: ${bad.map((row) => row.mutation).join('; ')}\n`
      : `\nall ${rows.length} mutations were caught by the check named for them, restored exactly, and the suite passed again\n`,
  );
  process.exitCode = bad.length ? 1 : 0;
}

if (invokedDirectly(import.meta.url)) main(process.argv[2], process.argv[3]);
