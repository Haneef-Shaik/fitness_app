import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { playValues, setPlayValues } from './ci-values.mjs';
import { STAGING_PATHS, makePlan, releaseNotes, reportRefs, versionCode } from './plan.mjs';
import { assertion, publish, tellSheet } from './publish.mjs';
import { seal, unseal } from './sealed.mjs';
import { both, judgeChecks, judgeStaging, waitForChecks } from './wait-for-checks.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const account = { client_email: 'play@fitlog.test', private_key: privateKey };
const reply = (status, body = {}) => new Response(JSON.stringify(body), { status });

function fakeGit({
  ancestor = true,
  behind = false,
  diff = '',
  bodies = '',
  subjects = '',
  backend = '',
}) {
  const calls = [];
  const git = (...args) => {
    calls.push(args);
    if (args[0] === 'merge-base')
      return { status: (args[2] === 'HEAD' ? behind : ancestor) ? 0 : 1, stdout: '' };
    if (args[0] === 'diff') return { status: 0, stdout: diff };
    if (args.includes('--format=%H')) return { status: 0, stdout: backend };
    return { status: 0, stdout: args.includes('--format=%B') ? bodies : subjects };
  };
  return { git, calls };
}

test('only a Fixes-report line names a fixed bug, once', () => {
  const text =
    'fix: total\n\nFixes-report: BUG-0007\n\nSee BUG-0009\nfixes-report: BUG-0012\nFixes-report: BUG-0007\nFixes-report: 12\n';
  assert.deepEqual(reportRefs(text), ['BUG-0007', 'BUG-0012']);
});

test('the notes are the features and fixes, and fit what Play allows', () => {
  assert.equal(
    releaseNotes([
      'chore: x',
      'fix(food): keep the total',
      'feat: add plans',
      'Merge pull request',
    ]),
    '• Keep the total\n• Add plans',
  );
  assert.equal(releaseNotes(['docs: x']), 'Fixes and improvements.');
  assert.ok(releaseNotes(Array(50).fill(`fix: ${'long '.repeat(12)}`)).length <= 500);
});

test('publishes when the app changed since the last finished release, or a bug fix or a person asks for it', () => {
  const plan = (options, manual = false) =>
    makePlan({ base: 'abc', manual, git: fakeGit(options).git }).build;
  assert.equal(plan({ diff: 'apps/mobile/src/a.ts\n' }), true);
  assert.equal(plan({}), false);
  assert.equal(plan({ bodies: 'fix: rpc\n\nFixes-report: BUG-0003\n' }), true);
  assert.equal(plan({}, true), true);
});

test('compares with the last finished release, and publishes when there is none in this history', () => {
  const known = fakeGit({});
  makePlan({ base: 'abc', manual: false, git: known.git });
  assert.ok(known.calls.some((args) => args.includes('abc..HEAD')));
  assert.equal(makePlan({ base: undefined, manual: false, git: fakeGit({}).git }).build, true);
  assert.equal(
    makePlan({ base: 'gone', manual: false, git: fakeGit({ ancestor: false }).git }).build,
    true,
  );
  assert.throws(
    () =>
      makePlan({
        base: 'abc',
        manual: false,
        git: (...a) => ({ status: a[0] === 'merge-base' ? 0 : 1 }),
      }),
    /git \w+ failed/,
  );
});

test('an old run started again after a newer release publishes nothing, even by hand', () => {
  const { git } = fakeGit({ ancestor: false, behind: true, diff: 'apps/mobile/a.ts\n' });
  assert.equal(makePlan({ base: 'newer', manual: true, git }).build, false);
});

test('a release names the newest backend change, even one from before it, and staging paths are the ones that start a deploy', () => {
  const { git, calls } = fakeGit({ backend: 'c0ffee\n' });
  assert.equal(makePlan({ base: 'abc', manual: false, git }).backend, 'c0ffee');
  assert.ok(
    calls.some((args) => args[1] === '-1' && args.includes('HEAD') && args.includes('supabase')),
  );
  const workflow = readFileSync(
    new URL('../../.github/workflows/staging-deploy.yml', import.meta.url),
    'utf8',
  );
  const [, block] = /\n {4}paths:\n((?: {6}- .+\n)+)/.exec(workflow);
  const paths = [...block.matchAll(/'(.+)'/g)].map(([, path]) => path.replace(/\/\*\*$/, ''));
  assert.deepEqual(paths, STAGING_PATHS);
});

test('the version code is new for every run and every retry, and above the builds uploaded by hand', () => {
  const code = (run, attempt) =>
    versionCode({ GITHUB_RUN_NUMBER: run, GITHUB_RUN_ATTEMPT: attempt });
  assert.ok(code('1', '1') > 3);
  assert.ok(code('1', '2') > code('1', '1'));
  assert.ok(code('2', '1') > code('1', '99'));
  for (const bad of [
    [undefined, '1'],
    ['0', '1'],
    ['1', '100'],
    ['x', '1'],
  ])
    assert.throws(() => code(...bad), /GITHUB_RUN/);
});

