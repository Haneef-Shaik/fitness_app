# Product analytics events (PL-10)

PRD 23.3. The events answer whether the launch works: sign-up to first workout, weekly logging, AI confirmation, history
retrieval and conversion. They are first-party: rows in FitLog's own database. No analytics SDK is in the app and no third
party receives anything.

## What an event holds

One row in `private.analytics_events`. There is no property bag.

| Column | Holds |
|---|---|
| `event` | A name from the catalog below (foreign key). The only text column. |
| `version` | The event's version. Raise it when the meaning of an event changes. |
| `subject_id` | A random pseudonym for the account (`private.analytics_subjects`). Not derived from the account id. |
| `gym_subject_id` | A random pseudonym for the gym (`private.analytics_gyms`), on gym events. |
| `operation_id` | The ID of the command that did the thing. |
| `occurred_at` | When it happened (the workout, set or logged meal time for a phone that syncs later), never after `recorded_at`. |
| `recorded_at` | When the server recorded it. |

It never holds a name, phone number, email address, meal text, weight, image URL, health value or free text. Adding a column
is a privacy change: `scripts/backend/verify-analytics.mjs` fails until the change is made there too, and
`packages/domain/src/analytics.ts` states the same closed shape.

**The pseudonym is not anonymity.** The database owner can link any event to a person: `private.analytics_subjects` maps the
account to its pseudonym (and `private.analytics_gyms` the gym), and `operation_id` is the ID of a command held in the command
logs beside the account that sent it. The same ID joins an event to the record the command created or changed, including, for a
staff action, the gym member it was about. No member, gym staff, anonymous or service-role API can read any of these tables. The
privacy notice (OW-6) must say that these measurements are linkable by the operator.

## Catalog

"Source" is what makes the server write the event. Each is recorded once per account and operation ID.

| Event | Version | Source | Operation ID |
|---|---|---|---|
| `signup_started` | 1 | An account row is created (`auth.users`) | Derived from the pseudonym: once per account |
| `signup_completed` | 1 | The account's first confirmed email | Derived: once per account |
| `onboarding_completed` | 1 | The profile's onboarding is complete | Derived: once per account |
| `workout_started` | 1 | `session.create` | The command |
| `set_committed` | 1 | `set.commit` | The command |
| `workout_finished` | 1 | `session.finish` as completed (not discarded) | The command |
| `history_previous_opened` | 1 | The phone: the Previous screen opens (`analytics_record_v1`) | New per opening |
| `meal_confirmed` | 1 | `meal.log`, `meal.copy`, or an AI proposal confirmation | The command |
| `analysis_started` | 1 | An `ai.food_analysis` job is queued | The analysis |
| `analysis_ready` | 1 | That job succeeds | The analysis |
| `analysis_confirmed` | 1 | Rows of a proposal are confirmed (`private.ai_confirmations`, AI-3) | The confirmation |
| `analysis_failed` | 1 | That job fails. A cancelled or permission-blocked one is not a failure | The analysis |
| `paywall_opened` | 1 | The phone (`analytics_record_v1`). No paywall screen exists yet: G15.app calls it | New per opening |
| `purchase_verified` | 1 | `private.analytics_emit`, called by the verified purchase command. None exists yet: G15.api calls it | The purchase command |
| `gym_import_completed` | 1 | `import.commit`, once per batch | The command |
| `invite_sent` | 1 | `invite.send` | The command |
| `gym_linked` | 1 | A member claims or is confirmed on an invite | The invite |
| `visit_saved` | 1 | A command that saves a visit: `visit.record` (staff), `visit.checkin` (member), an accepted `visit.reconcile` or a `visit.import` file | The command |
| `payment_recorded` | 1 | `payment.record`, including a step of a finance group | The command |
| `freeze_decided` | 1 | `freeze.approve` or `freeze.reject` | The command |
| `programme_offer_accepted` | 1 | A member accepts a gym programme | The offer |

The account on a gym event is whoever acted (staff, or the member). A gym event never names the member acted on.

What counts, and what does not:

- `visit_saved` counts commands that saved a visit, not visits: an imported file is one event however many rows it saves. A
  rejected reconciliation, a file whose rows are all already imported and a visit ID sent again save nothing and record
  nothing. Reviewing a visit that is already saved is not another save.
- `freeze_decided` is a decision on a request. Withdrawing a request (`freeze.cancel`) and ending an approved freeze early
  (`freeze.unfreeze`) record nothing.
- `history_previous_opened` is the Previous screen. The previous values shown inside the logger and an exercise page, and the
  comparison of a finished workout with the one before it, are not openings of it (the PRD lists comparison and previous as
  separate features, sections 19.2 and 21.3).
- `meal_confirmed` and `analysis_confirmed` are one per command, however many items it saves.
- An imported history file (`import_history_v1`) records nothing. Workouts and meals brought over from another app were not
  started, committed, finished or confirmed in FitLog; counting them would report activation and weekly logging that did not
  happen.

## Rules

- **A failure never costs the member anything.** Every analytics trigger catches its own errors, and the set, meal or payment
  still commits. The log line is `analytics: <event> was not recorded (<SQLSTATE>)`, or
  `analytics: a <table> row was not read (<SQLSTATE>)`, with nothing about the account. `verify-analytics.mjs` runs every
  trigger function against a row that lacks the fields it reads.
- **Nothing is queued on the phone.** The two phone events are one call each. Offline, or on any error, they are dropped, so
  history retrieval is under-counted for offline use. There is nothing to carry to another account or to clear at sign-out.
  The call names the account that opened the screen; the server drops it unless that account is still the signed-in one.
- **A phone is limited** to 200 events a day per account.
- **Consent.** The PRD defines no analytics consent purpose. These are pseudonymous first-party operational measurements under
  the disclosed pilot-measurement purpose (PRD 23.3). The privacy notice must say so before launch (OW-6, DEC-04).
- **Erasure and retention.** Events are kept until the account is erased; the erasure purge deletes the pseudonym and every
  event with it. An account being deleted records nothing more. No separate retention period is set (DEC-04).
- **Export.** Not part of the personal export: PRD 22.3 lists no analytics. Most events repeat a record the export holds;
  the two screen openings (`history_previous_opened`, `paywall_opened`) exist only here and are not exported.

## Reading the funnel

```
psql "$DATABASE_URL" -At -f scripts/analytics/launch-funnel.sql
```

Columns: section, order, step, week (weekly logging only, Monday in UTC), members, base, percent of base. An empty percent
means the base is empty, never 0%. A dashboard on staging is OW-19.

Limits of the query:

- Accounts created before this migration have no sign-up or onboarding events: they are not in the activation funnel,
  weekly logging or the conversion base.
- Weekly logging has a row for every week from the first onboarding to the latest activity. It counts finished workouts and
  confirmed meals. PRD 23.3 has no event for a body entry, so the pilot metric
  that also counts body entries is computed from domain records, not from this query.
- Events are launch product measures. The pilot gates of PRD 23.3 are computed from the signed protocol, not from here.

## Adding or changing an event

1. Add the name to `packages/domain/src/analytics.ts` and bump the contract.
2. Add a migration that inserts the catalog row and the source that records it.
3. Add its row above and a check in `scripts/backend/verify-analytics.mjs`.
