-- MB-5 (PRD 9.1-9.3; AC15 food part, AC18): the tables and write guards under the food diary, before any command uses them.
--  * foods: a version column and food_revisions, one append-only snapshot per version, so an edit never alters what a logged
--    meal used. Members create and change foods by command only.
--  * recipes and recipe_revisions: the same, with per-serving values stored beside the ingredient snapshots.
--  * food_favourites: one row per member and subject.
--  * meal_items: the exact food or recipe version a meal used (foreign keys into the revisions), the household portion
--    and the copy provenance. Its own nutrient columns remain the snapshot: nothing recomputes them later.
--  * nutrition_targets: a revision counter and the method (manual or estimate).
-- Every write by a signed-in member is a command now: direct INSERT and UPDATE are revoked and their policies dropped.
-- Every function here is revoked from PUBLIC, anon and authenticated: new functions are executable by PUBLIC by default.
-- Gym staff reach none of this: every policy names the owner and the live-session check, with no gym, staff, consent or
-- sharing branch (PRD 16.1).

-- ---------------------------------------------------------------- foods and their revisions
alter table public.foods add column version integer not null default 1 check (version > 0);

create table public.food_revisions (
  food_id uuid not null references public.foods(id),
  version integer not null check (version > 0),
  owner_id uuid references public.profiles(id),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now(),
  primary key (food_id, version)
);
create index food_revisions_owner_idx on public.food_revisions(owner_id);
alter table public.food_revisions enable row level security;
revoke all on public.food_revisions from public, anon, authenticated;
grant select on public.food_revisions to authenticated;
-- The catalogue (no owner) is readable by every live member; a custom food's revisions only by its owner.
create policy food_revisions_read on public.food_revisions for select to authenticated
  using ((owner_id is null or owner_id = (select auth.uid())) and (select private.member_active()));

create function private.snapshot_food_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- One snapshot per version, kept as first written: archiving or restoring at the same version adds none.
  insert into public.food_revisions(food_id, version, owner_id, snapshot)
  values (new.id, new.version, new.owner_id, to_jsonb(new))
  on conflict (food_id, version) do nothing;
  return new;
end $$;
revoke all on function private.snapshot_food_revision() from public, anon, authenticated;
create trigger snapshot_food_revision after insert or update on public.foods
  for each row execute function private.snapshot_food_revision();
insert into public.food_revisions(food_id, version, owner_id, snapshot)
  select id, version, owner_id, to_jsonb(f) from public.foods f on conflict (food_id, version) do nothing;

create function private.guard_food_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Food revisions are append-only' using errcode = '42501';
end $$;
revoke all on function private.guard_food_revision() from public, anon, authenticated;
create trigger guard_food_revision before update on public.food_revisions
  for each row execute function private.guard_food_revision();

-- A food starts at version 1, belongs to one owner for good, and a member food changes content only by moving to the next
-- version; archiving or restoring does not change the version. The catalogue (owner null) is maintained by migrations and the
-- seed, which may refresh a row.
create function private.guard_food_version() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.version <> 1 then raise exception 'A new food starts at version 1' using errcode = '40001'; end if;
    return new;
  end if;
  if new.id <> old.id or new.owner_id is distinct from old.owner_id then
    raise exception 'A food keeps its identity and owner' using errcode = '42501';
  end if;
  if old.owner_id is null then return new; end if;
  if (to_jsonb(new) - 'archived' - 'version') is distinct from (to_jsonb(old) - 'archived' - 'version') then
    if new.version <> old.version + 1 then
      raise exception 'Food versions are immutable; save a new version' using errcode = '42501';
    end if;
  elsif new.version <> old.version then
    raise exception 'A food version changes only with its content' using errcode = '40001';
  end if;
  return new;
end $$;
revoke all on function private.guard_food_version() from public, anon, authenticated;
create trigger guard_food_version before insert or update on public.foods
  for each row execute function private.guard_food_version();

-- Foods are written by command: no direct INSERT or UPDATE, and no policy for them.
revoke insert, update on public.foods from authenticated;
drop policy if exists foods_insert on public.foods;
drop policy if exists foods_update on public.foods;

-- ---------------------------------------------------------------- recipes and their revisions
create table public.recipes (
  id uuid primary key,
  owner_id uuid not null references public.profiles(id),
  version integer not null default 1 check (version > 0),
  name text not null check (length(btrim(name)) between 1 and 100),
  yield_servings numeric not null check (yield_servings > 0 and yield_servings <= 1000),
  cooked_yield jsonb check (cooked_yield is null or jsonb_typeof(cooked_yield) = 'object'),
  ingredients jsonb not null check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) between 1 and 100),
  -- Per serving; a value any ingredient lacks is null (unknown), never a quiet partial sum.
  nutrients jsonb not null check (jsonb_typeof(nutrients) = 'object'),
  incomplete boolean not null,
  notes text not null default '' check (length(notes) <= 2000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index recipes_owner_idx on public.recipes(owner_id);
alter table public.recipes enable row level security;
revoke all on public.recipes from public, anon, authenticated;
grant select on public.recipes to authenticated;
create policy recipes_read on public.recipes for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.member_active()));

create table public.recipe_revisions (
  recipe_id uuid not null references public.recipes(id),
  version integer not null check (version > 0),
  owner_id uuid not null references public.profiles(id),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now(),
  primary key (recipe_id, version)
);
create index recipe_revisions_owner_idx on public.recipe_revisions(owner_id);
alter table public.recipe_revisions enable row level security;
revoke all on public.recipe_revisions from public, anon, authenticated;
grant select on public.recipe_revisions to authenticated;
create policy recipe_revisions_read on public.recipe_revisions for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.member_active()));

