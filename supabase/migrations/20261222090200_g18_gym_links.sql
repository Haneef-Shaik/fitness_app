-- G18.api part 3: adult gym linking (PRD 14.1, 16.1, 22; AC07, AC23). A staff member previews and sends one invite per register row; the
-- invite carries a random single-use token, stored only as a hash, that expires in seven days. A signed-in, adult account whose VERIFIED
-- phone is the register's phone claims it; the token alone proves nothing. A claim writes one thing to the register row (the link) and
-- copies nothing about the person into the gym's records. Every refusal is a returned reason (so wrong attempts are counted and kept);
-- a different account, a minor and a wrong phone learn nothing about the register beyond the reason for their own refusal.

-- 1. Invites and the append-only link events. Both are private: they are read and written only by the functions below.
create table private.gym_invites (
 id uuid primary key,
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
 status text not null check(status in ('queued','sent','delivered','failed','expired','revoked','claimed')),
 recipient_phone text not null check(recipient_phone ~ '^\+91[6-9][0-9]{9}$'),
 basis jsonb not null check(jsonb_typeof(basis)='object'),
 dispatch_id uuid references private.message_dispatches(id),
 expires_at timestamptz not null,
 issued_by uuid not null references private.actors(id) on delete restrict,
 claimed_by uuid references private.actors(id) on delete restrict,
 claimed_at timestamptz,
 revoked_by uuid references private.actors(id) on delete restrict,
 revoked_at timestamptz,
 revision integer not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(gym_id,member_id) references public.gym_members(gym_id,id) on delete cascade,
 check((status='claimed')=(claimed_by is not null and claimed_at is not null)),
 check(status<>'revoked' or revoked_at is not null)
);
-- An eligible register row has at most one live invite (PRD 14.1). A claimed, revoked or expired one is history.
create unique index gym_invites_one_live on private.gym_invites(member_id) where status in ('queued','sent','delivered','failed');
create index gym_invites_gym on private.gym_invites(gym_id,created_at desc);
alter table private.gym_invites enable row level security;
revoke all on private.gym_invites from public,anon,authenticated;
create trigger gym_invites_touch before update on private.gym_invites for each row execute function private.touch_updated_at();

create table private.gym_link_events (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid references public.gyms(id) on delete cascade,
 member_id uuid,
 invite_id uuid,
 actor_id uuid not null references private.actors(id) on delete restrict,
 kind text not null check(kind in ('invite_issued','invite_revoked','invite_expired','invite_claimed','claim_rejected','token_unknown','unlinked','utility_on','utility_off')),
 reason text check(reason is null or reason ~ '^[a-z][a-z_]{1,40}$'),
 notice_version text check(notice_version is null or length(notice_version) between 1 and 40),
 created_at timestamptz not null default now()
);
create index gym_link_events_attempts on private.gym_link_events(actor_id,created_at desc) where kind in ('claim_rejected','token_unknown');
create index gym_link_events_gym on private.gym_link_events(gym_id,created_at desc) where gym_id is not null;
create index gym_link_events_invite on private.gym_link_events(invite_id) where invite_id is not null;
alter table private.gym_link_events enable row level security;
revoke all on private.gym_link_events from public,anon,authenticated;
-- Events are append-only. A row leaves only with its gym a year after the gym closed, or (an unknown-token attempt, which has no gym) after 90 days.
create function private.guard_gym_link_events() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then
  if old.gym_id is null and old.created_at<=now()-interval '90 days' then return old; end if;
  if old.gym_id is not null and exists(select 1 from public.gyms g where g.id=old.gym_id and g.closed_at<=now()-interval '1 year') then return old; end if;
 end if;
 raise exception 'Link events are append-only' using errcode='42501';
end $$;
revoke all on function private.guard_gym_link_events() from public,anon,authenticated;
create trigger gym_link_events_append_only before update or delete on private.gym_link_events for each row execute function private.guard_gym_link_events();
create trigger gym_link_events_no_truncate before truncate on private.gym_link_events for each statement execute function private.guard_gym_link_events();

