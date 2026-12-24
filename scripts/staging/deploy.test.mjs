import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  deploy,
  newestMigration,
  parseMigrationList,
  spawnExec,
  targetProblems,
  STAGING_NAME,
  stagingSeed,
} from './deploy.mjs';

// PL-2 box 1: the staging deploy. Every command runs through an injected runner here, so nothing reaches a hosted project.
// The fake values below are made up. What the tests hold: the deploy refuses any target that is not the staging project,
// runs the steps in order, never puts a secret in a command line, and fails when the newest migration is not applied.
const STAGING = 'stagingrefabcdefghij';
const PROD = 'prodrefabcdefghijklm';
const TOKEN = 'sbp_fake_access_token_value_123456';
const PASSWORD = 'fake-db-password-value-123456';
const DSN = 'https://fakepublickey@o1.ingest.us.sentry.io/42';
const ENV = {
  SUPABASE_ACCESS_TOKEN: TOKEN,
  SUPABASE_STAGING_PROJECT_REF: STAGING,
  SUPABASE_STAGING_DB_PASSWORD: PASSWORD,
  SUPABASE_PRODUCTION_PROJECT_REF: PROD,
  SENTRY_DSN_SERVER: DSN,
  GITHUB_SHA: 'abc1234def5678',
};

function fixture({
  migrations = ['20261001000000_a.sql', '20261002000000_b.sql'],
  remoteAfter,
  nameOverride,
} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'fitlog-deploy-'));
  mkdirSync(join(root, 'supabase/migrations'), { recursive: true });
  mkdirSync(join(root, 'supabase/functions/demo-fn'), { recursive: true });
  mkdirSync(join(root, 'supabase/functions/_shared'), { recursive: true });
  for (const name of migrations) writeFileSync(join(root, 'supabase/migrations', name), '-- sql');
  const newest = newestMigration(migrations);
  const calls = [];
  let listed = 0;
  const exec = (command, args, options = {}) => {
    calls.push({
      command,
      args,
      env: options.env ?? {},
      envFile: options.envFileText,
      sql: options.sqlText,
    });
    const verb = args
      .filter((a) => !a.startsWith('-'))
      .slice(0, 2)
      .join(' ');
    if (verb === 'migration list') {
      listed += 1;
      const remote = listed === 1 ? '' : (remoteAfter ?? newest);
      return {
        status: 0,
        stdout: JSON.stringify({
          migrations: migrations.map((m) => ({
            local: m.slice(0, 14),
            remote: remote && m.slice(0, 14) <= remote ? m.slice(0, 14) : '',
          })),
        }),
        stderr: '',
      };
    }
    return { status: 0, stdout: '', stderr: '' };
  };
  const api = async (path) => ({
    ok: true,
    json: async () => ({ ref: STAGING, name: nameOverride ?? STAGING_NAME }),
  });
  const out = [];
  const seed = () => ({ sql: '-- seed sql', rows: 3 });
  const foods = () => ({ parts: ['-- food part 1', '-- food part 2'], records: 7, searchable: 4 });
  return { root, calls, exec, api, seed, foods, out, write: (text) => out.push(text), newest };
}
const cleanup = (f) => rmSync(f.root, { recursive: true, force: true });
const verbs = (f) =>
  f.calls.map((c) =>
    c.args
      .filter((a) => !a.startsWith('-'))
      .slice(0, 2)
      .join(' '),
  );

test('newestMigration and parseMigrationList read versions, ignoring anything that is not a migration', () => {
  assert.equal(
    newestMigration(['20261002000000_b.sql', '20261001000000_a.sql', 'README.md']),
    '20261002000000',
  );
  assert.deepEqual(
    parseMigrationList(
      JSON.stringify({
        migrations: [
          { local: '1', remote: '' },
          { local: '2', remote: '2' },
        ],
      }),
    ).applied,
    ['2'],
  );
  const table = [
    '   Local            | Remote           | Time (UTC)            ',
    '  ------------------|------------------|-----------------------',
    '   `20261001000000` | `20261001000000` | `2026-10-01 00:00:00` ',
    '   `20261002000000` | ` `              | `2026-10-02 00:00:00` ',
    '                    | `20260901000000` | `2026-09-01 00:00:00` ',
  ].join('\n');
  assert.deepEqual(parseMigrationList(table), {
    applied: ['20261001000000', '20260901000000'],
    local: ['20261001000000', '20261002000000'],
  });
  assert.throws(() => parseMigrationList('not json'), /neither JSON nor a table/);
  assert.throws(() => parseMigrationList('{"migrations": nope'), /broken JSON/);
});

