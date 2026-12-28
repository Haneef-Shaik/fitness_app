import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { apiGet, assertStagingTarget, scrubber } from './deploy.mjs';
import { readNamed } from './env-file.mjs';

// The owner's way to message one FitLog user (docs/operations/PUSH-MESSAGES.md). The message goes to that person's inbox in the
// app and, as a push, to each phone where they allowed notifications.
//   pnpm notify                                              asks for each part
//   pnpm notify --to <email> --title <text> --message <text>
// It always shows the message and waits for a yes. It reaches the staging project only (Play testers are there until production
// exists); the service key is fetched into memory and never printed. Nothing is written to a file.

const NAMES = [
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_STAGING_PROJECT_REF',
  'SUPABASE_STAGING_DB_PASSWORD',
];
const TITLE_MAX = 80;
const BODY_MAX = 500;
const STATUS_CHECKS = 5;
const STATUS_WAIT_MS = 2000;

/** Asks for the parts that were not given, shows the whole message, and returns it on a yes and null on anything else. */
export async function askMessage({ given = {}, ask, write }) {
  const part = async (value, question) => (value ?? (await ask(question))).trim();
  const email = await part(given.email, 'Email of the person: ');
  const title = await part(given.title, `Title (up to ${TITLE_MAX} characters): `);
  const body = await part(given.body, `Message (up to ${BODY_MAX} characters): `);
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error('That is not an email address.');
  const fits = (text, max) => text !== '' && [...text].length <= max;
  if (!fits(title, TITLE_MAX)) throw new Error(`The title must be 1 to ${TITLE_MAX} characters.`);
  if (!fits(body, BODY_MAX)) throw new Error(`The message must be 1 to ${BODY_MAX} characters.`);
  write(
    `\nTo:      ${email}\nTitle:   ${title}\nMessage: ${body}\n\nThis can show on their lock screen, so leave out anything private.\n`,
  );
  const yes = /^y(es)?$/i.test((await ask('Send it? (yes/no) ')).trim());
  return yes ? { email, title, body } : null;
}

