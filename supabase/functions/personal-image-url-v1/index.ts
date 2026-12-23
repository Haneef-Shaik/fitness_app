// personal-image-url-v1 (MB-6; 003 §3.4). The only path to a member's private images: clients never sign a URL and hold no
// storage policy. Each request carries the member's own session. The database decides first, through RPCs called with that
// session (member_active, ownership, reservation and state checks); only then does this function act with the service role:
//   upload    a signed upload URL for the one key the member reserved with upload_intent_v1
//   download  a signed URL for one live image, valid for 300 seconds
//   finalize  reads the whole uploaded file with the service role and records the verdict (image_content_checked_v1:
//             the media signature matches the reserved type and no Exif or XMP metadata is embedded; image-check.ts), then
//             finalize_upload_v1; a rejected or expired upload is deleted at once, then confirmed gone
//   purge     deletes an image marked for deletion (or an unused live one), then asset_purged_v1 confirms it is gone,
//             which is when its space is released
// It answers with a JSON body; a refusal from the database keeps its status and code. Its log line holds only the request ID and status.
// Plain fetch against the local API and two local modules (the image check and the error monitor, whose SDK loads only when a DSN is set), so the function runs offline in the Edge runtime.

import { checkImage, MAX_CHECK_BYTES } from './image-check.ts';
import { withRequestLog } from '../_shared/log.ts';
import { serverMonitoring } from '../_shared/monitoring.ts';

const BUCKET = 'personal-images';
const DOWNLOAD_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ACTIONS = new Set(['upload', 'download', 'finalize', 'purge']);

const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refuse = (status: number, code: string, message: string) => json(status, { code, message });

interface Call {
  ok: boolean;
  status: number;
  data: Record<string, unknown> | null;
}
async function call(path: string, init: RequestInit): Promise<Call> {
  const response = await fetch(`${env('SUPABASE_URL')}${path}`, init);
  const text = await response.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    data = null;
  }
  return { ok: response.ok, status: response.status, data };
}
/** An RPC as the member: the database sees their own session. */
const asMember = (authorization: string, name: string, args: Record<string, unknown>) =>
  call(`/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: env('SUPABASE_ANON_KEY'),
      Authorization: authorization,
      'content-type': 'application/json',
    },
    body: JSON.stringify(args),
  });
/** A Storage API call with the service role, only after the database allowed it. */
const asService = (path: string, method: string, body?: unknown) =>
  call(`/storage/v1${path}`, {
    method,
    headers: {
      apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
      Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
/** An RPC with the service role: only for the content verdict, which members must not be able to give themselves. */
const asServiceRpc = (name: string, args: Record<string, unknown>) =>
  call(`/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
      Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(args),
  });
/** A stored object, read whole up to MAX_CHECK_BYTES (a larger one comes back cut off, and the check refuses it); 'missing'
 * when Storage says there is none yet; 'failed' for any other answer, so a passing fault is never taken for "not uploaded". */
async function readObject(path: string): Promise<Uint8Array | 'missing' | 'failed'> {
  const response = await fetch(`${env('SUPABASE_URL')}/storage/v1/object/${BUCKET}/${path}`, {
    headers: {
      apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
      Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
    },
  });
  if (!response.ok) {
    const text = await response.text();
    const missing =
      response.status === 404 || (response.status === 400 && /not_?found/i.test(text));
    return missing ? 'missing' : 'failed';
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (length < MAX_CHECK_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
  }
  await reader.cancel();
  const bytes = new Uint8Array(Math.min(length, MAX_CHECK_BYTES));
  let at = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.length - at);
    bytes.set(part, at);
    at += part.length;
    if (at >= bytes.length) break;
  }
  return bytes;
}
/** For an open reservation whose file has arrived: check the whole file and record the verdict before finalize may run.
 * Returns false when the reservation or the file could not be read, or the verdict could not be recorded; finalize is then
 * not attempted and the caller gets a 503 to retry. */
async function checkUpload(authorization: string, assetId: string): Promise<boolean> {
  const access = await asMember(authorization, 'image_access_v1', {
    p_asset_id: assetId,
    p_purpose: 'finalize',
  });
  if (!access.ok) return access.status === 404; // not open any more: finalize answers for it; any other fault is a 503
  const bytes = await readObject(objectPath(access.data));
  if (bytes === 'missing') return true; // nothing uploaded: finalize says so
  if (bytes === 'failed') return false;
  const contentType = typeof access.data?.contentType === 'string' ? access.data.contentType : '';
  const verdict = await asServiceRpc('image_content_checked_v1', {
    p_asset_id: assetId,
    p_ok: checkImage(bytes, contentType).ok,
  });
  return verdict.ok;
}
const objectPath = (data: Record<string, unknown> | null) => {
  const path = typeof data?.objectPath === 'string' ? data.objectPath : '';
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(path)) throw new Error('Unexpected object path');
  return path;
};
const passOn = (out: Call) =>
  json(out.status >= 400 ? out.status : 502, {
    code: out.data?.hint ?? out.data?.code ?? 'UNAVAILABLE',
    message: out.data?.message ?? 'The request could not be completed',
  });

