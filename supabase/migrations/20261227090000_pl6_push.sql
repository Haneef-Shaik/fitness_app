-- PL-6 SKELETON (red): the RPC surface without its behaviour, so each check in scripts/backend/verify-push.mjs fails on its own
-- assertion. The implementation replaces this file before it reaches main.
create table private.push_tokens (id uuid primary key default gen_random_uuid(),owner_id uuid,session_id uuid,token text,platform text,updated_at timestamptz default now());
create table private.push_deliveries (id uuid primary key default gen_random_uuid(),owner_id uuid,token_id uuid,status text,attempts integer,reason text,claim_id uuid,claimed_at timestamptz,ticket_id text,run_after timestamptz default now(),expires_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now());
create function public.push_device_register_v1(p_token text,p_platform text) returns boolean language sql as $$select true$$;
create function public.push_device_unregister_v1() returns boolean language sql as $$select false$$;
create function public.push_claim_v1(p_limit integer default 100) returns jsonb language sql as $$select '{"messages":[]}'::jsonb$$;
create function public.push_receipts_claim_v1(p_limit integer default 1000) returns jsonb language sql as $$select '{"receipts":[]}'::jsonb$$;
create function public.push_report_v1(p_delivery uuid,p_claim uuid,p_outcome jsonb) returns jsonb language sql as $$select '{"applied":false}'::jsonb$$;
