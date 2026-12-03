import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  annotationLines,
  escapeData,
  escapeProperty,
  logSafe,
  MAX_ANNOTATION_CHARS,
  MAX_ANNOTATIONS,
  redact,
  tail,
} from './annotate.mjs';

// PL-1: job logs need a signed-in reader, but a public repository's check-run annotations do not. So each CI
// script also prints its problems as GitHub workflow-command annotations, one line each, escaped and capped.

test('data and property escaping match the GitHub Actions toolkit', () => {
  assert.equal(escapeData('50% done\r\nnext'), '50%25 done%0D%0Anext');
  assert.equal(escapeProperty('a: b, c%\n'), 'a%3A b%2C c%25%0A');
});

test('each problem is one ::error line with an escaped title, so no problem text can start a command', () => {
  const lines = annotationLines({
    title: 'PL-1 backend-ci diff: failed, again',
    problems: ['the diff differs:\nCREATE TABLE x ();\n::add-mask::secret\r::warning::forged', '100% wrong'],
  });
  assert.deepEqual(lines, [
    '::error title=PL-1 backend-ci diff%3A failed%2C again::the diff differs:%0ACREATE TABLE x ();%0A::add-mask::secret%0D::warning::forged',
    '::error title=PL-1 backend-ci diff%3A failed%2C again::100%25 wrong',
  ]);
  for (const line of lines) assert.doesNotMatch(line, /[\r\n]/, 'one physical line each');
});

test('the context annotation is a warning, and no annotation is printed for no problems and no context', () => {
  assert.deepEqual(annotationLines({ title: 't', problems: [] }), []);
  assert.deepEqual(annotationLines({ title: 't', problems: ['p'], context: { title: 'c', text: 'out\n' } }), [
    '::error title=t::p',
    '::warning title=c::out%0A',
  ]);
  assert.deepEqual(annotationLines({ title: 't', problems: [], context: { title: 'c', text: '' } }), []);
});

test('a long message is cut, at a whole escape, to the cap, and says how much was cut', () => {
  const [line] = annotationLines({ title: 't', problems: [`${'%\n'.repeat(5000)}END`] });
  assert.ok(line.length <= MAX_ANNOTATION_CHARS, `${line.length} <= ${MAX_ANNOTATION_CHARS}`);
  const body = line.slice('::error title=t::'.length);
  assert.match(body, /^(?:%25|%0A)+ \[cut: \d+ more characters; see the job log\]$/);
  const kept = (body.match(/%25|%0A/g) ?? []).length;
  assert.match(body, new RegExp(`cut: ${10003 - kept} more characters`));
});

test('more problems than GitHub keeps for a step are folded into a last line that counts the rest', () => {
  const problems = Array.from({ length: 25 }, (_, i) => `problem ${i + 1}`);
  const lines = annotationLines({ title: 't', problems, context: { title: 'c', text: 'x' } });
  assert.equal(lines.filter((line) => line.startsWith('::error ')).length, MAX_ANNOTATIONS);
  assert.equal(lines.at(-2), `::error title=t::and ${25 - MAX_ANNOTATIONS + 1} more problems; see the job log`);
  assert.equal(lines.at(-1), '::warning title=c::x');
});

test('connection passwords, JWTs and Supabase keys are redacted before anything is printed', () => {
  // Obviously fake values in the real shapes, so no secret scanner mistakes this file for a leak.
  const text = [
    'connecting to postgresql://postgres:postgres@127.0.0.1:55322/postgres',
    'postgres://supabase_admin:s3cr%40t@db:5432/postgres?sslmode=disable',
    'postgresql://u:pa/ss@word@host:5432/db',
    'host=127.0.0.1 user=postgres password=TESTONLYpass dbname=postgres',
    'PGPASSWORD=TESTONLYpass psql',
    'anon eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.c2lnbmF0dXJlLXBhcnQ',
    'keys sb_secret_TESTONLY0000000000 and sb_publishable_TESTONLY0000000000',
    'token sbp_TESTONLY0000000000000000',
  ].join('\n');
  const clean = redact(text);
  assert.equal(
    clean,
    [
      'connecting to postgresql://<redacted>@127.0.0.1:55322/postgres',
      'postgres://<redacted>@db:5432/postgres?sslmode=disable',
      'postgresql://<redacted>@host:5432/db',
      'host=127.0.0.1 user=postgres password=<redacted> dbname=postgres',
      'PGPASSWORD=<redacted> psql',
      'anon <redacted-jwt>',
      'keys <redacted-key> and <redacted-key>',
      'token <redacted-key>',
    ].join('\n'),
  );
  const [line] = annotationLines({ title: 't', problems: [text] });
  assert.doesNotMatch(line, /postgres:postgres@|TESTONLY|eyJ|sb_secret_|sb_publishable_|sbp_/);
});

