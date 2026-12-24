// worker-v1 (AI-3; 003 3.5, 3.9). The only function that calls a model for a member. It answers only a POST carrying a
// service-role token (the gateway verifies the signature; the handler checks the role): the database wakes it when a job is
// queued and every 30 seconds while one is due (20270102090000_ai3_food_analysis.sql, Vault secrets ai_worker_url and
// ai_worker_key). The same wake runs the account jobs (export, erasure, expiry; ../_shared/account/jobs.ts), posted each
// minute while one is due (20270113090100_qa12_account_wake.sql). Its log lines name only IDs, outcomes and codes
// (../_shared/log.ts).
import { hostedAccountPass, serviceCall } from '../_shared/account/jobs.ts';
import { accountRegister } from '../_shared/account/register.ts';
import { createAiGatewayFromEnv, type AiGateway } from '../_shared/ai/gateway.ts';
import { handleAiWorker, workerLedger, type ImageStore } from '../_shared/ai/worker.ts';
import { withRequestLog } from '../_shared/log.ts';
import { serverMonitoring } from '../_shared/monitoring.ts';
import { serviceRpc } from '../_shared/push/handler.ts';

const BUCKET = 'personal-images';
const env = (name: string) => Deno.env.get(name);
const monitoring = serverMonitoring();
const report = (error: unknown) => monitoring.report(error);
const rpc = serviceRpc(env);

// Built at the first job, so a missing provider setting never stops the photo sweep.
let built: AiGateway | undefined;
const gateway: AiGateway = {
  analyse: (input) =>
    (built ??= createAiGatewayFromEnv(env, {
      ledger: workerLedger(rpc),
      loadSdk: async () => (await import('npm:@anthropic-ai/sdk@1.24.0')).default,
      report,
    })).analyse(input),
};

const object = (path: string, init: RequestInit = {}) => {
  const key = env('SUPABASE_SERVICE_ROLE_KEY')!;
  return fetch(`${env('SUPABASE_URL')}/storage/v1/object/${BUCKET}/${path}`, {
    ...init,
    headers: { apikey: key, authorization: `Bearer ${key}` },
  });
};
const store: ImageStore = {
  read: async (path) => {
    const response = await object(path);
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  },
  // Gone already (400 or 404 from Storage) counts as removed: the database still checks that no object row is left.
  remove: async (path) => {
    const { status, ok } = await object(path, { method: 'DELETE' });
    return ok || status === 400 || status === 404;
  },
};

// The request signer is loaded only when a register is configured.
const register = accountRegister(env, async (credential) => {
  const { AwsClient } = await import('npm:aws4fetch@1.0.20');
  const store = new AwsClient({ ...credential, service: 's3', retries: 0 });
  return (url, init) => store.fetch(url, init);
});
const accountPass = () => hostedAccountPass(serviceCall(env), report, register);

const ports = { env, rpc, gateway, store, report, alongside: accountPass };

Deno.serve(
  withRequestLog('worker-v1', (request, log) => handleAiWorker(request, { ...ports, log }), {
    report,
  }),
);
