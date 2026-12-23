-- AP-5 follow-up: a save of 400 imported meals ran into the API role's 8 s statement timeout on the hosted replay.
-- private.validate_member_record looked every row's zone up in pg_timezone_names, a view that reads the server's zone files
-- on each query (about 6 ms here), so that lookup was 2.4 s of a 2.4 s insert. The names are now held in a table.
--
-- The table starts as exactly the names PostgreSQL lists. A name it lacks is still looked up in the view, so a zone the
-- server gains later is accepted without another migration; only a refused or new name pays for that read. A name a later
-- tzdata update removed would stay in the table; `at time zone` still refuses one it cannot read.

create table private.time_zone_names (name text primary key);
alter table private.time_zone_names enable row level security;
revoke all on table private.time_zone_names from public, anon, authenticated;
insert into private.time_zone_names select name from pg_catalog.pg_timezone_names;

create function private.is_time_zone(p_name text) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from private.time_zone_names where name = p_name) then return true; end if;
  return exists (select 1 from pg_catalog.pg_timezone_names where name = p_name);
end $$;
revoke all on function private.is_time_zone(text) from public, anon, authenticated;

-- As in 20261017164445, with the two zone lookups through private.is_time_zone.
create or replace function private.validate_member_record() returns trigger language plpgsql security definer set search_path='' as $$
declare items jsonb; ex jsonb; current_ex public.exercises;
begin
 if tg_table_name='programmes' then
  perform private.assert_contract('days',new.days);
  if exists(select 1 from jsonb_array_elements(new.days) d cross join lateral jsonb_array_elements(d->'exercises') p where (p->>'repsMin')::integer>(p->>'repsMax')::integer) then raise exception 'Invalid rep range' using errcode='22023'; end if;
  if (select count(*)<>count(distinct d->>'id') from jsonb_array_elements(new.days) d) or
    exists(select 1 from jsonb_array_elements(new.days) d where (select count(*)<>count(distinct p->>'id') from jsonb_array_elements(d->'exercises') p)) then raise exception 'Duplicate plan identifiers' using errcode='22023'; end if;
 elsif tg_table_name='workout_sessions' then
  perform private.assert_contract('instances',new.instances);
  if not private.is_time_zone(new.timezone) or (new.started_at at time zone new.timezone)::date<>new.local_date then raise exception 'Workout date does not match time zone' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(new.pauses) p where (p->>'endedAt')::timestamptz<(p->>'startedAt')::timestamptz) then raise exception 'Invalid pause interval' using errcode='22023'; end if;
  if (select count(*)<>count(distinct d->>'id') from jsonb_array_elements(new.instances) d) then raise exception 'Duplicate exercise instances' using errcode='22023'; end if;
 elsif tg_table_name='foods' then
  perform private.assert_contract('nutrients',new.nutrients);
 elsif tg_table_name='body_entries' then
  perform private.assert_contract('measurements',new.measurements);
 end if;
 if tg_table_name in ('meal_items','body_entries') then
  if not private.is_time_zone(new.timezone) then raise exception 'Invalid timezone' using errcode='22023'; end if;
  if tg_table_name='meal_items' then
   if (new.consumed_at at time zone new.timezone)::date<>new.local_date then raise exception 'Meal date does not match timestamp' using errcode='22023'; end if;
   if new.food_id is not null and not exists(select 1 from public.foods where id=new.food_id and (owner_id is null or owner_id=new.owner_id)) then raise exception 'Food unavailable' using errcode='42501'; end if;
  elsif (new.measured_at at time zone new.timezone)::date<>new.local_date then raise exception 'Measurement date does not match timestamp' using errcode='22023'; end if;
 end if;
 if tg_table_name in ('programmes','workout_sessions') then
  if tg_table_name='programmes' then select coalesce(jsonb_agg(p),'[]') into items from jsonb_array_elements(new.days) d cross join lateral jsonb_array_elements(d->'exercises') p;
  else items:=new.instances; end if;
  for ex in select p->'exercise' from jsonb_array_elements(items) p loop
   select * into current_ex from public.exercises where id=(ex->>'id')::uuid and version=(ex->>'version')::integer and (owner_id is null or owner_id=new.owner_id);
   if not found or current_ex.logging_type<>ex->>'type' or current_ex.load_basis<>ex->>'loadBasis' or current_ex.multiplier<>(ex->>'multiplier')::integer then raise exception 'Exercise snapshot unavailable or logging basis changed' using errcode='22023'; end if;
  end loop;
 end if;
 return new;
end $$;

-- import_history looks for a meal at the same moment for every new row. Without this index each row read the member's whole
-- diary: 2,000 rows against 30,000 meals took 4.9 s here.
create index meal_items_time_idx on public.meal_items(owner_id, consumed_at);
