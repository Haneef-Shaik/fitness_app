# UX overhaul, second pass (25 December 2026)

The first pass ([docs/24](24-UX-OVERHAUL.md)) rebuilt the training, food and progress journeys. This pass starts again from phase 1
on the app as it is now, in every role: a new user, an established member, a gym owner, the front desk, and the owner of a gym
created a minute ago. About 110 screens and states were opened against a disposable backend at 412, 360 and 1280 px, in Dark and
Light.

**Overall:** a new member can now sign up, pick a plan, log a set and log a food without help. The gym side cannot say that yet. It
was built screen by screen from the permission table, so it shows everything a role _may_ do and not what that person is there to
do.

Priority: **P0** blocks a journey, **P1** makes a common task hard or risky, **P2** slows people down, **P3** is polish.

## 1. Audit

### Gym staff

| ID  | Screen                            | What happens now                                                                                                          | Why it is a problem                                                                          | Change                                                                                                              | P   |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --- |
| G1  | Mark a visit                      | Nothing can be marked until the member list is downloaded for offline use                                                 | The most frequent job at a desk starts with a chore nobody explains                          | Search the register and tap a name. The downloaded list is used only without a connection                           | P1  |
| G2  | Member page                       | Up to nine stacked buttons of nearly equal weight; Mark visit is seventh; the result is written at the bottom of the page | Staff hunt for the common action, and cannot see that it worked                              | Status and dues first, one main action chosen from the member's state, results beside the action, rare actions last | P1  |
| G3  | Member page                       | Every tap on Mark visit makes a new visit, and nothing stops a second tap                                                 | A double tap sends two visits                                                                | One mark at a time, and the button then says it is done                                                             | P1  |
| G4  | Member page, gym card             | A normal self check-in is labelled "Needs attention"                                                                      | It is false, and it worries the member                                                       | Use the same words as the Visits screen                                                                             | P1  |
| G5  | Record payment (Money)            | The button opens the Members tab and forgets why                                                                          | Staff must find the member, then find the button again                                       | Ask "Who paid?", then open the payment form                                                                         | P1  |
| G6  | Payment form                      | Never shows what the member owes                                                                                          | The amount is typed from memory                                                              | Show the dues, with one tap to fill them in                                                                         | P1  |
| G7  | Front desk Today                  | Two counts and a button that repeats the Members tab                                                                      | The page gives no way into the two jobs of that role                                         | Mark visit, Record payment and Add member at the top                                                                | P1  |
| G8  | Owner Today                       | Totals cannot be tapped; calls are described as "members drifting and praise"                                             | Numbers raise a question and offer no way to the answer                                      | Totals open their lists; plain words                                                                                | P1  |
| G9  | A new gym                         | Zeros, and "Today's calls" for no one; creating a gym ends on a list of gyms                                              | The owner is not told that a plan and a member come first                                    | Open the new gym, with its next steps ticked off from real data                                                     | P1  |
| G10 | Five forms                        | Dates are typed as `2026-12-25`                                                                                           | Easy to mistype, impossible to check at a glance                                             | The app's own calendar field                                                                                        | P1  |
| G11 | Start a membership                | The button that starts one is called "Review membership"; the hint speaks of a "reviewed allocation"                      | Staff cannot tell what it does                                                               | "Start membership", with the plan's length and the end date shown                                                   | P1  |
| G12 | Plans, freeze                     | The server's own error text is shown                                                                                      | It can name tables, and does not help                                                        | The app's own error words                                                                                           | P1  |
| G13 | More                              | Twelve ungrouped links, raw operation IDs, an empty "Pending operations", a Sync button that is always there              | Nothing can be found by scanning                                                             | Groups by purpose; waiting items only when there are some                                                           | P1  |
| G14 | Visits, Money, Dues               | Each row is a tall card with a wide button; the main action is under fifty rows                                           | Few rows fit; the action is out of reach                                                     | Compact rows that open; main action at the top                                                                      | P2  |
| G15 | Members                           | A large Import button above the search; "Adult (18+)" on every row; "No matching members" in an empty gym                 | Rare things are loud, useful things are missing                                              | Search first; membership and dues on the row; Import offered when the list is empty and in More                     | P2  |
| G16 | Add member                        | No sign of what is needed; the title says "Edit" while loading                                                            | People fill in everything or give up                                                         | Mark what is optional; only the name is required                                                                    | P2  |
| G17 | New plan                          | Asks for a "Plan code" with no reason                                                                                     | A made-up term for someone with three plans                                                  | Filled in from the name and still editable, since member import uses it                                             | P2  |
| G18 | Member, edit and receipt          | A failed load says "What you logged on this phone is safe", with no way to retry                                          | Wrong message, dead end                                                                      | The standard error panel with Try again                                                                             | P2  |
| G19 | Whole gym side                    | Freeze and pause, register, coverage, programmes, templates, unallocated credit, reconcile, offboarding                   | Staff must learn our words                                                                   | One plain word for each thing (section 3)                                                                           | P2  |
| G20 | Staff invites a member to the app | No screen does it; the member's Join screen asks for a code                                                               | The code only ever travels by SMS, and there is no SMS provider yet (owner decision, 16 Dec) | Deferred: needs the provider. A button that cannot deliver would be worse                                           | P1  |

