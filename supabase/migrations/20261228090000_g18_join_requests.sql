-- SKELETON (red run only): replaced by the guarded version in the next commit.
create table private.gym_join_requests (
 id uuid primary key default gen_random_uuid(),gym_id uuid not null,member_id uuid not null,invite_id uuid not null,user_id uuid not null,
 status text not null default 'pending',reason text,match_code text,failed_codes integer not null default 0,share_email boolean not null default false,
 notice_version text not null,expires_at timestamptz not null,decided_by uuid,decided_at timestamptz,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
revoke all on private.gym_join_requests from public,anon,authenticated;
create function private.gym_join_request(p_token text,p_notice text,p_share boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare inv private.gym_invites;g text;r private.gym_join_requests;
begin
 select * into inv from private.gym_invites where token_hash=private.gym_token_hash(p_token);
 if not found then return jsonb_build_object('status','rejected','reason','invalid'); end if;
 select name into g from public.gyms where id=inv.gym_id;
 insert into private.gym_join_requests(gym_id,member_id,invite_id,user_id,match_code,share_email,notice_version,expires_at) values(inv.gym_id,inv.member_id,inv.id,auth.uid(),'000000',p_share,p_notice,inv.expires_at) returning * into r;
 return jsonb_build_object('status','requested','requestId',r.id,'gymName',g,'matchCode',r.match_code,'expiresAt',r.expires_at);
end $$;
create function private.gym_join_status() returns jsonb language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('requestId',r.id,'status',r.status,'matchCode',r.match_code)),'[]'::jsonb) from private.gym_join_requests r where r.user_id=auth.uid() $$;
create function private.gym_join_withdraw(p_request uuid) returns jsonb language sql security definer set search_path='' as $$
 update private.gym_join_requests set status='withdrawn' where id=p_request returning jsonb_build_object('requestId',id,'status',status) $$;
create function private.gym_join_requests_list(p_gym uuid) returns jsonb language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from private.gym_join_requests r where r.gym_id=p_gym $$;
create function private.gym_join_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.gym_join_requests;
begin
 if p_command->>'kind'='join.confirm' then
  select * into r from private.gym_join_requests where id=(p_command->'payload'->>'requestId')::uuid;
  update public.gym_members set linked_user_id=r.user_id where id=r.member_id;
  return jsonb_build_object('status','linked','requestId',r.id,'memberId',r.member_id);
 end if;
 return jsonb_build_object('status','unlinked');
end $$;
grant execute on function private.gym_join_request(text,text,boolean),private.gym_join_status(),private.gym_join_withdraw(uuid),private.gym_join_requests_list(uuid),private.gym_join_command(jsonb) to authenticated;
create function public.gym_join_request_v1(p_token text,p_notice text,p_share_email boolean) returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_request(p_token,p_notice,p_share_email)$$;
create function public.gym_join_status_v1() returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_status()$$;
create function public.gym_join_withdraw_v1(p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_withdraw(p_request)$$;
create function public.gym_join_requests_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_requests_list(p_gym)$$;
create function public.gym_join_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_join_command(p_command)$$;
