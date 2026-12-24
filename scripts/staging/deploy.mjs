import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalogue } from '../content/catalogue.mjs';
import { buildExerciseSeedSql } from '../content/seed.mjs';
import { readNamed } from './env-file.mjs';
import { foodSeed } from './food-seed.mjs';

// PL-2 box 1: deploys the repository to the STAGING Supabase project: applies the migrations that are not applied yet, deploys
// the Edge Functions, sets the one server secret that staging has, and records which migration version is now applied.
//   node scripts/staging/deploy.mjs                      (CI: the values come from the job's environment)
//   node scripts/staging/deploy.mjs --env-file <.env.ops> [--dsn-from <supabase/functions/.env>]
//                                                           (the owner's Mac: only the named staging values are read)
// What it will not do, by construction:
//   - touch any project but the staging one: the ref must be well formed, must not be the production ref when one is given,
//     and the project the API names for that ref must be called `fitness_log_staging` (the access token reaches staging only,
//     which is a second lock, not the first);
//   - put a secret on a command line, in the record or in the output (values go in the environment or a private temporary
//     env file, and any message is scrubbed of them);
//   - push the seed, turn off a function's JWT check, or run against a local or direct database URL.
// Order: link, migration list, db push --dry-run, db push, functions deploy --use-api (the Edge runtime cannot run under
// Docker on the owner's Mac, and --use-api needs no Docker anywhere), secrets set, db query (the exercise catalogue, then the
// food catalogue in parts), migration list. It fails if the database does not hold the catalogues, or if the newest migration
// file is not applied at the end.

export const STAGING_NAME = 'fitness_log_staging';
const REF = /^[a-z]{20}$/;
const NAMES = [
  'SUPABASE_ACCESS_TOKEN',
  'SUPABASE_STAGING_PROJECT_REF',
  'SUPABASE_STAGING_DB_PASSWORD',
];
const SECRET_NAMES = [...NAMES, 'SENTRY_DSN_SERVER'];
const MIGRATION = /^(\d{14})_.+\.sql$/;

/** The newest migration version among file names (14-digit prefixes). */
export function newestMigration(names) {
  const versions = names
    .map((name) => MIGRATION.exec(name)?.[1])
    .filter(Boolean)
    .sort();
  if (!versions.length) throw new Error('supabase/migrations holds no migration file');
  return versions.at(-1);
}

/**
 * `supabase migration list` as the versions it shows applied. The CLI prints JSON when an agent or CI environment is
 * detected and a table otherwise, so both are read; anything else is refused rather than guessed at.
 */
export function parseMigrationList(text) {
  const body = String(text);
  if (body.trimStart().startsWith('{')) {
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      throw new Error('migration list printed broken JSON, so the applied versions cannot be read');
    }
    if (!Array.isArray(data?.migrations)) throw new Error('migration list had no migrations array');
    return {
      applied: data.migrations.map((entry) => entry.remote).filter(Boolean),
      local: data.migrations.map((entry) => entry.local).filter(Boolean),
    };
  }
  const rows = [...body.matchAll(/^\s*`?(\d{14})?`?\s*\|\s*`?(\d{14})?\s*`?\s*\|/gm)].filter(
    (row) => row[1] || row[2],
  );
  if (!rows.length)
    throw new Error(
      'migration list printed neither JSON nor a table, so the applied versions cannot be read',
    );
  return {
    applied: rows.map((row) => row[2]).filter(Boolean),
    local: rows.map((row) => row[1]).filter(Boolean),
  };
}

/** What is wrong with the target values, by name; never a value. */
export function targetProblems(env) {
  const problems = NAMES.filter((name) => !env[name]).map((name) => `${name} is not set`);
  const ref = env.SUPABASE_STAGING_PROJECT_REF;
  if (ref && !REF.test(ref))
    problems.push('SUPABASE_STAGING_PROJECT_REF is not a project ref (20 lowercase letters)');
  if (ref && env.SUPABASE_PRODUCTION_PROJECT_REF && ref === env.SUPABASE_PRODUCTION_PROJECT_REF) {
    problems.push(
      'SUPABASE_STAGING_PROJECT_REF is the production project: refusing to deploy there',
    );
  }
  return problems;
}

export function scrubber(env) {
  const secrets = SECRET_NAMES.map((name) => env[name]).filter(
    (value) => value && value.length >= 6,
  );
  return (text) => secrets.reduce((out, secret) => out.split(secret).join('***'), String(text));
}

/**
 * The exercise catalogue staging is loaded with: the launch content (CT-1) without its band records, whose weight rules are
 * not settled (CT-1 handoff, M2(a)). The SQL only adds missing rows and stops on a row that differs.
 */
