# UX overhaul: audit, new journeys and status

Started 25 December 2026 on `feat/ux-overhaul`. The goal: a first-time user can use FitLog without anyone explaining it.

**How it was audited.** Every screen was opened in the running app (web build, 412 × 915, dark) against a disposable copy of
the backend with the full exercise and food catalogues: once as a new person who signs up from nothing, once as a member
with ten weeks of history, and once as a gym owner. Problems were then traced to the code that causes them.

Priorities: **P0** stops someone from doing what they came to do · **P1** major friction in a core journey · **P2** usability
or consistency · **P3** polish. The "now" column describes the app before this work; section 5 has the status.

## 1. What the app already does well

Logging a set is sound: large figures, one 96 dp button, values that carry over, automatic rest, and everything saved on the
phone first. Onboarding gives a reason for each question and has Back. Errors never show a server's own words. Drafts survive
leaving a screen. The dark, lime Momentum look is distinctive. None of that is being replaced.

The problems are around the core, not in it: the app rarely says what to do next, uses its internal words on screen, and
asks for things it already knows.

## 2. Audit

### Planning and starting a workout

| ID | P | Screen or journey | What happens now | Why it is a problem | Change |
|---|---|---|---|---|---|
| T1 | P0 | Train → starter plan; plan → Use as current; build a plan | The plan is saved but none of its days are scheduled. Schedule says "Nothing scheduled" and Today never offers its workouts. Only the onboarding step schedules it | Someone picks a plan and the app acts as if they had not. The way out is a separate form asking for a typed date | Adopting a plan puts its days on the calendar from today, everywhere. If that needs a connection, say so and offer one tap to finish |
| T2 | P1 | Onboarding → plan step | Closing or refreshing on this step loses the suggested plan for good | The most useful moment of the setup is lost, and the person lands on an empty Today | Today and Train offer the plans until one is chosen |
| T3 | P1 | Today, no plan | The loudest card says "Nothing planned today" with a "Choose a workout" button that only opens Train | It names an absence, not a next step | Offer the two real options: pick a plan, or start a workout now |
| T4 | P1 | Today, plan but rest day | Same "Nothing planned today", with nothing about the next session | The member cannot tell a rest day from a broken plan | Say it is a rest day, and name the next workout and its day |
| T5 | P1 | Start a workout | Train → Start a workout → New workout → Start from scratch → Add exercise → pick → log | Six steps before the first set | One tap from Today or Train to a workout; the exercise list opens at once when it is empty |
| T6 | P2 | New workout → Counts toward | Shows a one-option question ("Unscheduled") when no planned day matches | A question with one answer, in scheduling terms | Show the question only when there is a real choice |
| T7 | P2 | Train | Four equal menu rows; History appears twice; the next workout is not shown unless it is today | The hub does not answer "what do I train next?" | Next workout first, then the plan, then history; one way to each place |
| T8 | P2 | Schedule | Past completed days come first, in the largest cards; each date is written "Saturday, 19 December · 2026" | The next workout is below the fold | Coming up first, past week after it |
| T9 | P2 | Timed exercises in a plan | A plank reads "3 × 1 reps" | It is wrong: a plank is held | Show the hold time, or "3 holds" when the plan sets none |

### Logging a workout

| ID | P | Screen or journey | What happens now | Why it is a problem | Change |
|---|---|---|---|---|---|
| L1 | P1 | Logger, planned workout | Three rows of exercise chips and a large target card push weight and reps below the fold | The one thing done forty times a session needs a scroll each time | One scrolling row of exercises, a compact target; weight, reps and Log set visible together at 360 px |
| L2 | P1 | Logger, target card | "Starting target · Double progression · Nothing to compare with under this plan yet", with two buttons, one as loud as Log set | Jargon, and a decision before the first set | Plain words, quieter buttons, and no card when there is nothing to suggest |
| L3 | P1 | Log set with a field empty | "Enter what this exercise needs, then log the set." stays after the field is filled | It does not say what is missing, and looks like a second failure | Name the field; clear it on the next edit |
| L4 | P1 | Unplanned workout | Named "Empty workout" in the logger, the summary ("Empty workout, done.") and history | A finished workout is called empty | Name it by the time of day, such as "Evening workout" |
| L5 | P2 | Finish sheet | Buttons say "Confirm" and "Cancel" | The words do not say what happens | "Save workout" and "Keep training" |
| L6 | P2 | Up next | "Machine chest press · Set 3" for three planned sets | Reads as the third set | "3 sets" |
| L7 | P2 | Summary | "Volume 640 kg·reps", "External-load volume", "2" with "2 working sets" under it, "Working" after each set | A summary that needs a glossary | "Total weight lifted 640 kg"; each fact once |
| L8 | P2 | Set details | "RPE", "RIR", "Set type: Working" | Lifters' shorthand | "Effort (1 to 10)", "Reps left in you", "Normal set" |

