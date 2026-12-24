import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gatewayChecksOff } from './function-gateway.mjs';

const WEBHOOK = '[functions.billing-webhook-v1]\nverify_jwt = false\n';
const only = ['functions.billing-webhook-v1'];
const after = (tail) => gatewayChecksOff(`${WEBHOOK}\n${tail}\n`);

test('a comment or a true setting adds nothing', () => {
  assert.deepEqual(
    after('# verify_jwt = false\n[functions.worker-v1]\nverify_jwt = true # on'),
    only,
  );
});

test('every way of switching the check off for another function is reported', () => {
  const ways = {
    'an indented table header': '  [functions.worker-v1]\n  verify_jwt = false',
    'a tab-indented header with a comment': '\t[functions.worker-v1] # why\nverify_jwt=false',
    'spaces inside the header': '[ functions.worker-v1 ]\nverify_jwt = false',
    'a second setting under one header': 'verify_jwt = false',
    'a dotted key': '[functions]\nworker-v1.verify_jwt = false',
    'an inline table': '[functions]\nworker-v1 = { verify_jwt = false }',
    'a quoted key': '[functions.worker-v1]\n"verify_jwt" = false',
  };
  for (const [way, tail] of Object.entries(ways))
    assert.notDeepEqual(after(tail), only, `${way} went unnoticed`);
});

test('the table named is the one the setting is under', () => {
  assert.deepEqual(after('  [functions.worker-v1]\n  verify_jwt = false'), [
    ...only,
    'functions.worker-v1',
  ]);
});
