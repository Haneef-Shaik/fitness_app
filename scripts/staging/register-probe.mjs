import { createHash, randomUUID } from 'node:crypto';
import { s3Register } from '../../supabase/functions/_shared/account/register.ts';

// The store check of 003 section 12, run before a store may hold deletion entries: the worker's own code writes an entry,
// and then five things its credential must not be able to do are tried: shorten a lock, overwrite, read, list and delete.
// Rights over the bucket itself (its policy, its lifecycle) are not tried: the policy in DELETION-REGISTER.md gives none.
// A rule counts as kept only when the store says access is denied; a bad signature, a timeout or a server error proves
// nothing. The entry it leaves is under `probe/`, so a restore never reads it as a deleted account. It is named by a random
// id, holds no personal field and is locked for one day.

const DAY = 86_400_000;
const REFUSED = 403;
const PREFIX = 'probe';
const TIMEOUT_MS = 15_000;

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

/** What the store must refuse, each as [rule, method, target, headers, body]. */
function forbidden(url, name, now) {
  const object = `${url}/${name}`;
  const sooner = retention(new Date(now.getTime() + DAY / 2).toISOString());
  const later = locked(new Date(now.getTime() + DAY).toISOString());
  return [
    ['shorten a lock', 'PUT', `${object}?retention`, signed(sooner), sooner],
    ['overwrite an entry', 'PUT', object, { ...later, ...signed('{}') }, '{}'],
    ['read an entry', 'GET', object],
    ['list the entries', 'GET', `${url}?list-type=2`],
    ['delete an entry', 'DELETE', object],
  ];
}

/** Sends one forbidden request. Returns null when access was denied, or what the store answered instead. */
async function answerTo(send, target, init) {
  try {
    const response = await send(target, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status !== REFUSED) return `status ${response.status}`;
    const code = /<Code>(\w+)<\/Code>/.exec((await response.text?.()) ?? '')?.[1] ?? 'no code';
    return code === 'AccessDenied' ? null : `status ${REFUSED}, ${code}`;
  } catch {
    return 'no answer';
  }
}

/** Writes one entry twice with the worker's own code. Returns, for each write, null or what went wrong. */
async function writeTwice({ url, send, now, actorId }) {
  const attempt = async () => {
    const statuses = [];
    const recorded = async (target, init) => {
      const response = await send(target, init);
      statuses.push(response.status);
      return response;
    };
    const register = s3Register({
      url: `${url}/${PREFIX}`,
      send: recorded,
      retentionDays: 1,
      now,
    });
    const problem = await register
      .append({ actorId, erasedAt: now().toISOString(), jobId: randomUUID() })
      .then(
        () => null,
        (error) => `${error.code ?? 'failed'}, status ${statuses.join(' then ') || 'none'}`,
      );
    return { problem, status: statuses[0] };
  };
  const first = await attempt();
  if (first.problem) return { first: first.problem };
  const again = await attempt();
  const repeat = again.problem ?? (again.status === 412 ? null : `status ${again.status}, not 412`);
  return { first: null, repeat };
}

/** Runs the check. Returns the rules that passed and, in words with the store's answer, the ones that did not. */
export async function probeRegister({ url: given, send, now = () => new Date() }) {
  const url = given.replace(/\/+$/, '');
  const actorId = randomUUID();
  const { first, repeat } = await writeTwice({ url, send, now, actorId });
  if (first) return { passed: [], failed: [`write a first entry: ${first}`] };
  const results = [
    ['write a first entry', null],
    ['confirm a repeat and lengthen its lock', repeat],
  ];
  for (const [rule, method, target, headers = {}, body] of forbidden(
    url,
    `${PREFIX}/${actorId}.json`,
    now(),
  ))
    results.push([`refuse to ${rule}`, await answerTo(send, target, { method, headers, body })]);
  return {
    passed: results.filter(([, problem]) => !problem).map(([rule]) => rule),
    failed: results.filter(([, problem]) => problem).map((result) => result.join(': ')),
  };
}
