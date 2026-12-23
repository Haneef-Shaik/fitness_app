import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  LOCAL_API_URL,
  REPO_ROOT,
  invokedDirectly,
  localDatabase,
  projectId,
  psqlFailure,
} from '../backend/local-stack.mjs';
import { loadCatalogue } from './catalogue.mjs';
import { uuidv5 } from './ids.mjs';
import { seedRows, seedSqlFromRows, sqlLiteral } from './seed.mjs';
import { buildStarterTemplates } from './templates.mjs';

// CT-1 box 3 database proof. Four psql runs against an explicit, disposable loopback replay project (never the shared
// stack: its API URL and its project id are both refused before any command runs); each is a single transaction that
// always ends in rollback, so the database is left as it was:
//   twice         synthetic member rows, the seed, the seed again; every catalogue key once, nothing else touched,
//                 and each starter template accepted as a member programme by the days contract and snapshot trigger
//   conflict      a member-owned row planted on a probe catalogue key; the seed must stop with its member-owned error
//   crossVersion  a member-owned row planted on the probe id at version 1 while the seed carries version 2; the seed
//                 must stop with its member-owned error naming the probe id at version 1 (review M1). The exercise
//                 version guard starts every new id at version 1, so the member cannot hold the later version alone
//   drift         the probe row changed between two runs; the second run must stop with its drift error
// The probe key is derived from its own name, so it never collides with a real catalogue key. SQL travels on stdin
// through an argument array; nothing is passed through a shell, and no key is printed.

export const SYNTHETIC_MEMBER = 'c7100000-0000-4000-8000-0000000000a1';
export const PROBE_ID = uuidv5('fitlog:seed-check:probe');
/** The shared development stack (this repository's own project). The seed check never runs against it, even rolled back. */
export const SHARED_PROJECT_ID = projectId(
  readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8'),
);
const USAGE =
  'usage: node scripts/content/verify-seed.mjs --project-dir <disposable project> --api-url http://127.0.0.1:<port>';
const PASS_NOTICE = /NOTICE:\s+(CT-1 seed check: [^\n]*)/;
const NOTICE_COUNTS =
  /^CT-1 seed check: (\d+) catalogue rows present once after two runs;.*; (\d+) starter templates accepted by the programme contract$/;
const MEMBER_HELD = `CT-1 seed: catalogue key ${PROBE_ID} version 1 is held by a member-owned row`;
const DRIFTED = `CT-1 seed: catalogue row ${PROBE_ID} version 1 differs from this seed`;
const sqlFile = (name) => readFileSync(new URL(`./sql/${name}`, import.meta.url), 'utf8');

export const probeRow = () => ({
  id: PROBE_ID,
  version: 1,
  name: 'CT-1 seed check probe',
  loggingType: 'resistance',
  loadBasis: 'total',
  multiplier: 1,
  equipment: 'Barbell',
  primaryMuscles: ['Quadriceps'],
  secondaryMuscles: [],
  instructions: 'Probe row for the CT-1 seed check. It is always rolled back.',
  aliases: [],
  source: 'fitlog-seed-check',
});

const PLANT_MEMBER_ROW =
  'insert into public.exercises (id, version, owner_id, name, logging_type, load_basis, multiplier, equipment, primary_muscles, instructions, source) ' +
  `values (${sqlLiteral(PROBE_ID)}, 1, ${sqlLiteral(SYNTHETIC_MEMBER)}, 'Claimed catalogue key', 'resistance', 'total', 1, 'Barbell', array['Quadriceps'], 'Planted by the CT-1 seed check.', 'member');`;
const DRIFT_PROBE_ROW = `update public.exercises set instructions = instructions || ' Changed by the CT-1 seed check.' where id = ${sqlLiteral(PROBE_ID)} and version = 1 and owner_id is null;`;

/** The four psql inputs. Each opens one transaction and ends with rollback. */
export function checkScripts(catalogue) {
  const rows = seedRows(catalogue);
  if (rows.some((row) => row.id === PROBE_ID))
    throw new Error('The probe key collides with a catalogue key');
  const options = { contentVersion: catalogue.contentVersion };
  const { sql: seed, payloadSha256 } = seedSqlFromRows(rows, options);
  const probeSeed = seedSqlFromRows([probeRow(), ...rows], options).sql;
  const laterProbeSeed = seedSqlFromRows([{ ...probeRow(), version: 2 }, ...rows], options).sql;
  const open = ['\\set ON_ERROR_STOP on', 'begin;'];
  const close = ['rollback;', ''];
  const parameters = [
    `select set_config('ct1.seed_ids', ${sqlLiteral(JSON.stringify(rows.map((row) => row.id)))}, true) is not null as seed_ids_loaded;`,
    `select set_config('ct1.templates', ${sqlLiteral(JSON.stringify(buildStarterTemplates(catalogue)))}, true) is not null as templates_loaded;`,
  ];
  return {
    rows,
    payloadSha256,
    twice: [
      ...open,
      ...parameters,
      sqlFile('seed-check-setup.sql'),
      seed,
      sqlFile('seed-check-after-first.sql'),
      seed,
      sqlFile('seed-check-assert.sql'),
      ...close,
    ].join('\n'),
    conflict: [
      ...open,
      sqlFile('seed-check-setup.sql'),
      PLANT_MEMBER_ROW,
      probeSeed,
      ...close,
    ].join('\n'),
    crossVersion: [
      ...open,
      sqlFile('seed-check-setup.sql'),
      PLANT_MEMBER_ROW,
      laterProbeSeed,
      ...close,
    ].join('\n'),
    drift: [...open, probeSeed, DRIFT_PROBE_ROW, probeSeed, ...close].join('\n'),
  };
}