-- Registered for export and erasure (MB-7): both tables hold the actor key only, no name, number or health field.
insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('gym_invites','private.gym_invites',null,'exclude','keep',null,null,'{}','Gym invitations: token hash, status, actor keys and the invited phone number (recipient_phone, the register number the invite was sent to); no name or health field. Kept with the gym record.'),
 ('gym_link_events','private.gym_link_events',null,'exclude','keep',null,null,'{}','Gym link and claim events: actor key, reason code and notice version only.');

-- 2. Tokens. Twelve characters of a 32-letter alphabet without look-alikes (60 bits), shown as ABCD-EFGH-JKLM and typed without the hyphens.
create function private.gym_invite_token() returns text language plpgsql volatile security definer set search_path='' as $$
declare alphabet constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';raw bytea:=extensions.gen_random_bytes(12);out text:='';
begin
 for i in 0..11 loop out:=out||substr(alphabet,(get_byte(raw,i)&31)+1,1); end loop;
 return out;
end $$;
create function private.gym_token_form(p_token text) returns text language sql immutable set search_path='' as $$
 select upper(regexp_replace(coalesce(p_token,''),'[^A-Za-z0-9]','','g'))
$$;
create function private.gym_token_hash(p_token text) returns text language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(private.gym_token_form(p_token),'UTF8')),'hex')
$$;
revoke all on function private.gym_invite_token(),private.gym_token_form(text),private.gym_token_hash(text) from public,anon,authenticated;

-- 3. Staff side: preview, send, revoke and list. Owner, manager and front desk may invite (PRD 12.1); nobody else.
create function private.gym_invite_hash(p_gym uuid,p_member uuid) returns text language sql stable security definer set search_path='' as $$
 select md5(concat_ws('|',m.revision,m.phone,m.archived,m.linked_user_id is not null,g.name,g.revision,
  (select max(t.version) from private.message_templates t where t.purpose='invite' and t.language='en' and t.active),
  (select concat(i.id,i.status) from private.gym_invites i where i.member_id=m.id and i.status in ('queued','sent','delivered','failed'))))
 from public.gym_members m join public.gyms g on g.id=m.gym_id where m.id=p_member and m.gym_id=p_gym
$$;
revoke all on function private.gym_invite_hash(uuid,uuid) from public,anon,authenticated;

create function private.gym_invite_preview(p_gym uuid,p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);mem public.gym_members;g public.gyms;t private.message_templates;live private.gym_invites;blockers text[]:='{}'::text[];nextAt timestamptz;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 select * into mem from public.gym_members where id=p_member and gym_id=p_gym;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 select * into g from public.gyms where id=p_gym;
 select * into t from private.message_templates x where x.purpose='invite' and x.language='en' and x.active order by x.version desc limit 1;
 select * into live from private.gym_invites where member_id=p_member and status in ('queued','sent','delivered','failed');
 if mem.archived then blockers:=array_append(blockers,'member_archived'); end if;
 if mem.linked_user_id is not null then blockers:=array_append(blockers,'already_linked'); end if;
 if mem.phone is null then blockers:=array_append(blockers,'no_phone'); end if;
 if g.offboarded_at is not null then blockers:=array_append(blockers,'gym_offboarded'); end if;
 if live.id is not null and live.expires_at>now() and live.status<>'failed' and live.created_at>now()-interval '24 hours' then
  blockers:=array_append(blockers,'resend_cooldown');nextAt:=live.created_at+interval '24 hours';
 end if;
 return jsonb_build_object('eligible',cardinality(blockers)=0,'blockers',to_jsonb(blockers),'expectedRevision',mem.revision,'previewHash',private.gym_invite_hash(p_gym,p_member),
  'recipient',case when mem.phone is null then null else '+91'||repeat('*',6)||right(mem.phone,4) end,'nextAllowedAt',nextAt,
  'live',case when live.id is null then null else jsonb_build_object('id',live.id,'status',case when live.expires_at<=now() then 'expired' else live.status end,'createdAt',live.created_at,'expiresAt',live.expires_at) end,
  'message',jsonb_build_object('purpose','invite','language',t.language,'templateVersion',t.version,'authorizationBasis',t.authorization_basis,
   'text',private.message_render(t.body,t.variables,jsonb_build_object('gym_name',g.name,'code','XXXX-XXXX-XXXX')),'validDays',7));
