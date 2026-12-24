-- QA-12. The account jobs (MB-7: export within 24 hours, erasure within 30 days, expiry of export files after 48 hours)
-- had no hosted driver: only local scripts ran them. worker-v1 runs them now, on the same wake as the AI jobs; this tick
-- posts that wake while account work is due. An erasure without a tombstone register backs off and alerts (PL-5).

create function private.account_tick() returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.jobs j where j.kind like 'account.%'
     and ((j.status='queued' and j.run_after<=now()) or (j.status='running' and j.lease_expires_at<=now())))
   or exists(select 1 from private.account_exports x where x.expires_at<=now() and x.files<>'{}'::jsonb) then
  perform private.ai_wake();
 end if;
end $$;
revoke all on function private.account_tick() from public, anon, authenticated;

select cron.schedule('account-job-tick', '* * * * *', 'select private.account_tick()');
