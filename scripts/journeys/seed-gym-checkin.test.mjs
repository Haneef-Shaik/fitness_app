import assert from 'node:assert/strict';
import test from 'node:test';
import { readVisits } from './seed-gym-checkin.mjs';

test('the server is read again until it holds the visits the journey expects, then once more is not needed', async () => {
  const answers = [[], [], [{ id: 1 }]];
  let reads = 0;
  const visits = await readVisits(async () => answers[reads++], {
    count: 1,
    waitMs: 60_000,
    sleep: async () => {},
  });
  assert.equal(visits.length, 1);
  assert.equal(reads, 3);
});

test('a visit that never arrives is read once the wait is over, so the judge reports it', async () => {
  let reads = 0;
  const visits = await readVisits(async () => (reads++, []), {
    count: 1,
    waitMs: 0,
    sleep: async () => {},
  });
  assert.deepEqual(visits, []);
  assert.equal(reads, 1);
});

test('a timing run that makes many check-ins reads the server once', async () => {
  let reads = 0;
  await readVisits(async () => (reads++, []), {
    count: null,
    waitMs: 60_000,
    sleep: async () => {},
  });
  assert.equal(reads, 1);
});