### History and progress

| ID | P | Screen or journey | What happens now | Why it is a problem | Change |
|---|---|---|---|---|---|
| H1 | P1 | Progress | A large "Analytics" button, then a list of "Est. one-rep max" figures with no change shown | It does not answer "am I getting stronger?" | Each lift shows its change since the first record |
| H2 | P1 | Everywhere | "kg·reps", "e1RM", "Epley v2", "working sets", "adherence", "external load" | An ordinary gym-goer does not know these | The glossary in section 4; the formula stays on its own page |
| H3 | P2 | History | "Previous workout" at the top; "Compare with the one before" | Unclear what they open | "Find last time"; clearer names |
| H4 | P2 | Charts | "Touch a point to read it" is the only guide | Fine on a phone, not on a desktop | "Tap a point" and a plain summary of the change |

### Food

| ID | P | Screen or journey | What happens now | Why it is a problem | Change |
|---|---|---|---|---|---|
| F1 | P1 | Add food | Always "Add to Breakfast", even at 9:50 pm | Food lands in the wrong meal unless the member notices | Pick the meal by the time of day |
| F2 | P1 | After adding a food | The screen goes back with no message | No proof that it worked | Say "Added to Dinner" on the diary |
| F3 | P1 | Portion | Starts at 100 g even when the food has "1 banana" | People do not weigh bananas | Start with the natural portion |
| F4 | P1 | Nutrition targets | The form is blank although targets exist | Changing one number means retyping five | Start from the current targets |
| F5 | P1 | Today → Add food | Opens the Food tab, not the add options | One more tap than the button promises | Open the add options |
| F6 | P2 | Empty day | Two empty messages and "A day with no entries shows as not logged, never as zero" | A developer's promise, not help | One short line and the button |
| F7 | P2 | Portion and quick add | "These values are a preview. The server recalculates them from this food's saved version", "Blank nutrients remain unknown" | Internal detail | Remove or say it plainly |
| F8 | P2 | Today | Shows protein only; more protein than the target reads as a problem | Calories are what most people look for, and hitting protein is good news | Show calories and protein; reaching the target reads as success |
| F9 | P2 | Food search | No recent foods before typing | Most people eat the same things | Recent foods first |

### Goals, body, settings, gym

| ID | P | Screen or journey | What happens now | Why it is a problem | Change |
|---|---|---|---|---|---|
| G1 | P1 | New goal | Needs a name and a typed "Baseline" although the latest weight is known | Asks for what the app knows, in statistics words | Name and starting weight filled in |
| G2 | P1 | Log weight | Weight, body fat, waist, a typed YYYY-MM-DD date and notes | A weigh-in is one number | Weight first; the rest behind "Add more" |
| G3 | P2 | Dates | Several forms want YYYY-MM-DD typed | Slow, and easy to get wrong | The calendar field the setup already uses |
| S1 | P2 | Settings | Fourteen rows in one list; "Logging", "Haptics", "Sync centre", "Food AI" | Hard to scan | Groups with plain names |
| S2 | P2 | About, export | "Support contact details are added before launch", "A JSON copy" | Unfinished and technical text in the product | Point to Report a problem; plain words |
| S3 | P2 | Everywhere | "Couldn't load your workspace", "Workspaces" | Nobody thinks of their training as a workspace | "Your data", "Your gyms" |
| W1 | P1 | Gym owner, refresh or deep link (pilot) | Members, Money, Visits and More all return to Today | Work is lost on refresh | Stay on the page |

### Sign-up and shared parts