test('targetProblems: the target must be the staging project, never the production one, never malformed', () => {
  assert.deepEqual(targetProblems(ENV), []);
  assert.match(targetProblems({ ...ENV, SUPABASE_STAGING_PROJECT_REF: PROD }).join(), /production/);
  assert.match(
    targetProblems({ ...ENV, SUPABASE_STAGING_PROJECT_REF: 'short' }).join(),
    /not a project ref/,
  );
  assert.match(
    targetProblems({ ...ENV, SUPABASE_STAGING_PROJECT_REF: undefined }).join(),
    /SUPABASE_STAGING_PROJECT_REF/,
  );
  assert.match(
    targetProblems({ ...ENV, SUPABASE_ACCESS_TOKEN: '' }).join(),
    /SUPABASE_ACCESS_TOKEN/,
  );
  assert.match(
    targetProblems({ ...ENV, SUPABASE_STAGING_DB_PASSWORD: '' }).join(),
    /SUPABASE_STAGING_DB_PASSWORD/,
  );
  assert.deepEqual(targetProblems({ ...ENV, SUPABASE_PRODUCTION_PROJECT_REF: undefined }), []);
});

test('a deploy runs the steps in order and records the migration version', async () => {
  const f = fixture();
  try {
    const record = await deploy({
      root: f.root,
      env: ENV,
      exec: f.exec,
      api: f.api,
      seed: f.seed,
      foods: f.foods,
      write: f.write,
      now: () => new Date('2026-12-20T10:00:00Z'),
    });
    assert.deepEqual(verbs(f), [
      'link',
      'migration list',
      'db push',
      'db push',
      'functions deploy',
      'secrets set',
      'db query',
      'db query',
      'db query',
      'migration list',
    ]);
    assert.ok(f.calls[2].args.includes('--dry-run'));
    assert.ok(!f.calls[3].args.includes('--dry-run'));
    assert.ok(f.calls.find((c) => c.args.includes('deploy')).args.includes('--use-api'));
    assert.equal(record.migrationVersion, f.newest);
    assert.equal(record.commit, 'abc1234def5678');
    assert.equal(record.newestLocal, f.newest);
    assert.equal(record.migrationsApplied, 2);
    assert.deepEqual(record.functions, ['demo-fn']);
    assert.match(f.out.join(''), new RegExp(`migration version ${f.newest}`));
  } finally {
    cleanup(f);
  }
});

test('no secret is ever in a command line, a record or the output; the access token and password go in the environment only', async () => {
  const f = fixture();
  try {
    const record = await deploy({
      root: f.root,
      env: ENV,
      exec: f.exec,
      api: f.api,
      seed: f.seed,
      foods: f.foods,
      write: f.write,
    });
    for (const call of f.calls) {
      for (const arg of [call.command, ...call.args]) {
        for (const secret of [TOKEN, PASSWORD, DSN])
          assert.ok(!arg.includes(secret), `${call.args[0]} carries a secret on its command line`);
      }
      assert.equal(call.env.SUPABASE_ACCESS_TOKEN, TOKEN);
    }
    const text = JSON.stringify(record) + f.out.join('');
    for (const secret of [TOKEN, PASSWORD, DSN]) assert.ok(!text.includes(secret));
    assert.ok(!text.includes(STAGING), 'the project ref is not needed in the record either');
  } finally {
    cleanup(f);
  }
});

test('the server DSN is passed to `secrets set` through an env file that holds only the monitoring names', async () => {
  const f = fixture();
  try {
    await deploy({
      root: f.root,
      env: ENV,
      exec: f.exec,
      api: f.api,
      seed: f.seed,
      foods: f.foods,
      write: f.write,
    });
    const call = f.calls.find((c) => c.args.includes('secrets'));
    assert.equal(call.envFile, `SENTRY_DSN_SERVER=${DSN}\nSENTRY_ENVIRONMENT=staging\n`);
    assert.ok(call.args.includes('--env-file'));
    assert.ok(!call.args.includes(DSN));
  } finally {
    cleanup(f);
  }
});

