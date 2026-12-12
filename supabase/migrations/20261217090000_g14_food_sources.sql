-- G14.data (PRD 9.1, 21.4, 27; owner decision D9, 12 Dec 2026): the licensed Indian food catalogue, one table per source.
--  * public.food_source_usda: USDA FoodData Central records (CC0 1.0).
--  * public.food_source_off: Open Food Facts products (database under ODbL 1.0, contents under DbCL 1.0). Kept apart on purpose:
--    the share-alike terms of ODbL attach to this table and the records derived from it, never to the USDA table or to the
--    members' own foods. No product photo or contributor field exists here.
--  * public.food_catalogue_aliases: English, Hindi and Hinglish search aliases. FitLog-authored, so a third table with its own
--    licence (LicenseRef-FitLog-Original); it carries no source data.
-- Every source record carries its own source, licence, source version, source URL, retrieval date and the checksum of the file
-- it came from, each fixed by a check constraint to the source's real licence. A nutrient the source does not state is a JSON
-- null (unknown), never 0; no density exists, so no millilitre is ever read as a gram; a portion is a weight in grams.
--  * private.food_catalogue: a read-only view that lists both tables for search. It stores nothing.
--  * public.search_catalogue_v1: search over the view. The members' own foods and MB-5's search_foods_v1 are not touched; logging
--    a catalogue food into the diary is a later goal (it needs a snapshot of a source record, which MB-5's food_revisions
--    does not hold).
-- Read access is the catalogue's: every live member reads it; nobody writes it through the API (no grants, no policies for
-- writes). Gym staff reach no member data here: the tables hold public reference data only (PRD 16.1 is not engaged).

