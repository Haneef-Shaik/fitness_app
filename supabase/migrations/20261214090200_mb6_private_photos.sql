-- MB-6: private progress photos and the personal image quota (PRD 11.1, 18.1; AC44 storage part; 003 3.4).
--
-- * public.assets is the source of truth for every personal image object: owner, purpose, variant, type, size, state. Keys
--   are '<owner id>/<asset id>' in the private bucket personal-images.
-- * Members hold no storage policy any more. The old owner-prefix policies let a member sign their own object for any
--   lifetime through the Storage API; they are dropped (003 3.4). Every access goes through the personal-image-url-v1 Edge
--   Function, which asks this database first (image_access_v1, finalize_upload_v1, asset_purge_target_v1, asset_purged_v1,
--   each with the member's own session, so member_active decides) and only then signs with the service role: downloads for
--   300 seconds, uploads to the one reserved key. Staff hold no path to any of it (PRD 16.1).
-- * upload_intent_v1 reserves bytes and one asset atomically before any upload: under a per-member lock it counts live assets
--   and open reservations against 1 GiB (1,073,741,824 bytes) and 2,000 assets, allows at most 10 open intents, and each
--   intent expires after 10 minutes. An expired intent holds nothing. A rejected reservation calls no model and consumes no
--   AI allowance (nothing here reaches the AI gateway).
-- * finalize_upload_v1 checks the actual object (size, type) under the same lock, adjusts the reservation to the real size,
--   and rejects an object that no longer fits; the Edge Function then deletes it. Deletion holds the space until the object
--   is confirmed gone (asset_purged_v1 checks storage.objects itself), so quota never releases early.
-- * progress_photos holds the member's dated photo with its caption and front/side/back/custom view (photo.save,
--   photo.delete through the member router). Deleting a photo marks its images for deletion; it never touches other rows.

-- ---------------------------------------------------------------- limits
create function private.image_limits() returns jsonb language sql immutable security invoker set search_path = '' as $$
  select jsonb_build_object('bytes', 1073741824, 'assets', 2000, 'openIntents', 10, 'intentSeconds', 600, 'maxObjectBytes', 5242880)
$$;
revoke all on function private.image_limits() from public, anon, authenticated;

-- ---------------------------------------------------------------- tables
create table public.assets (
  id uuid primary key,
  owner_id uuid not null references public.profiles(id),
  object_path text not null unique,
  purpose text not null check (purpose in ('progress_photo', 'food_photo')),
  variant text not null check (variant in ('original', 'thumbnail')),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/heic')),
  reserved_bytes bigint not null check (reserved_bytes between 1 and 5242880),
  -- The real size as stored. A rejected (and later deleted) upload keeps whatever size it had, even over 5 MiB, so finalize
  -- can record and remove it; only an asset that holds space must be a valid image size.
  bytes bigint check (bytes >= 1),
  status text not null default 'reserved' check (status in ('reserved', 'active', 'rejected', 'deleting', 'deleted')),
  operation_id uuid not null unique,
  request_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  finalized_at timestamptz,
  deleted_at timestamptz,
  check (object_path = owner_id::text || '/' || id::text),
  check (status not in ('active', 'deleting') or bytes between 1 and 5242880)
);
create index assets_owner_status_idx on public.assets(owner_id, status);
alter table public.assets enable row level security;
revoke all on public.assets from public, anon, authenticated;
grant select on public.assets to authenticated;
create policy owner_read on public.assets for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.member_active()));

create table public.progress_photos (
  id uuid primary key,
  owner_id uuid not null references public.profiles(id),
  asset_id uuid not null unique references public.assets(id),
  thumbnail_asset_id uuid unique references public.assets(id),
  taken_on date not null,
  view text not null check (view in ('front', 'side', 'back', 'custom')),
  label text not null default '' check (length(label) <= 40),
  caption text not null default '' check (length(caption) <= 500),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index progress_photos_owner_idx on public.progress_photos(owner_id, taken_on);
alter table public.progress_photos enable row level security;
revoke all on public.progress_photos from public, anon, authenticated;
grant select on public.progress_photos to authenticated;
create policy owner_read on public.progress_photos for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.member_active()));

-- No member storage policy: the Edge Function is the only path (003 3.4).
drop policy if exists image_read on storage.objects;
drop policy if exists image_insert on storage.objects;
drop policy if exists image_delete on storage.objects;

