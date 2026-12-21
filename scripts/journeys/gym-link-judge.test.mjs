import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeLink } from './gym-link-judge.mjs';

// The judge of the gym-link journeys: it decides whether the phone runs of AC07 passed, so each way it can be wrong is pinned.
const USER = 'user-1';
const read = (over = {}) => ({
  userId: USER,
  memberLinkedTo: null,
  claimedBy: '',
  profile: { setup_step: 'units', onboarding_complete: true },
  ...over,
});

test('a linked member row and an invite claimed by the invitee pass a join, and an unlinked row fails it', () => {
  assert.deepEqual(
    judgeLink({ expectLinked: true }, read({ memberLinkedTo: USER, claimedBy: USER })),
    [],
  );
  assert.deepEqual(judgeLink({ expectLinked: true }, read()), [
    'the register row is not linked to the invitee',
    'the invite was not claimed by the invitee',
  ]);
  assert.match(
    judgeLink(
      { expectLinked: true },
      read({ memberLinkedTo: 'someone-else', claimedBy: USER }),
    ).join(),
    /not linked to the invitee/,
  );
  assert.match(
    judgeLink(
      { expectLinked: true },
      read({ memberLinkedTo: USER, claimedBy: 'someone-else' }),
    ).join(),
    /not claimed by the invitee/,
  );
});

test('a refusal or a decline fails when the row got linked or the invite was claimed', () => {
  assert.deepEqual(judgeLink({ expectLinked: false }, read()), []);
  assert.deepEqual(judgeLink({ expectLinked: false }, read({ memberLinkedTo: USER })), [
    'the register row was linked',
  ]);
  assert.deepEqual(judgeLink({ expectLinked: false }, read({ claimedBy: USER })), [
    'the invite was claimed',
  ]);
});

test('the personal account is untouched: onboarding stays complete and setup moves on only after a decline', () => {
  const advanced = read({ profile: { setup_step: 'experience', onboarding_complete: true } });
  assert.match(
    judgeLink({ expectLinked: false }, advanced).join(),
    /setup step changed to experience/,
  );
  assert.deepEqual(judgeLink({ expectLinked: false, setupMayAdvance: true }, advanced), []);
  const done = read({ profile: { setup_step: 'done', onboarding_complete: true } });
  assert.match(
    judgeLink({ expectLinked: false, setupMayAdvance: true }, done).join(),
    /changed to done/,
  );
  const lost = read({ profile: { setup_step: 'units', onboarding_complete: false } });
  assert.match(judgeLink({ expectLinked: false }, lost).join(), /lost the completed onboarding/);
  assert.match(
    judgeLink({ expectLinked: false }, read({ profile: undefined })).join(),
    /lost the completed onboarding/,
  );
});
