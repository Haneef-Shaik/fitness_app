import {
  proStatusSchema,
  storeVerifyRequestSchema,
  storeVerifyResponseSchema,
  type ProStatus,
} from '@fitlog/domain';
import type { z } from 'zod';
import { requireBackend } from '@/lib/supabase';

// G15.app (PRD 18): the phone's side of G15.api. The server is the authority on the entitlement and the allowance, so both
// are asked for each time and never kept on the phone. Purchase and restore send what the store gave the phone to store-v1;
// the account is the signed-in one, never a field.

export type ProErrorCode =
  | 'offline'
  /** The server has no store set up. */
  | 'not_configured'
  /** The purchase belongs to another account. */
  | 'in_use'
  | 'not_found'
  | 'account'
  | 'unauthorized'
  | 'failed';

/** A refused or failed Pro action. The code picks fixed copy; the server's own words are never kept or shown. */
export class ProError extends Error {
  constructor(readonly code: ProErrorCode) {
    super(`pro:${code}`);
    this.name = 'ProError';
  }
}

const CODES: Record<string, ProErrorCode> = {
  STORE_NOT_CONFIGURED: 'not_configured',
  PURCHASE_IN_USE: 'in_use',
  PURCHASE_NOT_FOUND: 'not_found',
  ACCOUNT_UNAVAILABLE: 'account',
  UNAUTHORIZED: 'unauthorized',
};
const NETWORK = /network|fetch|timeout|timed out|offline|connection/i;
const field = (error: unknown, name: string) =>
  error && typeof error === 'object' && name in error
    ? String((error as Record<string, unknown>)[name])
    : '';

export function asProError(error: unknown): ProError {
  if (error instanceof ProError) return error;
  const known = CODES[field(error, 'code')];
  if (known) return new ProError(known);
  if (NETWORK.test(field(error, 'message')) || field(error, 'name') === 'FunctionsFetchError')
    return new ProError('offline');
  return new ProError('failed');
}

export interface ProPort {
  status(): Promise<unknown>;
  verify(body: { provider: string; token: string }): Promise<unknown>;
}
export type StoreVerifyResult = z.infer<typeof storeVerifyResponseSchema>;

export function proClient(port: ProPort) {
  async function call<T>(schema: z.ZodType<T>, ask: () => Promise<unknown>): Promise<T> {
    try {
      return schema.parse(await ask());
    } catch (error) {
      throw asProError(error);
    }
  }
  return {
    status: (): Promise<ProStatus> => call(proStatusSchema, () => port.status()),
    verify: (provider: string, token: string): Promise<StoreVerifyResult> =>
      call(storeVerifyResponseSchema, () =>
        port.verify(storeVerifyRequestSchema.parse({ provider, token })),
      ),
  };
}
export type ProClient = ReturnType<typeof proClient>;

/** The function answers {code, message}; only the code is read. No answer at all is a lost connection. */
async function functionError(error: unknown): Promise<unknown> {
  if (field(error, 'name') === 'FunctionsFetchError') return error;
  const context = (error as { context?: { json?: unknown } }).context;
  const body =
    typeof context?.json === 'function'
      ? await (context as Response).json().catch(() => null)
      : null;
  return { code: field(body, 'code') };
}

/** `userId` is the account the screen belongs to: a purchase is sent with that account's session or not at all. */
export function nativeProPort(userId: string): ProPort {
  return {
    async status() {
      const { data, error } = await requireBackend().rpc('pro_status_v1');
      if (error) throw error;
      return data;
    },
    async verify(body) {
      const backend = requireBackend();
      const { session } = (await backend.auth.getSession()).data;
      if (session?.user.id !== userId) throw { code: 'UNAUTHORIZED' };
      const { data, error } = await backend.functions.invoke('store-v1/verify', {
        body,
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (error) throw await functionError(error);
      return data;
    },
  };
}

export const nativePro = (userId: string): ProClient => proClient(nativeProPort(userId));
