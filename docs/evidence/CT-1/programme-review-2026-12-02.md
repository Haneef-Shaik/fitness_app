# CT-1 · Content review of the three starter programmes, 2 December 2026

Card box 2: "Three starter programmes with prescriptions exist, with the reviewer and date recorded in
`docs/evidence/CT-1/`."

| Field | Value |
|---|---|
| Reviewer | **Claude content reviewer, independent sub-agent, under AUTH-01** |
| Date | **2026-12-02** |
| Kind | Documented technical content review: prescriptions, progression, suitability for beginners, and the instructions of every exercise the programmes reference |
| Independence | Fresh sub-agent (agent id `afde2ee8dc1f89e68`). It read only `content/programmes/starter-programmes.json` and `content/exercises/*.json`. It was told not to read `docs/`, so it did not see the 27 October self-review or the 1 November source reviews. It made no edits |
| Content reviewed | Content version `2026-10-27.1` (the version before this review) |
| Content after dispositions | Content version `2026-12-02.1` |

**This is not a human review, and not a qualified coaching, clinical or medical review.** The reviewer
said so itself: "I'm a technical content reviewer, not a qualified coach or clinician." The qualified human
read-through is OW-13, and each programme still records `review.qualified = { status: pending, gate: OW-13 }`.
Legal and licence evidence is QA-5/DEC-16. Neither is claimed here.

Each programme's `review.technical` in `content/programmes/starter-programmes.json` now has a second entry
with this reviewer, this date, and a pointer to this file. The first entry, the 27 October self-review, is
kept. The test `catalogue.test.mjs` › "box 2: every starter programme records the independent content
review of 2026-12-02…" checks both the entry and this file.

## Checks the reviewer found passing

- All 43 referenced slugs exist.
- Every timed item (plank, side plank) has `durationSeconds`, and no other item has one.
- Every prescription is within PRD §6.2 bounds.
- Rest days:
  - Full body: Monday, Wednesday, Friday.
  - Upper/lower: Monday, Tuesday, Thursday, Friday, alternating upper and lower.
  - Home: Tuesday, Thursday, Saturday.
- No user-facing text reads as a health claim.

## Findings and dispositions

Severities are the reviewer's: high means it could plausibly cause injury or makes the programme
unusable; medium means it materially weakens the programme; low is polish. "Fixed" means the change is in
this branch, and content version `2026-12-02.1` validates (`node scripts/content/build-seed.mjs check`).

Revised exercise records keep `version` 1. None has ever been seeded, so the seed's drift guard has no stored
row to compare. Their provenance `sourceVersion` moves to `2026-12-02`, which is registered in
`content/catalogue.json`.

The claim-term guard (`CLAIM_TERMS` in `catalogue.mjs`) forbids words such as "safe…" and "pain…", so some
suggested wording was adjusted. For example, the reviewer's "safety arms" became "catch arms" and "catch
pins".

