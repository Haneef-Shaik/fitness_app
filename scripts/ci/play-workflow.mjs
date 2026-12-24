import { createHash } from 'node:crypto';

// The Play release workflow (docs/operations/BUG-LOOP.md) is the third optional, non-required workflow the guard admits. It
// signs the app and publishes it to testers, so it is held whole: any edit to it, however small, needs the new digest here,
// in the same reviewed change. After an intended edit, run
//   node -e "import('./scripts/ci/play-workflow.mjs').then((g) => console.log(g.digest(require('fs').readFileSync(g.PLAY_PATH,'utf8'))))"

export const PLAY_PATH = '.github/workflows/play-release.yml';
export const PLAY_SHA256 = '93b86c0e20a08bdaa4f8f64b17459fb10a957a3e2f549a3fdc1baca41f1fe904';

export const digest = (text) => createHash('sha256').update(text).digest('hex');

/** Empty when play-release.yml is exactly as reviewed, or absent, since it is optional. */
export function playWorkflowProblems(text) {
  return text === null || digest(text) === PLAY_SHA256
    ? []
    : [
        `${PLAY_PATH} is not as reviewed: check the edit, then update PLAY_SHA256 in scripts/ci/play-workflow.mjs`,
      ];
}