| ID | P | Screen or journey | What happens now | Why it is a problem | Change |
|---|---|---|---|---|---|
| A1 | P2 | Log in | Enter in the password field does nothing | Keyboard users are stuck | Submit on Enter |
| A2 | P2 | Setup, training days | Next is disabled with no reason | The person does not know what is missing | Say what is missing |
| A3 | P3 | All inner screens | Back is a word with no arrow; the setup uses an arrow | Two patterns for one action | An arrow with the word |

## 3. New journeys

**First day.** Sign up → code → about you → days → pick the suggested plan → Today shows the first workout and when it is.
Leaving the setup early changes nothing: Today offers the same plans until one is chosen.

**Training day.** Today shows today's workout → Start → the logger opens on the first exercise with weight, reps and Log set
in view → rest starts by itself → Finish → Save workout → a summary in plain words → Today shows it done and names the next one.

**Rest day.** Today says so, names the next workout and its day, and still allows an extra one.

**No plan.** Today offers two choices: choose a plan, or start a workout now. Starting one opens the exercise list at once.

**Eating.** Add food → the meal for the time of day is chosen → recent foods, or search → the natural portion → Add → the
diary confirms it.

**Checking progress.** Progress opens on what changed: each lift with its gain, body weight with its trend.

Rules kept as they are: a workout completes a planned day only when that day is chosen, nothing is guessed from the exercises
(PRD 6.3), and no figure is shown that was not logged.

## 4. Words

| Was | Now |
|---|---|
| Programme | Plan |
| Volume, external-load volume, kg·reps | Total weight lifted, kg |
| e1RM, estimated 1RM | Estimated max |
| Working sets | Sets |
| Unscheduled | Extra workout |
| Adherence | Planned workouts done |
| Baseline | Starting point |
| Workspace | Your data, or your gyms |
| Empty workout | Morning, afternoon or evening workout |
| Analytics | Trends |
| Haptics | Vibration |
| RPE, RIR | Effort, reps left |
| Upper 2, Pull B (as a title) | What it trains: Legs and core. The plan's own name stays beside it |
| 3 × 8 to 12 reps · rest 90 s | 3 sets of 8 to 12 reps. Rest is shown on the plan and while training |
| Missed | You missed this one. You can still do it. |

Total weight lifted is still weight × reps, summed over sets that are not warm-ups. Only its name and unit on screen change.

## 5. Status, 25 December 2026

> This was the state after the first pass. The second pass went on from here: the phone journeys have since been run, goals use the
> member's own unit, and the gym screens have plain words. See [docs/25](25-UX-SECOND-PASS.md) for the current state.

Every change in section 2 is built and was checked in the running web build, except as listed here:

| ID | Status |
|---|---|
| S3 | Partly: the member side is done; gym staff screens still say "Programmes" and, in payments, "server" |
| All others | Done |

Before and after: [training](ux-overhaul/before-after-training.png), [food, progress and settings](ux-overhaul/before-after-food-progress.png).

**Also fixed on the way.** Found while walking the new journeys, not in the first audit:

- Lifts and totals are shown in pounds to a member who uses pounds. The exercise page used to put "lb" on kilograms.
- A weight or rep count changed on one set is offered for the next one (PRD 7.2, changed for this). It used to go back to the plan's number.
- Warm-ups no longer use up planned sets, in the logger or in a superset.
- When the planned sets are done, the logger goes on to the next exercise, also when the rest runs out by itself.
- A workout reopened after a refresh goes on at the right exercise, also after a swap or in a superset.
- Changing a finished workout's times says why a time is refused, and never adds a day by accident.
- After switching plans, one confirmed tap archives the old one and takes its coming days off the calendar.
- Repeating a weight in pounds no longer counts as a new best. 26.46 lb used to be stored as a hair over 12 kg.
- A form's message about a missing plan name goes away once the name is there.
- A deleted food can be brought back, and a failed Undo can be tried again.

**Not checked.** The phone builds: the walks used the web build only. The device flows in `journeys/flows` were updated for the
new words but not run. New Hindi text needs a native reader.

**Known limits**

- The round + button on Today floats over the page, so it can cover the right end of a card's button until the page is scrolled.
- Strength goals are entered and shown in kilograms, and say so, also for a member who uses pounds.
- Some catalogue foods have long names, and a few exercises appear twice.
- About shows no contact until a report address is configured for the build.
- The web build cannot be refreshed while offline. A page that is already open keeps logging, and uploads later.
