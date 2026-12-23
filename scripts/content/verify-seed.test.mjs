import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LOCAL_API_URL, REPO_ROOT } from '../backend/local-stack.mjs';
import { CONTENT_ROOT, loadCatalogue } from './catalogue.mjs';
import { buildExerciseSeedSql } from './seed.mjs';
import {
  PROBE_ID,
  SHARED_PROJECT_ID,
  SYNTHETIC_MEMBER,
  checkScripts,
  main,
  parseArguments,
  verifySeed,
} from './verify-seed.mjs';

// No test here reaches Docker, Supabase or a database: every command goes through an injected runner, the same
// pattern as scripts/backend/verify-fixtures.test.mjs. The real database run is the serialized phase's job.
const KEY = 'sb_secret_fixture-must-never-print';
/** A disposable replay project's API URL; the shared stack at LOCAL_API_URL (55321) is always refused. */
const REPLAY_API_URL = 'http://127.0.0.1:56521';
const catalogue = loadCatalogue();
const scripts = checkScripts(catalogue);
const notice = ({ rows = scripts.rows.length, templates = 3 } = {}) =>
  `CT-1 seed check: ${rows} catalogue rows present once after two runs; the second run changed nothing; 21 pre-existing exercise rows and 40 other public tables unchanged; ${templates} starter templates accepted by the programme contract`;
const NOTICE = notice();
const results = {
  twice: () => ({ status: 0, stdout: '', stderr: `psql:<stdin>:200: NOTICE:  ${NOTICE}\n` }),
  conflict: () => ({
    status: 3,
    stdout: '',
    stderr: `psql:<stdin>:40: ERROR:  CT-1 seed: catalogue key ${PROBE_ID} version 1 is held by a member-owned row\n`,
  }),
  crossVersion: () => ({
    status: 3,
    stdout: '',
    stderr: `psql:<stdin>:40: ERROR:  CT-1 seed: catalogue key ${PROBE_ID} version 1 is held by a member-owned row\n`,
  }),
  drift: () => ({
    status: 3,
    stdout: '',
    stderr: `psql:<stdin>:80: ERROR:  CT-1 seed: catalogue row ${PROBE_ID} version 1 differs from this seed; publish a new version instead of editing it\n`,
  }),
};
const kindOf = (input) =>
  input.includes('ct1_after_first')
    ? 'twice'
    : input.includes(`"id":"${PROBE_ID}","version":2,`)
      ? 'crossVersion'
      : input.includes('Claimed catalogue key')
        ? 'conflict'
        : input.includes('Changed by the CT-1 seed check')
          ? 'drift'
          : 'unknown';