/** Deletes the object, then asks the database to confirm it is gone (which releases its space). */
async function purge(authorization: string, assetId: string, path: string) {
  const removed = await asService(`/object/${BUCKET}`, 'DELETE', { prefixes: [path] });
  if (!removed.ok)
    return refuse(503, 'UNAVAILABLE', 'The image could not be deleted yet; try again');
  const confirmed = await asMember(authorization, 'asset_purged_v1', { p_asset_id: assetId });
  return confirmed.ok ? json(200, confirmed.data) : passOn(confirmed);
}

export async function handle(request: Request): Promise<Response> {
  if (request.method !== 'POST') return refuse(405, 'INVALID_REQUEST', 'Use POST');
  const authorization = request.headers.get('Authorization') ?? '';
  if (!/^Bearer [A-Za-z0-9._-]+$/.test(authorization))
    return refuse(401, 'UNAUTHENTICATED', 'Sign in again');
  let body: { action?: unknown; assetId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return refuse(400, 'INVALID_REQUEST', 'Send a JSON body');
  }
  const { action, assetId } = body ?? {};
  if (
    typeof action !== 'string' ||
    !ACTIONS.has(action) ||
    typeof assetId !== 'string' ||
    !UUID.test(assetId)
  )
    return refuse(400, 'INVALID_REQUEST', 'Send an action and an image id');

  if (action === 'upload' || action === 'download') {
    const access = await asMember(authorization, 'image_access_v1', {
      p_asset_id: assetId,
      p_purpose: action,
    });
    if (!access.ok) return passOn(access);
    const path = objectPath(access.data);
    if (action === 'download') {
      const signed = await asService(`/object/sign/${BUCKET}/${path}`, 'POST', {
        expiresIn: DOWNLOAD_SECONDS,
      });
      const url = signed.data?.signedURL;
      if (!signed.ok || typeof url !== 'string') return refuse(503, 'UNAVAILABLE', 'Try again');
      return json(200, { assetId, signedPath: `/storage/v1${url}`, expiresIn: DOWNLOAD_SECONDS });
    }
    // The Storage API fixes an upload token at 7,200 s (it takes no lifetime) and cannot revoke it; image_access recorded the
    // signing time, so usage holds 5 MiB for this key until the token is dead once the reservation is no longer open. The
    // reservation still closes after 600 s: finalize refuses an expired reservation and deletes whatever reached its key.
    const signed = await asService(`/object/upload/sign/${BUCKET}/${path}`, 'POST', {});
    const url = signed.data?.url;
    if (!signed.ok || typeof url !== 'string') return refuse(503, 'UNAVAILABLE', 'Try again');
    return json(200, {
      assetId,
      signedPath: `/storage/v1${url}`,
      contentType: access.data?.contentType,
      expiresAt: access.data?.expiresAt,
    });
  }

  if (action === 'finalize') {
    if (!(await checkUpload(authorization, assetId)))
      return refuse(503, 'UNAVAILABLE', 'Try again');
    const done = await asMember(authorization, 'finalize_upload_v1', { p_asset_id: assetId });
    if (!done.ok) return passOn(done);
    if (done.data?.cleanup !== true) return json(200, done.data);
    const target = await asMember(authorization, 'asset_purge_target_v1', { p_asset_id: assetId });
    if (!target.ok) return passOn(target);
    const purged = await purge(authorization, assetId, objectPath(target.data));
    return purged.ok ? json(200, done.data) : purged;
  }

  const target = await asMember(authorization, 'asset_purge_target_v1', { p_asset_id: assetId });
  if (!target.ok) return passOn(target);
  return purge(authorization, assetId, objectPath(target.data));
}

// An unexpected failure is reported to the error monitor (PL-2) without the request, headers or member (see
// _shared/monitoring.ts) and answered 500 INTERNAL; every request leaves one log line (_shared/log.ts).
const monitoring = serverMonitoring();
Deno.serve(
  withRequestLog('personal-image-url-v1', handle, {
    report: (error) => monitoring.report(error),
  }),
);
