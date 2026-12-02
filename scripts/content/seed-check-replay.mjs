import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT, invokedDirectly, localDatabase, projectId, psqlFailure } from '../backend/local-stack.mjs';
import { loadCatalogue } from './catalogue.mjs';
import { buildExerciseSeedSql, sqlLiteral } from './seed.mjs';
import { cleanRunner, disposableTarget, verifySeed } from './verify-seed.mjs';

// CT-1 box 3 on a disposable database. It copies supabase/ into a temporary directory, renames the project to
// fitlog_ct1_replay and moves every port into 56521-56529, starts it with only the database, the gateway and REST,
// then runs two checks:
//   1. verify-seed: four rolled-back runs (seed twice over member rows, member-held key, member-held other version, drift);
//   2. a committed double seed: committed member rows, then the seed in two separate psql sessions, comparing digests.
// It always stops that one project with its volumes deleted (never `--all`) and removes the copy. It never touches the
// shared stack: it refuses to start over a leftover replay project, and verify-seed refuses the shared URL and id.

export const REPLAY_PROJECT_ID = 'fitlog_ct1_replay';
export const REPLAY_PORTS = Object.freeze({ api: 56521, db: 56522, studio: 56523, smtp: 56524, inspector: 56525, analytics: 56527, shadow: 56528, pooler: 56529 });
export const REPLAY_API_URL = `http://127.0.0.1:${REPLAY_PORTS.api}`;
/** Everything but the database, kong (so `supabase status` reports an API URL) and postgrest. */
export const EXCLUDED_SERVICES = Object.freeze(['gotrue', 'realtime', 'storage-api', 'imgproxy', 'mailpit', 'postgres-meta', 'studio', 'edge-runtime', 'logflare', 'vector', 'supavisor']);
const PORT_MAP = new Map([[55321, REPLAY_PORTS.api], [55322, REPLAY_PORTS.db], [55323, REPLAY_PORTS.studio], [55324, REPLAY_PORTS.smtp],
  [8183, REPLAY_PORTS.inspector], [55327, REPLAY_PORTS.analytics], [55320, REPLAY_PORTS.shadow], [55329, REPLAY_PORTS.pooler]]);
/** CLI link state, and .env files whose SUPABASE_* variables could redirect the CLI, are never copied. */
const skipped = (part) => part === '.temp' || part === '.branches' || /^\.env(?:\..*)?$/.test(part);
const MEMBER_SQL = readFileSync(new URL('./sql/replay-member.sql', import.meta.url), 'utf8');

