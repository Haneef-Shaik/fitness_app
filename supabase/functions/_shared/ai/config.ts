// The AI gateway's configuration (AI-1; PRD 23.2: production AI never falls back to a stub). There is no default provider. The
// test provider is allowed only on a local stack, known by the address the runtime itself gives the function: anything else,
// including a missing or unreadable address, counts as deployed. No separate "environment" flag is read, because forgetting to
// set one would open the guard. A message never quotes a value from the environment.

import { AI_MODEL, type PinnedModel } from './models.ts';

export type AiConfigCode =
  | 'PROVIDER_NOT_SET'
  | 'PROVIDER_UNKNOWN'
  | 'TEST_PROVIDER_DEPLOYED'
  | 'KEY_NOT_SET';

export class AiConfigError extends Error {
  readonly code: AiConfigCode;
  constructor(code: AiConfigCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'AiConfigError';
    this.code = code;
  }
}

export type AiConfig =
  | { readonly provider: 'test'; readonly model: PinnedModel }
  | { readonly provider: 'anthropic'; readonly model: PinnedModel; readonly apiKey: string };

export type Env = (name: string) => string | undefined;

/** How a function of the local Supabase stack reaches its API. A hosted project is always HTTPS on its own host. */
const LOCAL_HOSTS = new Set(['kong', '127.0.0.1', 'localhost', 'host.docker.internal']);

export function isLocalStack(supabaseUrl: string | undefined): boolean {
  try {
    const url = new URL(supabaseUrl ?? '');
    return url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function loadAiConfig(env: Env): AiConfig {
  const provider = env('AI_PROVIDER');
  if (!provider)
    throw new AiConfigError('PROVIDER_NOT_SET', 'set AI_PROVIDER; there is no default provider');
  if (provider === 'test') {
    if (!isLocalStack(env('SUPABASE_URL')))
      throw new AiConfigError(
        'TEST_PROVIDER_DEPLOYED',
        'the test provider runs on a local stack only; a deployed function needs the real provider',
      );
    return Object.freeze({ provider, model: AI_MODEL });
  }
  if (provider === 'anthropic') {
    const apiKey = env('AI_PROVIDER_API_KEY')?.trim();
    if (!apiKey) throw new AiConfigError('KEY_NOT_SET', 'set AI_PROVIDER_API_KEY');
    return Object.freeze({ provider, model: AI_MODEL, apiKey });
  }
  throw new AiConfigError('PROVIDER_UNKNOWN', 'AI_PROVIDER names no provider of this gateway');
}
