import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LOCAL_API_URL } from './local-stack.mjs';
import { DEFAULT_FIXTURE, DEFAULT_SQL, main, verifyBodyFixtures } from './verify-body-fixtures.mjs';

// No test here reaches Docker, Supabase or a database: every command goes through an injected runner.
const fixturePath = fileURLToPath(
  new URL('../../packages/domain/fixtures/body-goals.v1.json', import.meta.url),
);
const sqlPath = fileURLToPath(new URL('./sql/body-goals-fixtures.sql', import.meta.url));
const fixtureBytes = readFileSync(fixturePath);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const KEY = 'sb_secret_fixture-must-never-print';
const PASSED =
  'body-goals.v1: 5 daily, 5 seven-day, 3 weekly, 11 goal and 13 strength vectors passed in SQL';
const notices = (hash, passed = PASSED) =>
  `psql:<stdin>:20: NOTICE:  body-goals.v1 fixture text sha256 ${hash}\n${passed ? `psql:<stdin>:99: NOTICE:  ${passed}\n` : ''}`;
const scratch = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-body-fixtures-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const project = (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'supabase'));
  writeFileSync(join(dir, 'supabase/config.toml'), 'project_id = "fitlog_fixture"\n');
  return dir;
};
function stack({
  API_URL = LOCAL_API_URL,
  psql = () => ({ status: 0, stdout: '', stderr: notices(sha256(fixtureBytes)) }),
} = {}) {
  const calls = [];
  const run = (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === 'pnpm')
      return { status: 0, stdout: JSON.stringify({ API_URL, SECRET_KEY: KEY }), stderr: '' };
    if (command === 'docker') return psql(args, options);
    return assert.fail(`unexpected command ${command}`);
  };
  return { run, calls };
}
const io = () => {
  const out = [];
  const err = [];
  return {
    out,
    err,
    io: {
      stdout: { write: (text) => out.push(text) },
      stderr: { write: (text) => err.push(text) },
    },
  };
};

test('the defaults are the shared body-goals fixture and its rollback-only SQL check', () => {
  assert.equal(DEFAULT_FIXTURE, fixturePath);
  assert.equal(DEFAULT_SQL, sqlPath);
});

test('the fixture reaches psql byte for byte as one argument, with the SQL on stdin and no shell', (t) => {
  const { run, calls } = stack();
  const result = verifyBodyFixtures({ projectDir: project(t), run });
  assert.deepEqual(result.problems, []);
  assert.match(
    result.line,
    new RegExp(`sha256 ${sha256(fixtureBytes)}, received unchanged\\): ${PASSED}`),
  );
  const [, docker] = calls;
  const variable = docker.args.find((arg) => arg.startsWith('fixture='));
  assert.ok(Buffer.from(variable.slice('fixture='.length), 'utf8').equals(fixtureBytes));
  assert.ok(docker.args.includes('ON_ERROR_STOP=1'));
  assert.ok(
    Buffer.isBuffer(docker.options.input) && docker.options.input.equals(readFileSync(sqlPath)),
  );
  assert.ok(!('shell' in docker.options));
});

test('another hash, a missing notice or a failing check is a problem even when psql exits 0', (t) => {
  const dir = project(t);
  const changed = verifyBodyFixtures({
    projectDir: dir,
    run: stack({ psql: () => ({ status: 0, stdout: '', stderr: notices('0'.repeat(64)) }) }).run,
  });
  assert.match(changed.problems[0], /psql received fixture text with sha256 0{64}/);
  const silent = verifyBodyFixtures({
    projectDir: dir,
    run: stack({ psql: () => ({ status: 0, stdout: '', stderr: '' }) }).run,
  });
  assert.deepEqual(silent.problems, [
    'the SQL check did not report the sha256 of the fixture text it received',
    'the SQL check did not report that the body-goals.v1 vectors passed',
  ]);
  const failed = verifyBodyFixtures({
    projectDir: dir,
    run: stack({
      psql: () => ({
        status: 3,
        stdout: '',
        stderr: 'ERROR:  body-goals.v1 fixture failed in SQL: ac19 latest\n',
      }),
    }).run,
  });
  assert.match(failed.problems[0], /^psql exited 3:\s[\s\S]*ac19 latest/);
});

test('a fixture that is not JSON or not UTF-8 stops before psql, and any other API URL is refused', (t) => {
  const dir = scratch(t);
  for (const [bytes, message] of [
    [Buffer.from('{"fixture": '), /is not JSON/],
    [Buffer.from([0x7b, 0xff, 0x7d]), /not valid UTF-8/],
    [Buffer.from('{"a":"\u0000"}'), /NUL/],
  ]) {
    const path = join(dir, `fixture-${sha256(bytes).slice(0, 8)}.json`);
    writeFileSync(path, bytes);
    const { run, calls } = stack();
    assert.throws(
      () => verifyBodyFixtures({ fixturePath: path, projectDir: project(t), run }),
      message,
    );
    assert.deepEqual(
      calls.map(({ command }) => command),
      ['pnpm'],
      'psql never ran',
    );
  }
  const { run, calls } = stack({ API_URL: 'http://127.0.0.1:54321' });
  assert.throws(
    () => verifyBodyFixtures({ projectDir: project(t), run }),
    /Refusing to run against/,
  );
  assert.deepEqual(
    calls.map(({ command }) => command),
    ['pnpm'],
  );
});

test('main takes one optional SQL file, refuses more and never prints the key', (t) => {
  const dir = project(t);
  const ok = io();
  assert.equal(main([], { io: ok.io, projectDir: dir, run: stack().run }), 0, ok.err.join(''));
  const usage = io();
  assert.equal(main(['a.sql', 'b.sql'], { io: usage.io, projectDir: dir, run: stack().run }), 1);
  assert.match(usage.err.join(''), /^usage: node scripts\/backend\/verify-body-fixtures\.mjs/);
  const failed = io();
  assert.equal(
    main([], {
      io: failed.io,
      projectDir: dir,
      run: stack({ psql: () => ({ status: 3, stdout: '', stderr: 'ERROR:  boom\n' }) }).run,
    }),
    1,
  );
  assert.doesNotMatch([...ok.out, ...ok.err, ...failed.out, ...failed.err].join(''), /sb_secret/);
});