| ID | Sev. | Finding (short) | Disposition |
|---|---|---|---|
| F1 | high | `barbell-bench-press` and `barbell-back-squat`: no catch arms or pins, no grip or unrack cue; squat line "between your hips and heels" garbled | **Fixed.** Bench: catch arms just below chest height or a spotter, grip slightly wider than shoulders, lift out of the rack. Squat: catch pins just below the lowest point, "sit down between your heels" |
| F2 | high | `barbell-deadlift`: no flat-back or get-down-to-the-bar cue | **Fixed.** Hips back and knees bent to grip, back flat, shins close to the bar; lower by pushing the hips back |
| F3 | medium | `dumbbell-romanian-deadlift`, `barbell-romanian-deadlift`: no flat-back cue; barbell version says nothing about getting the bar to hip height | **Fixed.** Both say "keeping your back flat" and "stop before your back starts to round". The barbell version starts from a rack at mid-thigh height |
| F4 | medium | `machine-leg-press`: no depth limit, no re-engaging the stops | **Fixed.** Knees to about a right angle, or only as far as the hips and lower back stay on the pad; re-engage the stops |
| F5 | medium | No warm-up guidance and no stop-if-it-hurts line on any day | **Fixed.** Every day's `notes` begins "Start with five minutes of easy movement, then do one or two light sets of the first exercise. If an exercise hurts, stop it and skip it for today." Upper/lower's description adds "build up to your working weight on each barbell lift with two or three lighter sets". Test: "starter days carry warm-up and stop guidance…" |
| F6 | medium | The progression rule misfires for timed holds (reps 1/1), for the assisted pull-up (adding load makes it easier) and for bodyweight items | **Fixed.** Descriptions add "add 5 to 10 seconds once every hold feels steady" (full body, home), "on the assisted pull-up, use a little less assistance instead" (upper/lower) and "or move to a harder variation" (full body). The reps-in-reserve cue is in the full-body description. The upper/lower description has no room for it within the 600-character limit; left at that |
| F7 | medium | Home day 1: `push-up` 3×6–15 is too hard for many untrained adults | **Fixed.** Replaced with `incline-push-up` 3×8–15, rest 90 s. The home programme now names a bench |
| F8 | medium | Home day 3: `pike-push-up` is advanced; its instruction has no stopping point | **Fixed.** Item replaced with `dumbbell-single-arm-shoulder-press` 3×8–12, rest 60 s. The pike push-up instruction now stops "just above the floor, between your hands" |
| F9 | medium | Upper/lower opens with heavy barbell lifts and does not say who it is for | **Fixed.** Description: "It is for people who can already squat, bench press and deadlift with a barbell with consistent form; if these lifts are new to you, start with Full body, three days." Test: "…introductory programmes leave out the moves the content review flagged…" |
| F10 | low | Home: push/pull imbalance, with no pull on day 3 | **Fixed.** Day 3 adds `dumbbell-bent-over-row` 3×10–15, rest 60 s, and drops `dumbbell-curl`, as the reviewer suggested. The prescription count stays at 56 |
| F11 | low | Home description says "a pair of dumbbells" but also "move to heavier dumbbells"; the one-arm row needs a bench | **Fixed.** "Adjustable dumbbells or a few pairs of different weights, and a sturdy flat bench" |
| F12 | low | Upper/lower: barbell bent-over row on Monday, then squat and Romanian deadlift on Tuesday, loads the lower back on consecutive days | **Fixed.** Day 1's `barbell-bent-over-row` 4×6–10 is now `dumbbell-chest-supported-row` 4×8–12, rest 120 s |
| F13 | low | Upper/lower: chest volume light (7 sets a week) | **Fixed.** `dumbbell-incline-bench-press` goes from 3 to 4 sets |
| F14 | low | `dumbbell-bench-press`, `dumbbell-floor-press`: no cue for getting the dumbbells into position | **Fixed.** Both now start seated with the dumbbells on the thighs, then lie back |
| F15 | low | Side plank: unclear whether 30 s is per side; no easier option | **Fixed in the day notes.** "Hold the side plank for up to 30 seconds on each side; shorter holds are fine at first." Plank days add "Shorter plank holds are fine at first." Persisting per-side semantics in the prescription snapshot is MB-2's (review M2) |
| F16 | low | Home day 3: standing `dumbbell-overhead-triceps-extension` is awkward for novices | **Fixed.** Replaced with `dumbbell-lying-triceps-extension` at the same prescription, 2×10–15, rest 60 s |
| F17 | low | Starting-load guidance missing from two descriptions; dumbbell jumps can be too big | **Fixed.** The home description has the starting-load sentence and "if that is too big a jump, add a repetition or a set first". Full body has "If the next weight up is too big a jump, add a repetition or a set first." Upper/lower is intermediate and keeps its warm-up sentence instead (600-character limit) |

