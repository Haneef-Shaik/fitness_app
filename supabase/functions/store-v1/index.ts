// store-v1 (G15.api). Purchase, restore and the store's notifications: see ../_shared/store/handler.ts. A store's notification
// carries no Supabase token, so the gateway's token check is off for this function (supabase/config.toml) and the handler
// authenticates every request itself: the store's signature for a notification, the member's session for the rest. No store
// provider is chosen yet (DEC-06), so it answers STORE_NOT_CONFIGURED; OW-23 adds the adapter.
import { withRequestLog } from '../_shared/log.ts';
import { serverMonitoring } from '../_shared/monitoring.ts';
import { serviceRpc } from '../_shared/push/handler.ts';
import { storeAdapterFromEnv } from '../_shared/store/adapter.ts';
import { handleStore, memberFromAuth } from '../_shared/store/handler.ts';

const env = (name: string) => Deno.env.get(name);
const monitoring = serverMonitoring();
const report = (error: unknown) => monitoring.report(error);
const ports = {
  adapter: storeAdapterFromEnv(env),
  rpc: serviceRpc(env),
  memberId: memberFromAuth(env),
  report,
};

Deno.serve(withRequestLog('store-v1', (request) => handleStore(request, ports), { report }));