end $$;
revoke all on function private.gym_invite_preview(uuid,uuid) from public,anon;
grant execute on function private.gym_invite_preview(uuid,uuid) to authenticated;
create function public.gym_invite_preview_staff_v1(p_gym uuid,p_member uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_invite_preview(p_gym,p_member)$$;
revoke all on function public.gym_invite_preview_staff_v1(uuid,uuid) from public,anon;
grant execute on function public.gym_invite_preview_staff_v1(uuid,uuid) to authenticated;

create function private.gym_invite_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);result jsonb;mem public.gym_members;g public.gyms;live private.gym_invites;
 mid uuid;iid uuid;notice text;token text;sent jsonb;detail jsonb;expires timestamptz;
begin
 if not private.member_active() or gid is null or oid is null or body is null or jsonb_typeof(body)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 perform private.assert_no_health_scope(body);
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 if kind not in ('invite.send','invite.revoke') then raise exception 'Unsupported invite operation' using errcode='22023'; end if;
 select * into g from public.gyms where id=gid and closed_at is null;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 if kind='invite.send' then
  begin
   mid:=(body->>'memberId')::uuid;iid:=(body->>'inviteId')::uuid;
  exception when invalid_text_representation then raise exception 'A member ID and an invitation ID are required' using errcode='PT422';
  end;
  notice:=btrim(coalesce(body->>'noticeVersion',''));
  if mid is null or iid is null or length(notice) not between 1 and 40 then raise exception 'A member ID, an invitation ID and the enrolment notice version are required' using errcode='PT422'; end if;
  if exists(select 1 from private.gym_invites where id=iid and gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if exists(select 1 from private.gym_invites where id=iid) then raise exception 'This invitation ID is already used' using errcode='PT409'; end if;
  select * into mem from public.gym_members where id=mid and gym_id=gid for update;
  if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if body->>'expectedRevision' is null or body->>'expectedRevision' !~ '^[0-9]{1,9}$' then raise exception 'The expected revision must be a whole number' using errcode='PT422'; end if;
  if (body->>'expectedRevision')::integer<>mem.revision then raise exception 'The register row changed; preview the invitation again' using errcode='PT409',hint='register_changed'; end if;
  if mem.archived then raise exception 'An archived member cannot be invited' using errcode='PT409',hint='member_archived'; end if;
  if mem.linked_user_id is not null then raise exception 'This member is already linked to an account' using errcode='PT409',hint='already_linked'; end if;
  if mem.phone is null then raise exception 'The member has no phone number to invite' using errcode='PT422',hint='no_phone'; end if;
  if body->>'previewHash' is distinct from private.gym_invite_hash(gid,mid) then raise exception 'The invitation changed since the preview; review it again' using errcode='PT409',hint='preview_changed'; end if;
  -- Lock order everywhere: the message row, then the invite row (the worker and the sync trigger take them in that order).
  perform 1 from private.message_dispatches x where x.id=(select i.dispatch_id from private.gym_invites i where i.member_id=mid and i.status in ('queued','sent','delivered','failed')) for update;
  select * into live from private.gym_invites where member_id=mid and status in ('queued','sent','delivered','failed') for update;
  if found then
   if live.expires_at>now() and live.status<>'failed' and live.created_at>now()-interval '24 hours' then raise exception 'An invitation was sent less than 24 hours ago' using errcode='PT409',hint='resend_cooldown'; end if;
   update private.gym_invites set status=case when expires_at<=now() then 'expired' else 'revoked' end,revoked_by=case when expires_at<=now() then null else uid end,revoked_at=case when expires_at<=now() then null else now() end,revision=revision+1 where id=live.id;
   update private.message_dispatches set status='cancelled',reason='INVITE_REPLACED' where id=live.dispatch_id and status='queued';
   insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(gid,mid,live.id,uid,case when live.expires_at<=now() then 'invite_expired' else 'invite_revoked' end,'replaced');
  end if;
  token:=private.gym_invite_token();
  expires:=now()+interval '7 days';
  insert into private.gym_invites(id,gym_id,member_id,token_hash,status,recipient_phone,basis,expires_at,issued_by)
   values(iid,gid,mid,private.gym_token_hash(token),'queued',mem.phone,jsonb_build_object('basis','utility_enrollment_notice','noticeVersion',notice,'registerNotice',mem.notice_version,'source','gym_register'),expires,uid);
  sent:=private.message_enqueue(gid,mid,'invite','en',jsonb_build_object('gym_name',g.name,'code',substr(token,1,4)||'-'||substr(token,5,4)||'-'||substr(token,9,4)),'invite:'||iid);
  update private.gym_invites set dispatch_id=(sent->>'id')::uuid where id=iid;
  insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,notice_version) values(gid,mid,iid,uid,'invite_issued',notice);
  result:=jsonb_build_object('inviteId',iid,'memberId',mid,'status','queued','expiresAt',expires,'messageId',(sent->>'id')::uuid);
  detail:=jsonb_build_object('inviteId',iid,'memberId',mid);
 else
  begin iid:=(body->>'inviteId')::uuid; exception when invalid_text_representation then raise exception 'An invitation ID is required' using errcode='PT422'; end;
  perform 1 from private.message_dispatches x where x.id=(select i.dispatch_id from private.gym_invites i where i.id=iid and i.gym_id=gid) for update;
  select * into live from private.gym_invites where id=iid and gym_id=gid for update;
  if not found then raise exception 'Invitation not found' using errcode='PT404'; end if;
  if live.status='claimed' then raise exception 'This invitation was already claimed' using errcode='PT409',hint='already_claimed'; end if;
  if live.status in ('revoked','expired') then
   result:=jsonb_build_object('inviteId',iid,'status',live.status);
  else
   update private.gym_invites set status='revoked',revoked_by=uid,revoked_at=now(),revision=revision+1 where id=iid;
   update private.message_dispatches set status='cancelled',reason='INVITE_REVOKED' where id=live.dispatch_id and status='queued';
   insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind) values(gid,live.member_id,iid,uid,'invite_revoked');
   result:=jsonb_build_object('inviteId',iid,'status','revoked');
  end if;
  detail:=result;
 end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fingerprint,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,kind,detail);
 return result;
