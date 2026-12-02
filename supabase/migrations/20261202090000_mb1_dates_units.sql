-- MB-1 (AC16, PRD 4.2): the server's unit conversions and local-day bounds, mirroring packages/domain/src/units.ts and
-- localDayRange in packages/domain/src/dates.ts. Both sides are checked against packages/domain/fixtures/ac16-dates-units.v1.json.
-- Pure, security invoker, empty search_path, and closed to PUBLIC and the API roles: server code calls them.

create function private.unit_factor(p_unit text) returns numeric language sql immutable set search_path = '' as $$
 select case p_unit when 'kg' then 1::numeric when 'lb' then 0.45359237 when 'cm' then 1 when 'in' then 2.54
  when 'm' then 1 when 'mile' then 1609.344 when 'kcal' then 1 when 'kJ' then 0.239005736 end
$$;
create function private.canonical_unit(p_unit text) returns text language sql immutable set search_path = '' as $$
 select case when p_unit in ('kg','lb') then 'kg' when p_unit in ('cm','in') then 'cm' when p_unit in ('m','mile') then 'm'
  when p_unit in ('kcal','kJ') then 'kcal' end
$$;

-- An entered value in its canonical unit. A missing value stays null, never zero; an unknown unit or a non-finite value is refused.
create function private.to_canonical(p_value numeric, p_unit text) returns numeric language plpgsql immutable set search_path = '' as $$
begin
 if private.unit_factor(p_unit) is null then raise exception 'Unknown unit %', p_unit using errcode = '22023'; end if;
 if p_value is null then return null; end if;
 if p_value in ('Infinity'::numeric, '-Infinity'::numeric, 'NaN'::numeric) then raise exception 'A quantity must be finite' using errcode = '22023'; end if;
 return p_value * private.unit_factor(p_unit);
end $$;

-- A stored canonical value in a display unit of the same dimension. The stored value is never changed.
create function private.from_canonical(p_value numeric, p_canonical text, p_unit text) returns numeric language plpgsql immutable set search_path = '' as $$
begin
 if private.canonical_unit(p_canonical) is distinct from p_canonical then raise exception '% is not a canonical unit', p_canonical using errcode = '22023'; end if;
 if private.canonical_unit(p_unit) is distinct from p_canonical then raise exception '% is not the same dimension as %', p_unit, p_canonical using errcode = '22023'; end if;
 if p_value is null then return null; end if;
 return p_value / private.unit_factor(p_unit);
end $$;

-- A local day as instants, start-inclusive and next-day-exclusive. A nonexistent local midnight resolves with the offset in
-- force before the transition, which is the day's first existing instant.
create function private.local_day_bounds(p_date date, p_timezone text) returns tstzrange language plpgsql stable set search_path = '' as $$
begin
 if p_date is null or p_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
  raise exception 'Invalid date or time zone' using errcode = '22023';
 end if;
 return pg_catalog.tstzrange(p_date::timestamp at time zone p_timezone, (p_date + 1)::timestamp at time zone p_timezone, '[)');
end $$;

revoke all on function private.unit_factor(text), private.canonical_unit(text), private.to_canonical(numeric, text),
 private.from_canonical(numeric, text, text), private.local_day_bounds(date, text) from public, anon, authenticated;
