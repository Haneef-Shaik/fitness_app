// The bug loop's own tests (docs/operations/BUG-LOOP.md) need Node alone, so the required "ci-guard" job runs them from here.
import '../feedback/apps-script.test.mjs';
import '../release/release.test.mjs';
import '../staging/build-aab.test.mjs';
