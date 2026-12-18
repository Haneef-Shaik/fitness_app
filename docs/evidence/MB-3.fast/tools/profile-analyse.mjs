import { readFileSync } from 'node:fs';
const rows = readFileSync(process.argv[2], 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l.slice(l.indexOf('{'))));
const pct = (a, p) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.max(1, Math.ceil((p / 100) * s.length)) - 1];
};
const keys = [
  'qWait',
  'setStep',
  'restStep',
  'opStep',
  'sessParse',
  'toWrite',
  'ms',
  'preWrite',
  'writeTotal',
  'postWrite',
  'toRows',
  'diff',
  'begin',
  'upsert',
  'commit',
  'txn',
  'rebuildMap',
  'nrows',
  'upserts',
  'bytes',
];
console.log('n=', rows.length);
for (const k of keys) {
  const v = rows.map((r) => r[k]).filter((x) => typeof x === 'number');
  if (!v.length) continue;
  console.log(
    k.padEnd(11),
    'mean',
    (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1).padStart(7),
    'p50',
    pct(v, 50).toFixed(1).padStart(7),
    'p95',
    pct(v, 95).toFixed(1).padStart(7),
    'max',
    Math.max(...v)
      .toFixed(1)
      .padStart(7),
  );
}
