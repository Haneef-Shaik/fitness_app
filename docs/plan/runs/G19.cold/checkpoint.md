# Checkpoint — G19.cold · attempt 1 · plan/g19-cold

**Done.** Implementation, three reviews plus a second security pass on the fixes, 55 mutation checks, release build of commit
`8d42c9a0`.

**Next.** Phone: 3-start smoke, then the 30-start G19T run; a few starts with an expired access token if time allows; evidence
README in `docs/evidence/G19.cold/`; `pnpm check`; handoff.

**To resume the phone run.** Replay: `node docs/evidence/G19.cold/tools/replay.mjs create|start <dir>` (ports 642xx, project
`fitlog_g19cold_replay`). Build: `node scripts/journeys/build-apk.mjs --out <dir> --key <publishable> --gym-pilot --checkin-probe
--startup-trace` with `JOURNEY_PORT_BLOCK=642 JOURNEY_PROJECT_ID=fitlog_g19cold_replay`. Run:
`zsh docs/evidence/G19.cold/tools/phone-run.sh <results> <replay dir> --apk <apk> --only G19T`.

**Surprising.** The goal asked for ports 656xx; ports stop at 65535 and the journey config refuses blocks above 654.
