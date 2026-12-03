import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkOutPath, inMigrations, main, parseArgs } from './build-seed.mjs';
import { CONTENT_ROOT, loadCatalogue } from './catalogue.mjs';
import { buildExerciseSeedSql } from './seed.mjs';

// The CLI writes only where a test points it, always inside an OS temporary directory. No database is touched.
const cli = fileURLToPath(new URL('./build-seed.mjs', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const scratch = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-ct1-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const io = () => {
  const out = []; const err = [];
  return { out, err, io: { stdout: { write: (text) => out.push(text) }, stderr: { write: (text) => err.push(text) } } };
};

test('check prints one summary line and exits 0', () => {
  const run = io();
  assert.equal(main(['check'], { io: run.io }), 0, run.err.join(''));
  assert.equal(run.out.join('').trim().split('\n').length, 1);
  assert.match(run.out.join(''), /^CT-1 content \S+ valid: \d{3} exercises/);
});

test('sql prints the seed; --out writes the same bytes to a .sql file', (t) => {
  const expected = buildExerciseSeedSql(loadCatalogue()).sql;
  const printed = io();
  assert.equal(main(['sql'], { io: printed.io }), 0);
  assert.equal(printed.out.join(''), expected);
  const dir = scratch(t);
  const written = io();
  assert.equal(main(['sql', '--out', 'seed.sql'], { io: written.io, cwd: dir }), 0, written.err.join(''));
  assert.equal(readFileSync(join(dir, 'seed.sql'), 'utf8'), expected);
  assert.match(written.out.join(''), /^Wrote .*seed\.sql: \d+ catalogue rows, payload sha256 [0-9a-f]{64}\n$/);
});

/** A scratch tree with its own supabase/migrations/, so a broken guard can never write into this repository's. */
const tree = (t) => {
  const dir = scratch(t);
  mkdirSync(join(dir, 'supabase/migrations'), { recursive: true });
  return dir;
};

test('the seed is never written into supabase/migrations/ or to a non-.sql path', (t) => {
  const dir = tree(t);
  const target = 'supabase/migrations/20991231235959_ct1_seed.sql';
  const refused = io();
  assert.equal(main(['sql', '--out', target], { io: refused.io, cwd: dir }), 1);
  assert.match(refused.err.join(''), /inside supabase\/migrations\/; the seed is not a migration/);
  assert.equal(existsSync(join(dir, target)), false);
  assert.throws(() => checkOutPath('./supabase/migrations/../migrations/x.sql', dir), /inside supabase\/migrations/);
  assert.throws(() => checkOutPath(join(repoRoot, target)), /inside supabase\/migrations/, 'this repository, by absolute path');
  assert.throws(() => checkOutPath('seed.txt', scratch(t)), /must name a \.sql file/);
});

test('the path check finds supabase/migrations at any depth, in any letter case or Unicode variant, without touching the disk', () => {
  for (const path of ['/a/supabase/migrations/x.sql', '/a/Supabase/MIGRATIONS/x.sql', '/a/supaba\u017Fe/migrations/x.sql', 'other/checkout/supabase/migrations/sub/x.sql', 'C:\\a\\supabase\\migrations\\x.sql']) {
    assert.equal(inMigrations(path), true, path);
  }
  for (const path of ['/a/supabase/seed.sql', '/a/migrations/supabase/x.sql', '/a/supabase-migrations/x.sql']) assert.equal(inMigrations(path), false, path);
});

test('the migrations guard holds through letter case and symlinks, and --out never overwrites a file it did not write (review L3)', (t) => {
  const root = tree(t);
  for (const spelling of ['Supabase/Migrations', 'SUPABASE/migrations', 'supaba\u017Fe/migrations']) {
    assert.throws(() => checkOutPath(`${spelling}/20991231235959_ct1_seed.sql`, root), /inside supabase\/migrations/, `spelling ${spelling}, even where the file system is case-sensitive`);
  }
  const dir = scratch(t);
  symlinkSync(join(root, 'supabase/migrations'), join(dir, 'linked'));
  assert.throws(() => checkOutPath('linked/20991231235959_ct1_seed.sql', dir), /inside supabase\/migrations/, 'symlinked directory');
  writeFileSync(join(dir, 'seed.sql'), 'insert into somewhere values (1);\n');
  const refused = io();
  assert.equal(main(['sql', '--out', 'seed.sql'], { io: refused.io, cwd: dir }), 1);
  assert.match(refused.err.join(''), /--out seed\.sql would overwrite a file this builder did not write/);
  assert.equal(readFileSync(join(dir, 'seed.sql'), 'utf8'), 'insert into somewhere values (1);\n', 'the foreign file is untouched');
  symlinkSync(join(dir, 'seed.sql'), join(dir, 'pointer.sql'));
  assert.throws(() => checkOutPath('pointer.sql', dir), /is a symbolic link/);
  const own = io();
  assert.equal(main(['sql', '--out', 'ours.sql'], { io: own.io, cwd: dir }), 0, own.err.join(''));
  const again = io();
  assert.equal(main(['sql', '--out', 'ours.sql'], { io: again.io, cwd: dir }), 0, 'its own earlier output may be regenerated');
});

test('usage errors exit 2', () => {
  for (const argv of [[], ['launch'], ['check', '--out', 'a.sql'], ['sql', '--out'], ['check', '--colour']]) {
    const run = io();
    assert.equal(main(argv, { io: run.io }), 2, JSON.stringify(argv));
    assert.match(run.err.join(''), /usage: node scripts\/content\/build-seed\.mjs/);
  }
  assert.equal(parseArgs(['sql', '--out', 'x.sql']).out, 'x.sql');
});

test('broken content exits 1 and names the record; nothing is printed to stdout', (t) => {
  const dir = scratch(t);
  cpSync(CONTENT_ROOT, dir, { recursive: true });
  const file = join(dir, 'exercises/barbell.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  delete data.exercises[0].provenance;
  writeFileSync(file, JSON.stringify(data));
  for (const command of ['check', 'sql', 'templates', 'hi-backlog']) {
    const run = io();
    assert.equal(main([command, '--content', dir], { io: run.io }), 1, command);
    assert.match(run.err.join(''), /exercises\/barbell\.json barbell-back-squat: provenance is missing/);
    assert.deepEqual(run.out, []);
  }
});

test('templates and hi-backlog print JSON', () => {
  const templates = io();
  assert.equal(main(['templates'], { io: templates.io }), 0);
  assert.equal(JSON.parse(templates.out.join('')).length, 3);
  const backlog = io();
  assert.equal(main(['hi-backlog'], { io: backlog.io }), 0);
  assert.ok(JSON.parse(backlog.out.join('')).length > 200);
});

test('run as a command, the exit code is wired', () => {
  const ok = spawnSync(process.execPath, [cli, 'check'], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  const usage = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(usage.status, 2);
});
