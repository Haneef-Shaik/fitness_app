-- AI-1: the AI spend cap (PRD 10.3, DEC-08; architecture 003 3.9). Every model call first reserves the most it can cost against
-- a platform cap per UTC day and month, then records what it really cost. Amounts are whole micro-USD (integer money). Both
-- tables are append-only. With no cap configured, or a cap of zero, every reservation is refused. Only the service role reaches
-- any of it, through the public RPCs below. No account is recorded: the per-member allowance and any per-member money cap
-- belong to the job (AI-3, G15.api).

create table private.ai_spend_caps (
 id bigint generated always as identity primary key,
 daily_micros bigint not null check(daily_micros between 0 and 1000000000000),
 monthly_micros bigint not null check(monthly_micros between 0 and 1000000000000),
 created_at timestamptz not null default now()
);
-- The newest row is the cap in force; the earlier rows are its history.
alter table private.ai_spend_caps enable row level security;
revoke all on private.ai_spend_caps from public,anon,authenticated;

-- `reserve` holds the most one call can cost. At most one `settle` (the real cost) or `release` (certainly unbilled) replaces it.
-- A reservation with neither stays counted: a lost worker or an unclear answer may have been billed. A settlement counts on the
-- day of its reservation.
create table private.ai_spend_events (
 id bigint generated always as identity primary key,
 dispatch_id uuid not null,
 kind text not null check(kind in ('reserve','settle','release')),
 micros bigint not null check(micros between 0 and 1000000000000),
 charged_day date not null,
 model text check(model ~ '^[a-z0-9][a-z0-9.-]{1,79}$'),
 request_kind text check(request_kind in ('text','photo')),
 input_tokens integer check(input_tokens>=0),
 output_tokens integer check(output_tokens>=0),
 provider_request_id text check(length(provider_request_id) between 1 and 200),
 created_at timestamptz not null default now(),
 check(kind<>'reserve' or (model is not null and request_kind is not null and micros>0)),
 check(kind<>'release' or micros=0)
);
create unique index ai_spend_one_reserve on private.ai_spend_events(dispatch_id) where kind='reserve';
create unique index ai_spend_one_final on private.ai_spend_events(dispatch_id) where kind<>'reserve';
create index ai_spend_day on private.ai_spend_events(charged_day) where kind='reserve';
alter table private.ai_spend_events enable row level security;
revoke all on private.ai_spend_events from public,anon,authenticated;

create function private.guard_ai_spend() returns trigger language plpgsql set search_path='' as $$
begin
 raise exception 'The AI spend records are append-only' using errcode='PT409';
end $$;
revoke all on function private.guard_ai_spend() from public,anon,authenticated;
create trigger ai_spend_caps_append_only before update or delete on private.ai_spend_caps for each row execute function private.guard_ai_spend();
create trigger ai_spend_caps_no_truncate before truncate on private.ai_spend_caps for each statement execute function private.guard_ai_spend();
create trigger ai_spend_events_append_only before update or delete on private.ai_spend_events for each row execute function private.guard_ai_spend();
create trigger ai_spend_events_no_truncate before truncate on private.ai_spend_events for each statement execute function private.guard_ai_spend();

-- What is charged from a day on: each reservation at its final amount, or in full while it has none.
create function private.ai_spend_since(p_from date) returns bigint language sql stable security definer set search_path='' as $$
 select coalesce(sum(coalesce(f.micros,r.micros)),0)::bigint from private.ai_spend_events r
  left join private.ai_spend_events f on f.dispatch_id=r.dispatch_id and f.kind<>'reserve'
  where r.kind='reserve' and r.charged_day>=p_from
$$;

create function private.ai_spend_summary() returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare cap private.ai_spend_caps;today date:=(now() at time zone 'utc')::date;
begin
 select * into cap from private.ai_spend_caps order by id desc limit 1;
 return jsonb_build_object('dayMicros',private.ai_spend_since(today),'monthMicros',private.ai_spend_since(date_trunc('month',today)::date),
  'dayCapMicros',cap.daily_micros,'monthCapMicros',cap.monthly_micros);
end $$;

create function private.ai_spend_cap_set(p_daily_micros bigint,p_monthly_micros bigint) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 insert into private.ai_spend_caps(daily_micros,monthly_micros) values(p_daily_micros,p_monthly_micros);
 return private.ai_spend_summary();
end $$;