### Members

| ID  | Screen                      | What happens now                                                                | Why it is a problem                                                                    | Change                                                                  | P   |
| --- | --------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --- |
| M1  | Plans, plan page            | A plan followed only through the calendar is offered again with "Use this plan" | Contradicts Train and Calendar. Rare: only plans scheduled without being marked in use | Ask the same rule Train asks                                            | P2  |
| M2  | Exercise library and picker | Always starts at "Ab crunch machine"                                            | The exercises someone does every week need a search each time                          | Your recent exercises first                                             | P1  |
| M3  | Food                        | The ring shows a bare "165", which is protein, beside calories                  | The biggest number on the page is not the one people look for, and has no unit         | Calories in the ring; protein beside it                                 | P2  |
| M4  | Food, recent                | Shows "per 100 g"                                                               | Nobody eats 100 g by default                                                           | The portion you logged last time                                        | P2  |
| M5  | Calendar                    | Weeks of identical tall rows                                                    | No sense of this week and next                                                         | Group by week, tighter rows                                             | P2  |
| M6  | Workout detail              | Thirteen cards for thirteen sets; Repeat is off screen                          | Hard to read as one workout                                                            | One card for each exercise; Repeat at the top                           | P2  |
| M7  | Exercise page               | No link to that lift's progress; 101.33 kg here, 101.3 elsewhere                | Dead end; two values for one thing                                                     | Link to its progress; one rounding                                      | P2  |
| M8  | Goal page                   | Dates with no label; Delete looks like Log weight                               | Risky and unclear                                                                      | Labels; delete reads as delete                                          | P2  |
| M9  | Notifications, Units        | Switches that do nothing until Save                                             | Other settings save at once                                                            | Save as you change them                                                 | P2  |
| M10 | Strength goals              | Kilograms only, for people who use pounds                                       | They must convert                                                                      | Their own unit                                                          | P2  |
| M11 | Data and privacy            | Delete account looks like an ordinary button                                    | Risky                                                                                  | Delete reads as delete                                                  | P2  |
| M12 | Profile                     | Weekly goal is free text                                                        | Can hold nonsense                                                                      | Choose 1 to 7                                                           | P3  |
| M13 | My gym card                 | "Membership freezes", bare receipt numbers                                      | Staff words shown to members                                                           | "Pause membership"; receipts by date and amount                         | P2  |
| M14 | Today, + button             | Covers a card until you scroll                                                  | Small                                                                                  | Kept: the PRD asks for it (19.1), and there is room under the last card | P3  |

Checked and dropped: "Page not found" on two progress addresses (nothing links to them), duplicate exercises (the demo data and the
catalogue hold the same names), and "accepted version demo" in About (demo data).

## 2. Journeys

| Who                          | Before                                                                                                                      | After                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Front desk, someone walks in | Visits, scroll past 50 rows, Mark visit, download the list, search, tap                                                     | Today, Mark visit, type two letters, tap                                    |
| Front desk, someone pays     | Money, Record payment, Members, search, open, scroll, Record received payment, type the amount from memory, review, confirm | Today, Record payment, tap the name, "Full amount", review, confirm         |
| Owner, a membership ran out  | Member page, choose between "Review membership" and "Renew"                                                                 | Member page says it ended, and its main button is Renew                     |
| Owner, first day             | A list of gyms, then a page of zeros                                                                                        | The new gym opens on three steps: add a plan, add members, record a payment |
| Member, adds an exercise     | Search every time                                                                                                           | Recent exercises are the first rows                                         |

## 3. Words

| Was                                | Now                               |
| ---------------------------------- | --------------------------------- |
| Review membership (to start one)   | Start membership                  |
| Record received payment            | Record payment                    |
| Membership freezes, Request freeze | Pause membership, Ask for a pause |
| Unallocated credit                 | Credit                            |
| Outstanding dues, Open dues        | Dues                              |
| Archived register                  | Archived                          |
| Age eligibility                    | Age                               |
| Administrative notes               | Staff notes                       |
| Register coverage                  | Member list and opening days      |
| Programmes, templates              | Workout plans                     |
| Needs attention (payments)         | Payments to check                 |
| Offboarding                        | Closing the gym                   |
| Pending operations                 | Waiting to upload                 |

## 4. What moves

Dues, Reports and Payments to check leave the More tab. All three stay in Money, which every role that could open them can reach.
Import leaves the top of Members and stays in More and in the empty list. Nothing is removed.

## 5. What was built

Every row above marked with a change is built, except G20 (staff inviting a member to the app), which waits for an SMS provider.

