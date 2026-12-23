// The Anthropic provider of the AI gateway, over the official SDK. The SDK is passed in (the Edge function loads it from npm only
// when a call needs it; the tests give it a fake fetch). The address is fixed, so no environment value can point a deployed
// function at another server; nothing is retried here, because a retry is a second billable call the reservation does not cover;
// and SDK logging is off, because a request holds a member's food text or photo.

import type Anthropic from 'npm:@anthropic-ai/sdk@1.24.0';
import {
  ProviderError,
  type AiProvider,
  type ProviderAnswer,
  type ProviderRequest,
} from './provider.ts';

export type AnthropicSdk = typeof Anthropic;

const API_URL = 'https://api.anthropic.com';
/** One call. The whole job's deadline (five minutes, PRD 10.3) belongs to the worker. */
const CALL_TIMEOUT_MS = 60_000;
const PHOTO_PROMPT = 'Describe the food in this photo.';

export function createAnthropicClient(
  Sdk: AnthropicSdk,
  apiKey: string,
  fetchImpl?: typeof fetch,
): Anthropic {
  return new Sdk({
    apiKey,
    authToken: null,
    baseURL: API_URL,
    maxRetries: 0,
    timeout: CALL_TIMEOUT_MS,
    logLevel: 'off',
    // Otherwise the environment can turn on tracing that records the request.
    openTelemetry: false,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
}

/**
 * An SDK error as a gateway error. Only a 4xx the provider answered is certainly unbilled; a timeout, a conflict, a server
 * error or a dropped connection may have run. The SDK's own message can echo the request, so none of it is kept.
 */
function classify(error: unknown): ProviderError {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status !== 'number') return new ProviderError('PROVIDER_UNAVAILABLE', 'unknown');
  const unsure = status === 408 || status === 409 || status >= 500;
  const transient = unsure || status === 429;
  return new ProviderError(
    transient ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_REJECTED',
    unsure ? 'unknown' : 'no',
    status,
  );
}

async function complete(client: Anthropic, request: ProviderRequest): Promise<ProviderAnswer> {
  const picture = request.image
    ? [
        {
          type: 'image' as const,
          source: {
            type: 'base64' as const,
            media_type: request.image.mediaType,
            data: request.image.data,
          },
        },
      ]
    : [];
  const response = await client.messages.create({
    model: request.model,
    max_tokens: request.maxOutputTokens,
    system: request.instructions,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: request.schema } },
    messages: [
      { role: 'user', content: [...picture, { type: 'text', text: request.text ?? PHOTO_PROMPT }] },
    ],
  });
  const { usage } = response;
  return {
    text: response.content.map((block) => (block.type === 'text' ? block.text : '')).join(''),
    stopReason: response.stop_reason,
    usage: {
      inputTokens:
        usage.input_tokens +
        (usage.cache_read_input_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0),
      outputTokens: usage.output_tokens,
    },
    ...(response._request_id ? { requestId: response._request_id } : {}),
  };
}

export function anthropicProvider(client: Anthropic): AiProvider {
  return {
    name: 'anthropic',
    async checkModel(model) {
      try {
        const found = await client.models.retrieve(model);
        return found.id === model ? 'listed' : 'missing';
      } catch (error) {
        const failure = classify(error);
        if ((error as { status?: unknown }).status === 404) return 'missing';
        throw failure;
      }
    },
    async complete(request) {
      try {
        return await complete(client, request);
      } catch (error) {
        throw classify(error);
      }
    },
  };
}