-- ---------------------------------------------------------------- usage
-- What holds space now: live and deleting assets by their size, open reservations by what they reserved. Expired, rejected
-- and deleted rows hold nothing.
create function private.image_usage(p_uid uuid) returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'bytes', coalesce(sum(case when a.status = 'reserved' then a.reserved_bytes else a.bytes end), 0),
    'assets', count(*),
    'openIntents', count(*) filter (where a.status = 'reserved'),
    'limitBytes', (private.image_limits() ->> 'bytes')::bigint,
    'limitAssets', (private.image_limits() ->> 'assets')::integer)
  from public.assets a
  where a.owner_id = p_uid and (a.status in ('active', 'deleting') or (a.status = 'reserved' and a.expires_at > now()))
$$;
revoke all on function private.image_usage(uuid) from public, anon, authenticated;

-- One lock per member for every quota decision, so two reservations can never both see the same free space.
create function private.lock_image_quota(p_uid uuid) returns void language sql volatile security invoker set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('fitlog.image-quota:' || p_uid::text, 0))
$$;
revoke all on function private.lock_image_quota(uuid) from public, anon, authenticated;

create function private.require_member() returns uuid language plpgsql stable security invoker set search_path = '' as $$
begin
  if (select auth.uid()) is null or not private.member_active() then raise exception 'Active verified account required' using errcode = '42501'; end if;
  return (select auth.uid());
end $$;
revoke all on function private.require_member() from public, anon, authenticated;

