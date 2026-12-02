# MB-1 mutation checks (attempt 2)

Every database mutation ran on the disposable replay project `fitlog_mb1_replay` (API 127.0.0.1:56421, a copy of
`supabase/` with its own project_id and 564xx ports), never on the shared 55321 stack. Each guard was broken, the named
test failed, the guard was restored, and the test passed again. Machine paths are elided.

## Box 4 · AC16

| Guard | Broken how | Failing test (output) | Restored |
|---|---|---|---|
| SQL local day is not assumed to be 24 hours | `private.local_day_bounds` replaced on the replay with `start + interval '24 hours'` | `node scripts/backend/verify-ac16.mjs <replay> http://127.0.0.1:56421` → `AC16 fixture failed in SQL: new-york-spring-forward: ["2026-03-08 05:00:00+00","2026-03-09 05:00:00+00"), expected [2026-03-08T05:00:00Z,2026-03-09T04:00:00Z) of 1380 minutes; new-york-fall-back: …; london-spring-forward: …` | migration body re-applied → `AC16 SQL check passed …` |
| TS lb → kg factor is exactly 0.45359237 | `units.ts` factor set to 0.4536 | `not ok 1 - AC16 conversions store canonical values and keep the entered value and unit` (`'lb-to-kg-100: canonical 45.36, expected 45.359237'`), `not ok 2 - AC16 canonical values convert to the display unit …` | reverted → `# pass 8`, `# fail 0` |
