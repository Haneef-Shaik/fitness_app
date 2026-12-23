// The ai-check-v1 request: an operator proves the gateway on a project (and, with a real key, what a request costs: OW-18). Only
// a service-role POST naming one of the two built-in samples; no caller text or picture reaches a model. It spends through the
// same reservation and cap as any other call, and answers counts and a cost, never the model's words.

import { isServiceRoleBearer } from '../monitoring.ts';
import type { AiFailureCode, AiGateway } from './gateway.ts';
import { sampleRequest, type SampleKind } from './sample.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const STATUS: Partial<Record<AiFailureCode, number>> = { CAP_EXCEEDED: 429 };

async function sampleOf(request: Request): Promise<SampleKind | undefined> {
  try {
    const body = (await request.json()) as { sample?: unknown } | null;
    return body?.sample === 'text' || body?.sample === 'photo' ? body.sample : undefined;
  } catch {
    return undefined;
  }
}

export async function handleAiCheck(
  request: Request,
  {
    gateway,
    report = async () => undefined,
  }: { gateway: AiGateway; report?: (error: unknown) => Promise<unknown> },
): Promise<Response> {
  if (request.method !== 'POST') return json(405, { code: 'METHOD', message: 'Use POST' });
  if (!isServiceRoleBearer(request.headers.get('authorization')))
    return json(401, { code: 'UNAUTHORIZED', message: 'Operator access only' });
  const sample = await sampleOf(request);
  if (!sample) return json(400, { code: 'VALIDATION', message: 'sample is "text" or "photo"' });
  try {
    const out = await gateway.analyse({
      dispatchId: crypto.randomUUID(),
      ...(await sampleRequest(sample)),
    });
    if (!out.ok)
      return json(STATUS[out.code] ?? 503, {
        sample,
        code: out.code,
        ...(out.costMicros === undefined ? {} : { costMicros: out.costMicros }),
      });
    const { provider, model, usage, costMicros } = out;
    return json(200, { sample, provider, model, usage, costMicros });
  } catch {
    await report(new Error('ai check failed'));
    return json(500, { code: 'CHECK_FAILED', message: 'The check could not run' });
  }
}
