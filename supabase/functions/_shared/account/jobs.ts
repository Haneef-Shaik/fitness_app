// MB-7's account jobs: export and erasure, driven through the service-role RPCs of 20261215090200 and 20261215090300.
// worker-v1 runs them on a hosted project (QA-12); scripts/backend/account-worker.mjs runs the same steps for the suites.
// Two ports keep the outside world out of the database:
//   - the tombstone register (003 3.3): append-only and outside every database rollback domain. register.ts writes to a
//     write-once object store with a retention lock when one is configured. None is provisioned (R-2, R-3, R-4), and then
//     a hosted worker has unavailableRegister: an erasure stays queued, alerts and deletes nothing;
//   - Storage: objects under <account id>/ are deleted through the Storage API, never by SQL (storage.protect_delete).
// Exports of an expired request lose their files when a pass claims jobs (account_job_claim).

export interface CallResult {
  readonly ok: boolean;
  readonly status: number;
  readonly data: any;
}
export type ServiceCall = (
  path: string,
  init: { method: string; admin: true; body: unknown },
) => Promise<CallResult>;

export interface Register {
  append(entry: { actorId: string; erasedAt: string; jobId: string }): Promise<string>;
}
export interface PrefixStore {
  deletePrefix(bucket: string, prefix: string): Promise<number>;
}
export interface AccountJob {
  readonly id: string;
  readonly kind: 'account.export' | 'account.erase';
  readonly attempt: number;
}
export interface AccountJobOptions {
  worker?: string;
  register: Register;
  storage?: PrefixStore;
  kinds?: readonly string[];
  stopBefore?: string;
  retrySeconds?: number;
  limit?: number;
  leaseSeconds?: number;
  onStep?: (event: { job: AccountJob; step: string }) => unknown;
}

/** A register that is down: every append fails, as a failed external call would. */
export const unavailableRegister = {
  async append(): Promise<string> {
    throw Object.assign(new Error('Tombstone register unavailable'), {
      code: 'REGISTER_UNAVAILABLE',
    });
  },
  list: (): never[] => [],
};