/** The shared config with the replay project id and every live port mapped into the replay range. */
export function replayConfig(config) {
  let inTable = false;
  let renamed = false;
  const lines = config.split('\n').map((line) => {
    if (/^\s*\[/.test(line)) inTable = true;
    if (/^\s*#/.test(line)) return line;
    if (!inTable && /^\s*project_id\s*=/.test(line)) { renamed = true; return `project_id = "${REPLAY_PROJECT_ID}"`; }
    if (!/^\s*[A-Za-z0-9_]*port\s*=/.test(line)) return line;
    const port = /^(\s*[A-Za-z0-9_]*port\s*=\s*)(\d+)(\s*(?:#.*)?)$/.exec(line);
    if (!port) throw new Error(`port line ${line.trim()} is not a plain number; the replay cannot map it`);
    const mapped = PORT_MAP.get(Number(port[2]));
    if (mapped === undefined) throw new Error(`port ${port[2]} has no replay port; add it to the replay range before starting`);
    return `${port[1]}${mapped}${port[3]}`;
  });
  if (!renamed) throw new Error('config.toml has no top-level project_id to rename');
  const result = lines.join('\n');
  if (projectId(result) !== REPLAY_PROJECT_ID) throw new Error('the replay config did not take the replay project_id');
  return result;
}

/** Copies a supabase/ directory (without link state or .env files) into dir/supabase with the replay config. */
function copyProject(source, dir) {
  cpSync(source, join(dir, 'supabase'), { recursive: true, filter: (path) => !relative(source, path).split(sep).some(skipped) });
  const config = join(dir, 'supabase/config.toml');
  writeFileSync(config, replayConfig(readFileSync(config, 'utf8')));
}

/** The environment-clean runner with room for `supabase start`, which can take minutes. */
export const longRunner = (command, args, options = {}) => cleanRunner(command, args, { ...options, timeout: 900_000 });

const leftoverNames = (run) => {
  const containers = run('docker', ['ps', '-a', '--filter', `name=${REPLAY_PROJECT_ID}`, '--format', '{{.Names}}'], {});
  const volumes = run('docker', ['volume', 'ls', '--filter', `name=${REPLAY_PROJECT_ID}`, '--format', '{{.Name}}'], {});
  if (containers.status !== 0 || volumes.status !== 0) return null;
  return `${containers.stdout}\n${volumes.stdout}`.split('\n').map((name) => name.trim()).filter(Boolean);
};

/** Every public table but exercises, each as `name=count:md5 of its rows`, in name order. */
const OTHER_TABLES = [
  "coalesce((select string_agg(c.relname || '=' || (xpath('/row/d/text()', query_to_xml(format('select count(*) || %L || md5(coalesce(string_agg(t::text, %L order by t::text), %L)) as d from public.%I t', ':', ',', '', c.relname), false, true, '')))[1]::text, ';' order by c.relname)",
  "  from pg_class c join pg_namespace n on n.oid = c.relnamespace",
  "  where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> 'exercises'), '')",
].join('\n');

/** One digest line: catalogue row count | catalogue rows md5 | md5 of member-owned exercises and every other public table. */
function digestSql(ids) {
  const idSet = `array(select t.x::uuid from jsonb_array_elements_text(${sqlLiteral(JSON.stringify(ids))}::jsonb) as t(x))`;
  const agg = (where) => `coalesce((select string_agg(row_to_json(e)::text, ',' order by e.id, e.version) from public.exercises e where ${where}), '')`;
  return [
    `select (select count(*) from public.exercises e where e.owner_id is null and e.id = any(${idSet}))`,
    ` || '|' || md5(${agg(`e.owner_id is null and e.id = any(${idSet})`)})`,
    ` || '|' || md5(${agg('e.owner_id is not null')} || '#' || ${OTHER_TABLES});`,
  ].join('\n');
}

/** Committed member rows, then the seed in two separate psql sessions; each session commits. */
export function committedDoubleSeed(db, catalogue) {
  const { sql, rows } = buildExerciseSeedSql(catalogue);
  const expected = rows.length;
  const psql = (input) => db.psql(['-q', '-A', '-t', '-f', '-'], input);
  const digest = (label) => {
    const result = psql(digestSql(rows.map((row) => row.id)));
    if (result.status !== 0) throw new Error(`the ${label} digest failed: ${psqlFailure(result)}`);
    const [count, catalogueMd5, memberMd5] = result.stdout.trim().split('|');
    return { count: Number(count), catalogueMd5, memberMd5 };
  };
  const member = psql(MEMBER_SQL);
  if (member.status !== 0) return { problems: [`the committed member rows could not be written: ${psqlFailure(member)}`] };
  const before = digest('before');
  const problems = [];
  const after = [];
  for (const [index, label] of [[0, 'first'], [1, 'second']]) {
    const run = psql(sql);
    if (run.status !== 0) { problems.push(`the ${label} seed session failed: ${psqlFailure(run)}`); return { problems }; }
    after[index] = digest(`after the ${label} session`);
    if (after[index].count !== expected) problems.push(`${after[index].count} of ${expected} catalogue rows after the ${label} seed session`);
    if (after[index].memberMd5 !== before.memberMd5) problems.push(`member rows changed during the ${label} seed session`);
  }
  if (before.count !== 0) problems.push(`${before.count} catalogue rows existed before the first seed session; the replay must start without them`);
  if (after[1].catalogueMd5 !== after[0].catalogueMd5) problems.push('the second seed session changed catalogue rows');
  return {
    problems,
    line: `committed double seed: ${expected} catalogue rows after each of two separate seed sessions; the second session changed no catalogue row; committed member rows unchanged (catalogue rows before ${before.count}; member digest ${before.memberMd5}) [${db.container} at ${db.apiUrl}]`,
  };
}

const defaultDoubleSeed = ({ run, ...target }) => committedDoubleSeed(localDatabase({ ...disposableTarget(target), run }), loadCatalogue());

/** Starts the replay project, runs both checks and always stops and removes it. */
/** Starts the replay project, runs both checks with the same environment-clean runner, and always stops and removes it. */
export function runReplay({ run = longRunner, verify = verifySeed, doubleSeed = defaultDoubleSeed, source = join(REPO_ROOT, 'supabase') } = {}) {
  const stale = leftoverNames(run);
  if (stale === null) return { problems: ['docker could not list containers and volumes; is Docker running?'], lines: [] };
  if (stale.length > 0) return { problems: [`a ${REPLAY_PROJECT_ID} project already exists (${stale.join(', ')}); stop it with \`pnpm exec supabase stop --project-id ${REPLAY_PROJECT_ID} --no-backup\` first`], lines: [] };
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-ct1-replay-'));
  const problems = [];
  const lines = [];
  let started = false;
  try {
    copyProject(source, dir);
    started = true;
    const start = run('pnpm', ['exec', 'supabase', 'start', '--workdir', dir, '-x', EXCLUDED_SERVICES.join(',')], { cwd: REPO_ROOT });
    if (start.status !== 0) throw new Error(`supabase start failed (exit ${start.status}); its output is not shown because it holds keys`);
    for (const step of [verify, doubleSeed]) {
      const result = step({ projectDir: dir, expectedApiUrl: REPLAY_API_URL, run });
      problems.push(...result.problems);
      if (result.problems.length === 0) lines.push(result.line);
    }
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  } finally {
    if (started) problems.push(...teardown(run, dir));
    rmSync(dir, { recursive: true, force: true });
  }
  return { problems, lines };
}

/** Stops exactly the replay project (named three ways that agree) with its volumes, then checks nothing is left. */
function teardown(run, dir) {
  const problems = [];
  const stop = run('pnpm', ['exec', 'supabase', 'stop', '--project-id', REPLAY_PROJECT_ID, '--workdir', dir, '--no-backup'], { cwd: REPO_ROOT });
  if (stop.status !== 0) problems.push(`supabase stop failed (exit ${stop.status}); stop ${REPLAY_PROJECT_ID} by hand`);
  const left = leftoverNames(run);
  if (left === null || left.length > 0) problems.push(`the replay project was not fully removed: ${left === null ? 'docker could not list it' : left.join(', ')}`);
  return problems;
}

export function main(argv = process.argv.slice(2), { io = process, ...options } = {}) {
  if (argv.length > 0) {
    io.stderr.write('usage: node scripts/content/seed-check-replay.mjs\n');
    return 1;
  }
  let result;
  try { result = runReplay(options); } catch (error) { result = { problems: [error instanceof Error ? error.message : String(error)], lines: [] }; }
  if (result.problems.length > 0) {
    io.stderr.write(`seed-check-replay failed:\n- ${result.problems.join('\n- ')}\n`);
    return 1;
  }
  io.stdout.write(`${[...result.lines, `replay project ${REPLAY_PROJECT_ID} stopped, its volumes deleted and its copy removed`].join('\n')}\n`);
  return 0;
}
if (invokedDirectly(import.meta.url)) process.exitCode = main();
