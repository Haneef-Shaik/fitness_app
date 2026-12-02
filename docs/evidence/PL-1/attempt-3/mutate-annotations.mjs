// PL-1 attempt 3: mutation checks for the CI annotations. Each mutant edits one file in place, runs the CI tests,
// records which tests failed, and restores the file byte for byte (also when a run throws).
// Usage: node docs/evidence/PL-1/attempt-3/mutate-annotations.mjs  (from the repository root)
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const MUTANTS = [
  ['newlines are not escaped', 'scripts/ci/annotate.mjs', ".replace(/\\n/g, '%0A')", ''],
  ['the title is not escaped as a property', 'scripts/ci/annotate.mjs', 'title=${escapeProperty(title)}', 'title=${escapeData(title)}'],
  ['nothing is redacted', 'scripts/ci/annotate.mjs', 'SECRETS.reduce((current, [pattern, by]) => current.replace(pattern, by), String(text))', 'String(text)'],
  ['no cap on a line', 'scripts/ci/annotate.mjs', 'if (whole.length <= MAX_ANNOTATION_CHARS) return whole;', 'return whole;'],
  ['no cap on the count', 'scripts/ci/annotate.mjs', 'problems.length <= MAX_ANNOTATIONS', 'true'],
  ['annotations outside Actions too', 'scripts/ci/annotate.mjs', "if (env?.GITHUB_ACTIONS !== 'true') return;", ''],
  ['backend-ci prints no annotation for problems', 'scripts/ci/backend-ci.mjs', '      annotate(io, env, {\n        title,\n        problems,', '      void ({\n        title,\n        problems,'],
  ['backend-ci prints no annotation for a thrown error', 'scripts/ci/backend-ci.mjs', '    annotate(io, env, { title, problems: [message] });', ''],
  ['backend-ci leaves no CLI output context', 'scripts/ci/backend-ci.mjs', 'context: tail(`${result.stderr ?? \'\'}\\n${result.stdout ?? \'\'}`, CLI_TAIL_LINES),', "context: '',"],
  ['workflow-guard prints no annotation', 'scripts/ci/workflow-guard.mjs', '      annotate(io, env, { title: ANNOTATION_TITLE, problems });', ''],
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
    const run = spawnSync(process.execPath, ['--test', 'scripts/ci/annotate.test.mjs', 'scripts/ci/backend-ci.test.mjs', 'scripts/ci/ci-guard.test.mjs'], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: '', CI: '' },
    });
    const failed = run.stdout.split('\n').filter((line) => /^not ok /.test(line));
    results.push(`${failed.length ? 'KILLED' : 'SURVIVED'} · ${label}\n${failed.map((line) => `    ${line}`).join('\n')}`);
  } finally {
    writeFileSync(path, original);
  }
  if (readFileSync(path, 'utf8') !== original) throw new Error(`${path} was not restored`);
}
console.log(results.join('\n'));
