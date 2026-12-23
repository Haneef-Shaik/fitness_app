// ai-check-v1 (AI-1). The operator's proof of the AI gateway on a project: see ../_shared/ai/check.ts. The gateway is built as
// the function starts, so a configuration that must not run (the test provider on a deployed project, no provider, no key) stops
// it from starting at all. 003 3.9 gives model calls to worker-v1; this operator-only function is the one exception, because the
// real provider has to be provable (OW-18) before the worker exists (AI-3). The gateway's signature check stays on (the default).
import { createAiGatewayFromEnv } from '../_shared/ai/gateway.ts';
import { handleAiCheck } from '../_shared/ai/check.ts';
import { rpcSpendLedger } from '../_shared/ai/ledger.ts';
import { withRequestLog } from '../_shared/log.ts';
import { serverMonitoring } from '../_shared/monitoring.ts';
import { serviceRpc } from '../_shared/push/handler.ts';

const env = (name: string) => Deno.env.get(name);
const monitoring = serverMonitoring();
const report = (error: unknown) => monitoring.report(error);

const gateway = createAiGatewayFromEnv(env, {
  ledger: rpcSpendLedger(serviceRpc(env)),
  loadSdk: async () => (await import('npm:@anthropic-ai/sdk@1.24.0')).default,
  report,
});

Deno.serve(
  withRequestLog('ai-check-v1', (request) => handleAiCheck(request, { gateway, report }), {
    report,
  }),
);
