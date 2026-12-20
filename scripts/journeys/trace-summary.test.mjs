import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summariseTrace } from './trace-summary.mjs';

const START = (epoch) =>
  `${epoch} 1234 1300 I ActivityTaskManager: START u0 {act=android.intent.action.MAIN cat=[android.intent.category.LAUNCHER] flg=0x10200000 cmp=com.fitlog.app.journeys/com.fitlog.app.MainActivity} with LAUNCH_SINGLE_TASK from uid 2000`;
const MARK = (epoch, stage, since, wall) =>
  `${epoch} 5678 5700 I ReactNativeJS: FLTRACE ${stage} ${since} ${wall}`;

test('each stage is the phone clock at its mark minus the clock at the launch that began the run', () => {
  const log = [
    START('1000.000'),
    MARK('1000.900', 'layout-module', 0, 1_000_900),
    MARK('1002.300', 'splash-hide', 1400, 1_002_300),
    MARK('1004.000', 'today-committed', 3100, 1_004_000),
    START('1010.000'),
    MARK('1010.800', 'layout-module', 0, 1_010_800),
    MARK('1012.500', 'splash-hide', 1700, 1_012_500),
    MARK('1013.900', 'today-committed', 3100, 1_013_900),
  ].join('\n');
  const out = summariseTrace(log);
  assert.equal(out.runs.length, 2);
  assert.deepEqual(out.runs[0].stages, {
    'layout-module': 900,
    'splash-hide': 2300,
    'today-committed': 4000,
  });
  assert.equal(out.runs[1].stages['today-committed'], 3900);
  assert.deepEqual(out.median['splash-hide'], 2400);
  assert.deepEqual(out.order, ['layout-module', 'splash-hide', 'today-committed']);
});

test('marks before the first launch, other apps and unreadable lines are ignored', () => {
  const log = [
    MARK('999.000', 'layout-module', 0, 999_000),
    'garbage',
    `1000.000 1 1 I ActivityTaskManager: START u0 {cmp=com.android.settings/.Settings}`,
    START('1001.000'),
    MARK('1001.500', 'layout-module', 0, 1_001_500),
  ].join('\n');
  const out = summariseTrace(log);
  assert.equal(out.runs.length, 1);
  assert.deepEqual(out.runs[0].stages, { 'layout-module': 500 });
});

test('a stage missing from a run is left out of that run and of its median', () => {
  const log = [
    START('1.000'),
    MARK('1.500', 'a', 0, 1500),
    START('11.000'),
    MARK('11.400', 'a', 0, 11_400),
    MARK('12.000', 'b', 600, 12_000),
  ].join('\n');
  const out = summariseTrace(log);
  assert.deepEqual(out.median, { a: 450, b: 1000 });
});
