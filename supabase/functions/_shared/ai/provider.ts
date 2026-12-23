// The provider port of the AI gateway (003 3.9): provider-neutral, so the model vendor can change behind it.

import type { TokenUsage } from './models.ts';

export interface AiImage {
  readonly mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  /** Base64, already sanitised by the caller (no location or other metadata). */
  readonly data: string;
}

export interface ProviderRequest {
  readonly model: string;
  readonly maxOutputTokens: number;
  readonly instructions: string;
  readonly schema: Record<string, unknown>;
  readonly text?: string;
  readonly image?: AiImage;
}

export interface ProviderAnswer {
  readonly text: string;
  readonly stopReason: string | null;
  readonly usage: TokenUsage;
  readonly requestId?: string;
}

export type ProviderErrorCode = 'PROVIDER_UNAVAILABLE' | 'PROVIDER_REJECTED';

/** A failed call. `billed: 'no'` only when the provider certainly charged nothing. It never carries the request or the answer. */
export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly billed: 'no' | 'unknown';
  constructor(code: ProviderErrorCode, billed: 'no' | 'unknown', status?: number) {
    super(status ? `${code} (HTTP ${status})` : code);
    this.name = 'ProviderError';
    this.code = code;
    this.billed = billed;
  }
}

export interface AiProvider {
  readonly name: 'anthropic' | 'test';
  /** Whether the provider's model list holds this ID. It throws when the list could not be read. */
  checkModel(model: string): Promise<'listed' | 'missing'>;
  complete(request: ProviderRequest): Promise<ProviderAnswer>;
}
