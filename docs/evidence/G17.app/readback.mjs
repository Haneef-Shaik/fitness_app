// G17.app evidence: read back payments and receipts for one member from the G17.app replay (service role, replay only).
//   REPLAY_DIR=<replay directory> node docs/evidence/G17.app/readback.mjs <credentials file> <member number 1..12>
// Prints one line per payment and per receipt, then the counts. Used for the AC37 device journey.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [credsFile, number] = process.argv.slice(2);
assert.ok(
  credsFile && number && process.env.REPLAY_DIR,
  'usage: REPLAY_DIR=<dir> node readback.mjs <credentials file> <member number>',
);
const creds = JSON.parse(readFileSync(credsFile, 'utf8'));
const config = JSON.parse(
  execFileSync(
    'pnpm',
    ['exec', 'supabase', 'status', '-o', 'json', '--workdir', process.env.REPLAY_DIR],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  ),
);
assert.equal(config.API_URL, 'http://127.0.0.1:59021', 'The G17.app replay only');
const get = async (path) => {
  const response = await fetch(config.API_URL + path, {
    headers: { apikey: config.SECRET_KEY, Authorization: `Bearer ${config.SECRET_KEY}` },
  });
  assert.ok(response.ok, `${path}: ${response.status}`);
  return response.json();
};
const memberId = creds.memberIds[number];
const gym = creds.gymId;
const payments = await get(
  `/rest/v1/gym_payments?gym_id=eq.${gym}&member_id=eq.${memberId}&select=*&order=created_at`,
);
const receipts = await get(`/rest/v1/gym_receipts?gym_id=eq.${gym}&select=*&order=issued_at`);
const paymentIds = new Set(payments.map((p) => p.id));
const mine = receipts.filter((r) => paymentIds.has(r.payment_id));
for (const p of payments)
  console.log('payment', p.id, p.amount_paise, p.method, p.received_at ?? '', p.reference ?? '');
for (const r of mine)
  console.log('receipt', r.id, r.payment_id, r.number ?? r.receipt_number ?? '', r.issued_at);
console.log(`member ${number}: ${payments.length} payment row(s), ${mine.length} receipt row(s)`);
