import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECRET_SOURCES, VARIABLE_SOURCES, setCiValues } from './ci-secrets.mjs';
import { STAGING_SECRETS, STAGING_VARS } from '../ci/staging-workflow.mjs';

// PL-2: the staging values the deploy workflow reads are copied into the repository's "staging" environment by `gh`, with
// each value on stdin and never on a command line, and only the names the workflow guard allows.
const FILES = {
  '/ops':
    'SUPABASE_ACCESS_TOKEN=tok-value-123456\nSUPABASE_STAGING_PROJECT_REF=refvalue\nSUPABASE_STAGING_DB_PASSWORD=pw-value-123456\nSUPABASE_PRODUCTION_DB_PASSWORD=PRODPASSWORDVALUE\nSUPABASE_PRODUCTION_PROJECT_REF=prodref\n',
  '/fn':
    'SENTRY_DSN_SERVER=https://dsn-value\nSUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=GOOGLESECRETVALUE\n',
  '/app':
    'EXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_abc\nEXPO_PUBLIC_SENTRY_DSN=https://pub@o.ingest.sentry.io/1\nEXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=google-id\n',
};
const paths = { ops: '/ops', functions: '/fn', app: '/app' };

test('the sources cover exactly the names the workflow guard allows, so the two cannot drift', () => {
  assert.deepEqual(Object.keys(SECRET_SOURCES).sort(), [...STAGING_SECRETS].sort());
  assert.deepEqual(Object.keys(VARIABLE_SOURCES).sort(), [...STAGING_VARS].sort());
});

test('each value goes to the staging environment on stdin, and no value is on a command line', () => {
  const calls = [];
  const exec = (command, args, options) => (
    calls.push({ command, args, input: options.input }),
    { status: 0, stderr: '' }
  );
  const out = [];
  setCiValues({ repo: 'o/r', paths, read: (file) => FILES[file], exec, write: (t) => out.push(t) });
  assert.equal(calls.length, STAGING_SECRETS.length + STAGING_VARS.length);
  for (const call of calls) {
    assert.equal(call.command, 'gh');
    assert.ok(
      call.args.includes('--env') && call.args[call.args.indexOf('--env') + 1] === 'staging',
    );
    assert.ok(call.args.includes('--repo') && call.args.includes('o/r'));
    assert.ok(call.input && call.input.length > 3, 'the value is on stdin');
    for (const arg of call.args)
      assert.ok(
        !Object.values(FILES).some((text) =>
          text
            .split('\n')
            .some(
              (line) =>
                line.includes('=') &&
                arg.includes(line.split('=').slice(1).join('=')) &&
                line.split('=')[1].length > 5,
            ),
        ),
      );
  }
  const names = calls.map((call) => call.args[2]);
  assert.ok(names.includes('SENTRY_DSN_SERVER') && names.includes('EXPO_PUBLIC_SENTRY_DSN'));
  assert.ok(
    !names.some((name) => /PRODUCTION|GOOGLE/.test(name)),
    'no production or Google value is ever read',
  );
  assert.ok(!out.join('').match(/tok-value|pw-value|dsn-value/), 'values are never printed');
});

test('a missing value stops before anything is set, naming it', () => {
  const calls = [];
  assert.throws(
    () =>
      setCiValues({
        repo: 'o/r',
        paths,
        read: (file) => (file === '/fn' ? 'OTHER=1\n' : FILES[file]),
        exec: (...a) => (calls.push(a), { status: 0 }),
        write() {},
      }),
    /SENTRY_DSN_SERVER/,
  );
  assert.equal(calls.length, 0);
});

test('a failing gh call names the value, never prints it', () => {
  assert.throws(
    () =>
      setCiValues({
        repo: 'o/r',
        paths,
        read: (file) => FILES[file],
        exec: () => ({ status: 1, stderr: 'denied tok-value-123456' }),
        write() {},
      }),
    (error) =>
      /could not set SUPABASE_ACCESS_TOKEN/.test(error.message) &&
      !error.message.includes('tok-value-123456'),
  );
});
