-- Messages from FitLog's operator to one member, and pushes that leave by themselves (extends PL-6, 20261227090000_pl6_push.sql).
--
-- 1. A new inbox notice, `message`, holds a title and a text the operator wrote. It is the only notice whose push carries its own
--    words; every other push stays generic (PRD 22.1). Only the service role can send one, to one account named by its email.
-- 2. push-dispatch-v1 had no scheduler. The database now wakes it when a push is queued and each minute while one is due, with the
--    Vault secrets that already wake worker-v1 (ai_worker_url, ai_worker_key). Without them, or without the function's push
--    credentials, nothing is sent and the inbox works as before.

-- ---------------------------------------------------------------- the notice
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check(kind in ('export_ready','export_failed','ai_ready','ai_failed','message'));
alter table public.notifications drop constraint notifications_destination_check;
alter table public.notifications add constraint notifications_destination_check check(
 destination ~ '^account/export/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or destination='account/exports'
 or destination ~ '^food/analysis/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or destination='notifications');
-- 80 and 500 characters of up to four bytes; every other notice keeps the small limit.
alter table public.notifications drop constraint notifications_params_check;
alter table public.notifications add constraint notifications_params_check check(
 jsonb_typeof(params)='object' and pg_column_size(params)<=case when kind='message' then 4096 else 512 end);
alter table private.push_outbox drop constraint push_outbox_copy_key_check;
alter table private.push_outbox add constraint push_outbox_copy_key_check check(copy_key in ('push.generic','push.message'));

-- As in 20261215090100_mb7_inbox_reminders.sql, with the copy key following the kind.
create or replace function private.notify(p_owner uuid,p_kind text,p_destination text,p_params jsonb,p_dedupe text) returns uuid language plpgsql security definer set search_path='' as $$
declare nid uuid;
begin
 insert into public.notifications(owner_id,kind,destination,params,dedupe_key) values(p_owner,p_kind,p_destination,coalesce(p_params,'{}'::jsonb),p_dedupe)
  on conflict(owner_id,dedupe_key) do nothing returning id into nid;
 if nid is not null then
  insert into private.push_outbox(notification_id,owner_id,copy_key,destination)
   values(nid,p_owner,case when p_kind='message' then 'push.message' else 'push.generic' end,p_destination);
 end if;
 return nid;
end $$;

-- Closes or returns what can no longer finish by itself. A push whose worker died goes back to the queue, or fails after its last
-- attempt; one nobody sent in a day expires; a ticket whose receipt never came within a day is closed. push_claim did the first
-- two (20261227090000_pl6_push.sql); push_tick needs them as well while sending is off or has no credentials.
create function private.push_settle() returns void language plpgsql security definer set search_path='' as $$
begin
 update private.push_deliveries set status=case when attempts>=4 then 'failed' else 'queued' end,reason='WORKER_LOST',claim_id=null,updated_at=now()
  where status='sending' and claimed_at<=now()-interval '5 minutes';
 update private.push_deliveries set status='expired',reason='EXPIRED',updated_at=now() where status='queued' and expires_at<=now();
 update private.push_deliveries set status='expired',reason='RECEIPT_UNAVAILABLE',updated_at=now()
  where status='ticketed' and claimed_at<=now()-interval '24 hours';
end $$;

-- As in 20261227090000_pl6_push.sql, with one addition: a push.message claim also returns the title and text to show.
create or replace function private.push_claim(p_limit integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare claimed jsonb;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'The limit is 1 to 100' using errcode='22023'; end if;
 perform private.push_settle();
 update private.push_deliveries d set status='failed',reason='ACCOUNT_INACTIVE',updated_at=now()
  from public.profiles p where p.id=d.owner_id and p.status<>'active' and d.status='queued';
 with due as (
  select d.id from private.push_deliveries d where d.status='queued' and d.run_after<=now()
   order by d.run_after,d.created_at,d.id for update skip locked limit p_limit
 ),taken as (
  update private.push_deliveries d set status='sending',attempts=d.attempts+1,claim_id=gen_random_uuid(),claimed_at=now(),updated_at=now()
   from due where d.id=due.id returning d.id,d.claim_id,d.token_id,d.push_id,d.run_after,d.created_at
 )
 select coalesce(jsonb_agg(jsonb_build_object('deliveryId',k.id,'claimId',k.claim_id,'token',t.token,'copyKey',o.copy_key,'destination',o.destination)
    ||case when o.copy_key='push.message' then jsonb_build_object('message',
       jsonb_build_object('title',n.params->>'title','body',n.params->>'body')) else '{}'::jsonb end
   order by k.run_after,k.created_at,k.id),'[]'::jsonb) into claimed
  from taken k join private.push_tokens t on t.id=k.token_id join private.push_outbox o on o.id=k.push_id
   join public.notifications n on n.id=o.notification_id;
 return jsonb_build_object('messages',claimed);
end $$;

-- ---------------------------------------------------------------- sending one
-- What became of a message: whether it was opened in the inbox, and the state of its push on each phone it was queued for. A phone
-- the provider reported gone is no longer listed. `sending` says whether pushes are switched on at all, and whether the database can
-- send and retry them by itself.
create function private.member_message_status(p_notice uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare n public.notifications;
begin
 select * into n from public.notifications x where x.id=p_notice and x.kind='message';
 if n.id is null then raise exception 'Message not found' using errcode='PT404'; end if;
 return jsonb_build_object('noticeId',n.id,'read',n.read_at is not null,'phones',coalesce((
  select jsonb_agg(jsonb_build_object('platform',t.platform,'status',d.status,'reason',d.reason) order by d.created_at,d.id)
   from private.push_outbox o join private.push_deliveries d on d.push_id=o.id join private.push_tokens t on t.id=d.token_id
   where o.notification_id=n.id),'[]'::jsonb),
  'sending',jsonb_build_object('on',private.flag_on('messaging'),'automatic',private.push_target() is not null));
end $$;

-- Writes the message to the member's inbox and queues it for their phones. The operation id makes a repeated call the same message.
create function private.member_message_send(p_operation_id uuid,p_email text,p_title text,p_body text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_title text:=btrim(p_title,E' \t\r\n');v_body text:=btrim(replace(p_body,E'\r\n',E'\n'),E' \t\r\n');found_ids uuid[];target uuid;words jsonb;notice uuid;
begin
 if p_operation_id is null then raise exception 'An operation id is required' using errcode='22023'; end if;
 if v_title is null or char_length(v_title) not between 1 and 80 or v_title ~ '[[:cntrl:]]' then
  raise exception 'The title is one line of 1 to 80 characters' using errcode='22023';
 end if;
 if v_body is null or char_length(v_body) not between 1 and 500 or replace(v_body,E'\n','') ~ '[[:cntrl:]]' then
  raise exception 'The message is 1 to 500 characters' using errcode='22023';
 end if;
 select array_agg(u.id) into found_ids from auth.users u join public.profiles p on p.id=u.id
  where lower(u.email)=lower(btrim(p_email)) and p.status='active';
 if coalesce(cardinality(found_ids),0)<>1 then raise exception 'No active account has this email' using errcode='PT404'; end if;
 target:=found_ids[1];
 words:=jsonb_build_object('title',v_title,'body',v_body);
 notice:=private.notify(target,'message','notifications',words,'message:'||p_operation_id::text);
 if notice is null then
  select x.id into notice from public.notifications x
   where x.owner_id=target and x.dedupe_key='message:'||p_operation_id::text and x.params=words;
  if notice is null then raise exception 'This operation id already sent another message' using errcode='PT409'; end if;
 end if;
 return private.member_message_status(notice);
end $$;
revoke all on function private.member_message_status(uuid),private.member_message_send(uuid,text,text,text) from public,anon,authenticated;
grant execute on function private.member_message_status(uuid),private.member_message_send(uuid,text,text,text) to service_role;
create function public.member_message_send_v1(p_operation_id uuid,p_email text,p_title text,p_body text) returns jsonb language sql security invoker set search_path='' as $$select private.member_message_send(p_operation_id,p_email,p_title,p_body)$$;
create function public.member_message_status_v1(p_notice uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.member_message_status(p_notice)$$;
revoke all on function public.member_message_send_v1(uuid,text,text,text),public.member_message_status_v1(uuid) from public,anon,authenticated;
grant execute on function public.member_message_send_v1(uuid,text,text,text),public.member_message_status_v1(uuid) to service_role;

-- ---------------------------------------------------------------- leaving by itself
-- Posts push-dispatch-v1, the neighbour of the worker the Vault names. pg_net sends after the caller's transaction commits.
-- The address is null unless both secrets are there and name the worker.
create function private.push_target() returns text language sql stable security definer set search_path='' as $$
 select regexp_replace(u.decrypted_secret,'/worker-v1/?$','/push-dispatch-v1') from vault.decrypted_secrets u
  where u.name='ai_worker_url' and u.decrypted_secret ~ '/worker-v1/?$'
   and exists(select 1 from vault.decrypted_secrets k where k.name='ai_worker_key' and k.decrypted_secret is not null)
$$;
create function private.push_wake() returns void language plpgsql security definer set search_path='' as $$
declare target text:=private.push_target();key text;
begin
 if target is null then return; end if;
 select s.decrypted_secret into key from vault.decrypted_secrets s where s.name='ai_worker_key';
 perform net.http_post(url:=target,body:='{}'::jsonb,
  headers:=jsonb_build_object('content-type','application/json','authorization','Bearer '||key),timeout_milliseconds:=60000);
end $$;
create function private.push_wake_trigger() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if private.flag_on('messaging') and exists(select 1 from queued) then perform private.push_wake(); end if;
 return null;
end $$;
create trigger push_deliveries_wake after insert on private.push_deliveries referencing new table as queued
 for each statement execute function private.push_wake_trigger();

-- Each minute: retries, receipts and lost claims that are due. Everything is closed within a day, so a project without push
-- credentials, or with messaging off, is not woken for ever.
create function private.push_tick() returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.push_settle();
 if exists(select 1 from private.push_deliveries d where (d.status='queued' and d.run_after<=now() and private.flag_on('messaging'))
   or (d.status='ticketed' and d.run_after<=now())) then
  perform private.push_wake();
 end if;
end $$;
revoke all on function private.push_settle(),private.push_target(),private.push_wake(),private.push_wake_trigger(),private.push_tick() from public,anon,authenticated;
select cron.schedule('push-tick','* * * * *','select private.push_tick()');
