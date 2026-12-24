import { createSign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLAY_APP_ID, signBundle } from '../staging/build-aab.mjs';
import { SEALED } from './build.mjs';
import { unseal } from './sealed.mjs';

// Play release, step 4: signs the bundle with the upload key, publishes it to the INTERNAL TESTING track and tells the report
// Sheet which bugs it fixes. It never touches another track: the tester bundle talks to staging, so it must not reach the public.
//   PLAN=<plan.mjs's output> node scripts/release/publish.mjs    (every value comes from the "play" environment's secrets)
// It runs in a job of its own on a clean checkout with no package installed, so no dependency's code runs beside the signing key.

const TRACK = 'internal';
const HOST = 'https://androidpublisher.googleapis.com';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const DRAFT_ONLY = /only releases with status draft/i;
const SECRETS = [
  'ANDROID_UPLOAD_KEYSTORE_BASE64',
  'ANDROID_UPLOAD_KEY_ALIAS',
  'ANDROID_UPLOAD_KEYSTORE_PASSWORD',
  'PLAY_SERVICE_ACCOUNT_JSON',
  'EXPO_PUBLIC_REPORT_URL',
];

const base64url = (value) => Buffer.from(value).toString('base64url');

/** The signed request Google exchanges for a one-hour access token. */
export function assertion({ client_email: iss, private_key: key }, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const claims = { iss, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 };
  const head = `${base64url('{"alg":"RS256","typ":"JWT"}')}.${base64url(JSON.stringify(claims))}`;
  return `${head}.${createSign('RSA-SHA256').update(head).sign(key, 'base64url')}`;
}

async function answer(response, what) {
  const text = await response.text();
  if (!response.ok) {
    let reason = '';
    try {
      reason = JSON.parse(text).error?.message ?? '';
    } catch {
      // Not JSON: the status alone says enough.
    }
    throw new Error(`Google Play refused to ${what} (${response.status}) ${reason}`.trim());
  }
  return text ? JSON.parse(text) : {};
}

async function accessToken(account, fetcher) {
  const response = await fetcher(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: assertion(account),
    }),
  });
  return (await answer(response, 'sign the service account in')).access_token;
}

/** One Play edit: open it, upload, point the track at the upload, commit. Nothing changes until the commit. */
async function release({ call, bundle, code, notes, status }) {
  const app = `/androidpublisher/v3/applications/${PLAY_APP_ID}/edits`;
  const { id } = await call('open an edit', 'POST', app, {});
  const uploaded = await call(
    'take the bundle',
    'POST',
    `/upload${app}/${id}/bundles?uploadType=media`,
    bundle,
  );
  if (uploaded.versionCode !== code)
    throw new Error(`Google Play read version code ${uploaded.versionCode}, not ${code}`);
  await call('set the internal track', 'PUT', `${app}/${id}/tracks/${TRACK}`, {
    track: TRACK,
    releases: [
      { status, versionCodes: [String(code)], releaseNotes: [{ language: 'en-US', text: notes }] },
    ],
  });
  await call('commit the release', 'POST', `${app}/${id}:commit`);
}

/** Publishes the bundle; returns { draft: true } when Play takes only drafts, because the app itself is still a draft there. */
export async function publish({ account, bundle, code, notes, fetcher = fetch }) {
  const token = await accessToken(account, fetcher);
  const call = async (what, method, path, body) => {
    const binary = Buffer.isBuffer(body);
    const response = await fetcher(`${HOST}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { 'content-type': binary ? 'application/octet-stream' : 'application/json' }),
      },
      ...(body && { body: binary ? body : JSON.stringify(body) }),
    });
    return answer(response, what);
  };
  try {
    await release({ call, bundle, code, notes, status: 'completed' });
    return { draft: false };
  } catch (error) {
    if (!DRAFT_ONLY.test(error.message)) throw error;
    await release({ call, bundle, code, notes, status: 'draft' });
    return { draft: true };
  }
}

/** Marks the fixed bugs in the Sheet, and any that waited in a draft before this release. The release is already out, so a failure here is a warning, not a failed release. */
export async function tellSheet({ url, key, refs, code, draft, fetcher = fetch }) {
  try {
    const response = await fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ kind: 'release', key, refs, build: String(code), draft }),
    });
    const body = await response.json();
    if (body.ok !== true) throw new Error('refused');
    return `the Sheet has ${body.released?.join(', ') || 'no report'} in build ${code}`;
  } catch {
    return `::warning::the Sheet was not updated: set ${refs.join(', ') || 'any uploaded report'} to released in build ${code} by hand`;
  }
}

function signed(env, code) {
  const folder = mkdtempSync(join(tmpdir(), 'fitlog-sign-'));
  try {
    const keystore = join(folder, 'upload.jks');
    writeFileSync(keystore, Buffer.from(env.ANDROID_UPLOAD_KEYSTORE_BASE64, 'base64'), {
      mode: 0o600,
    });
    const input = join(folder, `fitlog-testing-${code}-unsigned.aab`);
    writeFileSync(input, unseal(readFileSync(SEALED), env.EXPO_PUBLIC_REPORT_URL));
    return readFileSync(signBundle(input, { ...env, ANDROID_UPLOAD_KEYSTORE_PATH: keystore }, env));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { env } = process;
    const missing = SECRETS.filter((name) => !env[name]);
    if (missing.length) throw new Error(`the play environment has no ${missing.join(', ')}`);
    const { code, refs, notes } = JSON.parse(env.PLAN);
    const { draft } = await publish({
      account: JSON.parse(env.PLAY_SERVICE_ACCOUNT_JSON),
      bundle: signed(env, code),
      code,
      notes,
    });
    console.log(
      draft
        ? `::warning::build ${code} is uploaded as a draft: roll it out in Play Console, Internal testing`
        : `build ${code} is live on internal testing`,
    );
    console.log(
      await tellSheet({
        url: env.EXPO_PUBLIC_REPORT_URL,
        key: env.REPORT_RELEASE_KEY,
        refs,
        code,
        draft,
      }),
    );
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
