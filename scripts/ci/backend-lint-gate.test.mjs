import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LINT_ARGS, main } from './backend-ci.mjs';

// PL-1 (hosted lint failure). The hosted job's `supabase db lint` step was the only place the replayed schemas were ever
// linted, so a finding added by any later goal reached CI unseen. These tests pin the local gate: the SAME command (LINT_ARGS),
// runnable against the default stack or a disposable replay, and part of `pnpm backend:test`. Offline: the stack and the CLI
// are injected fakes.
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const scripts = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')).scripts;
const LINT_COMMAND = 'node scripts/ci/backend-ci.mjs lint';
const CLEAN = '{"results":[],"message":"db lint"}\n';
const REPLAY = {
  container: 'supabase_db_fitlog_pl1ci_replay',
  apiUrl: 'http://127.0.0.1:59921',
  psql: () => assert.fail('psql is not used here'),
};
const io = () => {
  const out = [];
  const err = [];
  const stream = (into) => ({ write: (text) => into.push(text) });
  return { out, err, io: { stdout: stream(out), stderr: stream(err) } };
};

test('lint takes an optional project directory and API URL, and runs the same LINT_ARGS against that project', () => {
  const calls = [];
  const targets = [];
  const run = (program, argv, options) => {
    calls.push({ program, argv, options });
    return { status: 0, stdout: CLEAN, stderr: '' };
  };
  const database = (target) => {
    targets.push(target);
    return REPLAY;
  };
  const out = io();
  const status = main(['lint', '/tmp/replay', REPLAY.apiUrl], {
    io: out.io,
    run,
    database,
    root: repoRoot,
  });
  assert.equal(status, 0, out.err.join(''));
  assert.deepEqual(targets, [{ projectDir: '/tmp/replay', expectedApiUrl: REPLAY.apiUrl }]);
  assert.deepEqual(calls, [
    {
      program: 'pnpm',
      argv: [...LINT_ARGS, '--workdir', '/tmp/replay'],
      options: { cwd: repoRoot },
    },
  ]);
  assert.deepEqual(out.out, [
    'supabase db lint found no warning or error in public, private, in supabase_db_fitlog_pl1ci_replay at http://127.0.0.1:59921\n',
  ]);
});

test('lint on a replay still fails on any finding, and a refused replay stops it before the CLI runs', () => {
  const finding = {
    function: 'private.f',
    issues: [{ level: 'warning', message: 'unused variable' }],
  };
  const out = io();
  const found = main(['lint', '/tmp/replay', REPLAY.apiUrl], {
    io: out.io,
    env: {},
    database: () => REPLAY,
    run: () => ({ status: 0, stdout: `${JSON.stringify({ results: [finding] })}\n`, stderr: '' }),
  });
  assert.equal(found, 1);
  assert.match(out.err.join(''), /lint finding: .*unused variable/);

  let ran = false;
  const refused = io();
  const status = main(['lint', '/tmp/replay', 'http://127.0.0.1:55321'], {
    io: refused.io,
    env: {},
    database: () => {
      throw new Error('Refusing to run against http://127.0.0.1:59921');
    },
    run: () => {
      ran = true;
    },
  });
  assert.equal(status, 1);
  assert.equal(ran, false);
});

test('only the database checks take a target, and they take both a directory and a URL or none', () => {
  for (const argv of [
    ['lint', '/tmp/replay'],
    ['lint', '/tmp/replay', REPLAY.apiUrl, 'extra'],
    ['diff', '/tmp/replay'],
    ['replay', '/tmp/replay'],
    ['diff', '/tmp/replay', REPLAY.apiUrl, 'extra'],
    ['replay', '/tmp/replay', REPLAY.apiUrl, 'extra'],
    ['base', '/tmp/replay', REPLAY.apiUrl],
    ['vendored', '/tmp/replay', REPLAY.apiUrl],
    ['local-main', '/tmp/replay', REPLAY.apiUrl],
  ]) {
    const usage = io();
    assert.equal(main(argv, { io: usage.io }), 2, JSON.stringify(argv));
    assert.match(usage.err.join(''), /^usage: node scripts\/ci\/backend-ci\.mjs /);
  }
});

