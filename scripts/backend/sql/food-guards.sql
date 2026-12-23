-- MB-5 standing SQL guards (run by scripts/backend/verify-food-guards.mjs). Catalogue reads only: nothing here changes data, so
-- it is safe on any local stack. It states, in one place, the access shape of every table and function the food backend owns,
-- so a later migration that loosens one of them fails here by name. Gym staff reach none of it (PRD 16.1): no policy names a
-- gym, staff, consent, sharing or assignment rule, and none has an OR branch.
do $$
declare
  failures text[] := '{}';
  passed integer := 0;
  t text;
  r record;
  food_tables text[] := array['foods','food_revisions','recipes','recipe_revisions','food_favourites','meal_items','nutrition_targets'];
  no_write_tables text[] := array['foods','food_revisions','recipes','recipe_revisions','food_favourites','meal_items','nutrition_targets'];
  read_rpcs text[] := array['search_foods_v1','list_favourites_v1','recent_items_v1','copy_preview_v1','target_preview_v1','diary_summary_v1'];
  guard_triggers text[] := array['guard_food_version','snapshot_food_revision','guard_food_revision','snapshot_recipe_revision','guard_recipe_revision','guard_meal_item'];
  kinds text[] := array['food.save','food.archive','recipe.save','recipe.archive','meal.log','meal.edit','meal.delete','meal.restore','meal.copy','favourite.set','target.save'];
  fn text;
  n integer;
  body text;
