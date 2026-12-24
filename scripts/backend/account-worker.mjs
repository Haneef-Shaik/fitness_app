import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export {
  hostedAccountPass,
  runAccountJobs,
  serviceCall,
  storageApi,
  unavailableRegister,
} from '../../supabase/functions/_shared/account/jobs.ts';

// MB-7's account worker for the suites and journeys. The steps are supabase/functions/_shared/account/jobs.ts, which
// worker-v1 runs on a hosted project (QA-12). Here the tombstone register (003 3.3) is a local fake: fileRegister keeps one
// file per actor in a directory outside the database, created exclusively so it can never be overwritten. No email or push
// provider is called: notices go to the inbox and pushes to the capturing outbox (20261215090100).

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
