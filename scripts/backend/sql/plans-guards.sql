-- MB-2 standing SQL guards (run by scripts/backend/verify-plans-guards.mjs). Catalogue reads only: nothing here changes data,
-- so it is safe on any local stack. It states, in one place, the access shape of every table and function the training
-- backend owns, so a later migration that loosens one of them fails here by name.
do $$
declare
  failures text[] := '{}';
  passed integer := 0;
  t text;
  r record;
  plan_tables text[] := array['exercises','programmes','schedule_occurrences','programme_schedules','programme_revisions','mutation_outcomes','workout_sessions','performed_sets','workout_revisions'];
  owner_tables text[] := array['programmes','schedule_occurrences','programme_schedules','programme_revisions','mutation_outcomes','workout_sessions','performed_sets','workout_revisions','exercises'];
  no_write_tables text[] := array['programmes','schedule_occurrences','programme_schedules','programme_revisions','mutation_outcomes','workout_sessions','performed_sets','workout_revisions'];
  read_rpcs text[] := array['search_exercises_v1','list_programmes_v1','schedule_v1','occurrence_options_v1'];
  guard_triggers text[] := array['guard_exercise_version','guard_occurrence_transition','guard_session_start','snapshot_programme_revision','guard_programme_revision'];
  fn text;
  n integer;

