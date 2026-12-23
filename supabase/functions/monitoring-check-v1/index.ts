// monitoring-check-v1 (PL-2). Sends one test event to the server error monitor, so an operator can prove the path end to end. It
// answers only a POST carrying a service-role token (the gateway checks the signature; this checks the role), and its body
// holds no data: it sends nothing but the fixed message. Its log line holds only the
// request ID and status (../_shared/log.ts).
import { withRequestLog } from '../_shared/log.ts';
import { isServiceRoleBearer, serverMonitoring } from '../_shared/monitoring.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const monitoring = serverMonitoring();

async function handle(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json(405, { code: 'METHOD', message: 'Use POST' });
  if (!isServiceRoleBearer(request.headers.get('authorization'))) {
    return json(401, { code: 'UNAUTHORIZED', message: 'Operator access only' });
  }
  const sent = await monitoring.check();
  return json(sent ? 200 : 503, {
    sent: Boolean(sent),
    eventId: sent?.eventId ?? null,
    delivered: sent?.delivered ?? false,
  });
}

Deno.serve(
  withRequestLog('monitoring-check-v1', handle, {
    report: (error) => monitoring.report(error),
  }),
);
