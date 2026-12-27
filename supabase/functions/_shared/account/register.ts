// The external tombstone register of a deployed worker (003 3.3): a write-once object store with a retention lock, reached
// over the S3 API. One object per erased actor, named by the actor's UUID, holding no personal field. The worker's
// credential may only write an object and lengthen its retention; the restore runbook reads with its own.
//
// Settings (Edge secrets; provisioning the store and the credential is the operator's):
//   TOMBSTONE_S3_URL, the bucket (https://<host>/<bucket> or https://<bucket>.<host>), created with Object Lock;
//   TOMBSTONE_S3_REGION, TOMBSTONE_S3_ACCESS_KEY_ID, TOMBSTONE_S3_SECRET_ACCESS_KEY;
//   TOMBSTONE_RETENTION_DAYS, optional: the longest backup expiry plus 30 days, 120 or more.
//     Raise it freely; after lowering it, a repeat append of an existing entry is refused until the new date passes the old.
import { unavailableRegister, type Register } from './jobs.ts';

export type Send = (
  url: string,
  init: { method: 'PUT'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ readonly status: number }>;
export interface Credential {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly region: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 90 days of backups (PRD 22.3) and the 30-day erasure deadline. */
const MINIMUM_RETENTION_DAYS = 120;
const LOCAL_HOSTS = ['localhost', '127.0.0.1', 'host.docker.internal'];
/** A store that does not answer must not hold the pass past its job lease. */
const REQUEST_TIMEOUT_MS = 15_000;

const failure = (code: string) => Object.assign(new Error('Tombstone register refused'), { code });

async function checksum(body: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

export function s3Register({
  url,
  send,
  retentionDays,
  now = () => new Date(),
  timeoutMs = REQUEST_TIMEOUT_MS,
}: {
  url: string;
  send: Send;
  retentionDays: number;
  now?: () => Date;
  timeoutMs?: number;
}): Register {
  const base = url.replace(/\/+$/, '');
  const put = async (target: string, body: string, headers: Record<string, string>) => {
    // S3 refuses a locked write that does not name its checksum algorithm (PutObject, Content-MD5).
    const signed = {
      ...headers,
      'x-amz-sdk-checksum-algorithm': 'SHA256',
      'x-amz-checksum-sha256': await checksum(body),
    };
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      return (await send(target, { method: 'PUT', headers: signed, body, signal })).status;
    } catch {
      throw failure('REGISTER_APPEND_FAILED');
    }
  };
  return {
    /** Appends once. A repeat leaves the first entry and lengthens its retention, so it is confirmed again. */
    async append({ actorId, erasedAt, jobId }) {
      if (!UUID.test(actorId)) throw failure('REGISTER_ENTRY_INVALID');
      const target = `${base}/${actorId}.json`;
      const until = new Date(now().getTime() + retentionDays * 86_400_000).toISOString();
      const receipt = `object-lock:${actorId}.json`;
      const written = await put(target, JSON.stringify({ actorId, erasedAt, jobId }), {
        'content-type': 'application/json',
        'if-none-match': '*',
        'x-amz-object-lock-mode': 'COMPLIANCE',
        'x-amz-object-lock-retain-until-date': until,
      });
      if (written === 200) return receipt;
      if (written !== 412) throw failure('REGISTER_APPEND_FAILED');
      const retention =
        '<Retention xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
        `<Mode>COMPLIANCE</Mode><RetainUntilDate>${until}</RetainUntilDate></Retention>`;
      const extended = await put(`${target}?retention`, retention, {
        'content-type': 'application/xml',
      });
      if (extended !== 200) throw failure('REGISTER_APPEND_FAILED');
      return receipt;
    },
  };
}

function bucketUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const safe =
      url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname));
    return safe && !url.username && !url.password && !url.search && !url.hash ? url.href : null;
  } catch {
    return null;
  }
}

/** A register that was set up wrongly: every append fails with its own code, which the worker reports. */
const misconfigured: Register = {
  async append() {
    throw failure('REGISTER_MISCONFIGURED');
  },
};

/** The register the settings name: none, a wrong one, or the store. `signer` builds the signed request function. */
export function accountRegister(
  env: (name: string) => string | undefined,
  signer: (credential: Credential) => Promise<Send>,
): Register {
  const [url, region, accessKeyId, secretAccessKey] = [
    'TOMBSTONE_S3_URL',
    'TOMBSTONE_S3_REGION',
    'TOMBSTONE_S3_ACCESS_KEY_ID',
    'TOMBSTONE_S3_SECRET_ACCESS_KEY',
  ].map((name) => env(name) || undefined);
  if (!url && !region && !accessKeyId && !secretAccessKey) return unavailableRegister;
  const bucket = url ? bucketUrl(url) : null;
  const retentionDays = Number(env('TOMBSTONE_RETENTION_DAYS') || MINIMUM_RETENTION_DAYS);
  if (
    !bucket ||
    !region ||
    !accessKeyId ||
    !secretAccessKey ||
    !Number.isInteger(retentionDays) ||
    retentionDays < MINIMUM_RETENTION_DAYS
  )
    return misconfigured;
  return {
    async append(entry) {
      const send = await signer({ accessKeyId, secretAccessKey, region });
      return s3Register({ url: bucket, send, retentionDays }).append(entry);
    },
  };
}
