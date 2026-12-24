-- QA-12. account_erasure_failed raises an erasure's attempt cap past every attempt, so that it retries until it completes,
-- but the jobs table (G16) holds every cap at ten: the tenth failure was refused, its alert rolled back with it, and the job
-- only ever lapsed again. An erasure may have any number of attempts.
alter table private.jobs drop constraint jobs_max_attempts_check;
alter table private.jobs add constraint jobs_max_attempts_check
  check (max_attempts >= 1 and (max_attempts <= 10 or kind = 'account.erase'));

-- The missed-deadline alerts (MB-7: an export past 24 hours, an erasure past 30 days) had no hosted caller either. The tick
-- raises them itself, so they do not depend on the worker or its secrets.
create or replace function private.account_tick() returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.account_lifecycle_overdue();
 if exists(select 1 from private.jobs j where j.kind like 'account.%'
     and ((j.status='queued' and j.run_after<=now()) or (j.status='running' and j.lease_expires_at<=now())))
   or exists(select 1 from private.account_exports x where x.expires_at<=now() and x.files<>'{}'::jsonb) then
  perform private.ai_wake();
 end if;
end $$;
