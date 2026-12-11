import { operationSchema, type Operation } from '@fitlog/domain';
import { z } from 'zod';
import { requireBackend } from '@/lib/supabase';
import type { Json } from './database.types';

// I-05 (SC-3): the member's private progress photos (PRD 11.1, 18.1; AC44 storage part) on the MB-6 server
// (supabase/migrations/20261214090200_mb6_private_photos.sql, supabase/functions/personal-image-url-v1). The phone never
// signs a URL and holds no storage policy: every image goes through the Edge function, which asks the database first. A
// download URL lives 300 s and is kept only in memory. An upload reserves its bytes (upload_intent_v1), sends the file to
// the one key the server reserved, has the server check it (finalize), and only then saves the photo (photo.save). Every
// step keeps the ids of the member's draft, so a retry after a lost reply replays instead of starting a second upload.

/** The server's cap for one image (image_limits().maxObjectBytes); a larger file is refused before anything is reserved. */
export const MAX_PHOTO_BYTES = 5_242_880;
const IMAGE_PATH =
  /^\/storage\/v1\/object\/(upload\/)?sign\/personal-images\/[0-9a-f-]{36}\/[0-9a-f-]{36}\?token=[^\s#]+$/;
const NETWORK = /network|fetch|timeout|timed out|offline|connection/i;

export type PhotoErrorCode =
  | 'too_large'
  | 'storage_full'
  | 'busy'
  | 'rejected'
  | 'unreadable'
  | 'heic'
  | 'changed'
  | 'expired'
  | 'offline'
  | 'failed';

/** A refused or failed photo action. The code picks fixed copy; the server's own words are never kept or shown. */
export class PhotoError extends Error {
  constructor(readonly code: PhotoErrorCode) {
    super(`photo:${code}`);
    this.name = 'PhotoError';
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const photoViewSchema = z.enum(['front', 'side', 'back', 'custom']);
export type PhotoView = z.infer<typeof photoViewSchema>;
const photoRowSchema = z.object({
  id: z.uuid(),
  asset_id: z.uuid(),
  thumbnail_asset_id: z.uuid().nullable(),
  taken_on: isoDate,
  view: photoViewSchema,
  label: z.string().max(40),
  caption: z.string().max(500),
  revision: z.number().int().positive(),
  created_at: z.string(),
});
export interface ProgressPhoto {
  readonly id: string;
  readonly assetId: string;
  readonly takenOn: string;
  readonly view: PhotoView;
  readonly label: string;
  readonly caption: string;
  readonly revision: number;
  readonly createdAt: string;
}
const usageSchema = z.object({
  bytes: z.number().int().min(0),
  assets: z.number().int().min(0),
  limitBytes: z.number().int().positive(),
  limitAssets: z.number().int().positive(),
});
export type ImageUsage = z.infer<typeof usageSchema>;
const reservationSchema = z.object({
  assetId: z.uuid(),
  status: z.string(),
  expiresAt: z.string().optional(),
});
const signedSchema = z.object({ signedPath: z.string() });
const finalizedSchema = z.object({ status: z.string() });

/** What the member is adding. The three ids are made once per draft and reused on every retry. */
export interface PhotoDraft {
  readonly photoId: string;
  readonly intentId: string;
  readonly saveId: string;
  readonly takenOn: string;
  readonly view: PhotoView;
  readonly label: string;
  readonly caption: string;
}
export interface PhotoFile {
  /** Already stripped of metadata (image-strip.ts). */
  readonly bytes: Uint8Array;
  readonly type: 'image/jpeg' | 'image/png';
}

/** The backend as the photo client sees it; the app's comes from `nativePhotoPort`, tests play the server. */
export interface PhotoPort {
  readonly baseUrl: string;
  photos(): Promise<unknown[]>;
  /** Ids of the member's images marked for deletion whose objects are not yet confirmed gone. */
  deletingAssets(): Promise<string[]>;
  rpc(
    name: 'upload_intent_v1' | 'image_usage_v1',
    args?: Record<string, unknown>,
  ): Promise<unknown>;
  edge(action: 'upload' | 'download' | 'finalize' | 'purge', assetId: string): Promise<unknown>;
  /** 'exists' when Storage already holds this key: a retry after a PUT whose reply was lost (the server checks it anyway). */
  put(url: string, bytes: Uint8Array, type: string): Promise<'stored' | 'exists'>;
  send(operation: Operation): Promise<unknown>;
}

const field = (error: unknown, name: string) =>
  error && typeof error === 'object' && name in error
    ? String((error as Record<string, unknown>)[name])
    : '';

/** Maps any failure to a fixed code (PT413/PT409/PT429 are the quota refusals, 40001 a stale revision). */
function asPhotoError(error: unknown): PhotoError {
  if (error instanceof PhotoError) return error;
  const code = field(error, 'code');
  const hint = field(error, 'hint');
  if (code === 'PT413' || hint === 'PAYLOAD_TOO_LARGE') return new PhotoError('too_large');
  if (code === 'PT409' || hint === 'STORAGE_LIMIT_REACHED') return new PhotoError('storage_full');
  if (code === 'PT429' || hint === 'QUOTA_EXCEEDED') return new PhotoError('busy');
  if (code === '40001') return new PhotoError('changed');
  if (field(error, 'name') === 'FunctionsFetchError' || NETWORK.test(field(error, 'message')))
    return new PhotoError('offline');
  return new PhotoError('failed');
}

const toPhoto = (row: unknown): ProgressPhoto => {
  const r = photoRowSchema.parse(row);
  return {
    id: r.id,
    assetId: r.asset_id,
    takenOn: r.taken_on,
    view: r.view,
    label: r.label,
    caption: r.caption,
    revision: r.revision,
    createdAt: r.created_at,
  };
};

function operation(
  kind: 'photo.save' | 'photo.delete',
  ownerId: string,
  operationId: string,
  entityId: string,
  baseRevision: number,
  payload: Record<string, unknown>,
): Operation {
  return operationSchema.parse({
    id: operationId,
    ownerId,
    entityId,
    kind,
    baseRevision,
    payload,
    createdAt: new Date().toISOString(),
    dependencies: [],
    attempts: 0,
    status: 'pending',
    error: null,
  });
}

export function photoClient(port: PhotoPort) {
  async function signed(action: 'upload' | 'download', assetId: string) {
    const out = signedSchema.safeParse(await port.edge(action, assetId));
    if (!out.success || !IMAGE_PATH.test(out.data.signedPath)) throw new PhotoError('failed');
    return `${port.baseUrl}${out.data.signedPath}`;
  }
  /** Sends the file to the reserved key and has the server check it. A reservation past its 10 minutes is 'expired': the
   * caller starts a new intent for the same draft (the photo was never saved, so its other ids stay). */
  async function store(assetId: string, expiresAt: string | undefined, file: PhotoFile) {
    const lapsed = () => expiresAt !== undefined && Date.parse(expiresAt) <= Date.now();
    if (lapsed()) throw new PhotoError('expired');
    const url = await signed('upload', assetId).catch((error: unknown) => {
      // The server no longer signs this key: the reservation closed while the phone's clock still thought it open.
      throw field(error, 'code') === 'PT404' || field(error, 'hint') === 'NOT_FOUND'
        ? new PhotoError('expired')
        : error;
    });
    await port.put(url, file.bytes, file.type);
    const done = finalizedSchema.parse(await port.edge('finalize', assetId));
    if (done.status !== 'active') throw new PhotoError(lapsed() ? 'expired' : 'rejected');
  }
  async function purgePending() {
    for (const assetId of await port.deletingAssets()) {
      // A purge that fails now is tried again on the next load; the server keeps holding the space until it is gone.
      await port.edge('purge', assetId).catch(() => undefined);
    }
  }
  return {
    /** The member's live photos, newest first. */
    async load(): Promise<ProgressPhoto[]> {
      const rows = await port.photos().catch((error: unknown) => {
        throw asPhotoError(error);
      });
      return rows
        .map(toPhoto)
        .sort(
          (a, b) => b.takenOn.localeCompare(a.takenOn) || b.createdAt.localeCompare(a.createdAt),
        );
    },
    async usage(): Promise<ImageUsage> {
      const u = usageSchema.parse(await port.rpc('image_usage_v1'));
      return {
        bytes: u.bytes,
        assets: u.assets,
        limitBytes: u.limitBytes,
        limitAssets: u.limitAssets,
      };
    },
    /** A 300-second URL for one of the member's own images. Keep it in memory only. */
    async url(assetId: string): Promise<string> {
      try {
        return await signed('download', assetId);
      } catch (error) {
        throw asPhotoError(error);
      }
    },
    async upload(draft: PhotoDraft, file: PhotoFile, ownerId: string): Promise<void> {
      if (file.bytes.length < 1) throw new PhotoError('unreadable');
      if (file.bytes.length > MAX_PHOTO_BYTES) throw new PhotoError('too_large');
      try {
        const reserved = reservationSchema.parse(
          await port.rpc('upload_intent_v1', {
            p_operation_id: draft.intentId,
            p_bytes: file.bytes.length,
            p_content_type: file.type,
            p_purpose: 'progress_photo',
            p_variant: 'original',
          }),
        );
        if (reserved.status === 'reserved') await store(reserved.assetId, reserved.expiresAt, file);
        else if (reserved.status !== 'active') throw new PhotoError('rejected');
        await port.send(
          operation('photo.save', ownerId, draft.saveId, draft.photoId, 0, {
            assetId: reserved.assetId,
            takenOn: draft.takenOn,
            view: draft.view,
            label: draft.view === 'custom' ? draft.label.trim() : '',
            caption: draft.caption,
          }),
        );
      } catch (error) {
        throw asPhotoError(error);
      }
    },
    /** Deletes the photo at the revision the member saw, then purges its images (retried on the next load if that fails). */
    async remove(
      photo: Pick<ProgressPhoto, 'id' | 'revision'>,
      ownerId: string,
      operationId: string,
    ) {
      try {
        await port.send(
          operation('photo.delete', ownerId, operationId, photo.id, photo.revision, {}),
        );
      } catch (error) {
        throw asPhotoError(error);
      }
      await purgePending().catch(() => undefined);
    },
    purgePending,
  };
}
export type PhotoClient = ReturnType<typeof photoClient>;

const FUNCTION = 'personal-image-url-v1';

/** Storage's answer to a second PUT on a signed upload key: HTTP 409, or 400 with statusCode "409" (storage-api answers
 * {"statusCode":"409","error":"Duplicate"}, docs/evidence/SC-3/storage-duplicate-put.txt). */
export async function isDuplicate(response: Pick<Response, 'status' | 'json'>) {
  if (response.status === 409) return true;
  if (response.status !== 400) return false;
  const body: unknown = await response.json().catch(() => null);
  return field(body, 'statusCode') === '409' || field(body, 'error') === 'Duplicate';
}

/** The app's backend: PostgREST for rows and RPCs, the Edge function for every image, the command router for writes. */
export function nativePhotoPort(): PhotoPort {
  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
  const ok = <T>(out: { data: T | null; error: unknown }): T => {
    if (out.error) throw out.error;
    if (out.data === null) throw new PhotoError('failed');
    return out.data;
  };
  return {
    baseUrl,
    async photos() {
      return ok(
        await requireBackend()
          .from('progress_photos')
          .select(
            'id, asset_id, thumbnail_asset_id, taken_on, view, label, caption, revision, created_at',
          )
          .is('deleted_at', null)
          .order('taken_on', { ascending: false })
          .limit(500),
      );
    },
    async deletingAssets() {
      const rows = ok(
        await requireBackend()
          .from('assets')
          .select('id')
          .eq('status', 'deleting')
          .eq('purpose', 'progress_photo'),
      );
      return rows.map((r) => r.id);
    },
    async rpc(name, args) {
      return ok(await requireBackend().rpc(name, args as never));
    },
    async edge(action, assetId) {
      const { data, error } = await requireBackend().functions.invoke(FUNCTION, {
        body: { action, assetId },
      });
      if (!error) return data;
      // No answer at all (FunctionsFetchError, its context the fetch error): the connection is gone.
      if (field(error, 'name') === 'FunctionsFetchError') throw new PhotoError('offline');
      // The function answers {code, message}; only the code is kept.
      const context = (error as { context?: { json?: unknown } }).context;
      const body =
        typeof context?.json === 'function'
          ? await (context as Response).json().catch(() => null)
          : null;
      throw Object.assign(new Error(field(error, 'message')), {
        code: field(body, 'code'),
        hint: field(body, 'code'),
      });
    },
    async put(url, bytes, type) {
      const response = await fetch(url, {
        method: 'PUT',
        headers: { 'content-type': type },
        // React Native sends an ArrayBuffer body as the raw bytes.
        body: bytes.slice().buffer as ArrayBuffer,
      });
      if (response.ok) return 'stored';
      if (await isDuplicate(response)) return 'exists';
      throw new PhotoError(response.status === 413 ? 'too_large' : 'failed');
    },
    async send(op) {
      const { data, error } = await requireBackend().rpc('apply_operation_v1', {
        p_operation: JSON.parse(JSON.stringify(op)) as Json,
      });
      if (error) throw error;
      return data;
    },
  };
}
