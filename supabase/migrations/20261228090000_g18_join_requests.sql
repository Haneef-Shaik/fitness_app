-- G18.join: joining a gym without a verified phone (PRD 14.1, 16.1; AC07, AC23). The owner removed mobile-number sign-in, so an account
-- that signed in by email or Google cannot prove it holds the register's number. It may instead ASK to join with the invite code. Nothing is
-- linked until an owner or manager confirms, and to confirm they must type the 6-digit code the person shows them from their own screen.
-- That binds the account to the person in front of the staff: a leaked invite code alone, or a careless tap on the wrong request, links
-- nobody. The verified-phone claim (gym_invite_claim) is unchanged and, where a phone exists, is the only route: a mismatch never falls
-- through to staff. Staff see the register row, when the request was made and, only if the member chose to share it, the confirmed email.

-- 1. The requests. Private; read and written only by the functions below. The email address is never copied: only the member's choice.
create table private.gym_join_requests (
 id uuid primary key default gen_random_uuid(),
 gym_id uuid not null references public.gyms(id) on delete cascade,
 member_id uuid not null,
 invite_id uuid not null references private.gym_invites(id) on delete cascade,
 user_id uuid not null references private.actors(id) on delete restrict,
 status text not null default 'pending' check(status in ('pending','confirmed','declined','cancelled','withdrawn')),
 reason text check(reason is null or reason ~ '^[a-z][a-z_]{1,40}$'),
 match_code text check(match_code is null or match_code ~ '^[0-9]{6}$'),
 failed_codes integer not null default 0 check(failed_codes between 0 and 5),
 share_email boolean not null default false,
 notice_version text not null check(length(notice_version) between 1 and 40),
 expires_at timestamptz not null,
 decided_by uuid references private.actors(id) on delete restrict,
 decided_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(gym_id,member_id) references public.gym_members(gym_id,id) on delete cascade,
 check((status='pending')=(match_code is not null))
);
-- One live request per code, per register row, and per account in a gym.
create unique index gym_join_one_per_invite on private.gym_join_requests(invite_id) where status='pending';
create unique index gym_join_one_per_member on private.gym_join_requests(member_id) where status='pending';
create unique index gym_join_one_per_user on private.gym_join_requests(gym_id,user_id) where status='pending';
create index gym_join_requests_gym on private.gym_join_requests(gym_id,created_at desc);
create index gym_join_requests_user on private.gym_join_requests(user_id,created_at desc);
alter table private.gym_join_requests enable row level security;
revoke all on private.gym_join_requests from public,anon,authenticated;
create trigger gym_join_requests_touch before update on private.gym_join_requests for each row execute function private.touch_updated_at();

insert into private.personal_entities(entity,relation,owner_column,disposition,erase,purge_order,columns,omit_columns,reason) values
 ('gym_join_requests','private.gym_join_requests','user_id','exclude','purge',5,null,'{}','Requests to join a gym: actor keys, the short-lived match code, the choice to share the account email (the address itself is not stored), notice version and state.');

alter table private.gym_link_events drop constraint gym_link_events_kind_check;
alter table private.gym_link_events add constraint gym_link_events_kind_check check(kind in ('invite_issued','invite_revoked','invite_expired','invite_claimed','claim_rejected','token_unknown','unlinked','utility_on','utility_off','join_requested','join_confirmed','join_declined','join_withdrawn'));

-- 2. A request dies with its code or its register row. A confirmation marks the request confirmed before it consumes the invite, so the
-- 'claimed' branch only ever sees a request that someone else's verified-phone claim has overtaken. Offboarding revokes the invites.
create function private.gym_join_invite_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status is distinct from old.status and new.status in ('revoked','expired','claimed') then
  update private.gym_join_requests set status='cancelled',match_code=null,decided_at=now(),
   reason=case new.status when 'claimed' then 'claimed_by_phone' when 'expired' then 'code_expired' else 'code_revoked' end
   where invite_id=new.id and status='pending';
 end if;
 return null;
end $$;
revoke all on function private.gym_join_invite_changed() from public,anon,authenticated;
create trigger gym_join_invite_changed after update of status on private.gym_invites for each row execute function private.gym_join_invite_changed();