![The gym side before and after](ux-overhaul/before-after-gym.png)

Walking the finished journeys and two code reviews turned up more, also fixed:

| Found                                                                                                            | Now                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| A phone number another member already has said "changed elsewhere"                                               | The form says the number is taken, and an owner or manager can save it anyway                                |
| Being offline was reported as a fault "on our side"                                                              | The gym forms say there is no connection                                                                     |
| A payment could be sent from the form in one tap                                                                 | A separate check of the amount, then the receipt number with Open receipt                                    |
| A save the server took, but whose answer was lost, could never be sent again                                     | The form steps aside, says it was already saved and opens it; nothing is doubled, and nobody is written over |
| A screen left open since yesterday could still record visits                                                     | It is read again first, under the same 24 hours as the saved list                                            |
| The first member added left the setup steps unticked until a restart                                             | Ticked as soon as Today is opened                                                                            |
| A start date inside a membership they hold came back as "changed elsewhere"                                      | The dates in the way are named before anything is sent                                                       |
| A new gym had to invent a code                                                                                   | Filled in from the name, still editable                                                                      |
| A challenge's dates were typed as `2026-12-25`                                                                   | Chosen on the calendar                                                                                       |
| The last setup screen said "Your plan starts today" on a rest day                                                | "Your plan is ready"                                                                                         |
| A recent food opened on 100 g whatever was eaten last time                                                       | It opens on last time's portion                                                                              |
| A 225 lb goal could stop at 99% after lifting 225 lb                                                             | Reached with the very weight that was typed                                                                  |
| "7-day average" was shown after a single weigh-in                                                                | Shown from two days on                                                                                       |
| On an Android phone only the selected tab had a name; the other four were bare icons                             | Every tab shows its name, in the app and in the gym workspace                                                |
| An edit left unfinished on one phone could go over a colleague's later change with no word                       | It is refused, their change is shown, what was typed is kept, and the next save works                        |
| Making a challenge again after a lost answer could add a second one                                              | The same challenge is asked for again, and the form says it was already saved                                |
| A plan or gym setting that was saved was called "not saved" if the list could not be read after it               | It says it was saved, and offers to read the list again                                                      |
| A plan changed on another phone made every try to start a membership fail                                        | The plan is read again, and the next try works                                                               |
| Two people changed the same field of one member                                                                  | The form shows what is saved now under what was typed                                                        |
| On a phone, a setting that could not be saved flipped back while the reason was below the page                   | The reason, and "Saved", stay in view under the page                                                         |
| On Android the last line of a full-page form could stay under the keyboard                                       | Full-page forms keep their whole foot above it                                                               |
| Signing in to a closed account said "Try again in a moment", which also told a stranger that the account existed | By password, by code and on the web deletion page it reads the same as wrong details (PRD 5.1)               |
| Google sign-in to a closed account did nothing and said nothing                                                  | It says the account was closed or switched off                                                               |
| The delete-account button asked for the word DELETE when the password was what was missing                       | It names what is missing                                                                                     |

## 6. Tested, 26 December 2026

**Checks.** `pnpm check` passes on `5cc653a4`, the last code change: 459 app test suites, 8,053 tests, and every other suite in the repository.

**On the phone** (OnePlus CPH2381, Android 14, against a disposable backend). Sixteen of seventeen automated journeys passed. They ran on
several builds as fixes landed, so the build is given for each:

| Build      | Journeys                                                                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `bde7bde1` | Reading offline (OFF), double taps and lost answers (AC14), switching accounts (SW), two devices (CK), Reduce Motion (RM), light contrast (CT) |
| `e865313c` | Moving a workout to another day (AC38), a switched-off account (D17), training totals (MST), the gym confirming a join request (G18O)          |
| `a71fb02d` | Main screens at 200% text (LT), weight and goals (MSG), and the gym desk by hand: plan, member, membership, payment, visit                     |
| `d844bdda` | Edited exercise and food (SN), food diary (MSF), and a failed save with the keyboard open, by hand                                             |
| `5cc653a4` | Chest day (AC01), notifications refused (PERM), every sign-in and sign-up field with the keyboard open (KB)                                    |

**Closed accounts.** A real Auth server answers `user_banned` to a wrong password and to a wrong code. The app and the web deletion page
turn both into the words any other address gets. The server's own answer still differs for anyone who calls it directly.

**Not confirmed on the phone**

- Sign-up and first-time setup as a whole: walked in the browser with a real new account, not on the phone.
- The front-desk role: the gym desk was walked as the owner. The front desk was walked in the browser.
- Account erasure (WK): export and asking for deletion pass, but the last step needs file storage, which the journey backend leaves out.
- Turning the phone with a half-filled form: the phone does not let the test connection rotate it. It was checked in the browser.
- iOS: nothing was run on an iPhone or a simulator.
- Google sign-in to a closed account: covered by tests only.
- With the keyboard open in the workout logger, Log set stays under it until the keyboard is closed. This is older than this work.
