// QA-3.rest box 2, the new-password link an operator makes (the admin API's generate_link), as against the app's own request (journey RC).
// The app accepts only `?code=` of a PKCE reset this device started (apps/mobile/src/lib/auth-callback.ts, QA-1 F-1). An admin link has no
// code verifier on the device and, followed, answers with an implicit-flow redirect (`#access_token=...`), so the app must refuse it: no
// new-password screen. This step makes the link on the replay, follows it (never to another host), opens what it redirects to in the suite
// app with `am start`, and reports only the SHAPE of the link: the token is a secret of a replay account and is never written down.
import { execFileSync } from 'node:child_process';
import { APP_ID, JOURNEY_API_URL } from '../config.mjs';
import { seeder } from '../seed.mjs';

const CALLBACK = 'fitlog://auth/callback';

/** What a redirect carries, without its values: the scheme, host and path, and the names of its query and fragment parameters. */
export function linkShape(link) {
  const url = new URL(link);
  const names = (text) =>
    [...new URLSearchParams(text.replace(/^[?#]/, '')).keys()].sort().join(',') || '-';
  return `${url.protocol}//${url.host}${url.pathname} query[${names(url.search)}] fragment[${names(url.hash)}]`;
}

export async function run({ serial, account, keys, deps = {} }) {
  const send = deps.fetch ?? globalThis.fetch;
  const adb =
    deps.adb ?? ((...args) => execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8' }));
  const made = await seeder(keys, send).call('/auth/v1/admin/generate_link', {
    method: 'POST',
    admin: true,
    body: { type: 'recovery', email: account.email, redirect_to: CALLBACK },
  });
  const action = made?.action_link;
  if (!action) throw new Error('the replay made no reset link');
  if (new URL(action).origin !== new URL(JOURNEY_API_URL).origin)
    throw new Error('the reset link is not on the replay; refusing to follow it');
  const answer = await send(action, { redirect: 'manual' });
  const location = answer.headers.get('location');
  if (![301, 302, 303, 307, 308].includes(answer.status) || !location)
    throw new Error(`the reset link did not redirect (status ${answer.status})`);
  // One string for the phone's shell: the link holds `&` and `#`, which the shell would otherwise cut it at. Nothing of the link may be
  // in an error message (the token in it is a secret of the replay account).
  if (!/^fitlog:\/\/[A-Za-z0-9/_.\-?=&#%~+]+$/.test(location))
    throw new Error('the reset link redirects somewhere other than the app');
  let started = '';
  try {
    started = adb('shell', `am start -a android.intent.action.VIEW -d '${location}' -p ${APP_ID}`);
  } catch {
    throw new Error('opening the reset link on the phone failed');
  }
  // `am start` exits 0 when it could not start anything: without this the refusal below would pass for a link the app never got.
  if (!/^Starting: Intent/m.test(String(started ?? '')) || /^Error/m.test(String(started)))
    throw new Error('the app did not receive the reset link');
  return {
    stages: [
      {
        name: 'Operator reset link opened',
        shape: linkShape(location),
        status: answer.status,
        // Only the fixed first words of the phone's reply: the rest of the line holds the link and its token.
        phone: 'Starting: Intent',
      },
    ],
    problems: [],
  };
}