begin
  -- 1. Every table in public has row-level security on.
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity loop
    failures := array_append(failures, format('table public.%s has no row level security', r.relname));
  end loop;
  passed := passed + 1;

  -- 2. The anonymous role holds no privilege on any public table except reading published notice versions.
  for r in select table_name, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon' and not (table_name = 'notice_versions' and privilege_type = 'SELECT') loop
    failures := array_append(failures, format('anon holds %s on public.%s', r.privilege_type, r.table_name));
  end loop;
  passed := passed + 1;

  -- 3. A signed-in member never holds TRUNCATE, REFERENCES or TRIGGER (TRUNCATE bypasses row-level security), nor DELETE,
  --    on any public table.
  for r in select table_name, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER','DELETE') loop
    failures := array_append(failures, format('authenticated holds %s on public.%s', r.privilege_type, r.table_name));
  end loop;
  -- information_schema lists only grants visible to the current role; the privilege functions ask the catalogue itself, and
  -- also see what authenticated inherits from PUBLIC.
  for r in select c.relname, p.priv from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('TRUNCATE'),('REFERENCES'),('TRIGGER'),('DELETE')) p(priv)
    where n.nspname = 'public' and c.relkind in ('r','p') and has_table_privilege('authenticated', c.oid, p.priv) loop
    failures := array_append(failures, format('authenticated holds %s on public.%s (catalogue)', r.priv, r.relname));
  end loop;
  for r in select c.relname, p.priv from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('INSERT'),('UPDATE')) p(priv)
    where n.nspname = 'public' and c.relname = any (no_write_tables) and has_table_privilege('authenticated', c.oid, p.priv) loop
    failures := array_append(failures, format('authenticated holds %s on public.%s (catalogue)', r.priv, r.relname));
  end loop;
  passed := passed + 1;

  -- 4. The training tables are written by commands only: members hold no INSERT or UPDATE on them. Exercises keep INSERT
  --    (the custom-exercise screen, guarded by trigger) but no UPDATE.
  foreach t in array no_write_tables loop
    for r in select privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and table_name = t and grantee = 'authenticated' and privilege_type in ('INSERT','UPDATE') loop
      failures := array_append(failures, format('authenticated holds %s on public.%s', r.privilege_type, t));
    end loop;
    if exists (select 1 from information_schema.column_privileges where table_schema = 'public' and table_name = t
        and grantee = 'authenticated' and privilege_type in ('INSERT','UPDATE')) then
      failures := array_append(failures, format('authenticated holds a column INSERT or UPDATE on public.%s', t));
    end if;
  end loop;
  if exists (select 1 from information_schema.column_privileges where table_schema = 'public' and table_name = 'exercises'
      and grantee = 'authenticated' and privilege_type = 'UPDATE') then
    failures := array_append(failures, 'authenticated can update public.exercises');
  end if;
  if not has_table_privilege('authenticated', 'public.exercises', 'INSERT') then
    failures := array_append(failures, 'authenticated lost INSERT on public.exercises (the custom-exercise screen)');
  end if;
  passed := passed + 1;

  -- 5. Every training table has a SELECT policy for signed-in members that names the owner and the live-session check, and
  --    no policy that lets any other role read it (a policy for anon, or a member policy that is not owner-scoped).
  foreach t in array owner_tables loop
    select count(*) into n from pg_policies where schemaname = 'public' and tablename = t and cmd = 'SELECT';
    if n = 0 then failures := array_append(failures, format('public.%s has no SELECT policy', t)); end if;
    for r in select policyname, roles, qual from pg_policies where schemaname = 'public' and tablename = t loop
      if r.roles && array['anon'::name, 'public'::name] then
        failures := array_append(failures, format('policy %s on public.%s applies to anon or public', r.policyname, t));
      end if;
      if t <> 'exercises' and (r.qual is null or r.qual not like '%owner_id%' or r.qual not like '%member_active%') then
        failures := array_append(failures, format('policy %s on public.%s does not require the owner and a live session', r.policyname, t));
      end if;
      -- A staff, consent or sharing path would show up as an OR branch or a reference to a gym table or role (PRD 16.1).
      if t <> 'exercises' and r.qual ~* '(\mor\M|gym|staff|consent|shar|trainer|assign)' then
        failures := array_append(failures, format('policy %s on public.%s has an OR branch or names a gym, staff, consent or sharing rule: %s', r.policyname, t, r.qual));
      end if;
      if t = 'exercises' and r.qual ~* '(gym|staff|consent|shar|trainer|assign)' then
        failures := array_append(failures, format('policy %s on public.exercises names a gym, staff, consent or sharing rule: %s', r.policyname, r.qual));
      end if;
    end loop;
  end loop;
  -- exercises: the catalogue (no owner) is readable by every live member; a custom exercise only by its owner.
  for r in select policyname, qual from pg_policies where schemaname = 'public' and tablename = 'exercises' and cmd = 'SELECT' loop
    if r.qual is null or r.qual not like '%member_active%' or r.qual not like '%owner_id%' then
      failures := array_append(failures, format('policy %s on public.exercises is not scoped to the owner and a live session', r.policyname));
    end if;
  end loop;
  passed := passed + 1;

  -- 6. The RPC entry points: executable by signed-in members, never by anon or PUBLIC; every function in private has no
  --    execute for anon or PUBLIC.
  foreach fn in array read_rpcs || array['apply_operation_v1','schedule_programme_v1','refresh_schedules_v1'] loop
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = fn;
    if n = 0 then failures := array_append(failures, format('public.%s is missing', fn)); continue; end if;
    for r in select p.oid, p.prosecdef from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = fn loop
      if not has_function_privilege('authenticated', r.oid, 'execute') then failures := array_append(failures, format('authenticated cannot execute public.%s', fn)); end if;
      if has_function_privilege('anon', r.oid, 'execute') then failures := array_append(failures, format('anon can execute public.%s', fn)); end if;
      if r.prosecdef then failures := array_append(failures, format('public.%s is security definer, but the public wrapper must be an invoker', fn)); end if;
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

  -- 7. Every private security-definer function has a fixed, empty search_path.
  for r in select s.nspname, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname in ('public','private') and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c in ('search_path=""', 'search_path=')) loop
    failures := array_append(failures, format('%s.%s is security definer without search_path = ''''', r.nspname, r.proname));
  end loop;
  passed := passed + 1;

  -- 8. The write guards exist and are enabled.
  foreach t in array guard_triggers loop
    select count(*) into n from pg_trigger where tgname = t and not tgisinternal and tgenabled = 'O';
    if n = 0 then failures := array_append(failures, format('trigger %s is missing or disabled', t)); end if;
  end loop;
  passed := passed + 1;

  -- 9. Integrity the guards rely on: one owner per exercise id is enforced by a trigger (the primary key alone is not
  --    enough), the one-completed-session-per-occurrence index exists, and a programme has one snapshot per version.
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'one_completed_occurrence') then
    failures := array_append(failures, 'index one_completed_occurrence is missing');
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'occurrence_identity') then
    failures := array_append(failures, 'index occurrence_identity is missing');
  end if;
  if not exists (select 1 from pg_constraint c join pg_class t2 on t2.oid = c.conrelid
      where t2.relname = 'programme_revisions' and c.contype = 'u'
        and (select array_agg(a.attname order by a.attname) from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) = array['programme_id','version']::name[]) then
    failures := array_append(failures, 'programme_revisions has no unique (programme_id, version)');
  end if;
  passed := passed + 1;

  if cardinality(failures) > 0 then
    raise exception 'plans guards failed: %', array_to_string(failures, '; ');
  end if;
  raise notice 'plans guards: % groups of checks passed in SQL', passed;
end $$;