const scratch = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-ct1-seed-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const project = (t, id = 'fitlog_fixture') => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'supabase'));
  writeFileSync(join(dir, 'supabase/config.toml'), `project_id = "${id}"\n`);
  return dir;
};
function stack({ API_URL = REPLAY_API_URL, override = {} } = {}) {
  const calls = [];
  const run = (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === 'pnpm')
      return { status: 0, stdout: JSON.stringify({ API_URL, SECRET_KEY: KEY }), stderr: '' };
    if (command === 'docker') {
      const kind = kindOf(options.input);
      return (
        override[kind] ??
        results[kind] ??
        (() => assert.fail(`unexpected psql input ${kind}`))
      )();
    }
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
const count = (text, needle) => text.split(needle).length - 1;

test('four runs, each one transaction that ends in rollback, sent on stdin through psql without a shell', (t) => {
  const { run, calls } = stack();
  const result = verifySeed({ projectDir: project(t), expectedApiUrl: REPLAY_API_URL, run });
  assert.deepEqual(result.problems, []);
  const docker = calls.filter(({ command }) => command === 'docker');
  assert.deepEqual(
    docker.map(({ options }) => kindOf(options.input)),
    ['twice', 'conflict', 'crossVersion', 'drift'],
  );
  for (const { args, options } of docker) {
    assert.deepEqual(args, [
      'exec',
      '-i',
      'supabase_db_fitlog_fixture',
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-v',
      'ON_ERROR_STOP=1',
      '-q',
      '-f',
      '-',
    ]);
    assert.ok(options.input.startsWith('\\set ON_ERROR_STOP on\nbegin;\n'));
    assert.ok(options.input.endsWith('\nrollback;\n'));
    assert.doesNotMatch(
      options.input,
      /^\s*(?:commit|end)\s*;/im,
      'no statement keeps the transaction',
    );
    assert.ok(!('shell' in options));
  }
});

test('the twice run seeds twice between the snapshot, the first-run capture and the assertions', () => {
  const { twice, conflict, drift } = scripts;
  const at = (needle) => {
    const index = twice.indexOf(needle);
    assert.ok(index >= 0, needle);
    return index;
  };
  assert.equal(count(twice, 'do $ct1_seed$'), 2);
  const firstSeed = at('do $ct1_seed$');
  const secondSeed = twice.indexOf('do $ct1_seed$', firstSeed + 1);
  assert.ok(at("set_config('ct1.seed_ids'") < at('create temporary table ct1_exercises_before'));
  assert.ok(at('create temporary table ct1_exercises_before') < firstSeed);
  assert.ok(
    firstSeed < at('create temporary table ct1_after_first') &&
      at('create temporary table ct1_after_first') < secondSeed,
  );
  assert.ok(secondSeed < at('do $check$'));
  assert.equal(count(conflict, 'do $ct1_seed$'), 1);
  assert.ok(
    conflict.indexOf('Claimed catalogue key') < conflict.indexOf('do $ct1_seed$'),
    'the member row is planted before the seed runs',
  );
  assert.equal(count(drift, 'do $ct1_seed$'), 2);
  const driftAt = drift.indexOf('Changed by the CT-1 seed check');
  assert.ok(
    drift.indexOf('do $ct1_seed$') < driftAt && driftAt < drift.lastIndexOf('do $ct1_seed$'),
  );
});

test('every public table but exercises is digested before the seed and compared after it, and the template count is enforced', () => {
  const { twice } = scripts;
  const digest =
    /create temporary table (ct1_tables_(?:before|after)) on commit drop as[\s\S]*?query_to_xml\([\s\S]*?from public\.%I t[\s\S]*?n\.nspname = 'public' and c\.relkind in \('r', 'p'\) and c\.relname <> 'exercises'/g;
  assert.deepEqual(
    [...twice.matchAll(digest)].map((match) => match[1]),
    ['ct1_tables_before', 'ct1_tables_after'],
  );
  assert.ok(
    twice.indexOf('ct1_tables_before') < twice.indexOf('do $ct1_seed$'),
    'snapshot before the first seed',
  );
  assert.ok(
    twice.lastIndexOf('do $ct1_seed$') < twice.indexOf('create temporary table ct1_tables_after'),
    'compared after the second seed',
  );
  assert.ok(
    twice.indexOf('create temporary table ct1_tables_after') <
      twice.indexOf(
        'insert into public.programmes (id, owner_id, name, description, days)\n    values (gen_random_uuid()',
      ),
    'compared before the templates are tried',
  );
  assert.match(
    twice,
    /if not exists \(select 1 from ct1_tables_before where tbl = 'profiles'\) or not exists \(select 1 from ct1_tables_before where tbl = 'programmes'\)/,
  );
  assert.match(
    twice,
    /if accepted = 0 or accepted <> jsonb_array_length\(current_setting\('ct1\.templates'\)::jsonb\) then/,
  );
});

test('the twice notice must report every catalogue row and every starter template', (t) => {
  for (const [label, text] of [
    ['a row short', notice({ rows: scripts.rows.length - 1 })],
    ['no templates', notice({ templates: 0 })],
    ['a template short', notice({ templates: 2 })],
  ]) {
    const twice = () => ({ status: 0, stdout: '', stderr: `psql:<stdin>:200: NOTICE:  ${text}\n` });
    const result = verifySeed({
      projectDir: project(t),
      expectedApiUrl: REPLAY_API_URL,
      run: stack({ override: { twice } }).run,
    });
    assert.equal(result.problems.length, 1, label);
    assert.match(
      result.problems[0],
      new RegExp(
        `^the seed-twice check reported \\d+ catalogue rows and \\d+ starter templates; expected ${scripts.rows.length} and 3$`,
      ),
      label,
    );
  }
});

test('the cross-version run plants the member row at version 1 while the seed carries the probe at version 2 (review M1)', () => {
  const { conflict, crossVersion } = scripts;
  const plant = `values ('${PROBE_ID}', 1, '${SYNTHETIC_MEMBER}', 'Claimed catalogue key'`;
  assert.ok(
    conflict.includes(plant) && conflict.includes(`"id":"${PROBE_ID}","version":1,`),
    'the conflict run is still the same-version case',
  );
  assert.equal(count(crossVersion, `values ('${PROBE_ID}', `), 1, 'one planted member row');
  assert.ok(
    crossVersion.includes(plant),
    'the exercise version guard lets a new id start only at version 1',
  );
  assert.equal(count(crossVersion, 'do $ct1_seed$'), 1);
  assert.ok(
    crossVersion.includes(`"id":"${PROBE_ID}","version":2,`),
    'the seed payload carries the probe at version 2',
  );
  assert.ok(
    !crossVersion.includes(`"id":"${PROBE_ID}","version":1,`),
    'the seed never carries the member-held version',
  );
  const setupAt = crossVersion.indexOf('ct1-seed-check@example.invalid');
  const plantAt = crossVersion.indexOf(plant);
  assert.ok(
    setupAt >= 0 && setupAt < plantAt && plantAt < crossVersion.indexOf('do $ct1_seed$'),
    'the synthetic member exists before its row is planted, and the row before the seed runs',
  );
});

test('the probe key is outside the catalogue and the synthetic member matches the setup SQL', () => {
  assert.ok(!scripts.rows.some((row) => row.id === PROBE_ID));
  const setup = readFileSync(new URL('./sql/seed-check-setup.sql', import.meta.url), 'utf8');
  assert.ok(setup.includes(SYNTHETIC_MEMBER));
  assert.match(setup, /@example\.invalid/, 'synthetic address on a reserved domain');
  assert.ok(scripts.conflict.includes(`'${SYNTHETIC_MEMBER}', 'Claimed catalogue key'`));
  assert.ok(scripts.crossVersion.includes(`'${SYNTHETIC_MEMBER}', 'Claimed catalogue key'`));
});

test('the result line carries the notice, the content version, the seed payload hash and the target (review L1)', (t) => {
  const result = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack().run,
  });
  const { payloadSha256 } = buildExerciseSeedSql(catalogue);
  assert.match(payloadSha256, /^[0-9a-f]{64}$/);
  assert.equal(
    result.line,
    `CT-1 seed check passed (content ${catalogue.contentVersion}, seed payload sha256 ${payloadSha256}): ${NOTICE}; a member-owned catalogue key stopped the seed; a member-owned row on another version of a catalogue id stopped the seed; a drifted catalogue row stopped the seed [supabase_db_fitlog_fixture at ${REPLAY_API_URL}]`,
  );
});

