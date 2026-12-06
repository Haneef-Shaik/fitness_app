// SC-5-fix1 mutation checks for the offline admission guard. For each mutant: apply one exact textual break to one file, run
// the named Jest suites, record which tests fail, and put the file back byte for byte (sha256 compared before and after).
// A mutant that no test kills is reported SURVIVED and the script exits 1.
//   node docs/evidence/SC-5-fix1/mutations/mutate.mjs > docs/evidence/SC-5-fix1/mutations/output.txt
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const AUTH = 'apps/mobile/src/features/auth';
const TESTS = `${AUTH}/__tests__`;
const SUITES = [
  `${TESTS}/offline-cold-start.test.tsx`,
  `${TESTS}/onboarding-gate.test.tsx`,
  `${TESTS}/auth-rules.test.ts`,
  `${TESTS}/onboarding-api.test.ts`,
  `${TESTS}/first-run.test.ts`,
  `${TESTS}/session-actions.test.ts`,
  `${TESTS}/deadline.test.ts`,
];

const mutants = [
  {
    id: 'M1 admits an unadmitted account offline',
    file: `${AUTH}/OnboardingGate.tsx`,
    from: 'const admitted = isNetworkFailure(failure) && (await deviceAdmits(userId));',
    to: 'const admitted = isNetworkFailure(failure);',
  },
  {
    id: 'M2a ignores the marker (deviceAdmits no longer reads it)',
    file: `${AUTH}/session-actions.ts`,
    from: 'if (await firstRun.wasAdmitted(userId).catch(() => false)) return true;',
    to: '',
  },
  {
    id: 'M2b the marker is read as always set',
    file: `${AUTH}/first-run.ts`,
    from: "return (await store.getItem(activatedKey(userId))) === '1';",
    to: 'return true;',
  },
  {
    id: 'M2c the marker is not account-bound (one key for everyone)',
    file: `${AUTH}/first-run.ts`,
    from: 'const activatedKey = (userId: string) => `${key(userId)}.activated`;',
    to: "const activatedKey = (_userId: string) => 'fitlog.firstrun.activated';",
  },
  {
    id: 'M2d the gate never writes the marker at home',
    file: `${AUTH}/OnboardingGate.tsx`,
    from: 'void firstRun.markAdmitted(userId).catch(() => undefined);',
    to: 'void 0;',
  },
  {
    id: 'M2e the gate keeps the marker when the server answers with anything but home',
    file: `${AUTH}/OnboardingGate.tsx`,
    from: 'else void firstRun.unmarkAdmitted(userId).catch(() => undefined);',
    to: ';',
  },
  {
    id: 'M3a a server refusal counts as network down (any status is "no answer")',
    file: `${AUTH}/auth-rules.ts`,
    from: "if (typeof status === 'number') return status === 0;",
    to: "if (typeof status === 'number') return true;",
  },
  {
    id: 'M3b a non-empty code (Postgres, GoTrue) no longer counts as an answer',
    file: `${AUTH}/auth-rules.ts`,
    from: "if (typeof code === 'string' && code !== '') return false;",
    to: '',
  },
  {
    id: 'M3c the response status is not copied onto the error (a 500 with a body is judged by its text)',
    file: `${AUTH}/onboarding-api.ts`,
    from: "if (typeof status !== 'number') return error;",
    to: 'if (typeof status !== "number" || status >= 0) return error;',
  },
  {
    id: 'M3d every error counts as network down',
    file: `${AUTH}/auth-rules.ts`,
    from: "return NETWORK.test(typeof message === 'string' ? message : '');",
    to: 'return true;',
  },
  {
    id: 'M3e the fetch-failed text of the real device error is not recognised (the original defect)',
    file: `${AUTH}/auth-rules.ts`,
    from: '/fetch failed|network request failed|failed to fetch|timed out|network error|aborterror|timeouterror/i',
    to: '/network request failed|failed to fetch|timed out|network error/i',
  },
  {
    id: 'M3f status 0 is treated as an answer (a response with no HTTP answer opens nothing)',
    file: `${AUTH}/auth-rules.ts`,
    from: "if (typeof status === 'number') return status === 0;",
    to: "if (typeof status === 'number') return false;",
  },
  {
    id: 'M3g the profile read does not copy its own response status',
    file: `${AUTH}/onboarding-api.ts`,
    from: 'if (profile.error) throw withStatus(profile.error, profile.status);',
    to: 'if (profile.error) throw profile.error;',
  },
  {
    id: 'M3h a reply the app cannot read is judged by its own (server-quoting) text',
    file: `${AUTH}/onboarding-api.ts`,
    from: 'const accountStatus = parsed(() => accountStatusSchema.parse(status.data));',
    to: 'const accountStatus = accountStatusSchema.parse(status.data);',
  },
  {
    id: 'M3i the profile read retries on its own (hidden back-off inside the gate wait)',
    file: `${AUTH}/onboarding-api.ts`,
    from: '.retry(false)',
    to: '.retry(true)',
  },
  {
    id: 'M6 a superseded attempt still opens its account cache (early return dropped)',
    file: `${AUTH}/OnboardingGate.tsx`,
    from: '        if (!active) return;\n        const admitted =',
    to: '        const admitted =',
  },
  {
    id: 'M7 a superseded attempt still sets the screen after its device check',
    file: `${AUTH}/OnboardingGate.tsx`,
    from: "if (active) setLoad({ status: admitted ? 'offline_admitted' : 'error' });",
    to: "setLoad({ status: admitted ? 'offline_admitted' : 'error' });",
  },
  {
    id: 'M4 the gate waits for ever (no deadline)',
    file: `${AUTH}/OnboardingGate.tsx`,
    from: 'withDeadline(loadAccountSnapshot({ userId, emailVerified })).then(',
    to: 'loadAccountSnapshot({ userId, emailVerified }).then(',
  },
  {
    id: 'M5 the deadline is not a network failure (no status)',
    file: `${AUTH}/deadline.ts`,
    from: 'status: 0 as const,',
    to: 'status: 408 as never,',
  },
];