-- `reserved` is the only answer that permits a provider call. One lock for the whole ledger makes the sum and the insert one
-- step, so calls made at once cannot together pass a cap.
create function private.ai_spend_reserve(p_dispatch uuid,p_model text,p_kind text,p_micros bigint) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare cap private.ai_spend_caps;today date:=(now() at time zone 'utc')::date;
begin
 if p_dispatch is null or p_micros is null or p_micros<=0 then raise exception 'Invalid reservation' using errcode='PT422';end if;
 perform pg_advisory_xact_lock(hashtextextended('private.ai_spend',0));
 if exists(select 1 from private.ai_spend_events where dispatch_id=p_dispatch) then
  return jsonb_build_object('status','duplicate');
 end if;
 select * into cap from private.ai_spend_caps order by id desc limit 1;
 if not found then return jsonb_build_object('status','not_configured');end if;
 if private.ai_spend_since(today)+p_micros>cap.daily_micros
   or private.ai_spend_since(date_trunc('month',today)::date)+p_micros>cap.monthly_micros then
  return jsonb_build_object('status','cap_exceeded');
 end if;
 insert into private.ai_spend_events(dispatch_id,kind,micros,charged_day,model,request_kind) values(p_dispatch,'reserve',p_micros,today,p_model,p_kind);
 return jsonb_build_object('status','reserved');
end $$;

-- The one final record of a reservation. A cost above what was reserved is recorded as it was.
create function private.ai_spend_close(p_dispatch uuid,p_kind text,p_micros bigint,p_input integer,p_output integer,p_request text) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare held private.ai_spend_events;
begin
 perform pg_advisory_xact_lock(hashtextextended('private.ai_spend',0));
 select * into held from private.ai_spend_events where dispatch_id=p_dispatch and kind='reserve';
 if not found then return jsonb_build_object('status','unknown');end if;
 if exists(select 1 from private.ai_spend_events where dispatch_id=p_dispatch and kind<>'reserve') then
  return jsonb_build_object('status','already_final');
 end if;
 insert into private.ai_spend_events(dispatch_id,kind,micros,charged_day,input_tokens,output_tokens,provider_request_id)
  values(p_dispatch,p_kind,p_micros,held.charged_day,p_input,p_output,p_request);
 return jsonb_build_object('status',case p_kind when 'settle' then 'settled' else 'released' end);
end $$;

revoke all on function private.ai_spend_since(date),private.ai_spend_summary(),private.ai_spend_cap_set(bigint,bigint),
 private.ai_spend_reserve(uuid,text,text,bigint),private.ai_spend_close(uuid,text,bigint,integer,integer,text) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.ai_spend_summary(),private.ai_spend_cap_set(bigint,bigint),
 private.ai_spend_reserve(uuid,text,text,bigint),private.ai_spend_close(uuid,text,bigint,integer,integer,text) to service_role;

create function public.ai_spend_summary_v1() returns jsonb language sql security invoker set search_path='' as $$select private.ai_spend_summary()$$;
create function public.ai_spend_cap_set_v1(p_daily_micros bigint,p_monthly_micros bigint) returns jsonb language sql security invoker set search_path='' as $$select private.ai_spend_cap_set(p_daily_micros,p_monthly_micros)$$;
create function public.ai_spend_reserve_v1(p_dispatch uuid,p_model text,p_kind text,p_micros bigint) returns jsonb language sql security invoker set search_path='' as $$select private.ai_spend_reserve(p_dispatch,p_model,p_kind,p_micros)$$;
create function public.ai_spend_settle_v1(p_dispatch uuid,p_micros bigint,p_input_tokens integer,p_output_tokens integer,p_request text) returns jsonb language sql security invoker set search_path='' as $$select private.ai_spend_close(p_dispatch,'settle',p_micros,p_input_tokens,p_output_tokens,p_request)$$;
create function public.ai_spend_release_v1(p_dispatch uuid) returns jsonb language sql security invoker set search_path='' as $$select private.ai_spend_close(p_dispatch,'release',0,null,null,null)$$;
revoke all on function public.ai_spend_summary_v1(),public.ai_spend_cap_set_v1(bigint,bigint),public.ai_spend_reserve_v1(uuid,text,text,bigint),
 public.ai_spend_settle_v1(uuid,bigint,integer,integer,text),public.ai_spend_release_v1(uuid) from public,anon,authenticated;
grant execute on function public.ai_spend_summary_v1(),public.ai_spend_cap_set_v1(bigint,bigint),public.ai_spend_reserve_v1(uuid,text,text,bigint),
 public.ai_spend_settle_v1(uuid,bigint,integer,integer,text),public.ai_spend_release_v1(uuid) to service_role;
