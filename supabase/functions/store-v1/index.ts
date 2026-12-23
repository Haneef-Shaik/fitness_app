// store-v1 (G15.api). A member's purchase and restore: see ../_shared/store/handler.ts. The gateway checks the session token
// and the handler checks it again with the member gate. No store provider is chosen yet (DEC-06), so it answers
// STORE_NOT_CONFIGURED; OW-23 adds the adapter.
import { withRequestLog } from '../_shared/log.ts';
import { serverMonitoring } from '../_shared/monitoring.ts';
import { serviceRpc } from '../_shared/push/handler.ts';
import { storeAdapterFromEnv } from '../_shared/store/adapter.ts';
import { handleVerify, memberFromAuth } from '../_shared/store/handler.ts';

const env = (name: string) => Deno.env.get(name);
const monitoring = serverMonitoring();
const report = (error: unknown) => monitoring.report(error);
const ports = {
  adapter: storeAdapterFromEnv(env),
  rpc: serviceRpc(env),
  memberId: memberFromAuth(env),
  report,
};

Deno.serve(withRequestLog('store-v1', (request) => handleVerify(request, ports), { report }));