end $$;
revoke all on function private.gym_invite_command(jsonb) from public,anon;
grant execute on function private.gym_invite_command(jsonb) to authenticated;
create function public.gym_invite_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_invite_command(p_command)$$;
revoke all on function public.gym_invite_command_v1(jsonb) from public,anon;
grant execute on function public.gym_invite_command_v1(jsonb) to authenticated;

-- The list shows each invite's status (expired is computed), its message's delivery state and whether a claim failed on the phone. It
-- names no claimant and carries no token, number or text.
create function private.gym_invites_list(p_gym uuid,p_member uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'memberId',i.member_id,
   'status',case when i.status in ('queued','sent','delivered','failed') and i.expires_at<=now() then 'expired' else i.status end,
   'createdAt',i.created_at,'expiresAt',i.expires_at,'claimedAt',i.claimed_at,'revokedAt',i.revoked_at,
   'message',case when d.id is null then null else jsonb_build_object('status',d.status,'reason',d.reason,'sentAt',d.sent_at,'deliveredAt',d.delivered_at,'failedAt',d.failed_at,'costPaise',d.cost_paise) end,
   'phoneMismatch',exists(select 1 from private.gym_link_events e where e.invite_id=i.id and e.kind='claim_rejected' and e.reason='phone_mismatch')) order by i.created_at desc,i.id)
  from (select * from private.gym_invites x where x.gym_id=p_gym and (p_member is null or x.member_id=p_member) order by x.created_at desc,x.id limit 200) i
  left join private.message_dispatches d on d.id=i.dispatch_id),'[]'::jsonb);
