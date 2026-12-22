// push-dispatch-v1 (PL-6). Sends the queued pushes: the server's push adapter (../_shared/push). It answers only a POST carrying
// a service-role token (the gateway verifies the signature; the handler checks the role). The real transport needs
// PUSH_TRANSPORT=expo and EXPO_PUSH_ACCESS_TOKEN; without them it answers 503 PUSH_NOT_CONFIGURED and claims nothing. Nothing
// schedules it yet: an operator or a scheduler calls it (OW-16). It logs nothing about devices or members.
import { serverMonitoring } from '../_shared/monitoring.ts';
import { handlePushDispatch, serviceRpc } from '../_shared/push/handler.ts';

const env = (name: string) => Deno.env.get(name);
const monitoring = serverMonitoring();
const rpc = serviceRpc(env);

Deno.serve((request) =>
  handlePushDispatch(request, { env, rpc, report: (error) => monitoring.report(error) }),
);