test('without a server DSN the secrets step is skipped by name, not silently', async () => {
  const f = fixture();
  try {
    await deploy({
      root: f.root,
      env: { ...ENV, SENTRY_DSN_SERVER: '' },
      exec: f.exec,
      api: f.api,
      seed: f.seed,
      foods: f.foods,
      write: f.write,
    });
    assert.ok(!verbs(f).includes('secrets set'));
    assert.match(f.out.join(''), /SENTRY_DSN_SERVER is not set, so no server secret was changed/);
  } finally {
    cleanup(f);
  }
});

test('GUARD: a target that is not the staging project runs nothing', async () => {
  for (const [what, env, api, pattern] of [
    ['the production ref', { ...ENV, SUPABASE_STAGING_PROJECT_REF: PROD }, undefined, /production/],
    ['a project named something else', ENV, 'name', new RegExp(STAGING_NAME)],
  ]) {
    const f = fixture({ nameOverride: api === 'name' ? 'fitness_log_production' : undefined });
    try {
      await assert.rejects(
        () =>
          deploy({
            root: f.root,
            env,
            exec: f.exec,
            api: f.api,
            seed: f.seed,
            foods: f.foods,
            write: f.write,
          }),
        pattern,
        what,
      );
      assert.equal(f.calls.length, 0, `${what}: no command may run`);
    } finally {
      cleanup(f);
    }
  }
});

test('a failing dry run stops before the real push', async () => {
  const f = fixture();
  const exec = (command, args, options) =>
    args.includes('--dry-run')
      ? { status: 1, stdout: '', stderr: 'boom' }
      : f.exec(command, args, options);
  try {
    await assert.rejects(
      () =>
        deploy({
          root: f.root,
          env: ENV,
          exec,
          api: f.api,
          seed: f.seed,
          foods: f.foods,
          write: f.write,
        }),
      /db push --dry-run failed/,
    );
    assert.deepEqual(verbs(f), ['link', 'migration list']);
  } finally {
    cleanup(f);
  }
});

test('GUARD: the deploy fails when the newest migration is not applied afterwards', async () => {
  const f = fixture({ remoteAfter: '20261001000000' });
  try {
    await assert.rejects(
      () =>
        deploy({
          root: f.root,
          env: ENV,
          exec: f.exec,
          api: f.api,
          seed: f.seed,
          foods: f.foods,
          write: f.write,
        }),
      /newest migration 20261002000000 is not applied/,
    );
  } finally {
    cleanup(f);
  }
});

test('a command that fails is named, with its stderr and without any secret', async () => {
  const f = fixture();
  const exec = (command, args, options) =>
    args.includes('deploy')
      ? { status: 2, stdout: '', stderr: `failed with ${TOKEN}` }
      : f.exec(command, args, options);
  try {
    await assert.rejects(
      () =>
        deploy({
          root: f.root,
          env: ENV,
          exec,
          api: f.api,
          seed: f.seed,
          foods: f.foods,
          write: f.write,
        }),
      (error) => {
        assert.match(error.message, /functions deploy failed/);
        assert.ok(!error.message.includes(TOKEN));
        return true;
      },
    );
  } finally {
    cleanup(f);
  }
});

test('the seed is never pushed and function JWT checks are never turned off', async () => {
  const f = fixture();
  try {
    await deploy({
      root: f.root,
      env: ENV,
      exec: f.exec,
      api: f.api,
      seed: f.seed,
      foods: f.foods,
      write: f.write,
    });
    const all = f.calls.flatMap((c) => c.args).join(' ');
    assert.doesNotMatch(all, /include-seed|no-verify-jwt|--local|--db-url/);
  } finally {
    cleanup(f);
  }
});

test('spawnExec gives the child only the environment it is handed, not the operator secrets of the caller', () => {
  process.env.SUPABASE_STAGING_DB_PASSWORD = 'caller-secret-value-1234567';
  try {
    const result = spawnExec(
      process.execPath,
      ['-e', 'process.stdout.write(Object.keys(process.env).sort().join(","))'],
      { env: { SUPABASE_ACCESS_TOKEN: 'handed-token-12345678' } },
    );
    const names = (result.stdout ?? '').split(',');
    assert.ok(names.includes('SUPABASE_ACCESS_TOKEN'));
    assert.ok(!names.includes('SUPABASE_STAGING_DB_PASSWORD'));
  } finally {
    delete process.env.SUPABASE_STAGING_DB_PASSWORD;
  }
});

