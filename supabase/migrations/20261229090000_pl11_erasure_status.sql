-- PL-11: the erasure signal (PRD 22.3, 23.2; OD19-ER; architecture 003 3.3 tombstone register).
-- A phone whose sign-in the server refused cannot tell "erased" from "revoked": both end in refresh_token_not_found, and
-- after an erasure there is no session left to ask with. account_erasure_status_v1 answers that one question without one.
--
-- It says `erased` only for an actor with erased_at set (a check constraint allows that for members only), which only the two writers that act on a confirmed tombstone
-- register do (account_erasure_tombstoned after the register's receipt, restore_tombstones from the register's entries).
-- Every other id (live, revoked, never issued, null) is `unknown`, in the same shape. The signal lasts exactly as long as
-- that tombstone does: a job that ever removes it ends the signal, and the answer is `unknown` again.
--
-- This is the only function a signed-out caller may run (the plans and food guards name it and nothing else). It is one
-- security definer in public, not an invoker wrapper over private: anon keeps no usage on the private schema.

-- Rate counters: a fixed clock-minute window per caller and one over all callers. A caller is an IPv4 address or an IPv6
-- /64 (one subscriber holds a whole /64 at least, so single IPv6 addresses cost nothing to change). The caller is stored
-- only as a hash and old windows are pruned. UNLOGGED: a crash only resets the counters (architecture 003 4.12).
create unlogged table private.erasure_status_windows(
 bucket text not null check(bucket='all' or bucket ~ '^src:[0-9a-f]{64}$'),
 window_start timestamptz not null,
 hits integer not null check(hits>0),
 primary key(bucket,window_start)
);
alter table private.erasure_status_windows enable row level security;
revoke all on private.erasure_status_windows from public,anon,authenticated,service_role;

create function public.account_erasure_status_v1(p_user uuid) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 per_source constant integer:=30;
 ceiling constant integer:=600;
 headers json:=nullif(current_setting('request.headers',true),'')::json;
 minute_start timestamptz:=date_trunc('minute',now());
 raw text;
 address inet;
 source text:='unreadable';
 n integer;
begin
 -- The hosted edge overwrites cf-connecting-ip. Without it, only the last X-Forwarded-For entry (appended by the nearest
 -- proxy) is used. A caller who forges an address still meets the ceiling over all callers.
 raw:=coalesce(nullif(headers->>'cf-connecting-ip',''),nullif(btrim(regexp_replace(headers->>'x-forwarded-for','^.*,','')),''));
 -- A missing or unreadable value shares one caller's limit; it is never an error. An IPv4-mapped IPv6 address is its IPv4
 -- address, or every mapped caller would share the /64 they all sit in.
 if pg_input_is_valid(raw,'inet') then
  address:=raw::inet;
  address:=set_masklen(address,case family(address) when 4 then 32 else 128 end);
  if address<<=inet '::ffff:0:0/96' then address:=inet '0.0.0.0'+(address-inet '::ffff:0:0'); end if;
  source:=case family(address) when 4 then host(address) else network(set_masklen(address,64))::text end;
 end if;
 -- Both limits are checked before the id is looked at. A refusal raises, so its own increment is rolled back: the count
 -- stays at the limit and a refused address does not use up the ceiling.
 insert into private.erasure_status_windows as w values('src:'||encode(sha256(convert_to(source,'UTF8')),'hex'),minute_start,1)
  on conflict(bucket,window_start) do update set hits=w.hits+1 returning w.hits into n;
 if n>per_source then raise exception 'Too many requests; try again in a minute' using errcode='PT429',hint='erasure_status_rate_limited'; end if;
 insert into private.erasure_status_windows as w values('all',minute_start,1)
  on conflict(bucket,window_start) do update set hits=w.hits+1 returning w.hits into n;
 if n>ceiling then raise exception 'Too many requests; try again in a minute' using errcode='PT429',hint='erasure_status_rate_limited'; end if;
 if n=1 then delete from private.erasure_status_windows where window_start<minute_start-interval '5 minutes'; end if;
 return jsonb_build_object('status',case when exists(select 1 from private.actors a where a.id=p_user and a.erased_at is not null) then 'erased' else 'unknown' end);
end $$;
revoke all on function public.account_erasure_status_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.account_erasure_status_v1(uuid) to anon,authenticated;
