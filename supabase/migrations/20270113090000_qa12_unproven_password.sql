-- QA-12: a password chosen before the address was confirmed is dropped when the confirmation comes from a message asked
-- for more than ten minutes after the account was made. The member then signs in by code, or sets or resets a password.

create function private.drop_unproven_password() returns trigger
language plpgsql set search_path = '' as $$
begin
  if greatest(old.confirmation_sent_at, old.recovery_sent_at) > old.created_at + interval '10 minutes' then
    new.encrypted_password := '';
  end if;
  return new;
end $$;

revoke all on function private.drop_unproven_password() from public, anon, authenticated;

create trigger drop_unproven_password before update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function private.drop_unproven_password();

-- The member is told: a session may ask whether its own account has a stored password, and nothing else about it. It is not
-- gated on an active profile, since the app asks before onboarding.
create function private.account_password_set() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  return coalesce((select u.encrypted_password <> '' from auth.users u where u.id = uid), false);
end $$;

create function public.account_password_set_v1() returns boolean
language sql stable security invoker set search_path = '' as $$ select private.account_password_set() $$;

revoke all on function private.account_password_set(), public.account_password_set_v1() from public, anon, authenticated;
grant execute on function private.account_password_set(), public.account_password_set_v1() to authenticated;
