// Shows which environment variables are filled in, by NAME only. It never prints a value.
// Usage: node scripts/env/status.mjs
import { existsSync, readFileSync } from 'node:fs';

const SETS = [
  // .env.local belongs to the local 55321 stack (`pnpm backend:env` writes it), so hosted values live apart.
  {
    label: 'Mobile app, staging (public)',
    example: 'apps/mobile/.env.example',
    filled: 'apps/mobile/.env.staging',
  },
  {
    label: 'Mobile app, production (public)',
    example: 'apps/mobile/.env.example',
    filled: 'apps/mobile/.env.production',
  },
  {
    label: 'Edge Function secrets',
    example: 'supabase/functions/.env.example',
    filled: 'supabase/functions/.env',
  },
  { label: 'Operator credentials', example: '.env.ops.example', filled: '.env.ops' },
];

function parse(path) {
  const entries = [];
  let group = '';
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const heading = line.match(/^# --- (.+?) ?-{3,}/);
    if (heading) group = heading[1].trim();
    const pair = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (pair) entries.push({ name: pair[1], value: pair[2].trim(), group });
  }
  return entries;
}

let missing = 0;
for (const { label, example, filled } of SETS) {
  const declared = parse(example);
  const have = existsSync(filled)
    ? new Map(parse(filled).map((e) => [e.name, e.value]))
    : new Map();
  console.log(`\n${label}  (${filled}${existsSync(filled) ? '' : ': file not created yet'})`);
  let group = null;
  for (const { name, group: g } of declared) {
    if (g !== group) {
      group = g;
      console.log(`  ${g}`);
    }
    const set = (have.get(name) ?? '') !== '';
    if (!set) missing += 1;
    console.log(`    ${set ? 'SET    ' : 'MISSING'} ${name}`);
  }
}
console.log(`\n${missing} variable(s) still empty. Values are never shown.`);
