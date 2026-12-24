// What a client can reach, read from the live catalog (verify-denials.mjs): every function and relation of the exposed
// schemas that `anon` or `authenticated` holds a privilege on (PUBLIC grants included), and the ways around them that
// would need a case of their own (a relation without RLS, a storage policy, a public bucket, a realtime publication).

/** The schemas PostgREST serves: supabase/config.toml [api] schemas (denial-inventory.test.mjs holds the two equal). */
export const EXPOSED_SCHEMAS = ['public', 'graphql_public'];
const EXPOSED = `('${EXPOSED_SCHEMAS.join("', '")}')`;

const FUNCTIONS = `select coalesce(json_agg(t order by t.name), '[]') from (
  select p.proname as name, n.nspname as schema,
    has_function_privilege('anon', p.oid, 'execute') as anon,
    has_function_privilege('authenticated', p.oid, 'execute') as authenticated
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ${EXPOSED}
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) t`;

const privilegesOf = (role) =>
  `concat(
    case when has_any_column_privilege('${role}', c.oid, 'select') then 'S' end,
    case when has_any_column_privilege('${role}', c.oid, 'insert') then 'I' end,
    case when has_any_column_privilege('${role}', c.oid, 'update') then 'U' end,
    case when has_table_privilege('${role}', c.oid, 'delete') then 'D' end,
    case when has_table_privilege('${role}', c.oid, 'truncate') then 'T' end)`;

/** The columns `authenticated` may write: a wider grant is a new thing to deny even when the privilege letter is not. */
const columnsFor = (privilege) =>
  `(select coalesce(json_agg(a.attname order by a.attname), '[]') from pg_attribute a
     where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       and has_column_privilege('authenticated', c.oid, a.attnum, '${privilege}'))`;

const RELATIONS = `select coalesce(json_agg(t order by t.name), '[]') from (
  select c.relname as name, c.relkind as kind, c.relrowsecurity as rls,
    ${privilegesOf('anon')} as anon, ${privilegesOf('authenticated')} as authenticated,
    ${columnsFor('insert')} as inserts, ${columnsFor('update')} as updates
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ${EXPOSED} and c.relkind in ('r', 'v', 'm', 'p', 'f')) t
  where t.anon <> '' or t.authenticated <> ''`;

const AROUND = `select json_build_object(
  'storagePolicies', (select coalesce(json_agg(policyname), '[]') from pg_policies where schemaname = 'storage'),
  'publicBuckets', (select coalesce(json_agg(id), '[]') from storage.buckets where public),
  'published', (select coalesce(json_agg(schemaname || '.' || tablename), '[]') from pg_publication_tables),
  'unpinnedDefiners', (select coalesce(json_agg(p.oid::regprocedure::text), '[]') from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prosecdef
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%')),
  'ownerViews', (select coalesce(json_agg(n.nspname || '.' || c.relname order by 1), '[]') from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public', 'private') and c.relkind = 'v'
       and not coalesce(c.reloptions, '{}') @> array['security_invoker=true']
       and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))))`;

export const readSurface = (sql) => ({
  functions: JSON.parse(sql(FUNCTIONS)),
  relations: JSON.parse(sql(RELATIONS)),
  around: JSON.parse(sql(AROUND)),
});

/** Every way the catalog and the cases disagree; empty when each exposed thing has a case and nothing wider is open. */
export function surfaceProblems(surface, { rpcs, tables, publicRpcs }) {
  const problems = [];
  const exposed = new Map();
  for (const fn of surface.functions) {
    const name = fn.schema === 'public' ? fn.name : `${fn.schema}.${fn.name}`;
    if (exposed.has(name)) problems.push(`function ${name} is overloaded: each needs its own case`);
    exposed.set(name, fn);
  }
  for (const [name, fn] of exposed) {
    if (!rpcs.has(name)) problems.push(`function ${name} is exposed but has no denial case`);
    if (fn.anon && !publicRpcs.has(name))
      problems.push(`function ${name} may be run without a session and is not on the public list`);
  }
  for (const name of rpcs)
    if (!exposed.has(name)) problems.push(`case ${name} names no exposed function`);
  const relations = new Map(surface.relations.map((r) => [r.name, r]));
  for (const [name, relation] of relations) {
    const spec = tables[name];
    if (!spec) {
      problems.push(`table ${name} is exposed but has no denial case`);
      continue;
    }
    if (relation.kind !== 'r' || !relation.rls)
      problems.push(`table ${name} is not a table with row level security`);
    if (relation.authenticated !== spec.privileges)
      problems.push(
        `table ${name} grants authenticated ${relation.authenticated || 'nothing'}, its case covers ${spec.privileges}`,
      );
    for (const [privilege, held] of [
      ['I', relation.inserts],
      ['U', relation.updates],
    ]) {
      const covered = spec.columns?.[privilege] ?? [];
      if (held.join() !== covered.join())
        problems.push(
          `table ${name} lets authenticated write other ${privilege} columns: ${held.join()}`,
        );
    }
    if (relation.anon !== (spec.anon ? 'S' : ''))
      problems.push(`table ${name} grants anon ${relation.anon || 'nothing'}`);
  }
  for (const name of Object.keys(tables))
    if (!relations.has(name)) problems.push(`case ${name} names no exposed table`);
  const { storagePolicies, publicBuckets, published, unpinnedDefiners, ownerViews } =
    surface.around;
  for (const name of storagePolicies) problems.push(`storage policy ${name} has no denial case`);
  for (const name of publicBuckets) problems.push(`storage bucket ${name} is public`);
  for (const name of published) problems.push(`table ${name} is published to realtime`);
  for (const name of unpinnedDefiners)
    problems.push(`definer function ${name} has no pinned search_path`);
  for (const name of ownerViews)
    problems.push(`view ${name} runs as its owner and a client may read it`);
  return problems;
}