create function private.gym_join_member_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.archived and not old.archived then
  update private.gym_join_requests set status='cancelled',match_code=null,decided_at=now(),reason='member_archived' where member_id=new.id and status='pending';
 end if;
 return null;
end $$;
revoke all on function private.gym_join_member_changed() from public,anon,authenticated;
create trigger gym_join_member_changed after update of archived on public.gym_members for each row execute function private.gym_join_member_changed();

-- 3. Is this account still one a link may be made to? Staff-side confirmation runs as the staff member, so the requester's state is read
-- here: active, not banned or deleted, and (to link) a confirmed sign-in and an adult today. A boolean and nothing else leaves this function.
create function private.gym_join_account_ok(p_user uuid,p_to_link boolean) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join public.profiles p on p.id=u.id
  where u.id=p_user and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
  and p.status='active'
  and (not p_to_link or ((u.email_confirmed_at is not null or u.phone_confirmed_at is not null)
   and p.date_of_birth is not null and p.date_of_birth<=(now() at time zone coalesce(p.timezone,'Asia/Kolkata'))::date-interval '18 years'))
  and not exists(select 1 from private.actors a where a.id=p_user and a.erased_at is not null))
$$;
revoke all on function private.gym_join_account_ok(uuid,boolean) from public,anon,authenticated;

create function private.gym_join_code() returns text language plpgsql volatile security definer set search_path='' as $$
declare b bytea:=extensions.gen_random_bytes(4);
begin
 return lpad(((((get_byte(b,0)::bigint<<24)|(get_byte(b,1)<<16)|(get_byte(b,2)<<8)|get_byte(b,3)))%1000000)::text,6,'0');
end $$;
revoke all on function private.gym_join_code() from public,anon,authenticated;

