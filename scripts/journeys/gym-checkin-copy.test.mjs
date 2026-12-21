import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REPO_ROOT } from '../backend/local-stack.mjs';
import { CHECKIN_WORDS } from './gym-checkin-copy.mjs';

const copy = readFileSync(join(REPO_ROOT, 'apps/mobile/src/lib/i18n/gym-visit-copy.ts'), 'utf8');
const english = copy.slice(0, copy.indexOf('export const gymVisitHi'));
const probe = readFileSync(
  join(REPO_ROOT, 'apps/mobile/src/features/gym/checkin/checkin-probe.ts'),
  'utf8',
);
const valueOf = (key) =>
  new RegExp(`^\\s+${key}:\\s*\\n?\\s*'((?:[^'\\\\]|\\\\.)*)'`, 'm').exec(english)?.[1];

test('each English word the check-in flows select on is the app text', () => {
  assert.equal(CHECKIN_WORDS.T_CARD_CHECKIN, valueOf('cardCheckIn'));
  assert.equal(CHECKIN_WORDS.T_CHECKIN_SAVED, valueOf('checkinSavedTitle'));
  assert.equal(CHECKIN_WORDS.T_CHECKIN_RESULT.split('|')[0], valueOf('checkinSavedTitle'));
  assert.equal(
    CHECKIN_WORDS.T_CHECKIN_RESULT.split('|')[1],
    `${valueOf('checkinSentTitle').replace('{gym}', '').trimEnd()}.*`,
  );
  assert.equal(CHECKIN_WORDS.T_PENDING_STANDING, valueOf('visitStandingPending'));
});

test('the probe words are the ones the probe build draws', () => {
  assert.ok(probe.includes(`field: '${CHECKIN_WORDS.T_PROBE_FIELD}'`));
  assert.ok(probe.includes(`button: '${CHECKIN_WORDS.T_PROBE_BUTTON}'`));
});