const check = (name, conclusion = 'success', status = 'completed') => ({
  name,
  status,
  conclusion,
  app: { slug: 'github-actions' },
});
const GREEN = [check('check'), check('backend'), check('ci-guard')];

test('publishes only when every required check succeeded', () => {
  assert.deepEqual(judgeChecks(GREEN), { done: true });
  assert.deepEqual(judgeChecks(GREEN.slice(1)), { waiting: ['check'] });
  assert.deepEqual(judgeChecks([...GREEN.slice(1), check('check', null, 'in_progress')]), {
    waiting: ['check'],
  });
  for (const bad of ['failure', 'skipped', 'timed_out', 'neutral'])
    assert.match(judgeChecks([...GREEN.slice(1), check('check', bad)]).failed, new RegExp(bad));
  assert.match(judgeChecks([...GREEN.slice(1), check('check', 'cancelled')]).failed, /newer push/);
  assert.deepEqual(
    judgeChecks([...GREEN.slice(1), { ...check('check'), app: { slug: 'other' } }]),
    {
      waiting: ['check'],
    },
  );
});

test('a backend change must be on staging, whichever commit of the release brought it', () => {
  const deploy = (sha, conclusion, status = 'completed') => ({ head_sha: sha, conclusion, status });
  const holds = (sha) => sha !== 'before';
  const judge = (...runs) => judgeStaging(runs, holds);
  assert.deepEqual(judge(deploy('at', 'success')), { done: true });
  assert.deepEqual(judge(deploy('later', 'success'), deploy('at', 'failure')), { done: true });
  assert.ok(judge(deploy('before', 'success')).waiting);
  assert.ok(judge(deploy('later', null, 'queued'), deploy('at', 'failure')).waiting);
  assert.match(judge(deploy('at', 'failure')).failed, /staging deploy/);
  assert.deepEqual(both({ done: true }, { done: true }), { done: true });
  assert.deepEqual(both({ waiting: ['a'] }, { waiting: ['b'] }), { waiting: ['a', 'b'] });
  assert.deepEqual(both({ waiting: ['a'] }, { failed: 'b' }), { failed: 'b' });
});

test('the bundle travels sealed: only the same secret opens it, and only unchanged', () => {
  const sealed = seal(Buffer.from('bundle'), 'secret');
  assert.ok(!sealed.includes('bundle'));
  assert.equal(unseal(sealed, 'secret').toString(), 'bundle');
  assert.throws(() => unseal(sealed, 'other'));
  assert.throws(() => unseal(Buffer.concat([sealed, Buffer.from('x')]), 'secret'));
  assert.throws(() => seal(Buffer.from('bundle'), ''), /no secret/);
});

test('waits for the checks, but not for ever', async () => {
  const answers = [[], GREEN];
  await waitForChecks({
    judge: async () => judgeChecks(answers.shift()),
    wait: async () => {},
    log() {},
  });
  let time = 0;
  await assert.rejects(
    waitForChecks({
      judge: async () => judgeChecks([]),
      wait: async (ms) => {
        time += ms;
      },
      now: () => time,
      log() {},
    }),
    /still waiting for check, backend, ci-guard/,
  );
});

test('signs in to Google with a signed, one-hour request', () => {
  const [head, claims, signature] = assertion(account, 1_800_000_000_000).split('.');
  assert.ok(
    createVerify('RSA-SHA256')
      .update(`${head}.${claims}`)
      .verify(publicKey, signature, 'base64url'),
  );
  const { iss, exp, iat } = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.deepEqual([iss, exp - iat], [account.client_email, 3600]);
});

function fakePlay({ code = 101, commit = () => reply(200, {}) } = {}) {
  const calls = [];
  let edits = 0;
  const fetcher = async (url, options) => {
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
    calls.push({ url, method: options.method, body });
    if (url.includes('oauth2')) return reply(200, { access_token: 'token' });
    if (url.endsWith('/edits')) return reply(200, { id: String((edits += 1)) });
    if (url.includes('/upload/')) return reply(200, { versionCode: code });
    if (url.endsWith(':commit')) return commit(calls);
    return reply(200, {});
  };
  const tracks = () => calls.filter(({ method }) => method === 'PUT');
  return { fetcher, calls, tracks };
}
const release = (play) =>
  publish({
    account,
    bundle: Buffer.from('aab'),
    code: 101,
    notes: 'Fixed',
    fetcher: play.fetcher,
  });

test('publishes to internal testing, and to no other track', async () => {
  const play = fakePlay();
  assert.deepEqual(await release(play), { draft: false });
  assert.equal(play.tracks().length, 1);
  assert.match(play.tracks()[0].url, /com\.haneefshaik\.fitlog\/edits\/1\/tracks\/internal$/);
  assert.deepEqual(play.tracks()[0].body.releases, [
    {
      status: 'completed',
      versionCodes: ['101'],
      releaseNotes: [{ language: 'en-US', text: 'Fixed' }],
    },
  ]);
  assert.match(play.calls.at(-1).url, /:commit$/);
});