-- 4. The member asks. Refusals are returned values, so they are counted against the same budget as claim attempts. The order of the rules
-- follows gym_invite_claim.
create function private.gym_join_request(p_token text,p_notice text,p_share boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();inv private.gym_invites;mem public.gym_members;g public.gyms;usr record;prof record;notice text:=btrim(coalesce(p_notice,''));
 why text;linked boolean:=false;mine private.gym_join_requests;
begin
 perform private.gym_claim_gate(uid);
 if length(notice) not between 1 and 40 then raise exception 'The notice version is required' using errcode='PT422'; end if;
 if p_share is null then raise exception 'The email choice is required' using errcode='PT422'; end if;
 select * into inv from private.gym_invites where length(coalesce(p_token,''))<=64 and token_hash=private.gym_token_hash(p_token);
 if not found then
  insert into private.gym_link_events(actor_id,kind) values(uid,'token_unknown');
  return jsonb_build_object('status','rejected','reason','invalid');
 end if;
 perform pg_advisory_xact_lock(hashtextextended(inv.gym_id::text,1));
 select * into inv from private.gym_invites where id=inv.id for update;
 select * into g from public.gyms where id=inv.gym_id;
 select * into mem from public.gym_members where id=inv.member_id and gym_id=inv.gym_id;
 select u.phone,u.phone_confirmed_at into usr from auth.users u where u.id=uid;
 select p.date_of_birth,p.timezone into prof from public.profiles p where p.id=uid;
 if g.closed_at is not null or g.offboarded_at is not null or mem.id is null or mem.archived then why:='invalid';
 elsif inv.status='claimed' then
  if inv.claimed_by=uid and mem.linked_user_id=uid then linked:=true; else why:=case when inv.claimed_by=uid then 'invalid' else 'contact_gym' end; end if;
 elsif inv.status not in ('queued','sent','delivered') then why:='invalid';
 elsif inv.expires_at<=now() then
  update private.gym_invites set status='expired',revision=revision+1 where id=inv.id;
  insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(inv.gym_id,inv.member_id,inv.id,uid,'invite_expired','join_after_expiry');
  why:='expired';
 elsif prof.date_of_birth is null or prof.date_of_birth>(now() at time zone coalesce(prof.timezone,'Asia/Kolkata'))::date-interval '18 years' then why:='not_adult';
 elsif usr.phone is not null and usr.phone_confirmed_at is not null then why:='use_verified_phone';
 elsif mem.phone is distinct from inv.recipient_phone then why:='invalid';
 elsif mem.linked_user_id is not null and mem.linked_user_id<>uid then why:='contact_gym';
 elsif mem.linked_user_id=uid then linked:=true;
 elsif exists(select 1 from public.gym_members x where x.gym_id=inv.gym_id and x.linked_user_id=uid) then why:='duplicate_identity';
 end if;
 if linked then return jsonb_build_object('status','already_linked','gymId',inv.gym_id,'memberId',inv.member_id,'gymName',g.name); end if;
 if why is null then
  -- An expired request no longer holds its slot (the partial indexes cannot see the clock).
  update private.gym_join_requests set status='cancelled',match_code=null,reason='request_expired',decided_at=now()
   where gym_id=inv.gym_id and status='pending' and expires_at<=now() and (user_id=uid or member_id=inv.member_id);
  select * into mine from private.gym_join_requests where invite_id=inv.id and status='pending';
  if found then
   if mine.user_id=uid then
    -- Asking again replaces the member's earlier choice, so sharing can be turned off after a lost answer.
    update private.gym_join_requests set share_email=p_share,notice_version=notice where id=mine.id;
    return jsonb_build_object('status','pending','requestId',mine.id,'gymName',g.name,'matchCode',mine.match_code,'expiresAt',mine.expires_at);
   end if;
   why:='contact_gym';
  elsif exists(select 1 from private.gym_join_requests x where x.gym_id=inv.gym_id and x.user_id=uid and x.status='pending') then why:='duplicate_identity';
  -- Ask and withdraw cannot loop for ever on one code.
  elsif (select count(*) from private.gym_join_requests x where x.invite_id=inv.id and x.user_id=uid)>=5 then why:='contact_gym';
  end if;
 end if;
 if why is not null then
  insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(inv.gym_id,inv.member_id,inv.id,uid,'claim_rejected',why);
  return jsonb_build_object('status','rejected','reason',why);
 end if;
 -- Wrong codes belong to the invite: a new request does not give the staff side five fresh tries.
 insert into private.gym_join_requests(gym_id,member_id,invite_id,user_id,match_code,share_email,notice_version,expires_at,failed_codes)
  values(inv.gym_id,inv.member_id,inv.id,uid,private.gym_join_code(),p_share,notice,inv.expires_at,
   (select coalesce(max(x.failed_codes),0) from private.gym_join_requests x where x.invite_id=inv.id)) returning * into mine;
 insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,notice_version) values(inv.gym_id,inv.member_id,inv.id,uid,'join_requested',notice);
 return jsonb_build_object('status','requested','requestId',mine.id,'gymName',g.name,'matchCode',mine.match_code,'expiresAt',mine.expires_at);
end $$;

create function private.gym_join_status() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('requestId',r.id,'gymId',r.gym_id,'gymName',g.name,
   'status',case when r.status='pending' and r.expires_at<=now() then 'expired' else r.status end,
   'requestedAt',r.created_at,'expiresAt',r.expires_at,
   'matchCode',case when r.status='pending' and r.expires_at>now() then r.match_code end) order by r.created_at desc,r.id)
  from (select * from private.gym_join_requests x where x.user_id=uid and x.created_at>now()-interval '30 days' order by x.created_at desc,x.id limit 10) r
  join public.gyms g on g.id=r.gym_id),'[]'::jsonb);
end $$;

create function private.gym_join_withdraw(p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();r private.gym_join_requests;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 update private.gym_join_requests set status='withdrawn',match_code=null,decided_at=now() where id=p_request and user_id=uid and status='pending' returning * into r;
 if not found then raise exception 'Request not found' using errcode='PT404'; end if;
 insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind) values(r.gym_id,r.member_id,r.invite_id,uid,'join_withdrawn');
 return jsonb_build_object('requestId',r.id,'status','withdrawn');
end $$;

