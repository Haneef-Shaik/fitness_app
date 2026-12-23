-- PL-9: server-side feature flags and the private monitoring signals (PRD 23.2; architecture 003 3.11).
--
-- * private.feature_flags turns off AI, messaging or the gym layer. All three are on until an operator says otherwise, and
--   every change is kept in private.feature_flag_changes, which is append-only. Only the service role (or the database owner,
--   in the SQL editor) can change or read them.
-- * Nothing in the workout, food diary, body, export or erasure paths reads a flag. They cannot be switched off.
-- * No function body from an earlier migration is copied here. A flag is put in front of an existing function by renaming it
--   to <name>_open and creating <name> again as a short check that calls it, so a later change to the body cannot be undone
--   by this file.
-- * The gym layer is closed twice while the gym flag is off. gate.pre_request runs before every API request and refuses gym
--   routes; it reads the flag only for a gym route, so a workout request never depends on it. The hook sees only the path,
--   so a restrictive policy on each gym table also hides its rows, however a request reaches them (an embedded resource).
-- * private.ops_signals answers counts, ages and ratios only, never a row, an id or a name. docs/operations/RUNBOOK.md says
--   what each alert on them means; docs/operations/alert-rules.json holds the thresholds and routes.

-- ---------------------------------------------------------------- flags
create table private.feature_flags (
 flag text primary key check(flag in ('ai','messaging','gym')),
 enabled boolean not null default true,
 reason text not null default 'initial' check(length(reason) between 3 and 200),
 -- A name the operator types in, not an account (so not named *_by, which the personal-entity sweep reads as one).
 operator_label text not null default 'migration' check(length(operator_label) between 1 and 100),
 changed_at timestamptz not null default now()
);
insert into private.feature_flags(flag) values('ai'),('messaging'),('gym');
alter table private.feature_flags enable row level security;
revoke all on private.feature_flags from public,anon,authenticated;

create table private.feature_flag_changes (
 id bigint generated always as identity primary key,
 flag text not null references private.feature_flags(flag),
 enabled boolean not null,
 reason text not null,
 operator_label text not null,
 changed_at timestamptz not null default now()
);
alter table private.feature_flag_changes enable row level security;
revoke all on private.feature_flag_changes from public,anon,authenticated;
create function private.guard_feature_flag_changes() returns trigger language plpgsql set search_path='' as $$
begin
 raise exception 'Feature flag changes are append-only' using errcode='42501';
end $$;
revoke all on function private.guard_feature_flag_changes() from public,anon,authenticated;
create trigger feature_flag_changes_append_only before update or delete on private.feature_flag_changes for each row execute function private.guard_feature_flag_changes();
create trigger feature_flag_changes_no_truncate before truncate on private.feature_flag_changes for each statement execute function private.guard_feature_flag_changes();

create function private.flag_on(p_flag text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled from private.feature_flags where flag=p_flag),true)
$$;
revoke all on function private.flag_on(text) from public,anon,authenticated;

create function private.feature_flag_list() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_agg(jsonb_build_object('flag',flag,'enabled',enabled,'reason',reason,'changedBy',operator_label,'changedAt',changed_at) order by flag)
 from private.feature_flags
$$;
revoke all on function private.feature_flag_list() from public,anon,authenticated;

create function private.feature_flag_set(p_flag text,p_enabled boolean,p_reason text,p_by text) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_reason text:=btrim(p_reason);v_by text:=btrim(p_by);
begin
 if p_enabled is null or v_reason is null or length(v_reason) not between 3 and 200 or v_by is null or length(v_by) not between 1 and 100 then
  raise exception 'Say on or off, why (3 to 200 characters) and who' using errcode='22023';
 end if;
 update private.feature_flags set enabled=p_enabled,reason=v_reason,operator_label=v_by,changed_at=now() where flag=p_flag;
 if not found then raise exception 'Unknown feature flag' using errcode='22023'; end if;
 insert into private.feature_flag_changes(flag,enabled,reason,operator_label) values(p_flag,p_enabled,v_reason,v_by);
 return private.feature_flag_list();
end $$;
revoke all on function private.feature_flag_set(text,boolean,text,text) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.feature_flag_list(),private.feature_flag_set(text,boolean,text,text) to service_role;
create function public.feature_flags_v1() returns jsonb language sql stable security invoker set search_path='' as $$select private.feature_flag_list()$$;
create function public.feature_flag_set_v1(p_flag text,p_enabled boolean,p_reason text,p_by text) returns jsonb language sql volatile security invoker set search_path='' as $$select private.feature_flag_set(p_flag,p_enabled,p_reason,p_by)$$;
revoke all on function public.feature_flags_v1(),public.feature_flag_set_v1(text,boolean,text,text) from public,anon,authenticated;
grant execute on function public.feature_flags_v1(),public.feature_flag_set_v1(text,boolean,text,text) to service_role;

