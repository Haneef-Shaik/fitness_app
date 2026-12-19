#!/usr/bin/env node
// Mutation check runner (QA-3). Usage: node mutate.mjs <spec.json> [outfile]
// The spec is { "cwd": "apps/mobile", "test": ["pnpm","exec","jest","<test file>"], "mutants": [{ "name", "file", "from", "to", "expect" }] }.
// Each mutant is applied to the file (the text `from` must occur exactly once), the test command runs, and the mutant is
// "caught" when the command fails and its output names the `expect` text. The file is restored from memory after every
// mutant, and a final check shows it is byte-identical to the original.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const [specPath, out] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
const root = process.cwd();
const log = (line) => {
  console.log(line);
  if (out) appendFileSync(out, `${line}\n`);
};
let survived = 0;
for (const mutant of spec.mutants) {
  const path = resolve(root, spec.cwd ?? '.', mutant.file);
  const original = readFileSync(path, 'utf8');
  const hits = original.split(mutant.from).length - 1;
  if (hits !== 1) {
    log(`ERROR  ${mutant.name}: the text to change occurs ${hits} times in ${mutant.file}`);
    process.exitCode = 2;
    continue;
  }
  writeFileSync(
    path,
    original.replace(mutant.from, () => mutant.to),
  );
  try {
    const [cmd, ...args] = spec.test;
    const run = spawnSync(cmd, args, {
      cwd: resolve(root, spec.cwd ?? '.'),
      encoding: 'utf8',
      timeout: 600000,
    });
    const text = `${run.stdout}\n${run.stderr}`;
    const caught = run.status !== 0 && text.includes(mutant.expect);
    const lines = text.split('\n');
    const key = mutant.expect.slice(0, 30);
    const failing =
      lines.find((l) => (l.includes('✕') || l.includes('●')) && l.includes(key)) ??
      lines.find((l) => l.includes('✕') || l.includes('●')) ??
      '';
    if (!caught) survived += 1;
    log(
      `${caught ? 'CAUGHT  ' : 'SURVIVED'} ${mutant.name}${caught ? `  ->  ${failing.trim()}` : ''}`,
    );
  } finally {
    writeFileSync(path, original);
  }
  if (readFileSync(path, 'utf8') !== original) throw new Error(`could not restore ${mutant.file}`);
}
log(`${spec.mutants.length - survived} of ${spec.mutants.length} mutants caught`);
if (survived) process.exitCode = 1;