-- 5. Staff (owner and manager): the pending requests with the minimum needed to check the person, never the code or the account.
create function private.gym_join_requests_list(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'An owner or manager role is required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('requestId',r.id,'memberId',m.id,'memberNumber',m.number,'memberName',m.name,
   'phoneHint',case when m.phone is null then null else '+91'||repeat('*',6)||right(m.phone,4) end,'joinedOn',m.joined_on,
   'requestedAt',r.created_at,'expiresAt',r.expires_at,
   'email',case when r.share_email then (select u.email from auth.users u where u.id=r.user_id and u.email_confirmed_at is not null) end,
   'attemptsLeft',5-r.failed_codes) order by r.created_at,r.id)
  from (select * from private.gym_join_requests x where x.gym_id=p_gym and x.status='pending' and x.expires_at>now() and private.gym_join_account_ok(x.user_id,false) order by x.created_at,x.id limit 100) r
  join public.gym_members m on m.id=r.member_id and m.gym_id=r.gym_id),'[]'::jsonb);
end $$;

-- 6. Staff decide, or remove a wrong link. A command ID replays the stored answer, so a retried confirm is never counted twice.
create function private.gym_join_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);result jsonb;mem public.gym_members;g public.gyms;r private.gym_join_requests;inv private.gym_invites;
 rid uuid;mid uuid;typed text;detail jsonb;audit_kind text;
begin
 if not private.member_active() or gid is null or oid is null or body is null or jsonb_typeof(body)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager') then raise exception 'An owner or manager role is required' using errcode='42501'; end if;
 perform private.assert_no_health_scope(body);
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  return previous.result;
 end if;
 if kind not in ('join.confirm','join.decline','member.unlink') or kind is null then raise exception 'Unsupported join operation' using errcode='22023'; end if;
 select * into g from public.gyms where id=gid and closed_at is null;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if g.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;

 if kind='member.unlink' then
  begin mid:=(body->>'memberId')::uuid; exception when invalid_text_representation then raise exception 'A member ID is required' using errcode='PT422'; end;
  select * into mem from public.gym_members where id=mid and gym_id=gid for update;
  if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if body->>'expectedRevision' is null or body->>'expectedRevision' !~ '^[0-9]{1,9}$' or (body->>'expectedRevision')::integer<>mem.revision then
   raise exception 'The register row changed; look at it again' using errcode='PT409',hint='register_changed'; end if;
  if mem.linked_user_id is null then raise exception 'This member is not linked to an account' using errcode='PT409',hint='not_linked'; end if;
  update public.gym_members set linked_user_id=null,revision=revision+1 where id=mem.id;
  insert into private.gym_link_events(gym_id,member_id,actor_id,kind,reason) values(gid,mem.id,uid,'unlinked','by_staff');
  result:=jsonb_build_object('status','unlinked','memberId',mem.id);
  audit_kind:='join.unlinked';detail:=jsonb_build_object('memberId',mem.id);
 else
  begin rid:=(body->>'requestId')::uuid; exception when invalid_text_representation then raise exception 'A request ID is required' using errcode='PT422'; end;
  -- Lock order everywhere: the gym, then the invite row, then the request row.
  select * into r from private.gym_join_requests where id=rid and gym_id=gid;
  if not found then raise exception 'Request not found' using errcode='PT404'; end if;
  select * into inv from private.gym_invites where id=r.invite_id for update;
  select * into r from private.gym_join_requests where id=rid for update;
  if r.user_id=uid then raise exception 'Another owner or manager must confirm your own request' using errcode='42501',hint='self_confirmation'; end if;
  if r.status<>'pending' then raise exception 'This request is no longer open' using errcode='PT409',hint='request_closed'; end if;
  if kind='join.decline' then
   update private.gym_join_requests set status='declined',match_code=null,reason='by_staff',decided_by=uid,decided_at=now() where id=r.id;
   update private.gym_invites set status='revoked',revoked_by=uid,revoked_at=now(),revision=revision+1 where id=inv.id and status in ('queued','sent','delivered','failed');
   insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind) values(gid,r.member_id,r.invite_id,uid,'join_declined');
   result:=jsonb_build_object('status','declined','requestId',r.id);
   audit_kind:='join.declined';detail:=jsonb_build_object('requestId',r.id,'memberId',r.member_id);
  else
   if r.expires_at<=now() then raise exception 'This request has expired' using errcode='PT409',hint='request_expired'; end if;
   if inv.status not in ('queued','sent','delivered') or inv.expires_at<=now() then raise exception 'The invitation is no longer valid' using errcode='PT409',hint='code_revoked'; end if;
   select * into mem from public.gym_members where id=r.member_id and gym_id=gid for update;
   if not found or mem.archived then raise exception 'This register row is archived' using errcode='PT409',hint='member_archived'; end if;
   if mem.phone is distinct from inv.recipient_phone then raise exception 'The register changed since the invitation; invite again' using errcode='PT409',hint='register_changed'; end if;
   if mem.linked_user_id is not null then raise exception 'This member is already linked to an account' using errcode='PT409',hint='already_linked'; end if;
   if exists(select 1 from public.gym_members x where x.gym_id=gid and x.linked_user_id=r.user_id) then raise exception 'This account is already linked to another member here' using errcode='PT409',hint='duplicate_identity'; end if;
   if not private.gym_join_account_ok(r.user_id,true) then raise exception 'This account cannot be linked' using errcode='PT409',hint='account_unavailable'; end if;
   typed:=regexp_replace(coalesce(body->>'matchCode',''),'[^0-9]','','g');
   if typed is distinct from r.match_code then
    if r.failed_codes+1>=5 then
     update private.gym_join_requests set status='declined',match_code=null,reason='code_attempts',failed_codes=5,decided_by=uid,decided_at=now() where id=r.id;
     update private.gym_invites set status='revoked',revoked_by=uid,revoked_at=now(),revision=revision+1 where id=inv.id;
     insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(gid,r.member_id,r.invite_id,uid,'join_declined','code_attempts');
    else
     update private.gym_join_requests set failed_codes=failed_codes+1 where id=r.id;
    end if;
    result:=jsonb_build_object('status','code_mismatch','attemptsLeft',5-least(r.failed_codes+1,5));
    audit_kind:='join.code_mismatch';detail:=jsonb_build_object('requestId',r.id,'memberId',r.member_id);
   else
    update public.gym_members set linked_user_id=r.user_id,revision=revision+1 where id=mem.id;
    update private.gym_join_requests set status='confirmed',match_code=null,decided_by=uid,decided_at=now() where id=r.id;
    update private.gym_invites set status='claimed',claimed_by=r.user_id,claimed_at=now(),revision=revision+1 where id=inv.id;
    -- The member's own event carries the notice they accepted: the card and the visit history read the link from it.
    insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,notice_version) values(gid,mem.id,inv.id,r.user_id,'invite_claimed',r.notice_version);
    insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind) values(gid,mem.id,inv.id,uid,'join_confirmed');
    result:=jsonb_build_object('status','linked','requestId',r.id,'memberId',mem.id);
    audit_kind:='join.confirmed';detail:=jsonb_build_object('requestId',r.id,'memberId',mem.id);
   end if;
  end if;
 end if;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,kind,fingerprint,result);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,audit_kind,detail);
 return result;