test('the exercise catalogue is loaded after the migrations and functions, from a file, and its count is recorded', async () => {
  const f = fixture();
  try {
    const record = await deploy({
      root: f.root,
      env: ENV,
      exec: f.exec,
      api: f.api,
      seed: f.seed,
      foods: f.foods,
      write: f.write,
    });
    const call = f.calls.find((c) => c.args.includes('query'));
    assert.ok(call.args.includes('--linked'));
    assert.ok(call.args.includes('--file'));
    assert.equal(call.sql, '-- seed sql');
    assert.equal(record.catalogueExercises, 3);
    assert.match(f.out.join(''), /exercise catalogue ok, 3 rows/);
  } finally {
    cleanup(f);
  }
});

test('a catalogue that cannot be loaded fails the deploy', async () => {
  const f = fixture();
  try {
    const exec = (command, args, options) =>
      args.includes('query')
        ? { status: 1, stdout: '', stderr: 'catalogue row differs' }
        : f.exec(command, args, options);
    await assert.rejects(
      deploy({
        root: f.root,
        env: ENV,
        exec,
        api: f.api,
        seed: f.seed,
        foods: f.foods,
        write: f.write,
      }),
      /db query failed \(exit 1\): catalogue row differs/,
    );
  } finally {
    cleanup(f);
  }
});

test('spawnExec writes SQL to a private file in place of the argument after --file', () => {
  const run = spawnExec('cat', ['--', 'PRIVATE'], {});
  assert.notEqual(run.status, 0);
  const read = spawnExec(
    process.execPath,
    [
      '-e',
      "process.stdout.write(require('node:fs').readFileSync(process.argv[2],'utf8'))",
      '--',
      '--file',
      'PRIVATE',
    ],
    { sqlText: 'select 1;' },
  );
  assert.equal(read.stdout, 'select 1;');
});

test('the staging seed is the launch catalogue without the band records, which wait for their weight rules', () => {
  const seed = stagingSeed(fileURLToPath(new URL('../../', import.meta.url)));
  assert.equal(seed.rows, 221);
  assert.ok(seed.sql.startsWith('-- FitLog launch exercise catalogue (CT-1)'));
  assert.ok(!seed.sql.includes('slug band-'));
  assert.ok(!seed.sql.includes('"equipment":"Resistance band"'));
  assert.match(
    seed.sql,
    /raise exception 'the database does not hold all 221 catalogue exercises'/,
  );
});

test('the food catalogue is loaded after the exercises, one call per part, and its counts are recorded', async () => {
  const f = fixture();
  try {
    const record = await deploy({
      root: f.root,
      env: ENV,
      exec: f.exec,
      api: f.api,
      seed: f.seed,
      foods: f.foods,
      write: f.write,
    });
    const queries = f.calls.filter((c) => c.args.includes('query'));
    assert.deepEqual(
      queries.map((c) => c.sql),
      ['-- seed sql', '-- food part 1', '-- food part 2'],
    );
    for (const call of queries) assert.ok(call.args.includes('--linked'));
    assert.equal(record.catalogueFoods, 7);
    assert.equal(record.searchableFoods, 4);
    assert.match(f.out.join(''), /food catalogue ok, 7 records, 4 searchable in the app/);
  } finally {
    cleanup(f);
  }
});

test('a food part that cannot be loaded fails the deploy and names the food catalogue', async () => {
  const f = fixture();
  try {
    const exec = (command, args, options) =>
      options?.sqlText === '-- food part 2'
        ? { status: 1, stdout: '', stderr: 'rows are missing' }
        : f.exec(command, args, options);
    await assert.rejects(
      deploy({
        root: f.root,
        env: ENV,
        exec,
        api: f.api,
        seed: f.seed,
        foods: f.foods,
        write: f.write,
      }),
      /food catalogue part 2 of 2: db query failed \(exit 1\): rows are missing/,
    );
  } finally {
    cleanup(f);
  }
});

test('food content that cannot be built stops the deploy before anything is written to staging', async () => {
  const f = fixture();
  try {
    await assert.rejects(
      deploy({
        root: f.root,
        env: ENV,
        exec: f.exec,
        api: f.api,
        seed: f.seed,
        foods: () => {
          throw new Error('bad food content');
        },
        write: f.write,
      }),
      /bad food content/,
    );
    assert.equal(f.calls.length, 0);
  } finally {
    cleanup(f);
  }
});
