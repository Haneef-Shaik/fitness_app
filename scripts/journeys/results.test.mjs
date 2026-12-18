import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exitCode, junitXml, runDirectory, summarize } from './results.mjs';

test('each run gets a folder under its UTC date, named by time and device label', () => {
  const at = new Date('2026-12-12T23:59:58.123Z');
  assert.equal(
    runDirectory('/r', at, 'phone-CPH2381-android14'),
    '/r/2026-12-12/235958Z-phone-CPH2381-android14',
  );
  assert.throws(() => runDirectory('/r', at, '../escape'), /label/);
});

const pass = {
  id: 'AC01',
  title: 'AC01 t',
  flows: [{ flow: 'a.yaml', status: 0 }],
  problems: [],
  ms: 10,
};
const uiFail = { ...pass, id: 'AC14', flows: [{ flow: 'b.yaml', status: 1 }] };
const serverFail = { ...pass, id: 'AC14', problems: ['expected exactly 2 sets, found 3'] };

test('a journey passes only when every flow exits 0 and the server check finds nothing', () => {
  assert.deepEqual(summarize([pass]).failed, []);
  assert.deepEqual(summarize([pass, uiFail]).failed, ['AC14']);
  assert.deepEqual(summarize([pass, serverFail]).failed, ['AC14']);
  assert.deepEqual(
    summarize([{ ...pass, flows: [] }]).failed,
    ['AC01'],
    'a journey with no flow run fails',
  );
  assert.deepEqual(summarize([{ ...pass, error: 'adb gone' }]).failed, ['AC01']);
});

test('the exit code is 0 only when every requested journey ran and passed', () => {
  assert.equal(exitCode(summarize([pass]), ['AC01']), 0);
  assert.equal(exitCode(summarize([pass, serverFail]), ['AC01', 'AC14']), 1);
  assert.equal(
    exitCode(summarize([pass]), ['AC01', 'AC14']),
    1,
    'a journey that never ran fails the suite',
  );
  assert.equal(exitCode(summarize([]), []), 1, 'an empty suite never passes');
});

test('the JUnit report lists each journey, its failures and escapes text', () => {
  const xml = junitXml(summarize([pass, { ...serverFail, problems: ['a <b> & "c"'] }]));
  assert.match(xml, /<testsuite name="FitLog journeys" tests="2" failures="1"/);
  assert.match(xml, /<testcase name="AC01 t" classname="journeys"/);
  assert.match(xml, /a &lt;b&gt; &amp; &quot;c&quot;/);
});