test('falls back to a draft release only when Play takes nothing else', async () => {
  let commits = 0;
  const play = fakePlay({
    commit: () =>
      (commits += 1) === 1
        ? reply(400, {
            error: { message: 'Only releases with status draft may be created on draft app.' },
          })
        : reply(200, {}),
  });
  assert.deepEqual(await release(play), { draft: true });
  assert.deepEqual(
    play.tracks().map(({ body }) => body.releases[0].status),
    ['completed', 'draft'],
  );
  const denied = fakePlay({ commit: () => reply(403, { error: { message: 'No permission' } }) });
  await assert.rejects(release(denied), /commit the release \(403\) No permission/);
  assert.equal(denied.tracks().length, 1);
});

test('refuses to release a bundle Play read as another build', async () => {
  const play = fakePlay({ code: 7 });
  await assert.rejects(release(play), /version code 7, not 101/);
  assert.equal(play.tracks().length, 0);
});

test('tells the Sheet which bugs are out, and a Sheet that does not answer never fails the release', async () => {
  let sent;
  const options = {
    url: 'https://script.test',
    key: 'k',
    refs: ['BUG-0001'],
    code: 101,
    draft: false,
  };
  const said = await tellSheet({
    ...options,
    fetcher: async (_url, { body }) => {
      sent = JSON.parse(body);
      return reply(200, { ok: true, released: ['BUG-0001'] });
    },
  });
  assert.deepEqual(sent, {
    kind: 'release',
    key: 'k',
    refs: ['BUG-0001'],
    build: '101',
    draft: false,
  });
  assert.match(said, /BUG-0001 in build 101/);
  for (const fetcher of [
    async () => reply(200, { ok: false }),
    async () => Promise.reject(new Error('down')),
  ])
    assert.match(await tellSheet({ ...options, fetcher }), /^::warning::/);
  const quiet = async () => reply(200, { ok: true, released: [] });
  assert.match(await tellSheet({ ...options, refs: [], fetcher: quiet }), /no report/);
});

const OPS = {
  ANDROID_UPLOAD_KEYSTORE_PATH: '/k.jks',
  ANDROID_UPLOAD_KEY_ALIAS: 'a',
  ANDROID_UPLOAD_KEYSTORE_PASSWORD: 'hidden-1',
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_PATH: '/play.json',
  REPORT_RELEASE_KEY: 'hidden-2',
};
const APP = {
  EXPO_PUBLIC_SUPABASE_URL: 'u',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'p',
  EXPO_PUBLIC_SENTRY_DSN: 'd',
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'g',
  EXPO_PUBLIC_REPORT_URL: 'hidden-3',
};
const readFile = (path, encoding) => `${path}:${encoding}`;

test('each environment gets every value it needs, or is told which are missing', () => {
  const values = playValues({ ops: OPS, app: APP, readFile });
  assert.equal(values.play.secrets.ANDROID_UPLOAD_KEYSTORE_BASE64, '/k.jks:base64');
  assert.equal(values.play.secrets.EXPO_PUBLIC_REPORT_URL, 'hidden-3');
  assert.deepEqual(values['play-build'].secrets, { EXPO_PUBLIC_REPORT_URL: 'hidden-3' });
  assert.equal(values['play-build'].variables.EXPO_PUBLIC_REPORT_URL, undefined);
  assert.throws(
    () =>
      playValues({
        ops: { ...OPS, GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_PATH: '' },
        app: APP,
        readFile,
      }),
    /no value yet for PLAY_SERVICE_ACCOUNT_JSON$/,
  );
});

test('values go in on stdin, never on a command line or in the output, and only main may use them', () => {
  const values = playValues({ ops: OPS, app: APP, readFile });
  const run = (branches) => {
    const calls = [];
    const logs = [];
    const exec = (_command, args, { input }) => {
      calls.push({ args, input });
      if (args[1] === 'user') return { status: 0, stdout: '42\n' };
      return { status: 0, stdout: branches };
    };
    setPlayValues({ repo: 'o/r', values, exec, log: (line) => logs.push(line) });
    return { calls, logs };
  };
  const { calls, logs } = run('');
  assert.ok(!JSON.stringify([calls.map(({ args }) => args), logs]).includes('hidden'));
  assert.ok(calls.some(({ input }) => input === 'hidden-1'));
  assert.ok(calls.some(({ args }) => args.includes('name=main')));
  assert.ok(!run('main\n').calls.some(({ args }) => args.includes('name=main')));
  const made = calls.filter(({ args }) => args.includes('PUT'));
  assert.deepEqual(
    made.map(({ args, input }) => [args[3].split('/').at(-1), JSON.parse(input).reviewers]),
    [
      ['play-build', []],
      ['play', [{ type: 'User', id: 42 }]],
    ],
  );
  assert.throws(() => run('main\ndev\n'), /it may admit main only/);
});
