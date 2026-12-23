# AP-10 checkpoint

Done: native setup (both libraries, one config plugin), migration 20270111090000 and verify-health-weight (8 checks,
mutation-checked), contract 0.33.0, sync planner/runner/adapters, K-09 screen, upkeep, en and hi copy, probe actions.

Next: full gates; device run on the OnePlus (disposable replay fitlog_ap10d_replay on 630xx, build with
docs/evidence/AP-10/build-probe-apk.mjs, adb reverse tcp:63031 tcp:63021); reviews; handoff.

Surprising: react-native-health-connect 6 needs RN 0.89, so 5.2.0; connect-client needs minSdk 26; Figma MCP refused
K-09 (Starter plan call limit); revoking a Health Connect permission is read by the app through getGrantedPermissions.