/** Storage through the API with the service credential: list and delete every object under `<prefix>/`. */
export function storageApi(call: ServiceCall): PrefixStore {
  return {
    async deletePrefix(bucket, prefix) {
      let deleted = 0;
      for (;;) {
        const list = await call(`/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
          method: 'POST',
          admin: true,
          body: { prefix: `${prefix}/`, limit: 100, offset: 0 },
        });
        // A bucket that does not exist yet (ai-inputs, exports) holds nothing.
        if (!list.ok && /not found/i.test(JSON.stringify(list.data))) return deleted;
        if (!list.ok)
          throw Object.assign(new Error('Storage list failed'), { code: 'STORAGE_LIST_FAILED' });
        const names = ((list.data ?? []) as { id?: string; name: string }[])
          .filter((item) => item.id)
          .map((item) => `${prefix}/${item.name}`);
        if (!names.length) return deleted;
        const removed = await call(`/storage/v1/object/${encodeURIComponent(bucket)}`, {
          method: 'DELETE',
          admin: true,
          body: { prefixes: names },
        });
        if (!removed.ok)
          throw Object.assign(new Error('Storage delete failed'), {
            code: 'STORAGE_DELETE_FAILED',
          });
        deleted += names.length;
      }
    },
  };
}

async function rpcData(call: ServiceCall, name: string, body: unknown): Promise<any> {
  const out = await call(`/rest/v1/rpc/${name}`, { method: 'POST', admin: true, body });
  if (!out.ok)
    throw Object.assign(new Error(`${name}: HTTP ${out.status}`), {
      code: /^[A-Z0-9]{5}$/.test(out.data?.code ?? '') ? `SQL_${out.data.code}` : 'STEP_FAILED',
    });
  return out.data;
}
const errorCode = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(code) ? code : 'STEP_FAILED';
};

/** Runs one erasure job from where it stands. `stopBefore` (a step name) is for tests that look between steps. */
async function runErasure(
  call: ServiceCall,
  job: AccountJob,
  {
    worker,
    register,
    storage,
    stopBefore,
    onStep,
  }: Required<Pick<AccountJobOptions, 'worker'>> & AccountJobOptions & { storage: PrefixStore },
) {
  const args = { p_job: job.id, p_worker: worker };
  let state = await rpcData(call, 'account_erasure_next_v1', args);
  while (state.next !== 'done') {
    if (state.next === stopBefore) return { jobId: job.id, stoppedBefore: state.next };
    await onStep?.({ job, step: `erase:${state.next}` });
    if (state.next === 'tombstone') {
      const receipt = await register.append({
        actorId: state.actorId,
        erasedAt: new Date().toISOString(),
        jobId: job.id,
      });
      await onStep?.({ job, step: 'erase:tombstone-appended' });
      state = await rpcData(call, 'account_erasure_tombstoned_v1', { ...args, p_receipt: receipt });
    } else if (state.next === 'wait') {
      await rpcData(call, 'account_job_defer_v1', { ...args, p_after: state.waitUntil });
      return { jobId: job.id, deferredUntil: state.waitUntil };
    } else if (state.next === 'objects') {
      for (const bucket of state.buckets) await storage.deletePrefix(bucket, state.actorId);
      state = await rpcData(call, 'account_erasure_objects_cleared_v1', args);
    } else if (state.next === 'purge') {
      state = await rpcData(call, 'account_erasure_purge_v1', args);
    } else if (state.next === 'auth') {
      state = await rpcData(call, 'account_erasure_auth_v1', args);
    } else throw Object.assign(new Error(`Unknown step ${state.next}`), { code: 'UNKNOWN_STEP' });
  }
  return { jobId: job.id, done: true };
}

/**
 * Claims and runs queued account jobs once. Returns one result per job. A failed step is reported to the database, which
 * alerts (an erasure) and schedules the retry.
 */
export async function runAccountJobs(
  call: ServiceCall,
  {
    worker = 'mb7-account-worker',
    register,
    storage = storageApi(call),
    kinds = ['account.export', 'account.erase'],
    stopBefore,
    retrySeconds = 60,
    limit = 10,
    leaseSeconds = Math.min(3600, 120 * limit),
    onStep,
  }: AccountJobOptions,
): Promise<any[]> {
  // One lease covers the whole batch, so the batch is small and the lease sized to it.
  const claimed = (await rpcData(call, 'account_job_claim_v1', {
    p_worker: worker,
    p_kinds: kinds,
    p_limit: limit,
    p_lease_seconds: leaseSeconds,
  })) as AccountJob[];
  const results: any[] = [];
  for (const job of claimed) {
    try {
      if (job.kind === 'account.export') {
        await onStep?.({ job, step: 'export:claimed' });
        const built = await rpcData(call, 'account_export_run_v1', {
          p_job: job.id,
          p_worker: worker,
        });
        await onStep?.({ job, step: 'export:built' });
        results.push(built);
      } else
        results.push(
          await runErasure(call, job, { worker, register, storage, stopBefore, onStep }),
        );
    } catch (error) {
      // An erasure backs off (doubling, at most an hour), since it is retried until it completes.
      const retry =
        job.kind === 'account.erase'
          ? Math.min(3600, retrySeconds * 2 ** Math.min(job.attempt - 1, 6))
          : retrySeconds;
      const failure = {
        p_job: job.id,
        p_worker: worker,
        p_error_code: errorCode(error),
        p_retry_seconds: retry,
      };
      try {
        await rpcData(
          call,
          job.kind === 'account.erase' ? 'account_erasure_failed_v1' : 'account_job_failed_v1',
          failure,
        );
        results.push({ jobId: job.id, failed: failure.p_error_code });
      } catch (report) {
        // A lost lease: the next claim recovers the job. The other claimed jobs still run.
        results.push({
          jobId: job.id,
          failed: failure.p_error_code,
          unreported: errorCode(report),
        });
      }
    }
  }
  return results;
}

/**
 * One pass of the deployed worker. With no register configured an erasure stays queued and the database alerts for it; any
 * other failed job, and a failure the database did not record, is reported by its code.
 */
export async function hostedAccountPass(
  call: ServiceCall,
  report: (error: Error) => Promise<unknown>,
  register: Register = unavailableRegister,
): Promise<void> {
  const results = await runAccountJobs(call, {
    worker: `worker-v1-${crypto.randomUUID()}`,
    register,
    limit: 5,
  });
  for (const { failed, unreported } of results) {
    if (!failed || (failed === 'REGISTER_UNAVAILABLE' && !unreported)) continue;
    const recorded = unreported ? `, unrecorded ${unreported}` : '';
    await report(new Error(`account job failed: ${failed}${recorded}`));
  }
}

/** The HTTP call of a deployed function: the project's own URL with its service-role key. */
export function serviceCall(
  env: (name: string) => string | undefined,
  fetchImpl: typeof fetch = fetch,
): ServiceCall {
  const required = (name: string) => {
    const value = env(name);
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  return async (path, { method, body }) => {
    const key = required('SUPABASE_SERVICE_ROLE_KEY');
    const response = await fetchImpl(`${required('SUPABASE_URL')}${path}`, {
      method,
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  };
}
