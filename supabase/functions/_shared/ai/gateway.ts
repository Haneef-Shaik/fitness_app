// The AI gateway (AI-1; PRD 10.3, 23.2; 003 3.9): every model call goes through `analyse`, in this order. The input is bounded;
// the pinned model is checked against the provider's list; the most the call can cost is reserved against the platform cap; only
// then is the provider called, once; what it really cost is settled. Without a reservation there is no call. A reservation stays
// charged unless the call certainly cost nothing. Entitlement, consent, allowance and jobs are the caller's (AI-3, G15.api).

import { anthropicProvider, createAnthropicClient, type AnthropicSdk } from './anthropic.ts';
import { loadAiConfig, type Env } from './config.ts';
import type { SpendLedger } from './ledger.ts';
import {
  AI_LIMITS,
  AI_MODEL,
  costMicros,
  maxCostMicros,
  type PinnedModel,
  type TokenUsage,
} from './models.ts';
import { ProviderError, type AiImage, type AiProvider, type ProviderAnswer } from './provider.ts';
import { testProvider } from './test-provider.ts';

export interface AiRequest<T = unknown> {
  /** The attempt's own ID. A second use of it never calls the provider again. */
  readonly dispatchId: string;
  readonly kind: 'text' | 'photo';
  readonly text?: string;
  readonly image?: AiImage;
  readonly instructions: string;
  /** JSON Schema of the answer (`additionalProperties: false` on every object). */
  readonly schema: Record<string, unknown>;
  /** Validates the answer and throws when it does not fit. The answer is data: nothing runs it. */
  readonly parse: (value: unknown) => T;
}

export type AiFailureCode =
  | 'INVALID_REQUEST'
  | 'MODEL_NOT_LISTED'
  | 'CAP_NOT_CONFIGURED'
  | 'CAP_EXCEEDED'
  | 'DUPLICATE_DISPATCH'
  | 'LEDGER_UNAVAILABLE'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_REJECTED'
  | 'PROVIDER_REFUSED'
  | 'OUTPUT_TRUNCATED'
  | 'OUTPUT_INVALID';

export type AiResult<T = unknown> =
  | {
      readonly ok: true;
      readonly output: T;
      readonly provider: AiProvider['name'];
      readonly model: string;
      readonly usage: TokenUsage;
      readonly costMicros: number;
    }
  | { readonly ok: false; readonly code: AiFailureCode; readonly costMicros?: number };