-- ---------------------------------------------------------------- AI off
-- No new model call is paid for: the reservation answers 'disabled', which AI-3's accept and retry already turn into
-- 503 AI_UNAVAILABLE (nothing written), and the gateway's operator check into no call.
alter function private.ai_spend_reserve(uuid,text,text,bigint) rename to ai_spend_reserve_open;
revoke all on function private.ai_spend_reserve_open(uuid,text,text,bigint) from public,anon,authenticated,service_role;
create function private.ai_spend_reserve(p_dispatch uuid,p_model text,p_kind text,p_micros bigint) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 if not private.flag_on('ai') then return jsonb_build_object('status','disabled'); end if;
 return private.ai_spend_reserve_open(p_dispatch,p_model,p_kind,p_micros);
end $$;

-- A job queued before the switch is ended, not called: its money hold and allowance are given back and the member is told.
alter function private.ai_dispatch(uuid,text,bigint) rename to ai_dispatch_open;
revoke all on function private.ai_dispatch_open(uuid,text,bigint) from public,anon,authenticated,service_role;
create function private.ai_dispatch(p_dispatch uuid,p_model text,p_micros bigint) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare a private.ai_analyses;
begin
 if not private.flag_on('ai') then
  select * into a from private.ai_analyses where dispatch_id=p_dispatch for update;
  if found and a.status='queued' then
   perform private.ai_close(a.id,'failed','PROVIDER_UNAVAILABLE');
   return jsonb_build_object('status','blocked');
  end if;
 end if;
 return private.ai_dispatch_open(p_dispatch,p_model,p_micros);
end $$;