-- ---------------------------------------------------------------- reserve
create function private.upload_intent(p_operation_id uuid, p_bytes bigint, p_content_type text, p_purpose text, p_variant text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := private.require_member(); lim jsonb := private.image_limits(); usage jsonb; previous public.assets; asset_id uuid;
  fingerprint text := md5(jsonb_build_object('bytes', p_bytes, 'type', p_content_type, 'purpose', p_purpose, 'variant', p_variant)::text);
  expires timestamptz;
begin
  if p_operation_id is null or p_bytes is null or p_content_type is null or p_purpose is null or p_variant is null
     or p_content_type not in ('image/jpeg', 'image/png', 'image/heic') or p_purpose not in ('progress_photo', 'food_photo')
     or p_variant not in ('original', 'thumbnail') then
    raise exception 'Invalid upload' using errcode = '22023';
  end if;
  if p_bytes < 1 or p_bytes > (lim ->> 'maxObjectBytes')::bigint then
    raise sqlstate 'PT413' using message = 'The image is over 5 MiB; compress or retake it', hint = 'PAYLOAD_TOO_LARGE';
  end if;
  perform private.lock_image_quota(uid);
  select * into previous from public.assets where operation_id = p_operation_id;
  if found then
    if previous.owner_id <> uid or previous.request_hash <> fingerprint then raise exception 'Operation ID reused with different input' using errcode = '22023'; end if;
    return jsonb_build_object('assetId', previous.id, 'objectPath', previous.object_path, 'expiresAt', previous.expires_at,
      'status', previous.status, 'usage', private.image_usage(uid));
  end if;
  usage := private.image_usage(uid);
  if (usage ->> 'openIntents')::integer >= (lim ->> 'openIntents')::integer then
    raise sqlstate 'PT429' using message = 'Too many uploads are waiting; finish or wait for them', hint = 'QUOTA_EXCEEDED', detail = usage::text;
  end if;
  if (usage ->> 'assets')::integer + 1 > (lim ->> 'assets')::integer or (usage ->> 'bytes')::bigint + p_bytes > (lim ->> 'bytes')::bigint then
    raise sqlstate 'PT409' using message = 'Photo storage is full; delete photos or keep logging without one', hint = 'STORAGE_LIMIT_REACHED',
      detail = usage::text;
  end if;
  asset_id := gen_random_uuid();
  expires := now() + make_interval(secs => (lim ->> 'intentSeconds')::integer);
  insert into public.assets(id, owner_id, object_path, purpose, variant, content_type, reserved_bytes, status, operation_id, request_hash, expires_at)
    values (asset_id, uid, uid::text || '/' || asset_id::text, p_purpose, p_variant, p_content_type, p_bytes, 'reserved', p_operation_id, fingerprint, expires);
  return jsonb_build_object('assetId', asset_id, 'objectPath', uid::text || '/' || asset_id::text, 'expiresAt', expires, 'status', 'reserved',
    'usage', private.image_usage(uid));
end $$;

-- ---------------------------------------------------------------- what the Edge Function may sign
-- 'upload': the caller's own open reservation. 'download': the caller's own live image. Anything else, including another
-- member's id, is not found.
create function private.image_access(p_asset_id uuid, p_purpose text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := private.require_member(); a public.assets;
begin
  if p_purpose is null or p_purpose not in ('upload', 'download') then raise exception 'Invalid purpose' using errcode = '22023'; end if;
  select * into a from public.assets where id = p_asset_id and owner_id = uid;
  if not found or (p_purpose = 'upload' and (a.status <> 'reserved' or a.expires_at <= now())) or (p_purpose = 'download' and a.status <> 'active') then
    raise sqlstate 'PT404' using message = 'Image not found', hint = 'NOT_FOUND';
  end if;
  return jsonb_build_object('assetId', a.id, 'objectPath', a.object_path, 'contentType', a.content_type, 'expiresAt', a.expires_at);
end $$;

-- ---------------------------------------------------------------- finalize
-- Checks the uploaded object itself (storage.objects is written by the Storage API from the real bytes), adjusts the
-- reservation to the actual size, and rejects what no longer fits or is not what was reserved. A rejected or expired upload
-- returns cleanup = true: the Edge Function deletes the object, then asset_purged_v1 confirms it.
create function private.finalize_upload(p_asset_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := private.require_member(); lim jsonb := private.image_limits(); a public.assets; size bigint; mime text; usage jsonb; reason text;
begin
  perform private.lock_image_quota(uid);
  select * into a from public.assets where id = p_asset_id and owner_id = uid for update;
  if not found then raise sqlstate 'PT404' using message = 'Image not found', hint = 'NOT_FOUND'; end if;
  if a.status = 'active' then return jsonb_build_object('assetId', a.id, 'status', 'active', 'bytes', a.bytes, 'cleanup', false); end if;
  if a.status <> 'reserved' then return jsonb_build_object('assetId', a.id, 'status', a.status, 'cleanup', a.status in ('rejected', 'deleting')); end if;
  select (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype' into size, mime
    from storage.objects o where o.bucket_id = 'personal-images' and o.name = a.object_path;
  if a.expires_at <= now() then reason := 'The upload expired; try again';
  elsif size is null then raise exception 'Upload not found; send the image first' using errcode = '22023';
  elsif size < 1 or size > (lim ->> 'maxObjectBytes')::bigint then reason := 'The image is over 5 MiB; compress or retake it';
  elsif mime is distinct from a.content_type then reason := 'The image type does not match the upload';
  else
    -- The space it would hold with its real size, against everything else that holds space now.
    usage := private.image_usage(uid);
    if (usage ->> 'bytes')::bigint - a.reserved_bytes + size > (lim ->> 'bytes')::bigint then
      reason := 'Photo storage is full; delete photos or keep logging without one';
    end if;
  end if;
  if reason is not null then
    update public.assets set status = 'rejected', bytes = size, finalized_at = now() where id = a.id;
    return jsonb_build_object('assetId', a.id, 'status', 'rejected', 'reason', reason, 'cleanup', size is not null, 'usage', private.image_usage(uid));
  end if;
  update public.assets set status = 'active', bytes = size, finalized_at = now() where id = a.id;
  return jsonb_build_object('assetId', a.id, 'status', 'active', 'bytes', size, 'cleanup', false, 'usage', private.image_usage(uid));
end $$;

-- ---------------------------------------------------------------- delete
-- The object the Edge Function may delete: a rejected upload, an image already marked for deletion, or a live image no live
-- photo uses (marked deleting here). It keeps holding space until asset_purged_v1 sees the object gone.
create function private.asset_purge_target(p_asset_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := private.require_member(); a public.assets;
begin
  perform private.lock_image_quota(uid);
  select * into a from public.assets where id = p_asset_id and owner_id = uid for update;
  if not found then raise sqlstate 'PT404' using message = 'Image not found', hint = 'NOT_FOUND'; end if;
  if a.status = 'active' then
    if exists (select 1 from public.progress_photos p where p.deleted_at is null and (p.asset_id = a.id or p.thumbnail_asset_id = a.id)) then
      raise exception 'Delete the photo first' using errcode = '40001';
    end if;
    update public.assets set status = 'deleting' where id = a.id;
  elsif a.status not in ('rejected', 'deleting', 'reserved') then
    raise sqlstate 'PT404' using message = 'Image not found', hint = 'NOT_FOUND';
  end if;
  return jsonb_build_object('assetId', a.id, 'objectPath', a.object_path);
end $$;

-- Confirms a deletion only when the object is really gone from storage; only then is the space released.
create function private.asset_purged(p_asset_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := private.require_member(); a public.assets;
begin
  perform private.lock_image_quota(uid);
  select * into a from public.assets where id = p_asset_id and owner_id = uid for update;
  if not found then raise sqlstate 'PT404' using message = 'Image not found', hint = 'NOT_FOUND'; end if;
  if a.status = 'deleted' then return jsonb_build_object('assetId', a.id, 'status', 'deleted', 'usage', private.image_usage(uid)); end if;
  if a.status not in ('rejected', 'deleting', 'reserved') then raise exception 'The image is not being deleted' using errcode = '40001'; end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'personal-images' and o.name = a.object_path) then
    raise exception 'The image is still stored' using errcode = '40001';
  end if;
  update public.assets set status = 'deleted', deleted_at = now() where id = a.id;
  return jsonb_build_object('assetId', a.id, 'status', 'deleted', 'usage', private.image_usage(uid));
end $$;

create function private.image_usage_read() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return private.image_usage(private.require_member());
end $$;

revoke all on function private.upload_intent(uuid, bigint, text, text, text), private.image_access(uuid, text), private.finalize_upload(uuid),
  private.asset_purge_target(uuid), private.asset_purged(uuid), private.image_usage_read() from public, anon;
grant execute on function private.upload_intent(uuid, bigint, text, text, text), private.image_access(uuid, text), private.finalize_upload(uuid),
  private.asset_purge_target(uuid), private.asset_purged(uuid), private.image_usage_read() to authenticated;

create function public.upload_intent_v1(p_operation_id uuid, p_bytes bigint, p_content_type text, p_purpose text default 'progress_photo',
  p_variant text default 'original') returns jsonb
language sql volatile security invoker set search_path = '' as $$ select private.upload_intent(p_operation_id, p_bytes, p_content_type, p_purpose, p_variant) $$;
create function public.image_access_v1(p_asset_id uuid, p_purpose text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.image_access(p_asset_id, p_purpose) $$;
create function public.finalize_upload_v1(p_asset_id uuid) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select private.finalize_upload(p_asset_id) $$;
create function public.asset_purge_target_v1(p_asset_id uuid) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select private.asset_purge_target(p_asset_id) $$;
create function public.asset_purged_v1(p_asset_id uuid) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select private.asset_purged(p_asset_id) $$;
create function public.image_usage_v1() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.image_usage_read() $$;
revoke all on function public.upload_intent_v1(uuid, bigint, text, text, text), public.image_access_v1(uuid, text), public.finalize_upload_v1(uuid),
  public.asset_purge_target_v1(uuid), public.asset_purged_v1(uuid), public.image_usage_v1() from public, anon;
grant execute on function public.upload_intent_v1(uuid, bigint, text, text, text), public.image_access_v1(uuid, text), public.finalize_upload_v1(uuid),
  public.asset_purge_target_v1(uuid), public.asset_purged_v1(uuid), public.image_usage_v1() to authenticated;

-- ---------------------------------------------------------------- photo.save, photo.delete
create function private.photo_save(p_uid uuid, p_eid uuid, p_base integer, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare stored public.progress_photos; original public.assets; thumb public.assets; taken date; v_view text; v_label text; v_caption text;
  original_id uuid; thumb_id uuid;
begin
  if exists (select 1 from jsonb_object_keys(p) as x(k) where x.k not in ('assetId', 'thumbnailAssetId', 'takenOn', 'view', 'label', 'caption')) then
    raise exception 'Invalid photo' using errcode = '22023';
  end if;
  taken := private.member_date(p -> 'takenOn', 'photo date');
  if taken is null or taken > private.member_today() + 1 then raise exception 'Invalid photo date' using errcode = '22023'; end if;
  v_view := p ->> 'view';
  if v_view is null or v_view not in ('front', 'side', 'back', 'custom') then raise exception 'Choose front, side, back or custom' using errcode = '22023'; end if;
  if (p ? 'label' and jsonb_typeof(p -> 'label') <> 'string') or (p ? 'caption' and jsonb_typeof(p -> 'caption') <> 'string') then
    raise exception 'Invalid photo' using errcode = '22023';
  end if;
  v_label := btrim(coalesce(p ->> 'label', '')); v_caption := coalesce(p ->> 'caption', '');
  if (v_view = 'custom') <> (v_label <> '') or length(v_label) > 40 then raise exception 'A custom view needs a label of up to 40 characters' using errcode = '22023'; end if;
  if length(v_caption) > 500 then raise exception 'Captions are limited to 500 characters' using errcode = '22023'; end if;
  begin
    original_id := (p ->> 'assetId')::uuid; thumb_id := (p ->> 'thumbnailAssetId')::uuid;
  exception when invalid_text_representation then raise exception 'Invalid photo' using errcode = '22023';
  end;
  if p_base = 0 then
    if exists (select 1 from public.progress_photos where id = p_eid) then raise exception 'Photo already exists' using errcode = '40001'; end if;
    select * into original from public.assets where id = original_id and owner_id = p_uid for update;
    if not found or original.status <> 'active' or original.purpose <> 'progress_photo' or original.variant <> 'original'
       or exists (select 1 from public.progress_photos where asset_id = original_id or thumbnail_asset_id = original_id) then
      raise exception 'Upload the photo first' using errcode = '22023';
    end if;
    if thumb_id is not null then
      select * into thumb from public.assets where id = thumb_id and owner_id = p_uid for update;
      if not found or thumb.status <> 'active' or thumb.purpose <> 'progress_photo' or thumb.variant <> 'thumbnail'
         or exists (select 1 from public.progress_photos where asset_id = thumb_id or thumbnail_asset_id = thumb_id) then
        raise exception 'Upload the thumbnail first' using errcode = '22023';
      end if;
    end if;
    insert into public.progress_photos(id, owner_id, asset_id, thumbnail_asset_id, taken_on, view, label, caption)
      values (p_eid, p_uid, original_id, thumb_id, taken, v_view, v_label, v_caption);
    return jsonb_build_object('id', p_eid, 'revision', 1);
  end if;
  select * into stored from public.progress_photos where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Photo not found' using errcode = '42501'; end if;
  if stored.revision <> p_base then raise exception 'Photo changed; review the current version' using errcode = '40001'; end if;
  if stored.deleted_at is not null then raise exception 'A deleted photo cannot be edited' using errcode = '40001'; end if;
  -- The images of a photo never change; only its date, view, label and caption do.
  if original_id is distinct from stored.asset_id or thumb_id is distinct from stored.thumbnail_asset_id then
    raise exception 'A photo''s image cannot be replaced; add a new photo' using errcode = '22023';
  end if;
  update public.progress_photos set taken_on = taken, view = v_view, label = v_label, caption = v_caption, revision = stored.revision + 1,
    updated_at = now() where id = p_eid;
  return jsonb_build_object('id', p_eid, 'revision', stored.revision + 1);
end $$;
revoke all on function private.photo_save(uuid, uuid, integer, jsonb) from public, anon, authenticated;

create function private.photo_delete(p_uid uuid, p_eid uuid, p_base integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare stored public.progress_photos;
begin
  select * into stored from public.progress_photos where id = p_eid and owner_id = p_uid for update;
  if not found then raise exception 'Photo not found' using errcode = '42501'; end if;
  if stored.revision <> p_base then raise exception 'Photo changed; review the current version' using errcode = '40001'; end if;
  if stored.deleted_at is not null then raise exception 'Photo already deleted' using errcode = '40001'; end if;
  update public.progress_photos set deleted_at = now(), revision = stored.revision + 1, updated_at = now() where id = p_eid;
  -- Its images keep holding space until their objects are confirmed gone (asset_purged_v1).
  update public.assets set status = 'deleting' where owner_id = p_uid and id in (stored.asset_id, stored.thumbnail_asset_id) and status = 'active';
  return jsonb_build_object('id', p_eid, 'revision', stored.revision + 1,
    'assets', to_jsonb(array_remove(array[stored.asset_id, stored.thumbnail_asset_id], null)));
end $$;
revoke all on function private.photo_delete(uuid, uuid, integer) from public, anon, authenticated;
