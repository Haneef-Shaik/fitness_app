# Verdict G18.app attempt 1: PASS (verifier, 21 Dec 2026)

Branch plan/g18-app at 8c569878a72a787b3087f58602643ddc3215015e.

Box 1 (AC07, Android release, English and Hindi): I built a --gym-pilot release APK from the final HEAD (commit 8c569878, dirty false,
com.fitlog.app.journeys) on a disposable replay on 647xx and ran on the OnePlus CPH2381 under the phone lock.
- G18E (English) and G18H (Hindi): passed, exit of the journeys judged by the server end state (summary.json, build sha 45a846fa...).
- The replay folder was then deleted by another process sharing the scratchpad (G18D/G18W/G18M failed with ENOENT, no flow ran), so I rebuilt the same
  HEAD (sha ed79c551...) and re-ran G18D (decline), G18W (wrong phone), G18M (minor): 3 passed, 0 failed, exit 0.
- Implementer's G18M failure in run-1 confirmed as a harness fault: junit.xml says "the replay has no test number left for this journey / no flow ran", 1.1 s.
- The edits after 3850a81e (gym-link-api offline mapping, ReceiptScreen) are therefore covered by journeys on the HEAD build.

Box 2: gate-gym-invite.test.tsx, join-flow.test.tsx, no-fitness-sharing.test.ts, gym-permissions.test.tsx; G18D on phone (server: unlinked, invite unclaimed, setup continues).
Box 3: gym-permissions.test.tsx (English, Hindi, both themes, 200% text) plus phone captures in light theme (English and Hindi, I viewed the Hindi one). Both-theme
screen test plus a light capture meets "screen test and capture"; docs/23 has no rule demanding both appearances.
Box 4: h1-member-screens.test.tsx, 21 tests. Mutation checks I ran in a scratch copy (worktree untouched): member record renders notes/tags/external_id -> 2 failures;
ReceiptScreen prints the reason to a member -> 1 failure; FreezeScreen staffText=true -> 2 failures. No member-facing screen reads gym_members; loadGymAccess,
WorkspaceScreen use gym_workspaces_v1, the card uses my_gym_card_v1.

Gates: pnpm install --frozen-lockfile && pnpm check exit 0 (301 suites, 5353 tests, coverage 89.76/86.13/84.19/91.13 against the new floor 88/84/82/89, ratchet verified, plan
build ok); pnpm journeys:test 273/273; native export exit 0. Backend: no supabase/, packages/domain or scripts/backend change; data/gym-link-api.ts is a client file; the
handoff says "not run"; I did not run backend:test either, because the caller's hard rule forbids touching the shared 55321 stack that those suites drive. Marked not-run; it does not block an S5 app goal with no server change.

Non-blocking findings: (1) after a successful claim, a failed or slow access re-read gives no "you joined" message (GymJoinScreen, OnboardingGate); state is correct and
re-entry is safe, so it does not block AC07. (2) H1 join-preview test plants no sentinel in the lookup response (vacuous by construction; the lookup returns a gym name only).
(3) D19 reversal (linked-only member skips setup) is recorded in the handoff decisions, staff-skip.ts comments and tests, and is what PRD AC07 states; the tracker decision-log row
is for the coordinator at merge. (4) the linked-only skip is not pilot-gated (low). (5) secrets scan: the only hits are the synthetic replay test numbers 9160000001xx (public fixture numbers), no key, token or invite code; the evidence README's "no file contains them" is only slightly loose about those fixture numbers. (6) the English HEAD-run folder from my first run was lost when another process deleted the shared scratchpad dir; the English HEAD pass rests on summary.json (flows 0, no problems); surviving files copied to the scratchpad folder g18vfy-a1-9d3/results-run1-en-hi (Hindi captures included). Ledger: AC07 and AC13 list G23 after G18.app, so the rows correctly stay open. Visits and members routes are staff-scoped, so the remaining gym_members reads (listMembers, GymVisitsScreen) are staff only.

Cleanup: replay fitlog_g18verify_replay stopped (no containers, volumes, networks left), phone lock released, com.fitlog.app.journeys uninstalled. Shared 55321 stack untouched.
