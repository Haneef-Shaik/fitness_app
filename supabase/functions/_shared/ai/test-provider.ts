// The deterministic provider for local and CI runs: it calls nothing and costs nothing. A deployed configuration refuses it
// (config.ts), so it can never stand in for the real one. Its token counts are made up, so that the spend path runs.
//
// A meal proposal request (AI-3) gets a fixed proposal. A `test:<name>` marker in the meal text picks a failure instead, so
// every failure path can be driven through the app on a local stack.

import { ProviderError, type AiProvider, type ProviderRequest } from './provider.ts';

const CHECK_ANSWER = '{"items":[{"name":"egg","quantity":2,"unit":"piece"}]}';

const item = (
  name: string,
  quantity: number | null,
  unit: string | null,
  [kcal, protein, carbs, fat]: (number | null)[],
  confidence: number,
  assumptions: string[] = [],
) => ({
  name,
  quantity,
  unit,
  nutrients: { kcal, protein, carbs, fat, fibre: null },
  confidence,
  assumptions,
});

/** One sure item, one to review and one unsure with no portion, so every confidence state is on screen. */
const PROPOSAL = JSON.stringify({
  isFood: true,
  items: [
    item('Egg, boiled', 2, 'piece', [156, 12.6, 1.2, 10.6], 0.93, ['Large eggs']),
    item('Roti', 1, 'piece', [110, 3, 22, 1], 0.64, ['No ghee']),
    item('Sabzi', null, null, [null, null, null, null], 0.3, ['Portion not clear']),
  ],
});

const ANSWERS: Record<string, { text: string; stopReason: string }> = {
  malformed: { text: 'Sure! Here are your eggs: {', stopReason: 'end_turn' },
  'wrong-shape': {
    text: '{"isFood":true,"items":[{"name":"egg","log":true}]}',
    stopReason: 'end_turn',
  },
  truncated: { text: '{"isFood":true,"items":[', stopReason: 'max_tokens' },
  refusal: { text: '', stopReason: 'refusal' },
  'not-food': { text: '{"isFood":false,"items":[]}', stopReason: 'end_turn' },
};

function proposalAnswer(request: ProviderRequest) {
  const marker = /test:([a-z-]+)/.exec(request.text ?? '')?.[1];
  // A dropped or slow call may have been billed; a refused one (429) certainly was not.
  if (marker === 'timeout') throw new ProviderError('PROVIDER_UNAVAILABLE', 'unknown');
  if (marker === 'busy') throw new ProviderError('PROVIDER_UNAVAILABLE', 'no', 429);
  return (marker && ANSWERS[marker]) || { text: PROPOSAL, stopReason: 'end_turn' };
}

export function testProvider(): AiProvider {
  return {
    name: 'test',
    checkModel: async () => 'listed',
    complete: async (request) => {
      const properties = (request.schema as { properties?: object }).properties ?? {};
      const answer =
        'isFood' in properties
          ? proposalAnswer(request)
          : { text: CHECK_ANSWER, stopReason: 'end_turn' };
      return {
        ...answer,
        usage: { inputTokens: request.image ? 4_500 : 1_000, outputTokens: 200 },
        requestId: 'test',
      };
    },
  };
}
