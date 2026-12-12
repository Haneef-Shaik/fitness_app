-- G14.data standing SQL guards (run by scripts/backend/verify-catalogue-guards.mjs). The catalogue seed must already be loaded
-- (scripts/backend/replay-g14.mjs does that). Every probe that writes runs inside a sub-block that is rolled back, so nothing
-- is left behind; a probe that fails for the wrong reason fails the whole run. It states in one place what makes the licensed
-- food tables what they are: one table per source with its licence fixed by constraint, null for unknown, grams only, no photo
-- or density column, read-only for members.
do $$
declare
  failures text[] := '{}';
  passed integer := 0;
  r record;
  n integer;
  tables text[] := array['food_source_usda', 'food_source_off', 'food_catalogue_aliases'];
  base_usda jsonb := jsonb_build_object('id', '00000000-0000-4000-8000-0000000000a1', 'fdc_id', 999999991, 'dataset', 'sr_legacy_food',
    'name', 'Guard probe lentils', 'nutrients', '{"kcal":1,"protein":null,"carbs":0,"fat":null,"fibre":null}'::jsonb, 'portions', '[{"name":"1 cup","quantity":100,"unit":"g"}]'::jsonb,
    'selection_rule', 'pulses', 'review_rules', 'probe', 'source_version', '2018-04', 'source_url', 'https://fdc.nal.usda.gov/food-details/999999991/nutrients',
    'retrieved_on', '2026-12-12', 'source_checksum', repeat('a', 64), 'source', 'usda-fdc', 'licence', 'CC0-1.0', 'reference_quantity', 100,
    'reference_unit', 'g', 'review_sampled', false, 'created_at', '2026-12-12T00:00:00Z');
  base_off jsonb := jsonb_build_object('id', '00000000-0000-4000-8000-0000000000b1', 'barcode', '8909999999991', 'name', 'Guard probe dal',
    'nutrients', '{"kcal":1,"protein":null,"carbs":0,"fat":null,"fibre":null}'::jsonb, 'portions', '[]'::jsonb, 'review_rules', 'probe', 'source_version', '2026-12-12',
    'source_url', 'https://world.openfoodfacts.org/product/8909999999991', 'retrieved_on', '2026-12-12', 'source_checksum', repeat('b', 64), 'source', 'open-food-facts', 'licence', 'ODbL-1.0', 'contents_licence', 'DbCL-1.0',
    'brand', '', 'reference_quantity', 100, 'reference_unit', 'g', 'review_sampled', false, 'created_at', '2026-12-12T00:00:00Z');
  probe jsonb;
  label text;