/** Sends one message, asks the server to push it now, and returns what became of it on each phone. */
export async function sendMessage({
  env,
  message,
  operationId,
  api,
  send = fetch,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const call = api ?? apiGet(env.SUPABASE_ACCESS_TOKEN);
  const ref = await assertStagingTarget({ env, api: call });
  const keys = await call(`/v1/projects/${ref}/api-keys?reveal=true`);
  if (!keys.ok) throw new Error(`Reading the staging keys failed with status ${keys.status}.`);
  const key = (await keys.json()).find((entry) => entry.name === 'service_role')?.api_key;
  if (!key) throw new Error('The staging project has no service-role key.');
  const post = (path, body) =>
    send(`https://${ref}.supabase.co${path}`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const rpc = async (name, args) => {
    const response = await post(`/rest/v1/rpc/${name}`, args);
    const answer = await response.json().catch(() => null);
    if (response.ok) return answer;
    // A refusal is certain. Anything else (no answer, a gateway error) leaves open whether the call took effect.
    const refused = (text) => Object.assign(new Error(text), { refused: response.status < 500 });
    // Only the server's own refusals are repeated; any other answer could quote what was sent.
    if (/^(PT\d{3}|22023)$/.test(answer?.code ?? '')) throw refused(`${answer.message}.`);
    if (answer?.code === 'PGRST202')
      throw refused('Messages have not been deployed to staging yet.');
    throw refused(`${name} failed with status ${response.status}.`);
  };

  const save = () =>
    rpc('member_message_send_v1', {
      p_operation_id: operationId,
      p_email: message.email,
      p_title: message.title,
      p_body: message.body,
    });
  // The same operation id is the same message, so asking again cannot send it twice.
  const sent = await save().catch((error) => {
    if (error.refused) throw error;
    return save().catch((again) => {
      if (again.refused) throw again;
      throw new Error(
        `${again.message} It may have been saved: ask them before you send it again.`,
      );
    });
  });
  const queued = sent.phones.length;
  if (!queued) return { configured: true, queued, phones: [] };
  try {
    return { queued, ...(await push({ post, rpc, wait, sent })) };
  } catch {
    // It is saved and queued, and the database sends it too. A failure here must not look like one that needs a resend.
    return { configured: true, queued, phones: sent.phones, unknown: true };
  }
}

/** Asks the server to send the queued pushes now, then watches this message's phones for a few seconds. */
async function push({ post, rpc, wait, sent }) {
  const dispatched = await post('/functions/v1/push-dispatch-v1', {});
  if (!dispatched.ok) {
    const { code } = (await dispatched.json().catch(() => null)) ?? {};
    if (code === 'PUSH_NOT_CONFIGURED') return { configured: false, phones: sent.phones };
    throw new Error(`The push function answered ${dispatched.status}.`);
  }
  // The database wakes the sender too, so either of the two may be the one that sends it.
  const read = () => rpc('member_message_status_v1', { p_notice: sent.noticeId });
  const moving = ({ status, reason }) => status === 'sending' || (status === 'queued' && !reason);
  let { phones, sending } = await read();
  for (let check = 1; check < STATUS_CHECKS && sending.on && phones.some(moving); check += 1) {
    await wait(STATUS_WAIT_MS);
    ({ phones, sending } = await read());
  }
  return { configured: true, phones, sending };
}

const SENDS = { on: true, automatic: true };
const count = (n) => `${n} ${n === 1 ? 'phone' : 'phones'}`;

/** One result in plain words. "Sent" means Expo took it for delivery, which is the most that is known at this point. */
export function outcomeLine({ configured, queued, phones, sending = SENDS, unknown = false }) {
  if (!queued)
    return 'Saved. They will see it only in the app: no phone of theirs has notifications on.';
  if (unknown)
    return 'Saved in the app, and the push is queued, but this could not check whether it went out. Do not send it again.';
  if (!configured)
    return 'Saved in the app, but no push was sent: push is not set up on the server yet (docs/operations/PUSH-MESSAGES.md).';
  if (!sending.on)
    return 'Saved in the app, but no push was sent: pushes are switched off (the messaging flag).';
  const reasons = (list) =>
    [...new Set(list.map(({ reason }) => reason).filter(Boolean))].join(', ');
  const accepted = phones.filter(({ status }) => status === 'ticketed' || status === 'delivered');
  const failed = phones.filter(({ status }) => status === 'failed' || status === 'expired');
  const pending = phones.filter(({ status }) => status === 'queued' || status === 'sending');
  const retried = pending.filter(({ reason }) => reason);
  const waiting = pending.length - retried.length;
  const gone = queued - phones.length;
  return [
    accepted.length && `Sent to ${count(accepted.length)}. It should show up in a few seconds.`,
    failed.length && `Not sent to ${count(failed.length)}: ${reasons(failed)}.`,
    retried.length &&
      `${count(retried.length)} not reached yet${sending.automatic ? '; the server will try again' : ''}: ${reasons(retried)}.`,
    waiting && `Still waiting to be sent to ${count(waiting)}.`,
    pending.length > 0 &&
      !sending.automatic &&
      'The server cannot send it by itself: the Vault secrets ai_worker_url and ai_worker_key are missing.',
    gone > 0 && `${count(gone)} no longer has FitLog, so it was not sent there.`,
    'It is also in their FitLog notifications.',
  ]
    .filter(Boolean)
    .join('\n');
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv.filter((arg) => arg !== '--'),
    options: {
      to: { type: 'string' },
      title: { type: 'string' },
      message: { type: 'string' },
      'env-file': { type: 'string', default: '.env.ops' },
    },
  });
  if (!process.stdin.isTTY) throw new Error('Run this in a terminal: it waits for your yes.');
  const env = readNamed(values['env-file'], NAMES);
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const message = await askMessage({
      given: { email: values.to, title: values.title, body: values.message },
      ask: (question) => reader.question(question),
      write: (text) => process.stdout.write(text),
    });
    if (!message) return process.stdout.write('Nothing was sent.\n');
    const result = await sendMessage({ env, message, operationId: randomUUID() });
    process.stdout.write(`${outcomeLine(result)}\n`);
  } catch (error) {
    throw new Error(scrubber(env)(error.message));
  } finally {
    reader.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
