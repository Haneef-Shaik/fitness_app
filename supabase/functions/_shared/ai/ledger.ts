// The gateway's spend ledger, over the service-role RPCs of 20261230090000_ai1_spend_ledger.sql. The cap is enforced there, in
// the database: memory in an Edge function is not a cap.

import type { TokenUsage } from './models.ts';

export interface Reservation {
  readonly dispatchId: string;
  readonly model: string;
  readonly kind: 'text' | 'photo';
  readonly micros: number;
}
export interface Settlement extends TokenUsage {
  readonly dispatchId: string;
  readonly micros: number;
  readonly requestId?: string;
}

export interface SpendLedger {
  /** `reserved` is the only answer that permits a provider call. */
  reserve(entry: Reservation): Promise<string>;
  settle(entry: Settlement): Promise<void>;
  release(dispatchId: string): Promise<void>;
}

export type ServiceRpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;

export function rpcSpendLedger(rpc: ServiceRpc): SpendLedger {
  const status = async (name: string, args: Record<string, unknown>) =>
    String(((await rpc(name, args)) as { status?: unknown } | null)?.status);
  const recorded = (answer: string) => {
    if (answer === 'unknown') throw new Error('the spend entry was not recorded');
  };
  return {
    reserve: (entry) =>
      status('ai_spend_reserve_v1', {
        p_dispatch: entry.dispatchId,
        p_model: entry.model,
        p_kind: entry.kind,
        p_micros: entry.micros,
      }),
    settle: async (entry) =>
      recorded(
        await status('ai_spend_settle_v1', {
          p_dispatch: entry.dispatchId,
          p_micros: entry.micros,
          p_input_tokens: entry.inputTokens,
          p_output_tokens: entry.outputTokens,
          p_request: entry.requestId ?? null,
        }),
      ),
    release: async (dispatchId) =>
      recorded(await status('ai_spend_release_v1', { p_dispatch: dispatchId })),
  };
}