test('the shared stack is refused before any command runs: its API URL, its project id, or no explicit target', (t) => {
  assert.equal(
    SHARED_PROJECT_ID,
    'fitlog_rebuild_20261017',
    "the shared project id comes from this repository's config.toml",
  );
  for (const [label, options, pattern] of [
    [
      'the shared API URL on a disposable project',
      { projectDir: project(t), expectedApiUrl: LOCAL_API_URL },
      /refusing the shared stack at http:\/\/127\.0\.0\.1:55321/,
    ],
    [
      'the shared project id on another port',
      { projectDir: project(t, SHARED_PROJECT_ID), expectedApiUrl: REPLAY_API_URL },
      /refusing the shared project fitlog_rebuild_20261017/,
    ],
    [
      "this repository's own supabase directory",
      { projectDir: REPO_ROOT, expectedApiUrl: REPLAY_API_URL },
      /refusing the shared project fitlog_rebuild_20261017/,
    ],
    [
      'no API URL',
      { projectDir: project(t) },
      /needs an explicit disposable project: projectDir and expectedApiUrl/,
    ],
    [
      'no project directory',
      { expectedApiUrl: REPLAY_API_URL },
      /needs an explicit disposable project: projectDir and expectedApiUrl/,
    ],
  ]) {
    const { run, calls } = stack({ API_URL: options.expectedApiUrl ?? REPLAY_API_URL });
    assert.throws(() => verifySeed({ ...options, run }), pattern, label);
    assert.deepEqual(calls, [], `${label}: nothing ran`);
  }
});

