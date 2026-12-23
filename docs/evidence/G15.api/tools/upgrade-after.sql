select 'events '||right(a.id::text,1)||' '||coalesce(string_agg(e.event,',' order by e.id),'none')||' same-day='
  ||bool_and(e.usage_day=a.usage_day and e.kind=a.kind)||' billed_before='||a.billed_before
 from private.ai_analyses a left join private.ai_allowance_events e on e.analysis_id=a.id group by a.id order by a.id;
select 'used today text='||private.ai_used('aaaaaaaa-0000-4000-8000-000000000001','text',(now() at time zone 'utc')::date)
  ||' yesterday photo='||private.ai_used('aaaaaaaa-0000-4000-8000-000000000001','photo',(now() at time zone 'utc')::date-1);
select 'grants '||count(*)||' days='||round(extract(epoch from max(expires_at)-now())/86400)||' operator='||min(operator_label) from private.pro_grants;
select 'tester '||(private.pro_entitlement('aaaaaaaa-0000-4000-8000-000000000001')->>'state')
  ||' other '||(private.pro_entitlement('aaaaaaaa-0000-4000-8000-000000000002')->>'state');
select 'test list gone='||(to_regclass('private.ai_testers') is null)||' route gone='||(to_regprocedure('public.ai_tester_set_v1(uuid,boolean)') is null);
