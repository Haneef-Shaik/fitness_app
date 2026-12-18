-- G17.owner (decision D16, tracker OD18-D16): gym_command_v1 carries `ownerId`, the id of the account that queued the command, and the
-- server refuses a command whose owner id is not the signed-in account. A sign-out and a new sign-in between the app's account check
-- and the network send can then never record a payment under another staff member's name. Replaces private.gym_command (the wrapper
-- every gym_command_v1 call goes through; public.gym_command_v1 is unchanged) with `create or replace`: the body is the one from
-- 20261212090600_g17_derived_uuid.sql with the owner check in front and the key taken out of the command that goes on.
--   missing owner id  -> HTTP 412, code PT412, hint owner_missing   (every caller must send it)
--   not an account id -> HTTP 422, code PT422, hint owner_invalid   (null, a number, text, an object)
--   another account   -> HTTP 412, code PT412, hint owner_mismatch  (nothing is applied, stored or replayed)
-- The refusals name no account. The persisted section of the contract is unchanged; the app-facing envelope is `gymCommandSchema`
-- in contract 0.11.0. The other command surfaces (import, lifecycle, freeze, admin, job enqueue) are not changed by this goal.
CREATE OR REPLACE FUNCTION private.gym_command(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare gid uuid;kind text;body jsonb;scope text;cmd jsonb;uid uuid;owner_text text;
begin
 -- G17.owner (decision D16): the command names the account that queued it, and the signed-in account must be that account. This is
 -- the first thing looked at, before the gym, the role, the kind or any stored answer, so a command queued by one account is never
 -- answered, replayed or applied for another. The key is taken out before the command goes on, so the replay fingerprint (an md5 of
 -- the command text, kept in public.gym_commands) is the one a command sent before this field existed already has.
 if jsonb_typeof(p_command) is distinct from 'object' or not (p_command ? 'ownerId') then
  raise exception 'This command does not say which account queued it' using errcode='PT412',hint='owner_missing';
 end if;
 owner_text:=case when jsonb_typeof(p_command->'ownerId')='string' then p_command->>'ownerId' end;
 if owner_text is null or owner_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  raise exception 'The owner id must be the id of an account' using errcode='PT422',hint='owner_invalid';
 end if;
 uid:=auth.uid();
 if uid is null or owner_text::uuid<>uid then
  raise exception 'This command was queued by another account and was not applied' using errcode='PT412',hint='owner_mismatch';
 end if;
 cmd:=p_command-'ownerId';
 gid:=(cmd->>'gymId')::uuid;kind:=cmd->>'kind';body:=cmd->'payload';
 if private.member_active() and gid is not null and jsonb_typeof(body)='object' then
  scope:=private.gym_scope(gid);
  if kind='gym.create' then
   if exists(select 1 from public.gyms where id=gid) and scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
  else
   if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
   if scope='member' then raise exception 'A staff role is required' using errcode='42501'; end if;
  end if;
  perform private.assert_no_health_scope(body);
  perform private.assert_gym_ids_not_foreign(gid,kind,body);
  if kind<>'gym.create' then
   if exists(select 1 from public.gyms g where g.id=gid and g.offboarded_at is not null)
    and not exists(select 1 from public.gym_commands c where c.gym_id=gid and c.id::text=cmd->>'id') then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
   -- F2: the core casts this field with ::boolean, which accepts 'yes', '1', 't', 'on' and prefixes. Front desk never sends the key
   -- at all, and anyone else must send a real boolean.
   if kind='payment.record' and body ? 'reviewDuplicateReference' then
    if scope='front_desk' then raise exception 'A duplicate payment reference needs an owner or manager review' using errcode='42501'; end if;
    if jsonb_typeof(body->'reviewDuplicateReference')<>'boolean' then raise exception 'reviewDuplicateReference must be true or false' using errcode='PT422'; end if;
   end if;
  end if;
 end if;
 if kind in ('finance.group','request.prepare','request.approve','request.reject','request.cancel') then return private.gym_finance_command(cmd); end if;
 return private.gym_command_core(cmd);
exception
 when no_data_found then raise exception 'Gym record not found' using errcode='PT404';
 when serialization_failure then
  if sqlerrm like 'Possible duplicate payment reference%' then raise exception '%',sqlerrm using errcode='PT409',hint='duplicate_reference'; end if;
  if sqlerrm in ('Member account changed; review current amounts','Member changed','Membership changed') then raise exception '%',sqlerrm using errcode='PT409',hint='stale_revision'; end if;
  raise exception '%',sqlerrm using errcode='PT409';
end $function$;

revoke all on function private.gym_command(jsonb) from public,anon;
grant execute on function private.gym_command(jsonb) to authenticated;