create function private.snapshot_recipe_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.recipe_revisions(recipe_id, version, owner_id, snapshot)
  values (new.id, new.version, new.owner_id, to_jsonb(new))
  on conflict (recipe_id, version) do nothing;
  return new;
end $$;
revoke all on function private.snapshot_recipe_revision() from public, anon, authenticated;
create trigger snapshot_recipe_revision after insert or update on public.recipes
  for each row execute function private.snapshot_recipe_revision();

create function private.guard_recipe_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Recipe revisions are append-only' using errcode = '42501';
end $$;
revoke all on function private.guard_recipe_revision() from public, anon, authenticated;
create trigger guard_recipe_revision before update on public.recipe_revisions
  for each row execute function private.guard_recipe_revision();

-- ---------------------------------------------------------------- favourites
create table public.food_favourites (
  owner_id uuid not null references public.profiles(id),
  kind text not null check (kind in ('food', 'recipe')),
  subject_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, kind, subject_id)
);
alter table public.food_favourites enable row level security;
revoke all on public.food_favourites from public, anon, authenticated;
grant select on public.food_favourites to authenticated;
create policy food_favourites_read on public.food_favourites for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.member_active()));

-- ---------------------------------------------------------------- meal items name the version they used
alter table public.meal_items
  add column food_version integer,
  add column recipe_id uuid,
  add column recipe_version integer,
  add column portion jsonb check (portion is null or jsonb_typeof(portion) = 'object'),
  add column copied_from uuid;
update public.meal_items m set food_version = f.version from public.foods f where f.id = m.food_id and m.food_version is null;
alter table public.meal_items
  add constraint meal_items_food_revision foreign key (food_id, food_version) references public.food_revisions(food_id, version),
  add constraint meal_items_recipe_revision foreign key (recipe_id, recipe_version) references public.recipe_revisions(recipe_id, version),
  add constraint meal_items_one_source check (not (food_id is not null and recipe_id is not null)),
  add constraint meal_items_food_has_version check ((food_id is null) = (food_version is null)),
  add constraint meal_items_recipe_has_version check ((recipe_id is null) = (recipe_version is null));
create index meal_items_day_idx on public.meal_items(owner_id, local_date);

-- A meal's source never changes, a recipe is the owner's own, and a new item starts at revision 1.
create function private.guard_meal_item() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.owner_id <> old.owner_id or new.food_id is distinct from old.food_id
       or new.recipe_id is distinct from old.recipe_id or new.copied_from is distinct from old.copied_from then
      raise exception 'A meal item keeps its identity, owner, source and provenance' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.revision <> 1 then raise exception 'A new meal item starts at revision 1' using errcode = '22023'; end if;
  if new.recipe_id is not null and not exists (
      select 1 from public.recipe_revisions r where r.recipe_id = new.recipe_id and r.version = new.recipe_version and r.owner_id = new.owner_id) then
    raise exception 'Recipe unavailable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guard_meal_item() from public, anon, authenticated;
create trigger guard_meal_item before insert or update on public.meal_items
  for each row execute function private.guard_meal_item();

revoke insert, update on public.meal_items from authenticated;
drop policy if exists owner_insert on public.meal_items;
drop policy if exists owner_update on public.meal_items;

-- ---------------------------------------------------------------- targets
alter table public.nutrition_targets
  add column revision integer not null default 1 check (revision > 0),
  add column method text not null default 'manual' check (method in ('manual', 'estimate'));
revoke insert, update on public.nutrition_targets from authenticated;
drop policy if exists owner_insert on public.nutrition_targets;
drop policy if exists owner_update on public.nutrition_targets;

-- ---------------------------------------------------------------- the persisted food contract gains `version`
update private.contracts set schema = $schema${"$schema":"http://json-schema.org/draft-07/schema#","additionalProperties":false,"properties":{"aliases":{"items":{"maxLength":100,"minLength":1,"type":"string"},"type":"array"},"archived":{"type":"boolean"},"brand":{"maxLength":100,"type":"string"},"id":{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},"name":{"maxLength":100,"minLength":1,"type":"string"},"nutrients":{"additionalProperties":false,"properties":{"carbs":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]},"fat":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]},"fibre":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]},"kcal":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]},"protein":{"anyOf":[{"minimum":0,"type":"number"},{"type":"null"}]}},"required":["kcal","protein","carbs","fat","fibre"],"type":"object"},"ownerId":{"anyOf":[{"format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$","type":"string"},{"type":"null"}]},"referenceQuantity":{"exclusiveMinimum":0,"type":"number"},"referenceUnit":{"enum":["g","ml","serving"],"type":"string"},"servings":{"items":{"additionalProperties":false,"properties":{"name":{"maxLength":100,"minLength":1,"type":"string"},"quantity":{"exclusiveMinimum":0,"type":"number"},"unit":{"enum":["g","ml","serving"],"type":"string"}},"required":["name","quantity","unit"],"type":"object"},"type":"array"},"source":{"maxLength":2000,"type":"string"},"sourceVersion":{"maxLength":100,"minLength":1,"type":"string"},"version":{"exclusiveMinimum":0,"maximum":9007199254740991,"type":"integer"}},"required":["id","version","name","aliases","brand","referenceQuantity","referenceUnit","nutrients","servings","source","sourceVersion","ownerId","archived"],"type":"object"}$schema$::json where name = 'food';