end $$;

revoke all on function private.gym_join_request(text,text,boolean),private.gym_join_status(),private.gym_join_withdraw(uuid),private.gym_join_requests_list(uuid),private.gym_join_command(jsonb) from public,anon;
grant execute on function private.gym_join_request(text,text,boolean),private.gym_join_status(),private.gym_join_withdraw(uuid),private.gym_join_requests_list(uuid),private.gym_join_command(jsonb) to authenticated;

create function public.gym_join_request_v1(p_token text,p_notice text,p_share_email boolean) returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_request(p_token,p_notice,p_share_email)$$;
create function public.gym_join_status_v1() returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_status()$$;
create function public.gym_join_withdraw_v1(p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_withdraw(p_request)$$;
create function public.gym_join_requests_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_requests_list(p_gym)$$;
create function public.gym_join_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_command(p_command)$$;
revoke all on function public.gym_join_request_v1(text,text,boolean),public.gym_join_status_v1(),public.gym_join_withdraw_v1(uuid),public.gym_join_requests_v1(uuid),public.gym_join_command_v1(jsonb) from public,anon;
grant execute on function public.gym_join_request_v1(text,text,boolean),public.gym_join_status_v1(),public.gym_join_withdraw_v1(uuid),public.gym_join_requests_v1(uuid),public.gym_join_command_v1(jsonb) to authenticated;