export interface AiGateway {
  analyse<T>(request: AiRequest<T>): Promise<AiResult<T>>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const REFUSED_RESERVATION: Record<string, AiFailureCode> = {
  cap_exceeded: 'CAP_EXCEEDED',
  not_configured: 'CAP_NOT_CONFIGURED',
  duplicate: 'DUPLICATE_DISPATCH',
};

function valid(request: AiRequest<unknown>): boolean {
  const { kind, text, image } = request;
  if (!UUID.test(request.dispatchId)) return false;
  if (request.instructions.length > AI_LIMITS.maxInstructionChars) return false;
  if (JSON.stringify(request.schema).length > AI_LIMITS.maxSchemaChars) return false;
  if (kind === 'text')
    return image === undefined && Boolean(text?.trim()) && text!.length <= AI_LIMITS.maxTextChars;
  if (kind !== 'photo' || text !== undefined || !image) return false;
  return (
    IMAGE_TYPES.has(image.mediaType) &&
    image.data.length <= AI_LIMITS.maxImageChars &&
    BASE64.test(image.data)
  );
}

const counted = (n: number) => Number.isSafeInteger(n) && n >= 0;
const fail = (code: AiFailureCode) => ({ ok: false as const, code });

function read<T>(answer: ProviderAnswer, parse: (value: unknown) => T) {
  if (answer.stopReason === 'refusal') return { code: 'PROVIDER_REFUSED' as const };
  if (answer.stopReason === 'max_tokens') return { code: 'OUTPUT_TRUNCATED' as const };
  if (answer.stopReason !== 'end_turn') return { code: 'OUTPUT_INVALID' as const };
  try {
    return { output: parse(JSON.parse(answer.text)) };
  } catch {
    return { code: 'OUTPUT_INVALID' as const };
  }
}

export function createAiGateway({
  provider,
  ledger,
  report = async () => undefined,
  model: pinned = AI_MODEL,
}: {
  provider: AiProvider;
  ledger: SpendLedger;
  report?: (error: unknown) => Promise<unknown>;
  /** Only the AI-2 accuracy harness names another priced model; a deployed function never passes one. */
  model?: PinnedModel;
}): AiGateway {
  let listed = false;
  const checkModel = async (): Promise<AiFailureCode | undefined> => {
    if (listed) return undefined;
    try {
      listed = (await provider.checkModel(pinned.id)) === 'listed';
      return listed ? undefined : 'MODEL_NOT_LISTED';
    } catch (error) {
      return error instanceof ProviderError ? error.code : 'PROVIDER_UNAVAILABLE';
    }
  };

  /** Writes the ledger after a call. A write that fails leaves the reservation, which stays counted against the cap. */
  const close = async (write: () => Promise<void>) => {
    try {
      await write();
    } catch {
      await report(new Error('ai gateway: a settlement was not recorded'));
    }
  };

  return {
    async analyse(request) {
      if (!valid(request)) return fail('INVALID_REQUEST');
      const unusable = await checkModel();
      if (unusable) return fail(unusable);

      const { dispatchId, kind, text, image, instructions, schema } = request;
      const reserved = maxCostMicros(pinned);
      let status: string;
      try {
        status = await ledger.reserve({ dispatchId, model: pinned.id, kind, micros: reserved });
      } catch {
        return fail('LEDGER_UNAVAILABLE');
      }
      if (status !== 'reserved') return fail(REFUSED_RESERVATION[status] ?? 'LEDGER_UNAVAILABLE');

      let answer: ProviderAnswer;
      try {
        answer = await provider.complete({
          model: pinned.id,
          maxOutputTokens: AI_LIMITS.maxOutputTokens,
          instructions,
          schema,
          text,
          image,
        });
      } catch (error) {
        if (!(error instanceof ProviderError)) return fail('PROVIDER_UNAVAILABLE');
        if (error.billed === 'no') await close(() => ledger.release(dispatchId));
        return fail(error.code);
      }

      const { inputTokens, outputTokens } = answer.usage;
      const known = counted(inputTokens) && counted(outputTokens);
      const cost = known ? costMicros(pinned, answer.usage) : reserved;
      if (known)
        await close(() =>
          ledger.settle({
            dispatchId,
            micros: cost,
            inputTokens,
            outputTokens,
            requestId: answer.requestId,
          }),
        );

      const result = read(answer, request.parse);
      if (result.code) return { ok: false, code: result.code, costMicros: cost };
      return {
        ok: true,
        output: result.output!,
        provider: provider.name,
        model: pinned.id,
        usage: answer.usage,
        costMicros: cost,
      };
    },
  };
}

/** The real provider, loading its SDK on the first call, so a function that never calls a model never loads it. */
function lazyAnthropic(load: () => Promise<AiProvider>): AiProvider {
  let loading: Promise<AiProvider> | undefined;
  const ready = () =>
    (loading ??= load().catch((error: unknown) => {
      loading = undefined;
      throw error;
    }));
  return {
    name: 'anthropic',
    checkModel: async (model) => (await ready()).checkModel(model),
    complete: async (request) => (await ready()).complete(request),
  };
}

/** The gateway of a function, from its secrets. It throws at once on a configuration that must not start. */
export function createAiGatewayFromEnv(
  env: Env,
  {
    ledger,
    loadSdk,
    report,
    fetchImpl,
  }: {
    ledger: SpendLedger;
    loadSdk: () => Promise<AnthropicSdk>;
    report?: (error: unknown) => Promise<unknown>;
    fetchImpl?: typeof fetch;
  },
): AiGateway {
  const config = loadAiConfig(env);
  const provider =
    config.provider === 'test'
      ? testProvider()
      : lazyAnthropic(async () =>
          anthropicProvider(createAnthropicClient(await loadSdk(), config.apiKey, fetchImpl)),
        );
  return createAiGateway({ provider, ledger, report });
}