export function stagingSeed(root) {
  const catalogue = loadCatalogue(join(root, 'content'));
  const exercises = catalogue.exercises.filter((exercise) => exercise.category !== 'band');
  const { sql, rows } = buildExerciseSeedSql({ ...catalogue, exercises });
  // Asked of the database, so the deploy record's count is what staging holds and not only what content/ lists.
  const ids = rows.map((row) => `'${row.id}'`).join(',');
  const count = [
    'do $count$',
    'begin',
    `  if (select count(distinct id) from public.exercises where owner_id is null and id in (${ids})) <> ${rows.length} then`,
    `    raise exception 'the database does not hold all ${rows.length} catalogue exercises';`,
    '  end if;',
    'end',
    '$count$;',
    '',
  ].join('\n');
  return { sql: sql + count, rows: rows.length };
}

/**
 * Runs one command with no shell. `envFileText` and `sqlText` are written to private temporary files whose paths replace the
 * arg after --env-file and --file.
 */
export function spawnExec(command, args, { env, cwd, envFileText, sqlText } = {}) {
  let dir;
  let finalArgs = args;
  try {
    const files = [
      ['--env-file', 'secrets.env', envFileText],
      ['--file', 'seed.sql', sqlText],
    ].filter(([, , text]) => text !== undefined);
    for (const [flag, name, text] of files) {
      dir ??= mkdtempSync(join(tmpdir(), 'fitlog-stg-'));
      const file = join(dir, name);
      writeFileSync(file, text, { mode: 0o600 });
      finalArgs = finalArgs.map((arg, i) => (args[i - 1] === flag ? file : arg));
    }
    const run = spawnSync(command, finalArgs, {
      cwd,
      // Only what the CLI needs to run, so the operator's other secrets in the caller's environment never reach it.
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        LANG: process.env.LANG,
        ...env,
      },
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return run.error
      ? { status: null, stdout: '', stderr: run.error.message }
      : { status: run.status, stdout: run.stdout, stderr: run.stderr };
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

export const apiGet = (token) => async (path) =>
  fetch(`https://api.supabase.com${path}`, { headers: { Authorization: `Bearer ${token}` } });

/**
 * The staging ref, after every check that it is the staging project: the target values are complete and well formed, the ref
 * is not the production ref, and the project API names that ref `fitness_log_staging`. Throws (naming the problem, never a
 * value) otherwise, before any command or write runs.
 */
export async function assertStagingTarget({ env, api }) {
  const problems = targetProblems(env);
  if (problems.length) throw new Error(`staging deploy refused: ${problems.join('; ')}`);
  const ref = env.SUPABASE_STAGING_PROJECT_REF;
  const response = await (api ?? apiGet(env.SUPABASE_ACCESS_TOKEN))(`/v1/projects/${ref}`);
  const project = response.ok ? await response.json() : null;
  if (!project)
    throw new Error('staging deploy refused: the project API did not answer for the staging ref');
  if (project.name !== STAGING_NAME) {
    throw new Error(
      `staging deploy refused: the project is not named ${STAGING_NAME}, so it is not the staging project`,
    );
  }
  return ref;
}

/**
 * Deploys. `exec(command, args, { env, cwd, envFileText })` and `api(path)` are injected so tests reach no project. Returns the
 * record (written by the caller) and throws, naming the failing step, on any failure.
 */
export async function deploy({
  root,
  env,
  exec = spawnExec,
  api,
  seed = () => stagingSeed(root),
  foods = () => foodSeed(root),
  write = (text) => process.stdout.write(text),
  now = () => new Date(),
}) {
  const scrub = scrubber(env);
  const ref = await assertStagingTarget({ env, api });
  const childEnv = {
    SUPABASE_ACCESS_TOKEN: env.SUPABASE_ACCESS_TOKEN,
    SUPABASE_DB_PASSWORD: env.SUPABASE_STAGING_DB_PASSWORD,
  };
  const supabase = (args, extra = {}) => {
    // The installed binary directly: `pnpm exec` would read `--env-file` as its own option.
    const result = exec(join(root, 'node_modules/.bin/supabase'), args, {
      env: childEnv,
      cwd: root,
      ...extra,
    });
    if (result.status !== 0) {
      const label =
        args
          .filter((arg) => !arg.startsWith('-'))
          .slice(0, 2)
          .join(' ') + (args.includes('--dry-run') ? ' --dry-run' : '');
      throw new Error(
        `${label} failed (exit ${result.status}): ${scrub(`${result.stderr}`.trim().split('\n').slice(-6).join(' | '))}`,
      );
    }
    return result.stdout;
  };
  const migrationFiles = readdirSync(join(root, 'supabase/migrations'));
  const newestLocal = newestMigration(migrationFiles);

  // Built before anything is written to staging, so content that does not validate stops the deploy first.
  const catalogue = seed();
  const food = foods();

  write('staging deploy: linking the staging project\n');
  supabase(['link', `--project-ref=${ref}`, '--yes']);
  const before = parseMigrationList(supabase(['migration', 'list', '--linked']));
  write(
    `staging deploy: ${before.applied.length} of ${before.local.length} migrations applied before this run\n`,
  );
  supabase(['db', 'push', '--linked', '--dry-run']);
  supabase(['db', 'push', '--linked', '--yes']);
  supabase(['functions', 'deploy', `--project-ref=${ref}`, '--use-api']);
  if (env.SENTRY_DSN_SERVER) {
    supabase(['secrets', 'set', `--project-ref=${ref}`, '--env-file', 'PRIVATE'], {
      envFileText: `SENTRY_DSN_SERVER=${env.SENTRY_DSN_SERVER}\nSENTRY_ENVIRONMENT=staging\n`,
    });
  } else {
    write('staging deploy: SENTRY_DSN_SERVER is not set, so no server secret was changed\n');
  }
  // Last, so a catalogue that cannot be loaded never leaves new migrations running with old functions.
  supabase(['db', 'query', '--linked', '--file', 'PRIVATE'], { sqlText: catalogue.sql });
  write(`staging deploy: exercise catalogue ok, ${catalogue.rows} rows\n`);
  // One block per call. Each only adds what is missing, so a run that stops part-way is finished by the next one, and each
  // fails the deploy if the database does not hold its rows.
  for (const [index, sql] of food.parts.entries()) {
    try {
      supabase(['db', 'query', '--linked', '--file', 'PRIVATE'], { sqlText: sql });
    } catch (error) {
      throw new Error(
        `food catalogue part ${index + 1} of ${food.parts.length}: ${error.message}`,
        { cause: error },
      );
    }
  }
  write(
    `staging deploy: food catalogue ok, ${food.records} records, ${food.searchable} searchable in the app\n`,
  );
  const after = parseMigrationList(supabase(['migration', 'list', '--linked']));
  const latest = [...after.applied].sort().at(-1);
  if (latest !== newestLocal) {
    throw new Error(
      `staging deploy failed: the newest migration ${newestLocal} is not applied (newest applied: ${latest ?? 'none'})`,
    );
  }
  const record = {
    environment: 'staging',
    commit: env.GITHUB_SHA ?? null,
    migrationVersion: latest,
    newestLocal,
    migrationsApplied: after.applied.length,
    migrationsTotal: after.local.length,
    catalogueExercises: catalogue.rows,
    catalogueFoods: food.records,
    searchableFoods: food.searchable,
    functions: readdirSync(join(root, 'supabase/functions'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
      .map((entry) => entry.name)
      .sort(),
    at: now().toISOString(),
  };
  write(
    `staging deploy: ok, migration version ${latest} (${record.migrationsApplied} of ${record.migrationsTotal} applied), functions ${record.functions.join(', ')}\n`,
  );
  return record;
}

/** The command line. Returns 0 on success; any failure prints its (scrubbed) message and returns 1. */
export async function main(
  argv,
  {
    root = fileURLToPath(new URL('../../', import.meta.url)),
    env = process.env,
    out = process.stdout,
  } = {},
) {
  const at = argv.indexOf('--env-file');
  const fileValues = at >= 0 ? readNamed(argv[at + 1], NAMES) : {};
  const optional = at >= 0 ? optionalNamed(argv[at + 1]) : {};
  const dsnAt = argv.indexOf('--dsn-from');
  const dsn = dsnAt >= 0 ? readNamed(argv[dsnAt + 1], ['SENTRY_DSN_SERVER']) : {};
  const merged = { ...env, ...optional, ...fileValues, ...dsn };
  try {
    const record = await deploy({ root, env: merged, write: (text) => out.write(text) });
    const summary = process.env.GITHUB_STEP_SUMMARY;
    const lines = [
      '### Staging deploy',
      `- migration version applied: \`${record.migrationVersion}\` (${record.migrationsApplied} of ${record.migrationsTotal})`,
      `- commit: \`${record.commit ?? 'local run'}\``,
      `- functions: ${record.functions.map((name) => `\`${name}\``).join(', ')}`,
      `- at: ${record.at}`,
    ];
    if (summary) appendFileSync(summary, `${lines.join('\n')}\n`);
    const json = argv.indexOf('--record');
    if (json >= 0) writeFileSync(argv[json + 1], `${JSON.stringify(record, null, 2)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${scrubber(merged)(error.message)}\n`);
    return 1;
  }
}

function optionalNamed(file) {
  try {
    return readNamed(file, ['SUPABASE_PRODUCTION_PROJECT_REF']);
  } catch {
    return {};
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).then((code) => (process.exitCode = code));
