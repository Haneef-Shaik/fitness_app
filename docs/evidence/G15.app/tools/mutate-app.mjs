import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Guard mutation checks for G15.app's phone code: each breaks one guard, runs the tests that must notice, and puts the file
// back byte for byte. The AC44 database mutations are in scripts/backend/mutate-g15.mjs.
//   node docs/evidence/G15.app/tools/mutate-app.mjs

const APP = new URL('../../../../apps/mobile/', import.meta.url).pathname;
const PRO = 'src/features/pro';
const AI = 'src/features/food/ai';
const SCREEN = `${PRO}/__tests__/pro-screen`;
const BUY = `${PRO}/__tests__/purchase`;
const GATES = `${AI}/__tests__/ai-entry-points`;
const DATA = 'src/data/__tests__/pro';
const m = (name, file, from, to, test) => ({ name, file, from, to, test });

const MUTATIONS = [
  m(
    'an-old-purchase-clears-the-mark',
    `${PRO}/purchase.ts`,
    "['verifying', 'pending', 'conflict', 'refused', 'none']",
    "['none', 'pending', 'conflict', 'refused', 'verifying']",
    BUY,
  ),
  m(
    'a-failure-after-buying-is-forgotten',
    `${PRO}/purchase.ts`,
    "return { mark: DEFINITE[code] ?? 'verifying', status: null };",
    "return { mark: DEFINITE[code] ?? 'none', status: null };",
    BUY,
  ),
  m(
    'finished-before-pro',
    `${PRO}/purchase.ts`,
    'if (!entitled) return { mark, status };',
    'void entitled;',
    BUY,
  ),
  m(
    'a-pending-account-is-not-finished',
    `${PRO}/purchase.ts`,
    'if (!entitled) return { mark, status };',
    'if (!entitled || pending) return { mark, status };',
    BUY,
  ),
  m(
    'restore-trusts-a-trailing-store',
    `${PRO}/use-pro.ts`,
    "const fresh = mark === 'verifying' || mark === 'pending';",
    'const fresh = false;',
    SCREEN,
  ),
  m(
    'check-again-trusts-a-trailing-store',
    `${PRO}/use-pro.ts`,
    'if (billing) await apply(await reconcile(client, billing, true));',
    'if (billing) await apply(await reconcile(client, billing, false));',
    SCREEN,
  ),
  m('two-store-actions-at-once', `${PRO}/use-pro.ts`, 'if (running.current) return;', '', SCREEN),
  m(
    'no-mark-before-the-store-sheet',
    `${PRO}/use-pro.ts`,
    "await persist('verifying');",
    '',
    SCREEN,
  ),
  m('an-older-read-wins', `${PRO}/use-pro.ts`, 'if (mine !== turn.current) return;', '', SCREEN),
  m(
    'the-paywall-counts-each-return',
    `${PRO}/ProScreen.tsx`,
    '{sawPaywall && <PaywallOpened',
    "{view.kind === 'offer' && <PaywallOpened",
    SCREEN,
  ),
  m(
    'the-paywall-is-not-recorded',
    `${PRO}/ProScreen.tsx`,
    "useScreenEvent('paywall_opened', userId);",
    'void userId;',
    SCREEN,
  ),
  m(
    'pro-is-offered-a-purchase',
    `${PRO}/model.ts`,
    "if (entitled) return { kind: 'manage', status };",
    '',
    `${PRO}/__tests__/model`,
  ),
  m(
    'a-verifying-account-is-offered',
    `${PRO}/model.ts`,
    "mark === 'refused' || mark === 'verifying'",
    "mark === 'refused'",
    SCREEN,
  ),
  m(
    'another-accounts-session-sends-it',
    'src/data/pro.ts',
    "if (session?.user.id !== userId) throw { code: 'UNAUTHORIZED' };",
    "if (!session) throw { code: 'UNAUTHORIZED' };",
    DATA,
  ),
  m(
    'any-link-is-a-store-page',
    `${PRO}/store-link.ts`,
    'if (!isStorePage(url)) return false;',
    '',
    `${PRO}/__tests__/store-link`,
  ),
  m(
    'the-gate-ignores-the-plan',
    `${AI}/AiGate.tsx`,
    'if (!status.entitled) {',
    'if (false) {',
    GATES,
  ),
  m(
    'the-gate-ignores-permission',
    `${AI}/AiGate.tsx`,
    'if (!status.consented) {',
    'if (false) {',
    GATES,
  ),
  m(
    'the-gate-opens-while-loading',
    `${AI}/AiGate.tsx`,
    '<StatePanel kind="loading" title={t(\'foodAiLoading\')} secondaryAction={manual} />',
    '<>{children}</>',
    GATES,
  ),
  m(
    'the-gate-is-not-read-again',
    `${AI}/AiGate.tsx`,
    'useRefocus(reload);',
    'void useRefocus;',
    GATES,
  ),
  m(
    'try-again-is-ungated',
    `${AI}/FoodAiAnalysisScreen.tsx`,
    "<AiGate key={gate} onManual={manual}>\n          <AppButton label={t('foodAiRetry')} loading={busy} onPress={() => void retry()} />\n          <AppButton label={t('foodAiManual')} variant=\"secondary\" onPress={manual} />\n        </AiGate>",
    "<>\n          <AppButton label={t('foodAiRetry')} loading={busy} onPress={() => void retry()} />\n        </>",
    GATES,
  ),
  m(
    'a-retry-refusal-leaves-it-open',
    `${AI}/FoodAiAnalysisScreen.tsx`,
    "if (code === 'consent_required' || code === 'pro_required') setGate",
    "if (code === 'consent_required') setGate",
    GATES,
  ),
  m(
    'a-describe-refusal-leaves-it-open',
    `${AI}/FoodAiDescribeScreen.tsx`,
    "if (code === 'consent_required' || code === 'pro_required') setGate",
    "if (code === 'consent_required') setGate",
    GATES,
  ),
  m(
    'a-photo-refusal-leaves-it-open',
    `${AI}/FoodAiPhotoScreen.tsx`,
    "if (code === 'consent_required' || code === 'pro_required') setGate",
    "if (code === 'consent_required') setGate",
    GATES,
  ),
  m(
    'permission-screen-has-no-paywall',
    'src/features/settings/AiPermissionScreen.tsx',
    "<AppButton label={t('proSee')} onPress={() => router.push('/pro')} />",
    '',
    GATES,
  ),
  m(
    'permission-screen-is-not-read-again',
    'src/features/settings/AiPermissionScreen.tsx',
    'useRefocus(remote.reload);',
    'void useRefocus;',
    GATES,
  ),
];

let missed = 0;
const only = process.argv.slice(2);
for (const { name, file, from, to, test } of MUTATIONS.filter(
  (x) => !only.length || only.includes(x.name),
)) {
  const path = join(APP, file);
  const before = readFileSync(path, 'utf8');
  if (before.split(from).length !== 2)
    throw new Error(`${name}: the text is not in ${file} exactly once`);
  try {
    writeFileSync(
      path,
      before.replace(from, () => to),
    );
    const out = spawnSync('npx', ['jest', test, '--silent', '--ci'], {
      cwd: APP,
      encoding: 'utf8',
    });
    const lines = `${out.stdout}${out.stderr}`.split('\n');
    const failed = lines.find((line) => line.trim().startsWith('●'));
    const tally = lines.find((line) => line.startsWith('Tests:'));
    if (out.status === 0) missed += 1;
    console.log(
      out.status === 0
        ? `MISSED  ${name}`
        : `CAUGHT  ${name}: ${failed?.trim()} [${tally?.replace(/\s+/g, ' ')}]`,
    );
  } finally {
    writeFileSync(path, before);
  }
}
console.log(missed ? `${missed} mutation(s) missed` : 'every mutation caught; files restored');
process.exitCode = missed ? 1 : 0;