begin
  -- 1. Row-level security on, no anonymous access of any kind, members hold SELECT and nothing else (TRUNCATE bypasses RLS).
  foreach label in array tables loop
    if not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname = label and c.relrowsecurity) then
      failures := array_append(failures, format('public.%s has no row level security (or is missing)', label));
      continue;
    end if;
    for r in select p.priv from pg_class c join pg_namespace s on s.oid = c.relnamespace
      cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
      where s.nspname = 'public' and c.relname = label and has_table_privilege('authenticated', c.oid, p.priv) loop
      failures := array_append(failures, format('authenticated holds %s on public.%s', r.priv, label));
    end loop;
    if exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname = label
        and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('anon', c.oid, 'INSERT') or has_table_privilege('anon', c.oid, 'UPDATE')
          or has_table_privilege('anon', c.oid, 'DELETE') or has_table_privilege('anon', c.oid, 'TRUNCATE'))) then
      failures := array_append(failures, format('anon can reach public.%s', label));
    end if;
    if not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname = label and has_table_privilege('authenticated', c.oid, 'SELECT')) then
      failures := array_append(failures, format('authenticated cannot read public.%s', label));
    end if;
  end loop;
  passed := passed + 1;

  -- 2. The only policy on each table is a SELECT policy for authenticated that asks private.member_active(), and none names a gym,
  --    staff, consent, sharing or assignment rule.
  for r in select tablename, policyname, cmd, roles::text as roles, qual from pg_policies where schemaname = 'public' and tablename = any (tables) loop
    if r.cmd <> 'SELECT' or r.roles <> '{authenticated}' or r.qual not like '%member_active()%' or r.qual ~* '(gym|staff|consent|shar|assign)' then
      failures := array_append(failures, format('policy %s on %s is not a plain member read (%s %s %s)', r.policyname, r.tablename, r.cmd, r.roles, r.qual));
    end if;
  end loop;
  select count(*) into n from pg_policies where schemaname = 'public' and tablename = any (tables);
  if n <> 3 then failures := array_append(failures, format('expected 3 policies on the catalogue tables, found %s', n)); end if;
  passed := passed + 1;

  -- 3. No photo, image, contributor or density column anywhere in the catalogue tables.
  for r in select table_name, column_name from information_schema.columns
    where table_schema = 'public' and table_name = any (tables) and column_name ~* '(image|photo|picture|creator|contributor|editor|density)' loop
    failures := array_append(failures, format('public.%s has a column %s (photos, contributors and densities are not stored)', r.table_name, r.column_name));
  end loop;
  passed := passed + 1;

  -- 4. Each source in its own table, its licence fixed by constraint; the sources are not merged into one table.
  for r in select * from (values ('food_source_usda', 'usda-fdc', 'CC0-1.0'), ('food_source_off', 'open-food-facts', 'ODbL-1.0')) v(tbl, src, lic) loop
    if not exists (select 1 from pg_constraint k where k.conrelid = format('public.%I', r.tbl)::regclass and k.contype = 'c'
        and pg_get_constraintdef(k.oid) like format('%%licence = ''%s''%%', r.lic)) then
      failures := array_append(failures, format('public.%s does not fix its licence to %s by a check constraint', r.tbl, r.lic));
    end if;
    if not exists (select 1 from pg_constraint k where k.conrelid = format('public.%I', r.tbl)::regclass and k.contype = 'c'
        and pg_get_constraintdef(k.oid) like format('%%source = ''%s''%%', r.src)) then
      failures := array_append(failures, format('public.%s does not fix its source to %s by a check constraint', r.tbl, r.src));
    end if;
    for label in select unnest(array['source', 'licence', 'source_version', 'source_url', 'retrieved_on', 'source_checksum']) loop
      if not exists (select 1 from pg_attribute a where a.attrelid = format('public.%I', r.tbl)::regclass and a.attname = label and a.attnotnull) then
        failures := array_append(failures, format('public.%s.%s is nullable (every record must carry it)', r.tbl, label));
      end if;
    end loop;
  end loop;
  select count(*) into n from information_schema.columns where table_schema = 'public' and table_name = 'food_catalogue_aliases' and column_name in ('nutrients', 'source_version', 'source_checksum');
  if n <> 0 then failures := array_append(failures, 'the alias table holds source data'); end if;
  passed := passed + 1;

  -- 5. The seed is loaded: at least 500 distinct records in total (by name and brand), every row inside its source's own table.
  select count(*) into n from (select lower(btrim(name)), lower(btrim(brand)) from public.food_source_off union select lower(btrim(name)), '' from public.food_source_usda) d;
  if n < 500 then failures := array_append(failures, format('only %s distinct catalogue records are loaded; at least 500 are required', n)); end if;
  if exists (select 1 from public.food_source_usda where licence <> 'CC0-1.0' or source <> 'usda-fdc') or exists (select 1 from public.food_source_off where licence <> 'ODbL-1.0' or source <> 'open-food-facts' or contents_licence <> 'DbCL-1.0') then
    failures := array_append(failures, 'a loaded row carries a licence or source that is not its table''s');
  end if;
  if exists (select 1 from public.food_catalogue_aliases a where (a.usda_id is not null and not exists (select 1 from public.food_source_usda u where u.id = a.usda_id))
      or (a.off_id is not null and not exists (select 1 from public.food_source_off o where o.id = a.off_id))) then
    failures := array_append(failures, 'an alias points at no record');
  end if;
  passed := passed + 1;

  -- 6. Constraints: a valid control row is accepted, and every corruption of it is refused with its own reason. Each probe is
  --    rolled back.
  for r in select * from (values
      ('usda', 'control', '{}'::jsonb, 'ok'),
      ('usda', 'ODbL on the USDA table', '{"licence":"ODbL-1.0"}', '23514'),
      ('usda', 'another source name', '{"source":"somewhere-else"}', '23514'),
      ('usda', 'missing fibre key', '{"nutrients":{"kcal":1,"protein":null,"carbs":0,"fat":null}}', '23514'),
      ('usda', 'negative protein', '{"nutrients":{"kcal":1,"protein":-1,"carbs":0,"fat":null,"fibre":null}}', '23514'),
      ('usda', 'a blank string for a nutrient', '{"nutrients":{"kcal":1,"protein":"","carbs":0,"fat":null,"fibre":null}}', '23514'),
      ('usda', 'kcal above 900 per 100 g', '{"nutrients":{"kcal":901,"protein":null,"carbs":0,"fat":null,"fibre":null}}', '23514'),
      ('usda', 'protein above 100 g per 100 g', '{"nutrients":{"kcal":1,"protein":100.5,"carbs":0,"fat":null,"fibre":null}}', '23514'),
      ('usda', 'a stated zero and a nutrient at the ceiling', '{"nutrients":{"kcal":900,"protein":100,"carbs":0,"fat":0,"fibre":null}}', 'ok'),
      ('usda', 'a nutrient list that is not an object', '{"nutrients":[]}', '23514'),
      ('usda', 'a portion that is not an object', '{"portions":[1]}', '23514'),
      ('usda', 'a control character in the name', '{"name":"Dal\ntadka"}', '23514'),
      ('usda', 'a density key', '{"nutrients":{"kcal":1,"protein":null,"carbs":0,"fat":null,"fibre":null,"density":1}}', '23514'),
      ('usda', 'a millilitre portion', '{"portions":[{"name":"1 cup","quantity":240,"unit":"ml"}]}', '23514'),
      ('usda', 'a zero-weight portion', '{"portions":[{"name":"1 cup","quantity":0,"unit":"g"}]}', '23514'),
      ('usda', 'a millilitre reference unit', '{"reference_unit":"ml"}', '23514'),
      ('usda', 'a reference quantity of 1', '{"reference_quantity":1}', '23514'),
      ('usda', 'no source version', '{"source_version":null}', '23502'),
      ('usda', 'no checksum', '{"source_checksum":null}', '23502'),
      ('usda', 'a malformed checksum', '{"source_checksum":"abc"}', '23514'),
      ('usda', 'a URL off the FDC host', '{"source_url":"https://example.com/x"}', '23514'),
      ('off', 'control', '{}', 'ok'),
      ('off', 'CC0 on the OFF table', '{"licence":"CC0-1.0"}', '23514'),
      ('off', 'a different contents licence', '{"contents_licence":"CC-BY-4.0"}', '23514'),
      ('off', 'a control character in the brand', '{"brand":"Acme\u0007"}', '23514'),
      ('off', 'a bad barcode', '{"barcode":"abc"}', '23514'),
      ('off', 'an image-host URL', '{"source_url":"https://images.openfoodfacts.org/x.jpg"}', '23514'),
      ('off', 'no retrieval date', '{"retrieved_on":null}', '23502')
    ) v(kind, why, patch, outcome) loop
    probe := (case when r.kind = 'usda' then base_usda else base_off end) || r.patch;
    begin
      if r.kind = 'usda' then
        insert into public.food_source_usda select * from jsonb_populate_record(null::public.food_source_usda, probe);
      else
        insert into public.food_source_off select * from jsonb_populate_record(null::public.food_source_off, probe);
      end if;
      if r.outcome <> 'ok' then failures := array_append(failures, format('%s: accepted (%s)', r.kind, r.why)); end if;
      raise exception 'probe rolled back' using errcode = 'P0001';
    exception
      when sqlstate 'P0001' then null;
      when check_violation then
        if r.outcome <> '23514' then failures := array_append(failures, format('%s: %s refused for the wrong reason (check violation, expected %s)', r.kind, r.why, r.outcome)); end if;
      when not_null_violation then
        if r.outcome <> '23502' then failures := array_append(failures, format('%s: %s refused for the wrong reason (not null, expected %s)', r.kind, r.why, r.outcome)); end if;
    end;
  end loop;
  begin
    insert into public.food_source_usda select * from jsonb_populate_record(null::public.food_source_usda, base_usda);
    insert into public.food_catalogue_aliases(usda_id, off_id, language, alias) values (null, null, 'en', 'orphan');
    failures := array_append(failures, 'an alias with no record was accepted');
    raise exception 'probe rolled back' using errcode = 'P0001';
  exception when sqlstate 'P0001' then null; when check_violation then null; end;
  begin
    insert into public.food_source_usda select * from jsonb_populate_record(null::public.food_source_usda, base_usda);
    insert into public.food_catalogue_aliases(usda_id, language, alias) values ('00000000-0000-4000-8000-0000000000a1', 'en', 'Probe');
    insert into public.food_catalogue_aliases(usda_id, language, alias) values ('00000000-0000-4000-8000-0000000000a1', 'en', 'probe');
    failures := array_append(failures, 'a repeated alias (any letter case) was accepted');
    raise exception 'probe rolled back' using errcode = 'P0001';
  exception when sqlstate 'P0001' then null; when unique_violation then null; end;
  begin
    insert into public.food_source_usda select * from jsonb_populate_record(null::public.food_source_usda, base_usda);
    insert into public.food_source_off select * from jsonb_populate_record(null::public.food_source_off, base_off);
    insert into public.food_catalogue_aliases(usda_id, off_id, language, alias) values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 'en', 'both');
    failures := array_append(failures, 'an alias pointing at two records was accepted');
    raise exception 'probe rolled back' using errcode = 'P0001';
  exception when sqlstate 'P0001' then null; when check_violation then null; end;
  passed := passed + 1;

  -- 7. The search function: invoker rights, fixed search_path, stable, executable by members only.
  select p.prosecdef, p.provolatile, p.proconfig into r from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'search_catalogue_v1';
  if not found then
    failures := array_append(failures, 'public.search_catalogue_v1 is missing');
  else
    if r.prosecdef then failures := array_append(failures, 'search_catalogue_v1 is security definer'); end if;
    if r.provolatile <> 's' then failures := array_append(failures, 'search_catalogue_v1 is not stable'); end if;
    if not (r.proconfig @> array['search_path=""']) then failures := array_append(failures, 'search_catalogue_v1 has no fixed search_path'); end if;
  end if;
  if has_function_privilege('anon', 'public.search_catalogue_v1(text, integer)', 'EXECUTE') then failures := array_append(failures, 'anon can execute search_catalogue_v1'); end if;
  if has_function_privilege('public', 'public.search_catalogue_v1(text, integer)', 'EXECUTE') then failures := array_append(failures, 'PUBLIC can execute search_catalogue_v1'); end if;
  if not has_function_privilege('authenticated', 'public.search_catalogue_v1(text, integer)', 'EXECUTE') then failures := array_append(failures, 'authenticated cannot execute search_catalogue_v1'); end if;
  if has_function_privilege('authenticated', 'private.catalogue_nutrients_valid(jsonb)', 'EXECUTE') or has_function_privilege('anon', 'private.catalogue_portions_valid(jsonb)', 'EXECUTE') then
    failures := array_append(failures, 'a catalogue check function is executable by a member or anon');
  end if;
  passed := passed + 1;

  if cardinality(failures) > 0 then
    raise exception 'catalogue guards failed: %', array_to_string(failures, '; ');
  end if;
  raise notice 'catalogue guards: % groups of checks passed in SQL', passed;
end $$;
