import { createHash, randomUUID } from 'node:crypto';
import { s3Register } from '../../supabase/functions/_shared/account/register.ts';

// The store check of 003 section 12, run before a store may hold deletion entries: the worker's own code writes an entry,
// and then everything its credential must not be able to do is tried. A rule counts as kept only when the store answers 403;
// a timeout or a server error proves nothing. The entry it leaves is named by a random id, holds no personal field and is
// locked for one day (a locked object cannot be removed sooner, by anyone).

const DAY = 86_400_000;
const REFUSED = 403;

const retention = (until) =>
  '<Retention xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
  `<Mode>COMPLIANCE</Mode><RetainUntilDate>${until}</RetainUntilDate></Retention>`;
const signed = (body) => ({
  'x-amz-checksum-sha256': createHash('sha256').update(body).digest('base64'),
  'x-amz-sdk-checksum-algorithm': 'SHA256',
});
const locked = (until) => ({
  'x-amz-object-lock-mode': 'COMPLIANCE',
  'x-amz-object-lock-retain-until-date': until,
});

/** What the store must refuse, each as [name, method, target, headers, body]. */
function forbidden(url, name, now) {
  const object = `${url}/${name}`;
  const sooner = new Date(now.getTime() + DAY / 2).toISOString();
  const later = new Date(now.getTime() + DAY).toISOString();
  const put = (body, headers) => ({ ...headers, ...signed(body) });
  return [
    ['shorten a lock', 'PUT', `${object}?retention`, put(retention(sooner)), retention(sooner)],
    ['overwrite an entry', 'PUT', object, put('{}', locked(later)), '{}'],
    ['read an entry', 'GET', object],
    ['list the entries', 'GET', `${url}?list-type=2`],
    ['delete an entry', 'DELETE', object],
  ];
}

/** Runs the check. Returns the rules that passed and, in words with the store's status, the ones that did not. */
export async function probeRegister({ url: given, send, now = () => new Date() }) {
  const url = given.replace(/\/+$/, '');
  let statuses = [];
  const recorded = async (target, init) => {
    const response = await send(target, init);
    statuses = [...statuses, response.status];
    return response;
  };
  const register = s3Register({ url, send: recorded, retentionDays: 1, now });
  const actorId = randomUUID();
  const append = async () => {
    statuses = [];
    try {
      await register.append({ actorId, erasedAt: now().toISOString(), jobId: randomUUID() });
      return null;
    } catch (error) {
      return `${error.code ?? 'failed'}, status ${statuses.join(' then ') || 'none'}`;
    }
  };

  const first = await append();
  if (first) return { passed: [], failed: [`write a first entry: ${first}`] };
  const repeat =
    (await append()) ?? (statuses[0] === 412 ? null : `status ${statuses[0]}, not 412`);
  const start = {
    passed: ['write a first entry', ...(repeat ? [] : ['confirm a repeat and lengthen its lock'])],
    failed: repeat ? [`confirm a repeat and lengthen its lock: ${repeat}`] : [],
  };

  let result = start;
  for (const [rule, method, target, headers = {}, body] of forbidden(
    url,
    `${actorId}.json`,
    now(),
  )) {
    const status = await send(target, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(15_000),
    })
      .then((response) => response.status)
      .catch(() => 'no answer');
    result =
      status === REFUSED
        ? { ...result, passed: [...result.passed, `refuse to ${rule}`] }
        : { ...result, failed: [...result.failed, `refuse to ${rule}: status ${status}`] };
  }
  return result;
}
