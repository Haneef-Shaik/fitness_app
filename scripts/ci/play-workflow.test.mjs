import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as guard from './workflow-guard.mjs';
import { REQUIRED_CHECKS } from './workflow-guard.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const play = read(guard.PLAY_PATH);
const whole = (text) =>
  guard
    .ciWorkflowProblems(
      (path) => (path === guard.PLAY_PATH ? text : read(path)),
      guard.listWorkflows(),
    )
    .join('\n');

test('the reviewed release workflow is admitted, and any edit to it is refused', () => {
  assert.equal(whole(play), '');
  assert.match(whole(play.replace('environment: play', 'environment: staging')), /not as reviewed/);
  assert.match(whole(`${play}\n`), /not as reviewed/);
  assert.deepEqual(guard.playWorkflowProblems(null), []);
});

test('it runs for main alone, never for a pull request, and takes no required check name', () => {
  assert.doesNotMatch(play, /pull_request|workflow_run/);
  assert.match(play, /if: github\.ref == 'refs\/heads\/main' && vars\.PLAY_RELEASE == 'on'/);
  for (const name of Object.keys(REQUIRED_CHECKS))
    assert.doesNotMatch(play, new RegExp(`^  ${name}:`, 'm'));
  assert.doesNotMatch(play, /: write/);
});

test('signing and store secrets reach the publishing step only', () => {
  const steps = play.split(/^      - /m).slice(1);
  const holding = steps.filter((step) => /secrets\.(?!EXPO_PUBLIC_REPORT_URL)/.test(step));
  assert.equal(holding.length, 1);
  assert.match(holding[0], /run: node scripts\/release\/publish\.mjs/);
});

test('a required workflow may not take the release queue', () => {
  const taken = (path) => read(path).replace(/group: ci-guard-/, 'group: play-release-');
  assert.match(
    guard.ciWorkflowProblems(taken, guard.listWorkflows()).join('\n'),
    /belongs to play-release\.yml/,
  );
});
