# QA-3.rest verdict, attempt 2: fail (20 Dec 2026)

Held (re-run by the verifier): pnpm check, native export, 450/450 node tests, check-auth-config, six replay
suites on its own replay (635xx), mutant D (lease guard) and the contrast/operator-link mutants. Box 1 and
box 3 met (attempt-1 point 1 fixed). TalkBack accepted by owner decision 20 Dec; not driven. Phone
re-runs were not possible: the phone was locked.

Not met (boxes 2 and 4):
1. **Logger contrast is wrong.** `phone/h1-logger-contrast/CL/contrast-Logger.png`: the focused reps value
   "5" is dark glyph rgb(56,56,51) on the olive selection highlight rgb(85,109,0), 2.0:1. The app sets
   `selectTextOnFocus` and `selectionColor=primary` (`SetPad.tsx:197-198`), so a member sees it whenever
   reps or weight is tapped. The measurer took the card colour around the highlight as the text colour
   and logged 5.04:1, so "none under AA" in a11y-audit.md and the README is false. Fix the app (selected
   value at least 4.5:1, or 3:1 as large text) with a test, or record an accepted finding with a reason;
   fix the measurer to read the glyph pixels (unit test with a highlight smaller than the node); re-run CL
   on a clean build of final HEAD under the wrapper so h1 has summary.json, junit.xml, device-settings.log.
2. **RL run predates its guard.** The committed RL run (05:16Z) predates the `am start ... Error` guard
   (43abd24c, 06:03Z); re-run RL on final HEAD and show "Starting: Intent" and no Error. List the
   generate_link to PKCE substitution under "Findings from this pass" as an accepted finding citing
   `auth-callback.ts` and QA-1 F-1.
3. **README/evidence hygiene.** `replay/verify-worker-crash.txt` is stale (2 checks, 374b2abf): regenerate
   from the 4-check suite. README f8/f9 paths omit their dated subfolders. Audit tables are per screen,
   not lowest first; TalkBack and Live logger rows sit outside their tables. Handoff "Decisions forced"
   still says TalkBack owner yes; README labels double-tap.mjs "TalkBack driving"; remove
   talkback-restore.mjs/double-tap.mjs and the `talkback` DS_MODES mention, or say plainly they remain.
