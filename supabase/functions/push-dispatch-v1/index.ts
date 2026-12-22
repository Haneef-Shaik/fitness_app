// push-dispatch-v1 (PL-6). Sends the queued pushes: the server's push adapter (../_shared/push). It answers only a POST carrying
// a service-role token (the gateway verifies the signature; the handler checks the role). The real transport needs
// PUSH_TRANSPORT=expo and EXPO_PUSH_ACCESS_TOKEN; without them it answers 503 PUSH_NOT_CONFIGURED and claims nothing. Nothing
// schedules it yet: an operator or a scheduler calls it (OW-16). It logs nothing about devices or members.
import { serverMonitoring } from '../_shared/monitoring.ts';
import { handlePushDispatch } from '../_shared/push/handler.ts';

const env = (name: string) => Deno.env.get(name);
const required = (name: string) => {
  const value = env(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

/** A service-role RPC on this project. The failure carries the name and status only. */
async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const key = required('SUPABASE_SERVICE_ROLE_KEY');
  const response = await fetch(`${required('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`${name} failed with HTTP ${response.status}`);
  return response.json();
}

const monitoring = serverMonitoring();

Deno.serve((request) =>
  handlePushDispatch(request, { env, rpc, report: (error) => monitoring.report(error) }),
);
