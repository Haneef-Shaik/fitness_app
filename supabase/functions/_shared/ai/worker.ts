// The AI part of worker-v1 (AI-3; PRD 10.3; 003 3.5, 3.9), with every outside port passed in so it runs under Node. It claims
// queued analyses, asks the database to commit each dispatch (the gateway's "reservation"), calls the model once through the
// AI-1 gateway, and reports the outcome. The database decides everything that matters: whether a call may be made, whether a
// failure is retried, and what the member gets. Nothing here logs a member's text, photo or answer.

import type { Log } from '../log.ts';
import { isServiceRoleBearer } from '../monitoring.ts';
import type { AiFailureCode, AiGateway } from './gateway.ts';
import { rpcSpendLedger, type ServiceRpc, type SpendLedger } from './ledger.ts';
import { FOOD_INSTRUCTIONS, FOOD_SCHEMA, parseProposal, PROMPT_VERSION } from './proposal.ts';
import type { AiImage } from './provider.ts';

export interface ImageStore {
  /** The stored bytes, or null when they cannot be read. */
  read(objectPath: string): Promise<Uint8Array | null>;
  /** True when the object is gone. */
  remove(objectPath: string): Promise<boolean>;
}

interface Job {
  readonly analysisId: string;
  readonly dispatchId: string;
  /** The member's operation ID, for the log line. */
  readonly operationId?: string;
  readonly kind: 'text' | 'photo';
  readonly text: string | null;
  readonly objectPath: string | null;
  readonly contentType: string | null;
}

export interface Summary {
  claimed: number;
  ready: number;
  failed: number;
  retried: number;
  purged: number;
}

/** DEC-08 (provider retention) is open: no member input goes to a real provider until the owner sets this to approve it. */
export function memberInputAllowed(env: (name: string) => string | undefined): boolean {
  return env('AI_PROVIDER') === 'test' || env('AI_MEMBER_INPUT_APPROVED') === 'DEC-08';
}

/** The gateway's ledger for member jobs: "reserve" commits the dispatch of the money held when the job was accepted. */
export function workerLedger(rpc: ServiceRpc): SpendLedger {
  const spend = rpcSpendLedger(rpc);
  return {
    reserve: async ({ dispatchId, model, micros }) => {
      const answer = (await rpc('ai_dispatch_v1', {
        p_dispatch: dispatchId,
        p_model: model,
        p_micros: micros,
      })) as { status?: unknown } | null;
      return String(answer?.status);
    },
    settle: spend.settle,
    release: spend.release,
  };
}

export const MAX_IMAGE_EDGE = 2_048;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

/** Width and height from the file's own header; null when it does not read as the type it claims. */
export function imageSize(
  bytes: Uint8Array,
  type: string,
): { width: number; height: number } | null {
  const u16 = (at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
  if (type === 'image/png') {
    if (bytes.length < 24 || PNG_SIGNATURE.some((value, i) => bytes[i] !== value)) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (type !== 'image/jpeg' || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (isFrame(marker)) return { width: u16(at + 7), height: u16(at + 5) };
    at += marker === 0xff ? 1 : 2 + u16(at + 2);
  }
  return null;
}

const base64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
};

type Failure = { outcome: 'failed'; code: string; retryable: boolean; costMicros: number };
const failed = (code: string, retryable = false, costMicros = 0): Failure => ({
  outcome: 'failed',
  code,
  retryable,
  costMicros,
});

/** Failures another attempt could clear (PRD 10.3: timeout, 429 and 5xx), and a ledger that could not be asked. */
const RETRYABLE: ReadonlySet<AiFailureCode> = new Set([
  'PROVIDER_UNAVAILABLE',
  'LEDGER_UNAVAILABLE',
]);

async function picture(job: Job, store: ImageStore): Promise<AiImage | Failure> {
  const type = job.contentType;
  if (!job.objectPath || (type !== 'image/jpeg' && type !== 'image/png'))
    return failed('IMAGE_UNSUPPORTED');
  const bytes = await store.read(job.objectPath);
  if (!bytes) return failed('IMAGE_UNAVAILABLE', true);
  const size = imageSize(bytes, type);
  if (!size) return failed('IMAGE_UNSUPPORTED');
  if (size.width > MAX_IMAGE_EDGE || size.height > MAX_IMAGE_EDGE) return failed('IMAGE_TOO_LARGE');
  return { mediaType: type, data: base64(bytes) };
}

/** What to report for one job, or null when another worker holds this dispatch and only it may report. */
async function outcome(job: Job, gateway: AiGateway, store: ImageStore) {
  let image: AiImage | undefined;
  if (job.kind === 'photo') {
    const loaded = await picture(job, store);
    if ('outcome' in loaded) return loaded;
    image = loaded;
  }
  const result = await gateway.analyse({
    dispatchId: job.dispatchId,
    kind: job.kind,
    ...(image ? { image } : { text: job.text ?? '' }),
    instructions: FOOD_INSTRUCTIONS,
    schema: FOOD_SCHEMA,
    parse: (value) => ({ raw: JSON.stringify(value), proposal: parseProposal(value) }),
  });
  if (!result.ok) {
    if (result.code === 'DUPLICATE_DISPATCH') return null;
    return failed(result.code, RETRYABLE.has(result.code), result.costMicros ?? 0);
  }
  const { raw, proposal } = result.output;
  if (!proposal.isFood || proposal.items.length === 0)
    return failed('NOT_FOOD', false, result.costMicros);
  return {
    outcome: 'ready' as const,
    raw,
    items: proposal.items,
    model: result.model,
    promptVersion: PROMPT_VERSION,
    costMicros: result.costMicros,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const MAX_JOBS = 5;
/** A retry this soon is waited for here, since the tick only runs every 30 seconds. */
const MAX_WAIT_SECONDS = 30;
const LEASE_SECONDS = 120;

async function sweepImages(rpc: ServiceRpc, store: ImageStore): Promise<number> {
  const expired = (await rpc('ai_images_expired_v1', { p_limit: 20 })) as {
    assetId: string;
    objectPath: string;
  }[];
  let purged = 0;
  for (const photo of expired) {
    if (!(await store.remove(photo.objectPath))) continue;
    await rpc('ai_image_purged_v1', { p_asset_id: photo.assetId });
    purged += 1;
  }
  return purged;
}

const FINISH_TRIES = 3;
/** The answer was paid for: a lost report is sent again. The database answers a repeat with 'stale'. */
async function finish(
  rpc: ServiceRpc,
  sleep: (ms: number) => Promise<unknown>,
  dispatchId: string,
  report: unknown,
) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return (await rpc('ai_finish_v1', { p_dispatch: dispatchId, p_report: report })) as {
        status?: string;
        delaySeconds?: number;
      };
    } catch (error) {
      if (attempt >= FINISH_TRIES) throw error;
      await sleep(attempt * 1_000);
    }
  }
}

