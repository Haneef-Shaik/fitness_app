// Mutation runner for G14.app guards. Usage: node mutate.mjs <appRoot> <mutations.json> [only-id]
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync, spawnSync } from 'node:child_process';
import path from 'node:path';

const [appRoot, listPath, only] = process.argv.slice(2);
const mutations = JSON.parse(readFileSync(listPath, 'utf8'));
const results = [];
for (const m of mutations) {
  if (only && m.id !== only) continue;
  const file = path.join(appRoot, m.file);
  const original = readFileSync(file, 'utf8');
  const count = original.split(m.find).length - 1;
  if (count !== 1) { results.push(`${m.id}: SETUP ERROR find matched ${count} times`); continue; }
  writeFileSync(file, original.replace(m.find, m.replace));
  try {
    const run = spawnSync('pnpm', ['exec', 'jest', '--runInBand', '--ci', m.test], { cwd: appRoot, encoding: 'utf8', timeout: 300000 });
    const out = `${run.stdout}\n${run.stderr}`;
    const failed = out.split('\n').filter((l) => /✕/.test(l)).map((l) => l.trim());
    const summary = out.split('\n').find((l) => /^Tests:/.test(l.trim())) || '(no summary)';
    results.push(`${m.id} [${m.file}] ${m.desc}\n  exit=${run.status} ${summary.trim()}\n  ${failed.join('\n  ') || 'NO FAILING TEST (mutation survived)'}`);
  } finally {
    writeFileSync(file, original);
  }
}
console.log(results.join('\n\n'));
execSync('git diff --stat', { cwd: appRoot, stdio: 'inherit' });