/** The environment without SUPABASE_* variables (any letter case), which could point the CLI at another project. */
export const withoutSupabaseEnv = (env = process.env) =>
  Object.fromEntries(
    Object.entries(env).filter(([key]) => !key.toUpperCase().startsWith('SUPABASE_')),
  );

/** Runs a command from an argument array with no shell and without SUPABASE_* variables; stdin is the given bytes, or nothing. */
export function cleanRunner(command, args, { cwd, input, timeout = 120_000 } = {}) {
  const run = spawnSync(command, args, {
    cwd,
    input,
    env: withoutSupabaseEnv(),
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
  });
  return run.error
    ? { status: null, stdout: '', stderr: '', error: run.error.message }
    : { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

/** Refuses, before any command runs, a missing target and anything that is the shared stack (by API URL or project id). */
export function disposableTarget({ projectDir, expectedApiUrl } = {}) {
  if (
    typeof projectDir !== 'string' ||
    projectDir.length === 0 ||
    typeof expectedApiUrl !== 'string' ||
    expectedApiUrl.length === 0
  ) {
    throw new Error(
      'The CT-1 seed check needs an explicit disposable project: projectDir and expectedApiUrl',
    );
  }
  if (expectedApiUrl === LOCAL_API_URL)
    throw new Error(
      `The CT-1 seed check is refusing the shared stack at ${LOCAL_API_URL}; use a disposable replay project`,
    );
  const id = projectId(readFileSync(join(resolve(projectDir), 'supabase/config.toml'), 'utf8'));
  if (id === SHARED_PROJECT_ID)
    throw new Error(
      `The CT-1 seed check is refusing the shared project ${SHARED_PROJECT_ID}; use a disposable replay project`,
    );
  return { projectDir: resolve(projectDir), expectedApiUrl };
}

/** The twice notice must count every catalogue row and every starter template; a canned or partial notice fails. */
function noticeProblems(notice, rows, templates) {
  const counts = NOTICE_COUNTS.exec(notice);
  if (counts && Number(counts[1]) === rows && Number(counts[2]) === templates) return [];
  return [
    `the seed-twice check reported ${counts?.[1] ?? '?'} catalogue rows and ${counts?.[2] ?? '?'} starter templates; expected ${rows} and ${templates}`,
  ];
}

/** Throws when the content is invalid or the target is refused (before any psql run); otherwise returns problems or the result line. */
export function verifySeed({ root, projectDir, expectedApiUrl, run = cleanRunner } = {}) {
  const catalogue = loadCatalogue(root);
  const scripts = checkScripts(catalogue);
  const target = disposableTarget({ projectDir, expectedApiUrl });
  const db = localDatabase({ ...target, run });
  const psql = (input) => db.psql(['-q', '-f', '-'], input);
  const problems = [];
  const twice = psql(scripts.twice);
  const notice = PASS_NOTICE.exec(twice.stderr ?? '')?.[1];
  if (twice.status !== 0) problems.push(`the seed-twice check failed: ${psqlFailure(twice)}`);
  else if (notice === undefined) problems.push('the seed-twice check did not report its result');
  else
    problems.push(
      ...noticeProblems(notice, scripts.rows.length, buildStarterTemplates(catalogue).length),
    );
  const conflict = psql(scripts.conflict);
  if (conflict.status === 0)
    problems.push('the seed did not stop when a member-owned row held a catalogue key');
  else if (!(conflict.stderr ?? '').includes(MEMBER_HELD))
    problems.push(`the member-owned key run failed for another reason: ${psqlFailure(conflict)}`);
  const crossVersion = psql(scripts.crossVersion);
  if (crossVersion.status === 0)
    problems.push(
      'the seed did not stop when a member-owned row held another version of a catalogue id',
    );
  else if (!(crossVersion.stderr ?? '').includes(MEMBER_HELD))
    problems.push(
      `the member-owned other-version run failed for another reason: ${psqlFailure(crossVersion)}`,
    );
  const drift = psql(scripts.drift);
  if (drift.status === 0)
    problems.push('the seed did not stop when an existing catalogue row differed from it');
  else if (!(drift.stderr ?? '').includes(DRIFTED))
    problems.push(`the drift run failed for another reason: ${psqlFailure(drift)}`);
  return {
    problems,
    line: `CT-1 seed check passed (content ${catalogue.contentVersion}, seed payload sha256 ${scripts.payloadSha256}): ${notice}; a member-owned catalogue key stopped the seed; a member-owned row on another version of a catalogue id stopped the seed; a drifted catalogue row stopped the seed [${db.container} at ${db.apiUrl}]`,
  };
}

/** Exactly `--project-dir <dir> --api-url <url>`, in either order, each once; anything else is null. */
export function parseArguments(argv) {
  const flags = { '--project-dir': 'projectDir', '--api-url': 'expectedApiUrl' };
  const parsed = {};
  if (argv.length !== 4) return null;
  for (let index = 0; index < argv.length; index += 2) {
    const key = flags[argv[index]];
    const value = argv[index + 1];
    if (key === undefined || key in parsed || value.startsWith('--')) return null;
    parsed[key] = value;
  }
  return parsed;
}

export function main(argv = process.argv.slice(2), { io = process, ...options } = {}) {
  const target = parseArguments(argv);
  if (target === null) {
    io.stderr.write(`${USAGE}\n`);
    return 1;
  }
  let result;
  try {
    result = verifySeed({ ...options, ...target });
  } catch (error) {
    result = { problems: [error instanceof Error ? error.message : String(error)] };
  }
  if (result.problems.length > 0) {
    io.stderr.write(`verify-seed failed:\n- ${result.problems.join('\n- ')}\n`);
    return 1;
  }
  io.stdout.write(`${result.line}\n`);
  return 0;
}
if (invokedDirectly(import.meta.url)) process.exitCode = main();
