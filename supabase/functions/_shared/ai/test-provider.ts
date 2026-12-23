// The deterministic provider for local and CI runs: it calls nothing and costs nothing. A deployed configuration refuses it
// (config.ts), so it can never stand in for the real one. Its token counts are made up, so that the spend path runs.

import type { AiProvider } from './provider.ts';

const ANSWER = '{"items":[{"name":"egg","quantity":2,"unit":"piece"}]}';

export function testProvider(): AiProvider {
  return {
    name: 'test',
    checkModel: async () => 'listed',
    complete: async (request) => ({
      text: ANSWER,
      stopReason: 'end_turn',
      usage: { inputTokens: request.image ? 4_500 : 1_000, outputTokens: 200 },
      requestId: 'test',
    }),
  };
}
