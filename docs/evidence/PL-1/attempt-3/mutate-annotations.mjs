// PL-1 attempt 3: mutation checks for the CI annotations and the CLI-output fix. Each mutant edits one file in
// place, runs the CI tests with no Actions variables, records which tests failed, and restores the file byte for
// byte (also when a run throws). Usage, from the repository root: node docs/evidence/PL-1/attempt-3/mutate-annotations.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const A = 'scripts/ci/annotate.mjs';
const B = 'scripts/ci/backend-ci.mjs';
const G = 'scripts/ci/workflow-guard.mjs';
const MUTANTS = [
  ['newlines are not escaped', A, ".replace(/\\n/g, '%0A')", ''],
  ['the title is not escaped as a property', A, 'title=${escapeProperty(title)}', 'title=${escapeData(title)}'],
  ['nothing is redacted', A, 'SECRETS.reduce((current, [pattern, by]) => current.replace(pattern, by), String(text))', 'String(text)'],
  ['no cap on a line', A, 'if (whole.length <= MAX_ANNOTATION_CHARS) return whole;', 'return whole;'],
  ['a line exactly at the cap is cut', A, 'if (whole.length <= MAX_ANNOTATION_CHARS) return whole;', 'if (whole.length < MAX_ANNOTATION_CHARS) return whole;'],
  ['no cap on the count', A, 'problems.length <= MAX_ANNOTATIONS', 'true'],
  ['exactly ten problems are folded', A, 'problems.length <= MAX_ANNOTATIONS', 'problems.length < MAX_ANNOTATIONS'],
  ['the last nine problems kept, not the first', A, 'problems.slice(0, MAX_ANNOTATIONS - 1)', 'problems.slice(-(MAX_ANNOTATIONS - 1))'],
  ['twelve errors a step', A, 'export const MAX_ANNOTATIONS = 10;', 'export const MAX_ANNOTATIONS = 12;'],
  ['CLI output keeps its start', A, "line('warning', context.title, context.text, 'end')", "line('warning', context.title, context.text)"],
  ['a warning for any context object', A, 'if (context?.text) lines.push', 'if (context) lines.push'],
  ['no title limit', A, 'if (title.length > MAX_TITLE_CHARS) {', 'if (false) {'],
  ['log text is not marked', A, '.map((part) => (COMMAND_LINE.test(part) ? `| ${part}` : part))', '.map((part) => part)'],
  ['tail of zero gives everything', A, '  count > 0\n', '  count >= 0\n'],
  ['annotations outside Actions too', A, "if (env?.GITHUB_ACTIONS !== 'true') return;", ''],
  ['backend-ci prints no annotation for problems', B, '      annotate(io, env, {\n        title,\n        problems,', '      void ({\n        title,\n        problems,'],
  ['backend-ci prints no annotation for a thrown error', B, '    annotate(io, env, { title, problems: [message] });', ''],
  ['backend-ci leaves no CLI output context', B, "context: tail(`${result.stderr ?? ''}\\n${result.stdout ?? ''}`, CLI_TAIL_LINES),", "context: '',"],
  ['backend-ci echoes the CLI unmarked', B, "if (text) io.stderr.write(logSafe(text.endsWith('\\n') ? text : `${text}\\n`));", "if (text) io.stderr.write(text.endsWith('\\n') ? text : `${text}\\n`);"],
  ["a failed run drops the CLI's own error", B, "${why(run)}${cliError(`${run.stdout ?? ''}\\n${run.stderr ?? ''}`)}", '${why(run)}'],
  ['diff without --output-format json', B, "const JSON_OUTPUT = ['--output-format', 'json', '--agent', 'no'];", "const JSON_OUTPUT = ['--agent', 'no'];"],
  ['diff without --agent no', B, "const JSON_OUTPUT = ['--output-format', 'json', '--agent', 'no'];", "const JSON_OUTPUT = ['--output-format', 'json'];"],
  ['workflow-guard prints no annotation', G, '      annotate(io, env, { title: ANNOTATION_TITLE, problems });', ''],
  ['workflow-guard prints no annotation for a thrown error', G, '    annotate(io, env, { title: ANNOTATION_TITLE, problems: [message] });', ''],
];

const results = [];
for (const [label, path, from, to] of MUTANTS) {
  const original = readFileSync(path, 'utf8');
  if (!original.includes(from)) {
    results.push(`?? ${label}: target not found in ${path}`);
    continue;
  }
  try {
    writeFileSync(path, original.replace(from, to));
    const run = spawnSync(
      process.execPath,
      ['--test', 'scripts/ci/annotate.test.mjs', 'scripts/ci/backend-ci.test.mjs', 'scripts/ci/ci-guard.test.mjs'],
      { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', CI: '' } },
    );
    const failed = run.stdout.split('\n').filter((line) => /^not ok /.test(line));
    results.push(`${failed.length ? 'KILLED' : 'SURVIVED'} · ${label}\n${failed.map((line) => `    ${line}`).join('\n')}`);
  } finally {
    writeFileSync(path, original);
  }
  if (readFileSync(path, 'utf8') !== original) throw new Error(`${path} was not restored`);
}
console.log(results.join('\n'));
console.log(`${results.filter((r) => r.startsWith('KILLED')).length} of ${MUTANTS.length} killed`);
