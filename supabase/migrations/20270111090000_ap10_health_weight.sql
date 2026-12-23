-- AP-10: body weight from Health Connect and Apple Health (PRD 24, health and wearables).
--
-- A body entry that came from a health app keeps where it came from: the source, the health store's id for the record and
-- the app that recorded it. A member has at most one entry per source and external id, soft-deleted ones included, so a
-- second sync, a second phone or a lost reply never adds it twice and never brings back one the member deleted.
-- body.save takes the three keys on a create only; an edit keeps what is stored. The operation router is unchanged.
-- Health values stay where body entries already are: owner-only, with no gym or staff branch (PRD 16.1). The account
-- export takes whole rows, so the new columns are in it, and erasure removes them with the row.

alter table public.body_entries
  add column source text,
  add column external_id text,
  add column source_app text,
  add constraint body_entries_source_check check (source in ('health_connect', 'apple_health')),
  add constraint body_entries_provenance_check check ((source is null) = (external_id is null) and (source is not null or source_app is null)),
  add constraint body_entries_external_id_check check (length(external_id) between 1 and 200),
  add constraint body_entries_source_app_check check (length(source_app) <= 200);

create unique index body_entries_external_uq on public.body_entries(owner_id, source, external_id) where source is not null;

-- MB-6's body.save (20261214090100), with the provenance keys. Grants are kept by create or replace.
create or replace function private.body_save(p_uid uuid, p_oid uuid, p_eid uuid, p_base integer, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  stored public.body_entries; measured timestamptz; tz text; weight numeric; fat numeric; meas jsonb; note text; k text; v jsonb;
  src text; ext text; app text;
begin
  if exists (select 1 from jsonb_object_keys(p) as x(k)
             where x.k not in ('measuredAt', 'timezone', 'weightKg', 'bodyFat', 'measurements', 'notes', 'source', 'externalId', 'sourceApp')) then
    raise exception 'Invalid body entry' using errcode = '22023';
  end if;
  if p ?| array['source', 'externalId', 'sourceApp'] then
    if p_base <> 0 then raise exception 'Where an entry came from cannot be changed' using errcode = '22023'; end if;
    if jsonb_typeof(p -> 'source') is distinct from 'string' or (p ->> 'source') not in ('health_connect', 'apple_health') then
      raise exception 'Invalid source' using errcode = '22023';
    end if;
    if jsonb_typeof(p -> 'externalId') is distinct from 'string' or length(p ->> 'externalId') not between 1 and 200 then
      raise exception 'Invalid external id' using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(p -> 'sourceApp'), 'null') not in ('string', 'null') or length(p ->> 'sourceApp') > 200 then
      raise exception 'Invalid source app' using errcode = '22023';
    end if;
    src := p ->> 'source'; ext := p ->> 'externalId'; app := p ->> 'sourceApp';
  end if;
  measured := private.member_instant(p -> 'measuredAt', 'measurement time');
  if measured > now() + interval '5 minutes' then raise exception 'The measurement time is in the future' using errcode = '22023'; end if;
  tz := p ->> 'timezone';
  if jsonb_typeof(p -> 'timezone') is distinct from 'string' or not exists (select 1 from pg_timezone_names where name = tz) then
    raise exception 'Invalid time zone' using errcode = '22023';
  end if;
  weight := private.member_number(p -> 'weightKg', 'weight');
  fat := private.member_number(p -> 'bodyFat', 'body fat');
  -- PRD 11.1: weight above 0 to 500 kg, length above 0 to 500 cm, body fat 0 to 100 %.
  if weight is not null and (weight <= 0 or weight > 500) then raise exception 'Weight must be above 0 and at most 500 kg' using errcode = '22023'; end if;
  if fat is not null and (fat < 0 or fat > 100) then raise exception 'Body fat must be from 0 to 100 %%' using errcode = '22023'; end if;
  -- The health sync brings weight only (AP-10); an import without one is not an import.
  if src is not null and weight is null then raise exception 'An imported entry needs a weight' using errcode = '22023'; end if;
  meas := coalesce(nullif(p -> 'measurements', 'null'::jsonb), '{}'::jsonb);
  if jsonb_typeof(meas) <> 'object' or (select count(*) from jsonb_object_keys(meas)) > 20 then raise exception 'Invalid measurements' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(meas) loop
    if k !~ '^[a-z][a-z0-9_]{0,39}$' or jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <= 0 or (v #>> '{}')::numeric > 500 then
      raise exception 'Measurements must be above 0 and at most 500' using errcode = '22023';
    end if;
  end loop;
  if p ? 'notes' and jsonb_typeof(p -> 'notes') is distinct from 'string' then raise exception 'Invalid notes' using errcode = '22023'; end if;
  note := coalesce(p ->> 'notes', '');
  if length(note) > 2000 then raise exception 'Notes are limited to 2,000 characters' using errcode = '22023'; end if;
  if weight is null and fat is null and meas = '{}'::jsonb and btrim(note) = '' then
    raise exception 'Enter a measurement or a note' using errcode = '22023';
  end if;

  if p_base = 0 then
    -- Already imported (or imported and then deleted): answer with that entry and write nothing. apply_body_goal_operation
    -- holds the member's advisory lock, so two syncs cannot both pass this; the unique index backs it up.
    if src is not null then
      select * into stored from public.body_entries where owner_id = p_uid and source = src and external_id = ext;
      if found then return jsonb_build_object('id', stored.id, 'revision', stored.revision, 'duplicate', true); end if;
    end if;
    if exists (select 1 from public.body_entries where id = p_eid) then raise exception 'Body entry already exists' using errcode = '40001'; end if;
    insert into public.body_entries(id, owner_id, measured_at, local_date, timezone, weight_kg, body_fat, measurements, notes, revision,
        source, external_id, source_app)
      values (p_eid, p_uid, measured, (measured at time zone tz)::date, tz, weight, fat, meas, note, 1, src, ext, app);
    return jsonb_build_object('id', p_eid, 'revision', 1);
  end if;
  select * into stored from public.body_entries where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Body entry not found' using errcode = '42501'; end if;
  if stored.revision <> p_base then raise exception 'Body entry changed; review the current version' using errcode = '40001'; end if;
  if stored.deleted_at is not null then raise exception 'A deleted body entry cannot be edited' using errcode = '40001'; end if;
  insert into public.body_entry_revisions(body_entry_id, revision, owner_id, operation_id, snapshot)
    values (p_eid, stored.revision, p_uid, p_oid, to_jsonb(stored));
  update public.body_entries set measured_at = measured, local_date = (measured at time zone tz)::date, timezone = tz, weight_kg = weight,
    body_fat = fat, measurements = meas, notes = note, revision = stored.revision + 1, updated_at = now() where id = p_eid;
  return jsonb_build_object('id', p_eid, 'revision', stored.revision + 1);
end $$;