test('the conflict and drift runs accept their error only for exactly the probe key (review L1)', (t) => {
  const error = (text) => () => ({
    status: 3,
    stdout: '',
    stderr: `psql:<stdin>:40: ERROR:  ${text}\n`,
  });
  const otherKey = 'c7100000-0000-4000-8000-0000000000b1';
  const conflict = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack({
      override: {
        conflict: error(
          `CT-1 seed: catalogue key ${otherKey} version 1 is held by a member-owned row`,
        ),
      },
    }).run,
  });
  assert.equal(conflict.problems.length, 1);
  assert.match(conflict.problems[0], /^the member-owned key run failed for another reason: /);
  const drift = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack({
      override: {
        drift: error(
          `CT-1 seed: catalogue row ${otherKey} version 1 differs from this seed; publish a new version instead of editing it`,
        ),
      },
    }).run,
  });
  assert.equal(drift.problems.length, 1);
  assert.match(drift.problems[0], /^the drift run failed for another reason: /);
});

test('a seed that does not stop on a member-owned key, a member-owned other version or drift fails the check', (t) => {
  const passes = () => ({ status: 0, stdout: '', stderr: '' });
  const conflict = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack({ override: { conflict: passes } }).run,
  });
  assert.deepEqual(conflict.problems, [
    'the seed did not stop when a member-owned row held a catalogue key',
  ]);
  const crossVersion = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack({ override: { crossVersion: passes } }).run,
  });
  assert.deepEqual(
    crossVersion.problems,
    ['the seed did not stop when a member-owned row held another version of a catalogue id'],
    'a seed that checks only (id, version) fails here',
  );
  const drift = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack({ override: { drift: passes } }).run,
  });
  assert.deepEqual(drift.problems, [
    'the seed did not stop when an existing catalogue row differed from it',
  ]);
});

test('the cross-version run accepts only the member-owned error for exactly the probe id at version 1', (t) => {
  const error = (text) => () => ({
    status: 3,
    stdout: '',
    stderr: `psql:<stdin>:40: ERROR:  ${text}\n`,
  });
  const otherKey = 'c7100000-0000-4000-8000-0000000000b1';
  for (const [label, stderr] of [
    [
      'the probe at the seed version',
      error(`CT-1 seed: catalogue key ${PROBE_ID} version 2 is held by a member-owned row`),
    ],
    [
      'another key at version 1',
      error(`CT-1 seed: catalogue key ${otherKey} version 1 is held by a member-owned row`),
    ],
    [
      'the probe at version 10',
      error(`CT-1 seed: catalogue key ${PROBE_ID} version 10 is held by a member-owned row`),
    ],
    [
      'the version guard refusing what a seed without the member check would insert',
      error('Exercise already exists'),
    ],
    [
      'the version guard refusing an impossible fixture',
      error('A new exercise starts at version 1'),
    ],
    [
      'the drift error',
      error(
        `CT-1 seed: catalogue row ${PROBE_ID} version 1 differs from this seed; publish a new version instead of editing it`,
      ),
    ],
  ]) {
    const result = verifySeed({
      projectDir: project(t),
      expectedApiUrl: REPLAY_API_URL,
      run: stack({ override: { crossVersion: stderr } }).run,
    });
    assert.equal(result.problems.length, 1, label);
    assert.match(
      result.problems[0],
      /^the member-owned other-version run failed for another reason: psql exited 3: /,
      label,
    );
  }
});

test('a run that fails for another reason is not mistaken for the guard', (t) => {
  const other = () => ({
    status: 3,
    stdout: '',
    stderr: 'psql:<stdin>:5: ERROR:  null value in column "aud" violates not-null constraint\n',
  });
  const result = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack({ override: { conflict: other, crossVersion: other, drift: other } }).run,
  });
  assert.equal(result.problems.length, 3);
  assert.match(
    result.problems[0],
    /^the member-owned key run failed for another reason: psql exited 3: /,
  );
  assert.match(
    result.problems[1],
    /^the member-owned other-version run failed for another reason: psql exited 3: /,
  );
  assert.match(result.problems[2], /^the drift run failed for another reason: psql exited 3: /);
});

