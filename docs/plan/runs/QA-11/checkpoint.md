# QA-11 checkpoint (attempt 2, branch plan/qa-11-journey-suite-2)

## Done so far
- Merged attempt 1 (plan/qa-11-journey-suite, 00bf176d) into main aabf69cb; conflicts in package.json (kept both
  sides) and docs/evidence/devices.md (rewritten below).
- Box 2 code: `.github/workflows/journeys.yml` moved from scripts/journeys/ci/; guard admits it as optional,
  non-required (scripts/ci/journeys-workflow.mjs, tests scripts/ci/journeys-workflow.test.mjs, mutation record
  docs/evidence/QA-11/mutations-guard.txt, 25/25 killed). `node --test scripts/ci/*.test.mjs`: pass 77.
- x86_64: `build-apk.mjs --abi x86_64` builds a release APK locally (native-code x86_64 only, aapt2 package
  com.fitlog.app.journeys). It cannot run on this arm64 Mac, only build.
- API 31 image installed; AVD `fitlog-qa11-lowend` created (4 GB, 2 cores, 720x1600@280).

## Next
1. Journey run on API 34 emulator (fitlog-qa11, port 5750) from `pnpm journeys --serial emulator-5750 --build`
   at the final HEAD; fix flows if SC-1/MB-3 screen text changed.
2. Journey run on the low-end AVD (port 5750 again, one emulator at a time), `--apk` from run 1.
3. Break run (`--break ui` or `server`) once at the final HEAD.
4. devices.md; push branch; `gh auth status`; trigger workflow_dispatch; link run and artifact.
5. Reviews, handoff.