begin
  -- 1. Row-level security on every food table.
  foreach t in array food_tables loop
    if not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname = t and c.relrowsecurity) then
      failures := array_append(failures, format('table public.%s has no row level security (or is missing)', t));
    end if;
  end loop;
  passed := passed + 1;

  -- 2. The anonymous role holds no privilege on any food table.
  for r in select table_name, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon' and table_name = any (food_tables) loop
    failures := array_append(failures, format('anon holds %s on public.%s', r.privilege_type, r.table_name));
  end loop;
  foreach t in array food_tables loop
    if exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname = t
        and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('anon', c.oid, 'INSERT') or has_table_privilege('anon', c.oid, 'UPDATE')
          or has_table_privilege('anon', c.oid, 'DELETE') or has_table_privilege('anon', c.oid, 'TRUNCATE'))) then
      failures := array_append(failures, format('anon can reach public.%s (catalogue)', t));
    end if;
  end loop;
  passed := passed + 1;

  -- 3. A signed-in member never holds TRUNCATE, REFERENCES, TRIGGER or DELETE on a food table (TRUNCATE bypasses row-level
  --    security), nor INSERT or UPDATE, whole-table or by column: every write is a command.
  foreach t in array food_tables loop
    for r in select p.priv from pg_class c join pg_namespace s on s.oid = c.relnamespace
      cross join (values ('TRUNCATE'),('REFERENCES'),('TRIGGER'),('DELETE')) p(priv)
      where s.nspname = 'public' and c.relname = t and has_table_privilege('authenticated', c.oid, p.priv) loop
      failures := array_append(failures, format('authenticated holds %s on public.%s (catalogue)', r.priv, t));
    end loop;
  end loop;
  foreach t in array no_write_tables loop
    for r in select p.priv from pg_class c join pg_namespace s on s.oid = c.relnamespace
      cross join (values ('INSERT'),('UPDATE')) p(priv)
      where s.nspname = 'public' and c.relname = t and has_table_privilege('authenticated', c.oid, p.priv) loop
      failures := array_append(failures, format('authenticated holds %s on public.%s (catalogue)', r.priv, t));
    end loop;
    if exists (select 1 from information_schema.column_privileges where table_schema = 'public' and table_name = t
        and grantee = 'authenticated' and privilege_type in ('INSERT','UPDATE')) then
      failures := array_append(failures, format('authenticated holds a column INSERT or UPDATE on public.%s', t));
    end if;
    if not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname = t
        and has_table_privilege('authenticated', c.oid, 'SELECT')) then
      failures := array_append(failures, format('authenticated cannot read public.%s', t));
    end if;
  end loop;
  passed := passed + 1;

  -- 4. Every food table has SELECT policies that name the owner and the live-session check, apply to no other role, and have
  --    no OR branch or reference to a gym, staff, consent, sharing or assignment rule. foods and food_revisions also expose
  --    the catalogue (owner null); no other table does.
  foreach t in array food_tables loop
    select count(*) into n from pg_policies where schemaname = 'public' and tablename = t and cmd = 'SELECT';
    if n = 0 then failures := array_append(failures, format('public.%s has no SELECT policy', t)); end if;
    for r in select policyname, roles, qual, cmd from pg_policies where schemaname = 'public' and tablename = t loop
      if r.cmd <> 'SELECT' then failures := array_append(failures, format('policy %s on public.%s is a %s policy, but members write only by command', r.policyname, t, r.cmd)); end if;
      if r.roles && array['anon'::name, 'public'::name] then
        failures := array_append(failures, format('policy %s on public.%s applies to anon or public', r.policyname, t));
      end if;
      if r.qual is null or r.qual not like '%owner_id%' or r.qual not like '%member_active%' then
        failures := array_append(failures, format('policy %s on public.%s does not require the owner and a live session', r.policyname, t));
      end if;
      if r.qual ~* '(gym|staff|consent|shar|trainer|assign)' then
        failures := array_append(failures, format('policy %s on public.%s names a gym, staff, consent or sharing rule: %s', r.policyname, t, r.qual));
      end if;
      if t not in ('foods', 'food_revisions') and r.qual ~* '(\mor\M|is null)' then
        failures := array_append(failures, format('policy %s on public.%s has an OR branch or exposes ownerless rows: %s', r.policyname, t, r.qual));
      end if;
      if t in ('foods', 'food_revisions') and r.qual !~* 'owner_id is null' then
        failures := array_append(failures, format('policy %s on public.%s does not expose the catalogue as owner_id is null', r.policyname, t));
      end if;
    end loop;
  end loop;
  passed := passed + 1;

  -- 5. The read RPCs are invoker wrappers executable by signed-in members, never anon or PUBLIC; apply_operation_v1 stays.
  foreach fn in array read_rpcs || array['apply_operation_v1'] loop
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = fn;
    if n = 0 then failures := array_append(failures, format('public.%s is missing', fn)); continue; end if;
    for r in select p.oid, p.prosecdef from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = fn loop
      if not has_function_privilege('authenticated', r.oid, 'execute') then failures := array_append(failures, format('authenticated cannot execute public.%s', fn)); end if;
      if has_function_privilege('anon', r.oid, 'execute') then failures := array_append(failures, format('anon can execute public.%s', fn)); end if;
      if r.prosecdef then failures := array_append(failures, format('public.%s is security definer, but a read must be an invoker so RLS applies', fn)); end if;
    end loop;
  end loop;
  for r in select s.nspname, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname in ('public','private') and ((has_function_privilege('anon', p.oid, 'execute')
        -- PL-11: the erasure signal is the one route that answers without a session. This exact signature, anon only.
        and p.oid is distinct from to_regprocedure('public.account_erasure_status_v1(uuid)'))
      or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')) loop
    failures := array_append(failures, format('%s.%s is executable by anon or PUBLIC', r.nspname, r.proname));
  end loop;
  passed := passed + 1;

  -- 6. Every security-definer function has a fixed, empty search_path.
  for r in select s.nspname, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname in ('public','private') and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c in ('search_path=""', 'search_path=')) loop
    failures := array_append(failures, format('%s.%s is security definer without search_path = ''''', r.nspname, r.proname));
  end loop;
  passed := passed + 1;

  -- 7. The write guards exist and are enabled.
  foreach t in array guard_triggers loop
    select count(*) into n from pg_trigger where tgname = t and not tgisinternal and tgenabled = 'O';
    if n = 0 then failures := array_append(failures, format('trigger %s is missing or disabled', t)); end if;
  end loop;
  passed := passed + 1;

  -- 8. Integrity the guards rely on: foods carry a version; a logged item names the exact food or recipe version it used, as a
  --    foreign key to the append-only revision, so that version can never disappear; revisions are unique per version; a
  --    member has at most one favourite per subject; one target per owner and date.
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'foods' and column_name = 'version') then
    failures := array_append(failures, 'public.foods has no version column');
  end if;
  for r in select * from (values ('food_revisions', 'food_id'), ('recipe_revisions', 'recipe_id')) v(rev, col) loop
    if not exists (select 1 from pg_constraint c join pg_class t2 on t2.oid = c.conrelid
        where t2.relname = 'meal_items' and c.contype = 'f' and c.confrelid = ('public.' || r.rev)::regclass) then
      failures := array_append(failures, format('meal_items has no foreign key to %s', r.rev));
    end if;
    if not exists (select 1 from pg_constraint c where c.conrelid = ('public.' || r.rev)::regclass and c.contype in ('p', 'u')
        and (select array_agg(a.attname order by a.attname) from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) = array[r.col, 'version']::name[]) then
      failures := array_append(failures, format('%s has no unique (%s, version)', r.rev, r.col));
    end if;
  end loop;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'public.food_favourites'::regclass and c.contype = 'p'
      and (select array_agg(a.attname order by a.attname) from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) = array['kind','owner_id','subject_id']::name[]) then
    failures := array_append(failures, 'food_favourites has no primary key (owner_id, kind, subject_id)');
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'public.nutrition_targets'::regclass and c.contype = 'u'
      and (select array_agg(a.attname order by a.attname) from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) = array['effective_date','owner_id']::name[]) then
    failures := array_append(failures, 'nutrition_targets has no unique (owner_id, effective_date)');
  end if;
  passed := passed + 1;

  -- 9. The persisted food contract in the database carries the version the app and the guards read.
  if not exists (select 1 from private.contracts where name = 'food' and (schema::jsonb -> 'properties') ? 'version') then
    failures := array_append(failures, 'private.contracts food has no version property');
  end if;
  passed := passed + 1;

  -- 10. The command router names every food kind, so none falls through to "Unsupported operation".
  select p.prosrc into body from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'private' and p.proname = 'apply_member_operation';
  foreach fn in array kinds loop
    if body is null or position(quote_literal(fn) in body) = 0 then
      failures := array_append(failures, format('apply_member_operation does not route %s', fn));
    end if;
  end loop;
  passed := passed + 1;

  if cardinality(failures) > 0 then
    raise exception 'food guards failed: %', array_to_string(failures, '; ');
  end if;
  raise notice 'food guards: % groups of checks passed in SQL', passed;
end $$;