-- A call already in flight keeps its result. A failed one is not tried again.
alter function private.ai_finish(uuid,jsonb) rename to ai_finish_open;
revoke all on function private.ai_finish_open(uuid,jsonb) from public,anon,authenticated,service_role;
create function private.ai_finish(p_dispatch uuid,p jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 if not private.flag_on('ai') and jsonb_typeof(p)='object' then
  return private.ai_finish_open(p_dispatch,p||jsonb_build_object('retryable',false));
 end if;
 return private.ai_finish_open(p_dispatch,p);
end $$;

-- Each claimed job also names the member's operation, so the worker's log lines can be matched to the request.
alter function private.ai_claim(text,integer,integer) rename to ai_claim_open;
revoke all on function private.ai_claim_open(text,integer,integer) from public,anon,authenticated,service_role;
create function private.ai_claim(p_worker text,p_limit integer,p_lease_seconds integer) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare claimed jsonb:=private.ai_claim_open(p_worker,p_limit,p_lease_seconds);
begin
 return coalesce((select jsonb_agg(e||jsonb_build_object('operationId',a.operation_id) order by o)
  from jsonb_array_elements(claimed) with ordinality u(e,o) left join private.ai_analyses a on a.id=(e->>'analysisId')::uuid),'[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- messaging off (and gym off, for gym messages)
-- Nothing is claimed, so nothing is sent and nothing is marked sent: queued rows wait, and their own expiry rules still apply
-- when sending resumes.
alter function private.message_claim(text,integer) rename to message_claim_open;
revoke all on function private.message_claim_open(text,integer) from public,anon,authenticated,service_role;
create function private.message_claim(p_worker text,p_limit integer default 10) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 if not private.flag_on('messaging') or not private.flag_on('gym') then return '[]'::jsonb; end if;
 return private.message_claim_open(p_worker,p_limit);
end $$;

-- Only the API wrapper claims pushes, so the check sits there and private.push_claim keeps its name and body.
grant execute on function private.flag_on(text) to service_role;
create or replace function public.push_claim_v1(p_limit integer default 100) returns jsonb language sql volatile security invoker set search_path='' as $$
 select case when private.flag_on('messaging') then private.push_claim(p_limit) else jsonb_build_object('messages','[]'::jsonb) end
$$;

revoke all on function private.ai_spend_reserve(uuid,text,text,bigint),private.ai_dispatch(uuid,text,bigint),private.ai_finish(uuid,jsonb),
 private.ai_claim(text,integer,integer),private.message_claim(text,integer) from public,anon,authenticated;
grant execute on function private.ai_spend_reserve(uuid,text,text,bigint),private.ai_dispatch(uuid,text,bigint),private.ai_finish(uuid,jsonb),
 private.ai_claim(text,integer,integer),private.message_claim(text,integer) to service_role;

-- ---------------------------------------------------------------- gym layer off
-- Gym routes are the gym tables and the gym_, my_gym_ and freeze_ calls (and GraphQL, which can reach the tables). The calls
-- by which a member leaves a gym, stops its messages or withdraws a join request, and by which an owner closes a gym, stay
-- open: an account cannot be deleted while it is a gym's only owner. Handing a gym to someone else and downloading its
-- export wait until the layer is back. For the server's own jobs only the gym work starters stop, so queued jobs stay
-- unclaimed while purges and provider status reports still run.
create schema gate;
create function gate.pre_request() returns void language plpgsql security definer set search_path='' as $$
declare
 route text:=coalesce(current_setting('request.path',true),'');
 closed boolean;
begin
 if current_setting('role',true)='service_role' then
  closed:=route ~ '^/rpc/(job_claim_v1|gym_retention_sweep_v1|gym_renewal_sweep_v1|gym_alert_sweep_v1)$';
 else
  closed:=route ~ '^/(gym|rpc/(gym_|my_gym_|freeze_|graphql$))'
   and route !~ '^/rpc/(gym_unlink_v1|gym_utility_set_v1|gym_join_withdraw_v1|gym_lifecycle_command_v1|gym_offboard_preview_v1)$';
 end if;
 if closed and not private.flag_on('gym') then
  raise sqlstate 'PT503' using message='Gym features are switched off for now',hint='FEATURE_DISABLED',detail='gym';
 end if;
end $$;
-- The second lock. Definer functions (the exits above) read past it; a direct or embedded read of a gym table does not.
create function private.gym_layer_on() returns boolean language sql stable security definer set search_path='' as $$
 select private.flag_on('gym')
$$;
revoke all on function private.gym_layer_on() from public,anon;
grant execute on function private.gym_layer_on() to authenticated;
do $$
declare t text;
begin
 foreach t in array array['gyms','gym_allocations','gym_audit','gym_charge_adjustments','gym_charges','gym_commands',
  'gym_correction_groups','gym_freezes','gym_import_batches','gym_members','gym_memberships','gym_payments','gym_plans',
  'gym_principal_events','gym_receipts','gym_requests','gym_roles','gym_staff_invites','gym_visits'] loop
  execute format('create policy pl9_gym_layer on public.%I as restrictive for all to authenticated using ((select private.gym_layer_on()))',t);
 end loop;
end $$;
grant usage on schema gate to public;
grant execute on function gate.pre_request() to public;
alter role authenticator set pgrst.db_pre_request to 'gate.pre_request';
notify pgrst, 'reload config';

-- ---------------------------------------------------------------- signals
-- What the backup job (and a restore drill) reports on success. Nothing writes 'backup' until the hosted backup job exists
-- (OW-19), and no report at all is itself an alert.
create table private.ops_heartbeats (
 name text primary key check(name in ('backup','restore_drill')),
 succeeded_at timestamptz not null default now()
);
alter table private.ops_heartbeats enable row level security;
revoke all on private.ops_heartbeats from public,anon,authenticated;
create function private.ops_heartbeat(p_name text) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 if p_name is null or p_name not in ('backup','restore_drill') then raise exception 'Unknown heartbeat' using errcode='22023'; end if;
 insert into private.ops_heartbeats(name) values(p_name) on conflict(name) do update set succeeded_at=now();
 return jsonb_build_object('name',p_name,'succeededAt',now());
end $$;

-- The signals are polled, so each windowed one has an index on its time.
create index mutation_outcomes_created on public.mutation_outcomes(created_at);
create index job_attempts_ended on private.job_attempts(ended_at);
create index ai_analyses_finished on private.ai_analyses(finished_at);
create index webhook_events_received on private.webhook_events(received_at);
create index message_dispatches_dispatched on private.message_dispatches(dispatched_at);

-- A null value means there was nothing to measure in the window. Work a flag is holding back is not counted as late.
create function private.ops_signals() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare cap private.ai_spend_caps;today date:=(now() at time zone 'utc')::date;
 v_gym boolean:=private.flag_on('gym');v_messaging boolean:=private.flag_on('messaging');
begin
 select * into cap from private.ai_spend_caps order by id desc limit 1;
 return jsonb_build_object(
  'jobs.failed_1h',(select count(*) from private.job_attempts where outcome in ('failed','lease_expired','needs_attention') and ended_at>now()-interval '1 hour'),
  'jobs.oldest_due_seconds',(select floor(extract(epoch from now()-min(run_after))) from private.jobs where status='queued' and run_after<=now() and (v_gym or scope<>'gym')),
  'ai.spend_day_ratio',case when cap.daily_micros>0 then round(private.ai_spend_since(today)::numeric/cap.daily_micros,4) end,
  'ai.spend_month_ratio',case when cap.monthly_micros>0 then round(private.ai_spend_since(date_trunc('month',today)::date)::numeric/cap.monthly_micros,4) end,
  'ai.oldest_open_seconds',(select floor(extract(epoch from now()-min(accepted_at))) from private.ai_analyses where status in ('queued','processing')),
  'ai.duration_p95_seconds',(select round((percentile_cont(0.95) within group (order by extract(epoch from finished_at-accepted_at)))::numeric,1) from private.ai_analyses where status='ready' and finished_at>now()-interval '1 hour'),
  'ai.failed_1h',(select count(*) from private.ai_analyses where status='failed' and finished_at>now()-interval '1 hour'),
  'webhooks.lag_p95_seconds',(select round((percentile_cont(0.95) within group (order by greatest(extract(epoch from received_at-event_time),0)))::numeric,1) from private.webhook_events where event_time is not null and received_at>now()-interval '1 hour'),
  'messages.queued_oldest_seconds',(select floor(extract(epoch from now()-min(run_after))) from private.message_dispatches where status='queued' and run_after<=now() and v_gym and v_messaging),
  'messages.held_oldest_seconds',(select floor(extract(epoch from now()-min(held_at))) from private.message_dispatches where status='held'),
  'messages.cost_paise_24h',(select coalesce(sum(cost_paise),0) from private.message_dispatches where dispatched_at>now()-interval '24 hours'),
  'push.queued_oldest_seconds',(select floor(extract(epoch from now()-min(run_after))) from private.push_deliveries where status='queued' and run_after<=now() and v_messaging),
  -- How long a set waited on the phone before the server had it: its time on the phone against its arrival.
  'sync.lag_p95_seconds',(select round((percentile_cont(0.95) within group (order by greatest(extract(epoch from o.created_at-s.performed_at),0)))::numeric,1)
     from public.mutation_outcomes o join public.performed_sets s on s.mutation_id=o.id where o.created_at>now()-interval '1 hour'),
  'receipts.series_with_gaps',(select count(*) from public.gym_receipt_counters c left join (
     select gym_id,kind,(regexp_match(number,'/([0-9]{4})/(RF/)?[0-9]+$'))[1] as year,count(*) as issued from public.gym_receipts group by 1,2,3
    ) r on r.gym_id=c.gym_id and r.kind=c.kind and r.year=c.year::text where c.last<>coalesce(r.issued,0)),
  'deadlines.overdue',(select count(*) from private.jobs j left join private.account_erasures e on e.job_id=j.id
     where (j.kind='account.export' and j.status in ('queued','running','failed') and j.deadline<=now()
       and not (j.status='failed' and exists(select 1 from private.jobs n where n.kind=j.kind and n.user_id=j.user_id and n.status='succeeded' and n.created_at>j.created_at)))
      or (j.kind='account.erase' and e.completed_at is null and e.due_at<=now())),
  'deadlines.due_6h',(select count(*) from private.jobs j left join private.account_erasures e on e.job_id=j.id
     where (j.kind='account.export' and j.status in ('queued','running','failed') and j.deadline>now() and j.deadline<=now()+interval '6 hours')
      or (j.kind='account.erase' and e.completed_at is null and e.due_at>now() and e.due_at<=now()+interval '6 hours')),
  'lifecycle.alerts_24h',(select count(*) from private.ops_alerts where created_at>now()-interval '24 hours'),
  'backup.age_seconds',(select floor(extract(epoch from now()-succeeded_at)) from private.ops_heartbeats where name='backup')
 );
end $$;
revoke all on function private.ops_heartbeat(text),private.ops_signals() from public,anon,authenticated;
grant execute on function private.ops_heartbeat(text),private.ops_signals() to service_role;
create function public.ops_heartbeat_v1(p_name text) returns jsonb language sql volatile security invoker set search_path='' as $$select private.ops_heartbeat(p_name)$$;
create function public.ops_signals_v1() returns jsonb language sql stable security invoker set search_path='' as $$select private.ops_signals()$$;
revoke all on function public.ops_heartbeat_v1(text),public.ops_signals_v1() from public,anon,authenticated;
grant execute on function public.ops_heartbeat_v1(text),public.ops_signals_v1() to service_role;