Also fixed in the same pass: review **L9** from 1 November. `treadmill-walk` said "Start the belt at a slow
pace and step on", which has a beginner step onto a moving belt. It now reads "Stand on the side rails, start
the belt at a slow pace, then step onto it while holding the handrails."

## Reviewer's overall verdict (quoted)

> Ready after fixes: the three programmes are structurally sound. Prescriptions are within the product
> rules, rep ranges and rest periods suit each level, every slug resolves, timed items carry durations, and
> each layout leaves rest days. […] Fixing F1–F9 would make the set fit for launch, pending the qualified
> OW-13 review. F10–F17 are polish.

All of F1–F17 have a disposition above. None is left open in CT-1. The qualified human review (OW-13) may
still file corrections against CT-1.

## Confirmation pass of content 2026-12-02.1 (same day)

| Field | Value |
|---|---|
| Reviewer | Claude content reviewer, independent sub-agent, under AUTH-01 (a second fresh sub-agent, id `a3d13acb0c25896e2`) |
| Date | 2026-12-02 |
| Input | The shipped `starter-programmes.json`, every referenced exercise record and `treadmill-walk`. It also had the F1–F17 and L9 finding texts, but not the dispositions above. It did not read `docs/` or `scripts/`, and it made no edits |
| Asked | Is each earlier finding resolved in the shipped text? Is there anything new at high or medium severity? The four newly prescribed exercises were checked in particular |
| Verdict | **No new high or medium findings.** Resolved: F2–F5, F7–F12, F14, F16, L9. Partly resolved: F1, F6, F13, F15, F17 |

The reviewer was again a technical content reviewer, not a qualified coach or clinician.

### Dispositions of the partly resolved findings and the new lows

These changes are in the same content version, `2026-12-02.1`. None of these records has been seeded.

| Item | Remaining point | Disposition |
|---|---|---|
| F1 | Back squat: no grip cue, and no hook height or lift-off | **Fixed.** "Set the hooks at mid-chest height and the catch pins just below the lowest point of your squat. Grip the bar just outside your shoulders, set it across your upper back and stand up to lift it off the hooks, then step back…" |
| F6 | Upper/lower: the hanging knee raise only gets "add load" | **Fixed.** Lower 1's notes add "On the hanging knee raise, add repetitions or lower your legs more slowly instead of adding load." |
| F13 | Upper/lower chest volume still at the low end (8 sets a week) | **Left as is.** It is low severity and defensible for a pull-biased intermediate plan. Recorded for OW-13 |
| F15 | Side plank: shorter holds only, no easier version | **Fixed.** "…shorter holds, or a side plank with your knees bent, are fine at first." Whether one set means each side is MB-2's per-side semantics (review M2) |
| F17 | Upper/lower: no guidance on load choice or on jumps that are too big | **Fixed.** Every upper/lower day's notes add "Choose a load that leaves one or two good repetitions in reserve; if the next weight up is too big a jump, add a repetition or a set first." The description is near its 600-character limit, so this went into the notes |
| Low 1 | No cue for getting into position on incline press, lying triceps extension and chest-supported row | **Partly fixed.** The lying triceps extension now starts seated with the dumbbells on the thighs. The other two are listed for OW-13 |
| Low 2 | Lying triceps extension has no "upper arms still" cue and no "slowly" | **Fixed.** "Keeping your upper arms still, bend your elbows to lower the weights slowly beside your head." |
| Low 3 | Per-side logging cues are inconsistent | **Left as is.** This is review L2 / MB-2 (persist `repsPerSide` and show the cue in the logger) |
| Low 4 | The incline push-up never names its harder version | **Left as is.** It is polish. Listed for OW-13 |
| Low 5 | Barbell bench catch-arm height could be read as standing height; cable overhead extension gives no pulley height | **Bench fixed:** "just below your chest as you lie on the bench". The cable pulley height is listed for OW-13 |
