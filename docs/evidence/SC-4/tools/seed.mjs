// SC-4 evidence: create ONE clearly named, disposable member on the LOCAL stack, through auth and the API only.
//   node docs/evidence/SC-4/tools/seed.mjs <credentials file>
// Derived from docs/evidence/MS-2/seed-users.mjs (member only). The credentials file (mode 0600) is the input of
// cleanup.mjs. No schema, policy, function or grant is touched; nothing here starts or stops the stack.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const out = process.argv[2];
assert.ok(out, 'usage: node seed.mjs <credentials file>');
// The file holds a plaintext password: keep it out of the repository checkout (use the scratchpad or /private/tmp).
assert.ok(
  !resolve(out).startsWith(`${process.cwd()}${sep}`),
  'write the credentials file outside the repository',
);
const config = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
assert.equal(config.API_URL, 'http://127.0.0.1:55321', 'Local stack only');

async function call(path, { method = 'GET', body, token, admin = false } = {}) {
  const response = await fetch(config.API_URL + path, {
    method,
    headers: {
      apikey: admin ? config.SECRET_KEY : config.PUBLISHABLE_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { ok: response.ok, status: response.status, data: text ? JSON.parse(text) : null };
}
const run = randomUUID().slice(0, 8);
const email = `sc4-evidence-member-${run}@example.invalid`;
// Letters and digits only: the driver types it through `adb input text`.
const password = randomUUID().replaceAll('-', '') + 'aA1';
const record = { run, users: { member: { id: null, email, password } } };
const save = () => {
  writeFileSync(out, JSON.stringify(record), { mode: 0o600 });
  chmodSync(out, 0o600);
};
const created = await call('/auth/v1/admin/users', {
  method: 'POST',
  admin: true,
  body: { email, password, email_confirm: true },
});
assert.equal(created.ok, true, 'create member');
record.users.member.id = created.data.id;
save();
const login = await call('/auth/v1/token?grant_type=password', {
  method: 'POST',
  body: { email, password },
});
assert.equal(login.ok, true, 'login member');
const onboarded = await call('/rest/v1/rpc/complete_onboarding', {
  method: 'POST',
  token: login.data.access_token,
  body: {
    p_name: 'SC4 Evidence Member',
    p_dob: '1995-01-01',
    p_timezone: 'Asia/Kolkata',
    p_locale: 'en',
    p_terms: 'sc4-evidence',
    p_privacy: 'sc4-evidence',
  },
});
assert.equal(onboarded.ok, true, `onboard member: ${JSON.stringify(onboarded.data)}`);
console.log(`seeded run ${run}: 1 member (${email}), credentials in ${out}`);