const sha = (text) => createHash('sha256').update(text).digest('hex');
let survived = 0;
for (const mutant of mutants) {
  const path = join(REPO, mutant.file);
  const original = readFileSync(path, 'utf8');
  if (original.split(mutant.from).length !== 2)
    throw new Error(`${mutant.id}: the text to break is not unique in ${mutant.file}`);
  const before = sha(original);
  writeFileSync(
    path,
    original.replace(mutant.from, () => mutant.to),
  );
  let result;
  try {
    result = spawnSync(
      'pnpm',
      [
        '--filter',
        '@fitlog/mobile',
        'exec',
        'jest',
        '--colors=false',
        '--coverage=false',
        ...SUITES.map((s) => s.replace('apps/mobile/', '')),
      ],
      { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
  } finally {
    writeFileSync(path, original);
  }
  const restored = sha(readFileSync(path, 'utf8')) === before;
  const text = `${result.stdout}\n${result.stderr}`;
  const failing = [...new Set([...text.matchAll(/^\s+● (.+)$/gm)].map((m) => m[1]))].filter(
    (n) => !n.startsWith('Test suite failed'),
  );
  const killed = result.status !== 0 && failing.length > 0;
  if (!killed) survived += 1;
  console.log(
    `\n### ${mutant.id}\nfile: ${mutant.file}\nresult: ${killed ? `KILLED by ${failing.length} test(s)` : 'SURVIVED'}; file restored byte for byte: ${restored}`,
  );
  failing.slice(0, 6).forEach((name) => console.log(`  - ${name}`));
  if (failing.length > 6) console.log(`  - ... and ${failing.length - 6} more`);
  if (!restored) throw new Error(`${mutant.file} was not restored`);
}
console.log(
  `\n${mutants.length} mutants, ${mutants.length - survived} killed, ${survived} survived`,
);
process.exit(survived ? 1 : 0);
