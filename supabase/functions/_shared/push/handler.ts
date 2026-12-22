// The push-dispatch-v1 request (PL-6), with every outside port passed in so it runs under Node. Only a service-role POST
// dispatches. Without push credentials it answers 503 PUSH_NOT_CONFIGURED before anything is claimed, so queued pushes keep
// their attempts and stay queued. A database failure answers without its details.

import { isServiceRoleBearer } from '../monitoring.ts';
import { dispatchPush, type PushRpc } from './dispatch.ts';
import { pushTransportFromEnv } from './expo.ts';

/** A service-role RPC on this project. A failure carries the function name and status only, never the answer's body. */
export function serviceRpc(
  env: (name: string) => string | undefined,
  fetchImpl: typeof fetch = fetch,
): PushRpc {
  const required = (name: string) => {
    const value = env(name);
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  return async (name, args) => {
    const key = required('SUPABASE_SERVICE_ROLE_KEY');
    const response = await fetchImpl(`${required('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!response.ok) throw new Error(`${name} failed with HTTP ${response.status}`);
    return response.json();
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function handlePushDispatch(
  request: Request,
  {
    env,
    fetchImpl = fetch,
    rpc,
    report = async () => undefined,
  }: {
    env: (name: string) => string | undefined;
    fetchImpl?: typeof fetch;
    rpc: PushRpc;
    report?: (error: unknown) => Promise<unknown>;
  },
): Promise<Response> {
  if (request.method !== 'POST') return json(405, { code: 'METHOD', message: 'Use POST' });
  if (!isServiceRoleBearer(request.headers.get('authorization')))
    return json(401, { code: 'UNAUTHORIZED', message: 'Operator access only' });
  const configured = pushTransportFromEnv(env, fetchImpl);
  if (!configured.ok)
    return json(503, {
      code: 'PUSH_NOT_CONFIGURED',
      message: `Push is not configured: set ${configured.missing.join(' and ')}. Nothing was claimed; queued pushes stay queued`,
    });
  try {
    const summary = await dispatchPush({ rpc, transport: configured.transport });
    if (summary.unreported)
      await report(new Error(`push dispatch: ${summary.unreported} results were not recorded`));
    // Codes only (never a token): a wrong credential would otherwise end every push `failed` with nobody told.
    if (summary.codes.length && !summary.ticketed)
      await report(
        new Error(`push dispatch: the provider accepted nothing (${summary.codes.join(', ')})`),
      );
    return json(200, summary);
  } catch {
    // The cause is not passed on: a database error can quote a row, and a row holds a device token.
    await report(new Error('push dispatch failed'));
    return json(500, {
      code: 'DISPATCH_FAILED',
      message: 'The push dispatch could not run; queued pushes stay queued',
    });
  }
}