async function runJobs(
  deps: Required<Pick<WorkerPorts, 'env' | 'rpc' | 'gateway' | 'store' | 'sleep' | 'log'>>,
): Promise<Summary> {
  const { env, rpc, gateway, store, sleep, log } = deps;
  const summary: Summary = { claimed: 0, ready: 0, failed: 0, retried: 0, purged: 0 };
  const worker = crypto.randomUUID();
  const allowed = memberInputAllowed(env);
  let waited = 0;
  summary.purged = await sweepImages(rpc, store);
  while (summary.claimed < MAX_JOBS) {
    const [job] = (await rpc('ai_job_claim_v1', {
      p_worker: worker,
      p_limit: 1,
      p_lease_seconds: LEASE_SECONDS,
    })) as Job[];
    if (!job) break;
    summary.claimed += 1;
    const started = Date.now();
    const report = allowed ? await outcome(job, gateway, store) : failed('PROVIDER_NOT_APPROVED');
    if (!report) continue;
    const answer = await finish(rpc, sleep, job.dispatchId, { ...report, worker });
    log({
      event: 'ai.job',
      operationId: job.operationId,
      jobId: job.analysisId,
      outcome: answer.status,
      code: report.outcome === 'failed' ? report.code : undefined,
      durationMs: Date.now() - started,
    });
    if (answer.status === 'ready') summary.ready += 1;
    if (answer.status === 'failed') summary.failed += 1;
    if (answer.status === 'retry') {
      summary.retried += 1;
      const seconds = answer.delaySeconds ?? 0;
      if (waited + seconds <= MAX_WAIT_SECONDS) {
        waited += seconds;
        // Half a second past the due time, which the database measures from its own clock.
        await sleep(seconds * 1_000 + 500);
      }
    }
  }
  return summary;
}

export interface WorkerPorts {
  env: (name: string) => string | undefined;
  rpc: ServiceRpc;
  gateway: AiGateway;
  store: ImageStore;
  report?: (error: unknown) => Promise<unknown>;
  sleep?: (ms: number) => Promise<unknown>;
  log?: Log;
  /** Other due work of this wake (the account jobs); its failure never stops the AI jobs, and theirs never stops it. */
  alongside?: () => Promise<unknown>;
}

export async function handleAiWorker(request: Request, ports: WorkerPorts): Promise<Response> {
  if (request.method !== 'POST') return json(405, { code: 'METHOD', message: 'Use POST' });
  if (!isServiceRoleBearer(request.headers.get('authorization')))
    return json(401, { code: 'UNAUTHORIZED', message: 'Operator access only' });
  const {
    report = async () => undefined,
    sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
    log = () => undefined,
    alongside,
    ...rest
  } = ports;
  const other = alongside?.().catch(() => report(new Error('account jobs failed')));
  try {
    return json(200, await runJobs({ ...rest, sleep, log }));
  } catch {
    // The cause is not passed on: a database error can quote a row, and a row holds what the member wrote.
    await report(new Error('ai worker failed'));
    return json(500, { code: 'WORKER_FAILED', message: 'The worker could not run' });
  } finally {
    // Awaited before the response: the runtime may stop a function that has answered.
    await other;
  }
}
