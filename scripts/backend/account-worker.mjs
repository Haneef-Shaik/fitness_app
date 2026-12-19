import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// MB-7's account worker: it claims only account.* jobs and runs export and erasure through the service-role RPCs in
// 20261215090200 and 20261215090300. It is the reference driver the suites run locally; PL-2 deploys the same steps in
// worker-v1 (003 3.5). Two ports keep the outside world out of the database:
//   - the tombstone register (003 3.3): append-only and outside every database rollback domain. The real store (a
//     write-once object store with a retention lock) is not provisioned (R-2, R-3, R-4); fileRegister is the local fake,
//     one file per actor in a directory outside the database, created exclusively so it can never be overwritten;
//   - Storage: objects under <account id>/ are deleted through the Storage API, never by SQL (storage.protect_delete).
// No email or push provider is called: notices go to the inbox and pushes to the capturing outbox (20261215090100).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The local tombstone register: `<dir>/<actor id>.json`, written once with O_EXCL. */
export function fileRegister(dir) {
  mkdirSync(dir, { recursive: true });
  const path = (actorId) => {
    if (!UUID.test(actorId)) throw new Error('A tombstone is keyed by an actor UUID');
    return join(dir, `${actorId}.json`);
  };
  const receipt = (text) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
  return {
    /** Appends once; a repeat for the same actor returns the first entry's receipt and changes nothing. */
    async append({ actorId, erasedAt, jobId }) {
      const text = JSON.stringify({ actorId, erasedAt, jobId });
      try {
        writeFileSync(path(actorId), text, { flag: 'wx' });
        return receipt(text);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        return receipt(readFileSync(path(actorId), 'utf8'));
      }
    },
    /** Every entry, for a restore. */
    list() {
      return readdirSync(dir)
        .filter((name) => name.endsWith('.json'))
        .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')));
    },
  };
}

/** A register that is down: every append fails, as a failed external call would. */
export const unavailableRegister = {
  async append() {
    throw Object.assign(new Error('Tombstone register unavailable'), {
      code: 'REGISTER_UNAVAILABLE',
    });
  },
  list: () => [],
};

/** Storage through the API with the service credential: list and delete every object under `<prefix>/`. */
export function storageApi(call) {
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
        const names = (list.data ?? [])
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

const rpc = (call, name, body) =>
  call(`/rest/v1/rpc/${name}`, { method: 'POST', admin: true, body });
async function rpcData(call, name, body) {
  const out = await rpc(call, name, body);
  if (!out.ok)
    throw Object.assign(new Error(`${name}: HTTP ${out.status}`), {
      code: /^[A-Z0-9]{5}$/.test(out.data?.code ?? '') ? `SQL_${out.data.code}` : 'STEP_FAILED',
    });
  return out.data;
}
const errorCode = (error) =>
  typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(error.code)
    ? error.code
    : 'STEP_FAILED';

/** Runs one erasure job from where it stands. `stopBefore` (a step name) is for tests that look between steps. */
async function runErasure(call, job, { worker, register, storage, stopBefore, onStep }) {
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
 * Claims and runs queued account jobs once. `call` is the harness's HTTP call (service role with `admin: true`).
 * Returns one result per job. A failed step is reported to the database, which alerts and schedules the retry.
 */
export async function runAccountJobs(
  call,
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
  } = {},
) {
  // One lease covers the whole batch, so the batch is small and the lease sized to it.
  const claimed = await rpcData(call, 'account_job_claim_v1', {
    p_worker: worker,
    p_kinds: kinds,
    p_limit: limit,
    p_lease_seconds: leaseSeconds,
  });
  const results = [];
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
