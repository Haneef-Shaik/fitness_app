import { createHash } from 'node:crypto';

// The Play release workflow (docs/operations/BUG-LOOP.md) is the third optional, non-required workflow the guard admits. It
// signs the app and publishes it to testers, so it is held whole: any edit to it, however small, needs the new digest here,
// in the same reviewed change. After an intended edit, run
//   node -e "import('./scripts/ci/play-workflow.mjs').then((g) => console.log(g.digest(require('fs').readFileSync(g.PLAY_PATH,'utf8'))))"

export const PLAY_PATH = '.github/workflows/play-release.yml';
export const PLAY_SHA256 = 'e379a9772e29d932b672891eb670951b3cdf4b4e4a195519ab8a71c11975c766';

export const digest = (text) => createHash('sha256').update(text).digest('hex');

/** Empty when play-release.yml is exactly as reviewed, or absent, since it is optional. */
export function playWorkflowProblems(text) {
  return text === null || digest(text) === PLAY_SHA256
    ? []
    : [
        `${PLAY_PATH} is not as reviewed: check the edit, then update PLAY_SHA256 in scripts/ci/play-workflow.mjs`,
      ];
}
