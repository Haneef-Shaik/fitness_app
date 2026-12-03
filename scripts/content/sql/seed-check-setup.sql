-- CT-1 seed check, part 1 of 3 (scripts/content/verify-seed.mjs). The command wraps every part in one transaction
-- that always ends in rollback, so nothing here is ever kept. A synthetic member (never a real account, no real
-- address) gets private rows, including an exercise that shares a catalogue name. Then every exercise row that
-- exists before the seed, and a row digest of every other public table, are snapshotted for part 3.
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values ('c7100000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'ct1-seed-check@example.invalid', now(), now(), now());
insert into public.profiles (id, display_name, date_of_birth, terms_version, privacy_version)
values ('c7100000-0000-4000-8000-0000000000a1', 'CT-1 seed check', date '1990-01-01', 'ct1-seed-check', 'ct1-seed-check');
insert into public.exercises (id, version, owner_id, name, logging_type, load_basis, multiplier, equipment, primary_muscles, instructions, source)
values ('c7100000-0000-4000-8000-0000000000b1', 1, 'c7100000-0000-4000-8000-0000000000a1', 'Barbell back squat', 'resistance', 'total', 1,
  'Barbell', array['Quadriceps'], 'A member''s own exercise that shares a catalogue name.', 'member');
insert into public.programmes (id, owner_id, name, description, days)
values ('c7100000-0000-4000-8000-0000000000c1', 'c7100000-0000-4000-8000-0000000000a1', 'Synthetic plan', 'CT-1 seed check', '[]'::jsonb);
create temporary table ct1_exercises_before on commit drop as
  select e.id, e.version, row_to_json(e)::text as row_text from public.exercises e;
create temporary table ct1_tables_before on commit drop as
  select c.relname::text as tbl,
    (xpath('/row/d/text()', query_to_xml(format('select count(*) || %L || md5(coalesce(string_agg(t::text, %L order by t::text), %L)) as d from public.%I t', ':', ',', '', c.relname), false, true, '')))[1]::text as digest
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> 'exercises';