end $$;
revoke all on function private.gym_invites_list(uuid,uuid) from public,anon;
grant execute on function private.gym_invites_list(uuid,uuid) to authenticated;
create function public.gym_invites_v1(p_gym uuid,p_member uuid default null) returns jsonb language sql security invoker set search_path='' as $$select private.gym_invites_list(p_gym,p_member)$$;
revoke all on function public.gym_invites_v1(uuid,uuid) from public,anon;
grant execute on function public.gym_invites_v1(uuid,uuid) to authenticated;

-- 4. The invite follows its message (queued, sent, delivered, failed) and never goes backwards; delivered is never downgraded.
create function private.gym_invite_sync() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.purpose='invite' and new.status is distinct from old.status then
  update private.gym_invites set status=case
    when new.status='delivered' then 'delivered'
    when new.status='sent' then 'sent'
    else 'failed' end
   where dispatch_id=new.id and status in ('queued','sent','delivered','failed')
    and ((new.status='delivered' and status<>'delivered')
     or (new.status='sent' and status='queued')
     or (new.status in ('failed','suppressed') and status in ('queued','sent')));
 end if;
 return null;
end $$;
revoke all on function private.gym_invite_sync() from public,anon,authenticated;
create trigger message_dispatch_invite_sync after update of status on private.message_dispatches for each row execute function private.gym_invite_sync();

-- An offboarded gym keeps no live invitation: its queued messages are cancelled and every live token is revoked.
create function private.gym_invite_offboard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.offboarded_at is not null and old.offboarded_at is null then
  update private.gym_invites set status='revoked',revoked_at=now(),revision=revision+1 where gym_id=new.id and status in ('queued','sent','delivered','failed');
  update private.message_dispatches set status='cancelled',reason='GYM_OFFBOARDED' where gym_id=new.id and status='queued';
 end if;
 return null;
end $$;
revoke all on function private.gym_invite_offboard() from public,anon,authenticated;
create trigger gym_invites_offboard after update of offboarded_at on public.gyms for each row execute function private.gym_invite_offboard();

