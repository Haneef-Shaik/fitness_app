import {
  aiAnalysisListSchema,
  aiAnalysisSchema,
  aiConfirmCommandSchema,
  aiFoodStatusSchema,
  aiSubmitRequestSchema,
  type AiAnalysis,
  type AiConfirmCommand,
  type AiFoodStatus,
  type AiSubmitRequest,
} from '@fitlog/domain';
import { z } from 'zod';
import { requireBackend } from '@/lib/supabase';
import { MAX_PHOTO_BYTES, nativePhotoPort, type PhotoPort } from './photos';

// AI-3 (PRD 10): the food AI client on supabase/migrations/20270102090000_ai3_food_analysis.sql. Every call needs a
// connection; the member's text or photo stays in the screen's draft until the server accepts it. A photo goes to the
// private bucket through the same Edge function as progress photos (reserve, signed PUT, server check), then is submitted
// by its id. Nothing here writes a diary row: only `confirm` does, on the server.

export type FoodAiErrorCode =
  | 'pro_required'
  | 'consent_required'
  | 'busy'
  | 'quota'
  | 'cap'
  | 'unavailable'
  | 'not_found'
  | 'closed'
  | 'open'
  | 'offline'
  | 'too_large'
  | 'storage_full'
  | 'expired'
  | 'rejected'
  | 'failed';

/** A refused or failed AI action. The code picks fixed copy; the server's own words are never kept or shown. */
export class FoodAiError extends Error {
  constructor(readonly code: FoodAiErrorCode) {
    super(`food-ai:${code}`);
    this.name = 'FoodAiError';
  }
}

const HINTS: Record<string, FoodAiErrorCode> = {
  PRO_REQUIRED: 'pro_required',
  AI_CONSENT_REQUIRED: 'consent_required',
  AI_BUSY: 'busy',
  AI_QUOTA: 'quota',
  AI_CAP: 'cap',
  AI_UNAVAILABLE: 'unavailable',
  NOT_FOUND: 'not_found',
  AI_CLOSED: 'closed',
  AI_OPEN: 'open',
  PAYLOAD_TOO_LARGE: 'too_large',
  STORAGE_LIMIT_REACHED: 'storage_full',
  QUOTA_EXCEEDED: 'busy',
};
const NETWORK = /network|fetch|timeout|timed out|offline|connection/i;

const field = (error: unknown, name: string) =>
  error && typeof error === 'object' && name in error
    ? String((error as Record<string, unknown>)[name])
    : '';

export function asFoodAiError(error: unknown): FoodAiError {
  if (error instanceof FoodAiError) return error;
  const hinted = HINTS[field(error, 'hint')];
  if (hinted) return new FoodAiError(hinted);
  // PhotoError (the shared Storage port) already carries a code of ours.
  const code = field(error, 'code');
  if (code === 'offline' || code === 'too_large') return new FoodAiError(code);
  if (NETWORK.test(field(error, 'message')) || field(error, 'name') === 'FunctionsFetchError')
    return new FoodAiError('offline');
  return new FoodAiError('failed');
}

export interface FoodAiPort extends Pick<PhotoPort, 'baseUrl' | 'edge' | 'put'> {
  rpc(name: string, args?: Record<string, unknown>): Promise<unknown>;
}

const reservationSchema = z.object({
  assetId: z.uuid(),
  status: z.string(),
  expiresAt: z.string().optional(),
});
const signedSchema = z.object({
  signedPath: z.string().regex(/^\/storage\/v1\/object\/upload\/sign\/personal-images\//),
});
const finalizedSchema = z.object({ status: z.string() });

export interface FoodPhoto {
  /** A JPEG already resized and stripped of metadata (photo-prepare.ts). */
  readonly bytes: Uint8Array;
  /** Made once per picked photo and reused on retries, so a lost reply does not reserve twice. */
  readonly intentId: string;
}

export function foodAiClient(port: FoodAiPort) {
  async function call<T>(schema: z.ZodType<T>, name: string, args?: Record<string, unknown>) {
    try {
      return schema.parse(await port.rpc(name, args));
    } catch (error) {
      throw asFoodAiError(error);
    }
  }
  const view = (name: string, args: Record<string, unknown>) => call(aiAnalysisSchema, name, args);

  return {
    status: (): Promise<AiFoodStatus> => call(aiFoodStatusSchema, 'ai_food_status_v1'),
    consent: (decision: 'accepted' | 'withdrawn'): Promise<AiFoodStatus> =>
      call(aiFoodStatusSchema, 'ai_consent_set_v1', { p_decision: decision }),
    async submit(request: AiSubmitRequest): Promise<AiAnalysis> {
      return view('ai_submit_v1', { p_request: aiSubmitRequestSchema.parse(request) });
    },
    retry: (id: string, newId: string, operationId: string): Promise<AiAnalysis> =>
      view('ai_retry_v1', { p_id: id, p_new_id: newId, p_operation_id: operationId }),
    get: (id: string): Promise<AiAnalysis> => view('ai_analysis_v1', { p_id: id }),
    list: (): Promise<AiAnalysis[]> =>
      call(aiAnalysisListSchema, 'ai_analyses_v1', { p_limit: 30 }),
    cancel: (id: string): Promise<AiAnalysis> => view('ai_cancel_v1', { p_id: id }),
    dismiss: (id: string): Promise<AiAnalysis> => view('ai_dismiss_v1', { p_id: id }),
    async remove(id: string): Promise<void> {
      await call(z.unknown(), 'ai_delete_v1', { p_id: id });
    },
    async confirm(command: AiConfirmCommand): Promise<AiAnalysis> {
      return view('ai_confirm_v1', { p_command: aiConfirmCommandSchema.parse(command) });
    },
    /** Uploads one food photo and returns its asset id. 'expired': pick a new intent id and try again. */
    async uploadPhoto({ bytes, intentId }: FoodPhoto): Promise<string> {
      if (bytes.length < 1) throw new FoodAiError('rejected');
      if (bytes.length > MAX_PHOTO_BYTES) throw new FoodAiError('too_large');
      try {
        const reserved = reservationSchema.parse(
          await port.rpc('upload_intent_v1', {
            p_operation_id: intentId,
            p_bytes: bytes.length,
            p_content_type: 'image/jpeg',
            p_purpose: 'food_photo',
            p_variant: 'original',
          }),
        );
        if (reserved.status === 'active') return reserved.assetId;
        if (reserved.status !== 'reserved') throw new FoodAiError('expired');
        if (reserved.expiresAt && Date.parse(reserved.expiresAt) <= Date.now())
          throw new FoodAiError('expired');
        const signed = signedSchema.parse(await port.edge('upload', reserved.assetId));
        await port.put(`${port.baseUrl}${signed.signedPath}`, bytes, 'image/jpeg');
        const done = finalizedSchema.parse(await port.edge('finalize', reserved.assetId));
        if (done.status !== 'active') throw new FoodAiError('rejected');
        return reserved.assetId;
      } catch (error) {
        throw asFoodAiError(error);
      }
    },
  };
}
export type FoodAiClient = ReturnType<typeof foodAiClient>;

export function nativeFoodAiPort(): FoodAiPort {
  const storage = nativePhotoPort();
  return {
    baseUrl: storage.baseUrl,
    edge: storage.edge,
    put: storage.put,
    async rpc(name, args) {
      const { data, error } = await requireBackend().rpc(name as never, args as never);
      if (error) throw error;
      return data;
    },
  };
}

export const nativeFoodAi = (): FoodAiClient => foodAiClient(nativeFoodAiPort());