test('tail keeps the last lines of a command output, without blank lines', () => {
  assert.equal(tail('a\n\nb\r\nc\n\n', 2), 'b\nc');
  assert.equal(tail('', 5), '');
  assert.equal(tail('only', 5), 'only');
  assert.equal(tail('a\nb', 0), '', 'no lines asked, none given');
});

test('the caps are the ten errors GitHub keeps per step and 4000 characters a line', () => {
  assert.equal(MAX_ANNOTATIONS, 10);
  assert.equal(MAX_ANNOTATION_CHARS, 4000);
});

test('exactly ten problems are all shown; eleven keep the first nine and count the other two', () => {
  const problems = (count) => Array.from({ length: count }, (_, i) => `problem ${i + 1}`);
  assert.deepEqual(
    annotationLines({ title: 't', problems: problems(10) }),
    problems(10).map((text) => `::error title=t::${text}`),
  );
  assert.deepEqual(annotationLines({ title: 't', problems: problems(11) }), [
    ...problems(9).map((text) => `::error title=t::${text}`),
    '::error title=t::and 2 more problems; see the job log',
  ]);
});

test('a line exactly at the cap is not cut, and one character more is', () => {
  const prefix = '::error title=t::';
  const fits = 'x'.repeat(MAX_ANNOTATION_CHARS - prefix.length);
  assert.deepEqual(annotationLines({ title: 't', problems: [fits] }), [prefix + fits]);
  const [over] = annotationLines({ title: 't', problems: [`${fits}y`] });
  assert.ok(over.length <= MAX_ANNOTATION_CHARS);
  assert.match(over, / \[cut: \d+ more characters; see the job log\]$/);
  assert.ok(over.length > MAX_ANNOTATION_CHARS - 60, 'the cut keeps nearly the whole budget');
});

test('a CLI output longer than the cap keeps its end, where the error is, and says how much came before', () => {
  const lines = Array.from(
    { length: 59 },
    (_, i) => `Applying migration 2026101716${String(i).padStart(4, '0')}_member_operations_and_gym_read_models.sql...`,
  );
  const text = [...lines, 'ERROR: function private.missing() does not exist (SQLSTATE 42883)'].join('\n');
  assert.ok(text.length > MAX_ANNOTATION_CHARS, 'the fixture is longer than the cap');
  const [, warning] = annotationLines({ title: 't', problems: ['p'], context: { title: 'c', text } });
  assert.ok(warning.length <= MAX_ANNOTATION_CHARS, `${warning.length} <= ${MAX_ANNOTATION_CHARS}`);
  assert.ok(warning.length > MAX_ANNOTATION_CHARS - 120, 'the cut keeps nearly the whole budget');
  assert.match(warning, /^::warning title=c::\[cut: \d+ earlier characters; see the job log\] /);
  assert.match(warning, /ERROR: function private\.missing\(\) does not exist \(SQLSTATE 42883\)$/);
});

test('a title too long to leave room for any message is refused, so no line can pass the cap', () => {
  assert.throws(
    () => annotationLines({ title: 't'.repeat(MAX_ANNOTATION_CHARS), problems: ['p'] }),
    /annotation title is \d+ characters; at most 200 are allowed/,
  );
});

test('log text cannot start a workflow command: lines that would are marked, and secrets are redacted', () => {
  const raw = [
    'Applying migration x.sql...',
    '::stop-commands::pause',
    '   ::error::forged',
    '##[set-output name=x;]y',
    'password=TESTONLYpass',
    '',
  ].join('\n');
  assert.equal(
    logSafe(raw),
    [
      'Applying migration x.sql...',
      '| ::stop-commands::pause',
      '|    ::error::forged',
      '| ##[set-output name=x;]y',
      'password=<redacted>',
      '',
    ].join('\n'),
  );
  assert.equal(logSafe('plain\r\n::x::y'), 'plain\r\n| ::x::y');
  for (const line of logSafe(raw).split(/\r?\n|\r/)) {
    assert.doesNotMatch(line.trimStart(), /^(?:::|##\[)/);
  }
});
