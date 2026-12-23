// billing-webhook-v1 (G15.api; 003 4.11). A store's notification: see ../_shared/store/handler.ts. It carries no Supabase
// token, so the gateway's token check must be off for this function (supabase/config.toml: verify_jwt = false) and the
// handler authenticates every request by the store's signature. No store provider is chosen yet (DEC-06), so it answers
// STORE_NOT_CONFIGURED; OW-23 adds the adapter.
import { withRequestLog } from '../_shared/log.ts';
import { serverMonitoring } from '../_shared/monitoring.ts';
import { serviceRpc } from '../_shared/push/handler.ts';
import { storeAdapterFromEnv } from '../_shared/store/adapter.ts';
import { handleWebhook } from '../_shared/store/handler.ts';

const env = (name: string) => Deno.env.get(name);
const monitoring = serverMonitoring();
const report = (error: unknown) => monitoring.report(error);
const ports = {
  adapter: storeAdapterFromEnv(env),
  rpc: serviceRpc(env),
  // A notification has no member.
  memberId: () => Promise.resolve(null),
  report,
};

Deno.serve(
  withRequestLog('billing-webhook-v1', (request) => handleWebhook(request, ports), { report }),
);