create function private.catalogue_nutrients_valid(n jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(n) <> 'object' then false else
    not exists (select 1 from jsonb_object_keys(n) k where k not in ('kcal', 'protein', 'carbs', 'fat', 'fibre'))
    and (select count(*) from jsonb_object_keys(n)) = 5
    -- a stated value is a number from 0 up to the per-100 g ceiling (900 kcal; 100 g of a macronutrient); an unstated one is null
    and not exists (
      select 1 from jsonb_each(n) e
       where case jsonb_typeof(e.value) when 'null' then false
                  when 'number' then (e.value #>> '{}')::numeric not between 0 and (case when e.key = 'kcal' then 900 else 100 end)
                  else true end)
  end
$$;

create function private.catalogue_portions_valid(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false else
    jsonb_array_length(p) <= 12
    and not exists (
      select 1 from jsonb_array_elements(p) e
       where case when jsonb_typeof(e) <> 'object' then true
                  when jsonb_typeof(e -> 'name') is distinct from 'string' or jsonb_typeof(e -> 'quantity') is distinct from 'number' then true
                  else length(btrim(e ->> 'name')) not between 1 and 100 or (e ->> 'quantity')::numeric <= 0
                       or e ->> 'unit' is distinct from 'g' end)
  end
$$;
revoke all on function private.catalogue_nutrients_valid(jsonb), private.catalogue_portions_valid(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- USDA FoodData Central (CC0 1.0)
create table public.food_source_usda (
  id uuid primary key,
  fdc_id integer not null unique check (fdc_id > 0),
  dataset text not null check (dataset in ('survey_fndds_food', 'sr_legacy_food', 'foundation_food')),
  name text not null check (length(btrim(name)) between 2 and 100 and name !~ '[[:cntrl:]]'),
  category text check (category is null or length(btrim(category)) between 1 and 100),
  reference_quantity numeric not null default 100 check (reference_quantity = 100),
  reference_unit text not null default 'g' check (reference_unit = 'g'),
  nutrients jsonb not null check (private.catalogue_nutrients_valid(nutrients)),
  portions jsonb not null default '[]'::jsonb check (private.catalogue_portions_valid(portions)),
  selection_rule text not null check (length(selection_rule) between 1 and 60),
  review_rules text not null check (length(review_rules) between 1 and 60),
  review_sampled boolean not null default false,
  source text not null default 'usda-fdc' check (source = 'usda-fdc'),
  licence text not null default 'CC0-1.0' check (licence = 'CC0-1.0'),
  source_version text not null check (length(btrim(source_version)) between 1 and 40),
  source_url text not null check (source_url ~ '^https://fdc\.nal\.usda\.gov/'),
  retrieved_on date not null,
  source_checksum text not null check (source_checksum ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- Open Food Facts (ODbL 1.0, contents DbCL 1.0)
create table public.food_source_off (
  id uuid primary key,
  barcode text not null unique check (barcode ~ '^[0-9]{8,14}$'),
  name text not null check (length(btrim(name)) between 2 and 100 and name !~ '[[:cntrl:]]'),
  brand text not null default '' check (length(brand) <= 100 and brand !~ '[[:cntrl:]]'),
  pack_quantity text check (pack_quantity is null or length(pack_quantity) <= 40),
  last_modified date,
  reference_quantity numeric not null default 100 check (reference_quantity = 100),
  reference_unit text not null default 'g' check (reference_unit = 'g'),
  nutrients jsonb not null check (private.catalogue_nutrients_valid(nutrients)),
  portions jsonb not null default '[]'::jsonb check (private.catalogue_portions_valid(portions)),
  review_rules text not null check (length(review_rules) between 1 and 60),
  review_sampled boolean not null default false,
  source text not null default 'open-food-facts' check (source = 'open-food-facts'),
  licence text not null default 'ODbL-1.0' check (licence = 'ODbL-1.0'),
  contents_licence text not null default 'DbCL-1.0' check (contents_licence = 'DbCL-1.0'),
  source_version text not null check (length(btrim(source_version)) between 1 and 40),
  source_url text not null check (source_url ~ '^https://world\.openfoodfacts\.org/product/[0-9]{8,14}$'),
  retrieved_on date not null,
  source_checksum text not null check (source_checksum ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- FitLog-authored aliases
create table public.food_catalogue_aliases (
  id bigint generated always as identity primary key,
  usda_id uuid references public.food_source_usda(id),
  off_id uuid references public.food_source_off(id),
  language text not null check (language in ('en', 'hi', 'hi-Latn')),
  alias text not null check (length(btrim(alias)) between 1 and 100),
  licence text not null default 'LicenseRef-FitLog-Original' check (licence = 'LicenseRef-FitLog-Original'),
  check ((usda_id is null) <> (off_id is null))
);
create unique index food_catalogue_aliases_unique on public.food_catalogue_aliases (coalesce(usda_id, off_id), language, lower(alias));
create index food_catalogue_aliases_usda_idx on public.food_catalogue_aliases (usda_id) where usda_id is not null;
create index food_catalogue_aliases_off_idx on public.food_catalogue_aliases (off_id) where off_id is not null;

-- ---------------------------------------------------------------- access: read-only reference data
alter table public.food_source_usda enable row level security;
alter table public.food_source_off enable row level security;
alter table public.food_catalogue_aliases enable row level security;
revoke all on public.food_source_usda, public.food_source_off, public.food_catalogue_aliases from public, anon, authenticated;
grant select on public.food_source_usda, public.food_source_off, public.food_catalogue_aliases to authenticated;
create policy food_source_usda_read on public.food_source_usda for select to authenticated using ((select private.member_active()));
create policy food_source_off_read on public.food_source_off for select to authenticated using ((select private.member_active()));
create policy food_catalogue_aliases_read on public.food_catalogue_aliases for select to authenticated using ((select private.member_active()));

-- ---------------------------------------------------------------- search
-- Both source tables as one read-only list for search, under the caller's own row-level security. It stores nothing.
create view private.food_catalogue with (security_invoker = true) as
  select 'usda-fdc'::text as source, u.id, u.fdc_id::text as source_record_id, u.name, ''::text as brand, u.reference_quantity, u.reference_unit,
         u.nutrients, u.portions, u.licence, u.source_version, u.source_url,
         coalesce((select array_agg(a.alias order by a.language, a.alias) from public.food_catalogue_aliases a where a.usda_id = u.id), '{}'::text[]) as aliases
    from public.food_source_usda u
  union all
  select 'open-food-facts', o.id, o.barcode, o.name, o.brand, o.reference_quantity, o.reference_unit,
         o.nutrients, o.portions, o.licence, o.source_version, o.source_url,
         coalesce((select array_agg(a.alias order by a.language, a.alias) from public.food_catalogue_aliases a where a.off_id = o.id), '{}'::text[])
    from public.food_source_off o;
revoke all on private.food_catalogue from public, anon, authenticated;
grant select on private.food_catalogue to authenticated;

create function private.catalogue_item_json(i private.food_catalogue) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('source', i.source, 'id', i.id, 'sourceRecordId', i.source_record_id, 'name', i.name, 'brand', i.brand,
    'aliases', to_jsonb(i.aliases), 'referenceQuantity', i.reference_quantity, 'referenceUnit', i.reference_unit, 'nutrients', i.nutrients,
    'portions', i.portions, 'licence', i.licence, 'sourceVersion', i.source_version, 'sourceUrl', i.source_url)
$$;
revoke all on function private.catalogue_item_json(private.food_catalogue) from public, anon, authenticated;
grant execute on function private.catalogue_item_json(private.food_catalogue) to authenticated;

-- Every word of the query must appear in the name, brand or an alias (case-insensitive; a wildcard is literal). Ranked: the
-- whole query is a name or alias or its headword (the part before the first comma), then a name or alias starts with it, then the rest; at the same rank a generic food (no brand)
-- comes before a branded product, then the shorter name. Blank gives nothing.
create function public.search_catalogue_v1(p_query text default null, p_limit integer default 30) returns jsonb
  language plpgsql stable security invoker set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_query, ''), E' \t\r\n')); patterns text[]; result jsonb;
begin
  if length(coalesce(p_query, '')) > 100 or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Invalid search' using errcode = '22023';
  end if;
  if q = '' then return '[]'::jsonb; end if;
  select array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%') into patterns
    from unnest(regexp_split_to_array(q, '[ \t\r\n]+')) w where w <> '';
  select coalesce(jsonb_agg(private.catalogue_item_json(s.i) order by s.rank, ((s.i).brand <> ''), char_length((s.i).name), lower((s.i).name) collate "C", (s.i).id), '[]'::jsonb) into result from (
    select c as i, case
        when lower(c.name) = q or btrim(split_part(lower(c.name), ',', 1)) = q
             or exists (select 1 from unnest(c.aliases) a where lower(a) = q or btrim(split_part(lower(a), ',', 1)) = q) then 0
        when starts_with(lower(c.name), q) or exists (select 1 from unnest(c.aliases) a where starts_with(lower(a), q)) then 1
        else 2 end as rank
      from private.food_catalogue c
     where not exists (
       select 1 from unnest(patterns) p
        where not (lower(c.name) like p escape '\' or lower(c.brand) like p escape '\'
                   or exists (select 1 from unnest(c.aliases) a where lower(a) like p escape '\')))
     order by 2, (c.brand <> ''), char_length(c.name), lower(c.name) collate "C", c.id limit p_limit
  ) s;
  return result;
end $$;
revoke all on function public.search_catalogue_v1(text, integer) from public, anon;
grant execute on function public.search_catalogue_v1(text, integer) to authenticated;