test('diff and replay on a replay confirm that project and run against it', () => {
  const targets = [];
  const database = (target) => {
    targets.push(target);
    return { ...REPLAY, psql: () => ({ status: 0, stdout: '20261213090100\n', stderr: '' }) };
  };
  const run = (program, argv) => {
    assert.deepEqual(argv.slice(-2), ['--workdir', '/tmp/replay']);
    return {
      status: 0,
      stdout: '{"diff":"","schemas":["public","private","storage"],"dropStatements":[]}\n',
      stderr: '',
    };
  };
  const diff = io();
  assert.equal(
    main(['diff', '/tmp/replay', REPLAY.apiUrl], { io: diff.io, run, database, root: repoRoot }),
    0,
    diff.err.join(''),
  );
  assert.match(diff.out.join(''), /at http:\/\/127\.0\.0\.1:59921/);
  const replay = io();
  main(['replay', '/tmp/replay', REPLAY.apiUrl], {
    io: replay.io,
    env: {},
    database,
    root: repoRoot,
  });
  assert.deepEqual(targets, [
    { projectDir: '/tmp/replay', expectedApiUrl: REPLAY.apiUrl },
    { projectDir: '/tmp/replay', expectedApiUrl: REPLAY.apiUrl },
  ]);
});

test('a target that is not a loopback project is refused before any command runs', () => {
  const out = io();
  const status = main(['lint', '/tmp/replay', 'https://example.supabase.co'], {
    io: out.io,
    env: {},
    run: () => assert.fail('the CLI must not run against a remote project'),
  });
  assert.equal(status, 1);
  assert.match(out.err.join(''), /not a loopback/);
});

test('pnpm backend:test runs the lint, and pnpm backend:lint is that same command (local runs catch what CI catches)', () => {
  assert.equal(scripts['backend:lint'], LINT_COMMAND);
  const chain = scripts['backend:test'].split(' && ');
  assert.ok(chain.includes(LINT_COMMAND), 'backend:test must run the hosted lint step');
  // It runs after the SQL-source guard and before the suites that mutate the stack, so a finding fails fast and
  // is the same verdict the hosted job gives.
  assert.ok(
    chain.indexOf('node scripts/backend/check-sql-sources.mjs') < chain.indexOf(LINT_COMMAND),
  );
  assert.ok(chain.indexOf(LINT_COMMAND) < chain.indexOf('node scripts/backend/verify.mjs'));
});

test('a relative project directory is made absolute before it reaches the CLI and the stack check', () => {
  const targets = [];
  const calls = [];
  const out = io();
  const status = main(['lint', 'some/relative/replay', REPLAY.apiUrl], {
    io: out.io,
    root: repoRoot,
    database: (target) => {
      targets.push(target);
      return REPLAY;
    },
    run: (program, argv) => {
      calls.push(argv);
      return { status: 0, stdout: CLEAN, stderr: '' };
    },
  });
  assert.equal(status, 0, out.err.join(''));
  const absolute = resolve('some/relative/replay');
  assert.deepEqual(targets, [{ projectDir: absolute, expectedApiUrl: REPLAY.apiUrl }]);
  assert.deepEqual(calls[0].slice(-2), ['--workdir', absolute]);
});

test('only an exact loopback http://127.0.0.1:<port> API URL is accepted as a replay target', () => {
  for (const url of [
    'http://localhost:59921',
    'http://127.0.0.1:59921/',
    'http://127.0.0.1.example.com:59921',
    'http://127.0.0.1:59921@example.com',
    'https://127.0.0.1:59921',
    'http://127.0.0.1',
  ]) {
    const out = io();
    const status = main(['lint', '/tmp/replay', url], {
      io: out.io,
      env: {},
      run: () => assert.fail(`the CLI must not run for ${url}`),
    });
    assert.equal(status, 1, url);
    assert.match(out.err.join(''), /not a loopback/, url);
  }
});
