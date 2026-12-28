// push-dispatch-v1 (PL-6). Sends the queued pushes: the server's push adapter (../_shared/push). It answers only a POST carrying
// a service-role token (the gateway verifies the signature; the handler checks the role). The real transport needs
// PUSH_TRANSPORT=expo and EXPO_PUSH_ACCESS_TOKEN; without them it answers 503 PUSH_NOT_CONFIGURED and claims nothing. The
// database calls it when a push is queued and each minute while one is due (private.push_wake, push_tick). It logs nothing about
// devices or members: one line per request, with its ID and status (../_shared/log.ts).
import { withRequestLog } from '../_shared/log.ts';
import { serverMonitoring } from '../_shared/monitoring.ts';
import { handlePushDispatch, serviceRpc } from '../_shared/push/handler.ts';

const env = (name: string) => Deno.env.get(name);
const monitoring = serverMonitoring();
const rpc = serviceRpc(env);

Deno.serve(
  withRequestLog(
    'push-dispatch-v1',
    (request) =>
      handlePushDispatch(request, { env, rpc, report: (error) => monitoring.report(error) }),
    { report: (error) => monitoring.report(error) },
  ),
);