test('the twice check failing, or exiting 0 without its notice, fails', (t) => {
  const failing = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack({
      override: {
        twice: () => ({
          status: 3,
          stdout: '',
          stderr:
            'ERROR:  CT-1 seed check failed: the second run changed or removed 1 catalogue rows\n',
        }),
      },
    }).run,
  });
  assert.equal(failing.problems.length, 1);
  assert.match(
    failing.problems[0],
    /^the seed-twice check failed: psql exited 3: ERROR:  CT-1 seed check failed/,
  );
  const silent = verifySeed({
    projectDir: project(t),
    expectedApiUrl: REPLAY_API_URL,
    run: stack({ override: { twice: () => ({ status: 0, stdout: '', stderr: '' }) } }).run,
  });
  assert.deepEqual(silent.problems, ['the seed-twice check did not report its result']);
});

test('a status API URL that differs from --api-url is refused before psql runs', (t) => {
  const { run, calls } = stack({ API_URL: 'http://127.0.0.1:54321' });
  assert.throws(
    () => verifySeed({ projectDir: project(t), expectedApiUrl: REPLAY_API_URL, run }),
    /Refusing to run against http:\/\/127\.0\.0\.1:54321/,
  );
  assert.deepEqual(
    calls.map(({ command }) => command),
    ['pnpm'],
  );
});

test('invalid content stops before any command runs', (t) => {
  const dir = scratch(t);
  cpSync(CONTENT_ROOT, dir, { recursive: true });
  const file = join(dir, 'exercises/cardio.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  data.exercises[0].provenance.licence = 'CC-BY-NC-4.0';
  writeFileSync(file, JSON.stringify(data));
  const { run, calls } = stack();
  assert.throws(
    () => verifySeed({ root: dir, projectDir: project(t), expectedApiUrl: REPLAY_API_URL, run }),
    /treadmill-walk: provenance\.licence CC-BY-NC-4\.0 does not match source fitlog-original/,
  );
  assert.deepEqual(calls, []);
});

test('main takes exactly --project-dir and --api-url, prints one line and never prints a key', (t) => {
  const dir = project(t);
  const target = ['--project-dir', dir, '--api-url', REPLAY_API_URL];
  const ok = io();
  assert.equal(main(target, { io: ok.io, run: stack().run }), 0, ok.err.join(''));
  assert.equal(ok.out.join('').trim().split('\n').length, 1);
  const usage = io();
  for (const argv of [
    [],
    ['--now'],
    ['--project-dir', dir],
    ['--api-url', REPLAY_API_URL],
    [...target, '--now'],
    ['--project-dir', '--api-url', REPLAY_API_URL],
    ['--api-url', REPLAY_API_URL, '--api-url', REPLAY_API_URL],
    ['--project-dir', dir, '--project-dir', dir],
  ]) {
    assert.equal(main(argv, { io: usage.io, run: stack().run }), 1, argv.join(' '));
  }
  assert.match(
    usage.err.join(''),
    /^usage: node scripts\/content\/verify-seed\.mjs --project-dir <disposable project> --api-url http:\/\/127\.0\.0\.1:<port>/,
  );
  assert.deepEqual(parseArguments(['--api-url', REPLAY_API_URL, '--project-dir', dir]), {
    expectedApiUrl: REPLAY_API_URL,
    projectDir: dir,
  });
  assert.equal(
    parseArguments(['--api-url', REPLAY_API_URL, '--api-url', 'http://127.0.0.1:56522']),
    null,
    'a repeated flag is refused',
  );
  const shared = io();
  const sharedRun = stack({ API_URL: LOCAL_API_URL });
  assert.equal(
    main(['--project-dir', dir, '--api-url', LOCAL_API_URL], { io: shared.io, run: sharedRun.run }),
    1,
  );
  assert.match(shared.err.join(''), /refusing the shared stack/);
  assert.deepEqual(sharedRun.calls, []);
  const failed = io();
  assert.equal(
    main(target, {
      io: failed.io,
      run: stack({ override: { conflict: () => ({ status: 0, stdout: '', stderr: '' }) } }).run,
    }),
    1,
  );
  assert.match(failed.err.join(''), /^verify-seed failed:\n- the seed did not stop/);
  assert.doesNotMatch(
    [...ok.out, ...ok.err, ...usage.out, ...usage.err, ...failed.out, ...failed.err].join(''),
    /sb_secret/,
  );
});