-- 5. The member side. Both functions need an active account (a signed-in adult who finished onboarding), and wrong attempts are
-- counted per account: ten refusals in fifteen minutes stop further tries for the rest of the window (429).
create function private.gym_claim_gate(p_uid uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_uid is null or not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 -- One caller at a time per account, so parallel requests cannot all read a count below the limit.
 perform pg_advisory_xact_lock(hashtextextended(p_uid::text,2));
 if (select count(*) from private.gym_link_events e where e.actor_id=p_uid and e.kind in ('claim_rejected','token_unknown') and e.created_at>now()-interval '15 minutes')>=10 then
  raise exception 'Too many wrong attempts; try again in a few minutes' using errcode='PT429',hint='claim_rate_limited';
 end if;
end $$;
revoke all on function private.gym_claim_gate(uuid) from public,anon,authenticated;

create function private.gym_invite_lookup(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();inv private.gym_invites;g public.gyms;
begin
 perform private.gym_claim_gate(uid);
 select * into inv from private.gym_invites where length(coalesce(p_token,''))<=64 and token_hash=private.gym_token_hash(p_token);
 if not found then
  insert into private.gym_link_events(actor_id,kind) values(uid,'token_unknown');
  return jsonb_build_object('status','invalid');
 end if;
 select * into g from public.gyms where id=inv.gym_id;
 if inv.status not in ('queued','sent','delivered') or g.closed_at is not null or g.offboarded_at is not null then
  insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(inv.gym_id,inv.member_id,inv.id,uid,'claim_rejected','lookup_invalid');
  return jsonb_build_object('status','invalid');
 end if;
 if inv.expires_at<=now() then
  insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(inv.gym_id,inv.member_id,inv.id,uid,'claim_rejected','lookup_expired');
  return jsonb_build_object('status','expired');
 end if;
 -- Gym name and expiry only: no phone, no member name, no dues before the claim is confirmed.
 return jsonb_build_object('status','valid','gymName',g.name,'expiresAt',inv.expires_at);
end $$;
revoke all on function private.gym_invite_lookup(text) from public,anon;
grant execute on function private.gym_invite_lookup(text) to authenticated;
create function public.gym_invite_lookup_v1(p_token text) returns jsonb language sql security invoker set search_path='' as $$select private.gym_invite_lookup(p_token)$$;
revoke all on function public.gym_invite_lookup_v1(text) from public,anon;
grant execute on function public.gym_invite_lookup_v1(text) to authenticated;

create function private.gym_invite_claim(p_token text,p_notice text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();inv private.gym_invites;mem public.gym_members;g public.gyms;usr record;prof record;notice text:=btrim(coalesce(p_notice,''));
 why text;linked boolean:=false;h text;
begin
 perform private.gym_claim_gate(uid);
 if length(notice) not between 1 and 40 then raise exception 'The notice version is required' using errcode='PT422'; end if;
 h:=private.gym_token_hash(p_token);
 select * into inv from private.gym_invites where length(coalesce(p_token,''))<=64 and token_hash=h;
 if not found then
  insert into private.gym_link_events(actor_id,kind) values(uid,'token_unknown');
  return jsonb_build_object('status','rejected','reason','invalid');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(inv.gym_id::text,1));
 select * into inv from private.gym_invites where id=inv.id for update;
 select * into g from public.gyms where id=inv.gym_id;
 select * into mem from public.gym_members where id=inv.member_id and gym_id=inv.gym_id for update;
 select u.phone,u.phone_confirmed_at into usr from auth.users u where u.id=uid;
 select p.date_of_birth,p.timezone into prof from public.profiles p where p.id=uid;
 -- The first matching rule decides; a refusal is recorded against the account and the invite, and nothing else changes.
 if g.closed_at is not null or g.offboarded_at is not null or mem.id is null or mem.archived then why:='invalid';
 elsif inv.status='claimed' then
  if inv.claimed_by=uid and mem.linked_user_id=uid then linked:=true; else why:=case when inv.claimed_by=uid then 'invalid' else 'contact_gym' end; end if;
 elsif inv.status not in ('queued','sent','delivered') then why:='invalid';
 elsif inv.expires_at<=now() then
  update private.gym_invites set status='expired',revision=revision+1 where id=inv.id;
  insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(inv.gym_id,inv.member_id,inv.id,uid,'invite_expired','claim_after_expiry');
  why:='expired';
 elsif prof.date_of_birth is null or prof.date_of_birth>(now() at time zone coalesce(prof.timezone,'Asia/Kolkata'))::date-interval '18 years' then why:='not_adult';
 elsif usr.phone is null or usr.phone_confirmed_at is null then why:='phone_unverified';
 elsif mem.phone is distinct from inv.recipient_phone or mem.phone is distinct from '+'||regexp_replace(usr.phone,'[^0-9]','','g') then why:='phone_mismatch';
 elsif mem.linked_user_id is not null and mem.linked_user_id<>uid then why:='contact_gym';
 elsif mem.linked_user_id=uid then linked:=true;
 elsif exists(select 1 from public.gym_members x where x.gym_id=inv.gym_id and x.linked_user_id=uid and x.id<>mem.id) then why:='duplicate_identity';
 end if;
 if why is not null then
  insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(inv.gym_id,inv.member_id,inv.id,uid,'claim_rejected',why);
  return jsonb_build_object('status','rejected','reason',why);
 end if;
 if not linked then
  update public.gym_members set linked_user_id=uid,revision=revision+1 where id=mem.id and linked_user_id is null;
  update private.gym_invites set status='claimed',claimed_by=uid,claimed_at=now(),revision=revision+1 where id=inv.id;
  insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,notice_version) values(inv.gym_id,inv.member_id,inv.id,uid,'invite_claimed',notice);
  -- The owner's audit shows that a link happened, not which account made it.
  insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(inv.gym_id,'00000000-0000-4000-8000-00000000a001',inv.id,'invite.claimed',jsonb_build_object('inviteId',inv.id,'memberId',inv.member_id));
 end if;
 return jsonb_build_object('status',case when linked then 'already_linked' else 'linked' end,'gymId',inv.gym_id,'memberId',inv.member_id,'gymName',g.name);
end $$;
revoke all on function private.gym_invite_claim(text,text) from public,anon;
grant execute on function private.gym_invite_claim(text,text) to authenticated;
create function public.gym_invite_claim_v1(p_token text,p_notice text) returns jsonb language sql security invoker set search_path='' as $$select private.gym_invite_claim(p_token,p_notice)$$;
revoke all on function public.gym_invite_claim_v1(text,text) from public,anon;
grant execute on function public.gym_invite_claim_v1(text,text) to authenticated;

-- 6. Operational permissions the member controls (PRD 16.1, N-05): utility messages on or off, and unlinking. There is no health switch.
create function private.gym_utility_set(p_gym uuid,p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();mid uuid;
begin
 if p_enabled is null then raise exception 'on or off is required' using errcode='PT422'; end if;
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select m.id into mid from public.gym_members m join public.gyms x on x.id=m.gym_id where m.gym_id=p_gym and m.linked_user_id=uid and x.closed_at is null;
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 insert into private.gym_member_prefs(gym_id,member_id,utility_messages) values(p_gym,mid,p_enabled) on conflict(gym_id,member_id) do update set utility_messages=excluded.utility_messages,updated_at=now();
 insert into private.gym_link_events(gym_id,member_id,actor_id,kind) values(p_gym,mid,uid,case when p_enabled then 'utility_on' else 'utility_off' end);
 return jsonb_build_object('gymId',p_gym,'utilityMessages',p_enabled);
end $$;
revoke all on function private.gym_utility_set(uuid,boolean) from public,anon;
grant execute on function private.gym_utility_set(uuid,boolean) to authenticated;
create function public.gym_utility_set_v1(p_gym uuid,p_enabled boolean) returns jsonb language sql security invoker set search_path='' as $$select private.gym_utility_set(p_gym,p_enabled)$$;
revoke all on function public.gym_utility_set_v1(uuid,boolean) from public,anon;
grant execute on function public.gym_utility_set_v1(uuid,boolean) to authenticated;

create function private.gym_unlink(p_gym uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();mid uuid;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 -- The link alone changes (no revision bump): the read-only guard of an offboarded gym lets that one change through, so a member can always withdraw.
 update public.gym_members set linked_user_id=null where gym_id=p_gym and linked_user_id=uid returning id into mid;
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 insert into private.gym_link_events(gym_id,member_id,actor_id,kind) values(p_gym,mid,uid,'unlinked');
 return jsonb_build_object('gymId',p_gym,'status','unlinked');
end $$;
revoke all on function private.gym_unlink(uuid) from public,anon;
grant execute on function private.gym_unlink(uuid) to authenticated;
create function public.gym_unlink_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_unlink(p_gym)$$;
revoke all on function public.gym_unlink_v1(uuid) from public,anon;
grant execute on function public.gym_unlink_v1(uuid) to authenticated;

-- 7. The card now also says what the member has agreed to (operational only), from the link event and the utility choice.
create or replace function private.my_gym_card(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();mid uuid;card jsonb;g public.gyms;linkedAt timestamptz;noticeV text;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select m.id into mid from public.gym_members m join public.gyms x on x.id=m.gym_id where m.gym_id=p_gym and m.linked_user_id=uid and x.closed_at is null;
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 select * into g from public.gyms where id=p_gym;
 select e.created_at,e.notice_version into linkedAt,noticeV from private.gym_link_events e where e.gym_id=p_gym and e.member_id=mid and e.actor_id=uid and e.kind='invite_claimed' order by e.created_at desc limit 1;
 card:=private.gym_account(p_gym,mid);
 card:=jsonb_set(card,'{member}',(card->'member')-'notes'-'tags'-'external_id');
 card:=jsonb_set(card,'{payments}',coalesce((select jsonb_agg(e-'note' order by o) from jsonb_array_elements(card->'payments') with ordinality t(e,o)),'[]'::jsonb));
 return (card-'requests'-'creditLabel')||jsonb_build_object('gym',jsonb_build_object('id',g.id,'name',g.name,'code',g.code,'timezone',g.timezone),
  'permissions',jsonb_build_object('operationalLinkSince',linkedAt,'noticeVersion',noticeV,'utilityMessages',private.gym_utility_allowed(p_gym,mid)));
end $$;
