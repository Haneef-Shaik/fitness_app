# FitLog master plan: every goal

> **Reconciled 25 October 2026** with the [11 October reset](../RESET-BASELINE.md), [PRD v2.1](../PRD.md)
> and the uncommitted 17–19 October implementation. The PRD owns requirements; this file owns
> sequencing and the definition of done. All 94 earlier goal IDs keep their statuses. Twenty goals
> were added where the reset left required work without an owner; each is marked *new 25 Oct*.
> What changed and why is in [docs/23 §4](../23-MASTER-PLAN.md#4-the-25-october-reconciliation).

**This file is the source of the plan board.** Each `### ID · Title` card becomes one node.
Statuses live in [`status.json`](status.json) and change only through `node scripts/plan/status.mjs`
or the board (`node scripts/plan/serve.mjs`), never by editing this file. After changing a card, run
`node scripts/plan/build.mjs`. The build refuses a card without a contract, and refuses a plan that
leaves any PRD acceptance scenario or external decision without a row in
[ACCEPTANCE.md](ACCEPTANCE.md). The rules and the narrative are in
[docs/23](../23-MASTER-PLAN.md). Run a goal with `/run-goal <ID>` (see
[SESSION-PROMPT.md](SESSION-PROMPT.md)).

```json
{
  "title": "FitLog master plan",
  "people": [
    {"name": "You", "colour": "#9a3412"},
    {"name": "S1 Platform", "colour": "#1f6feb"},
    {"name": "S2 Backend", "colour": "#0e7490"},
    {"name": "S3 Design", "colour": "#7c3aed"},
    {"name": "S4 Member app", "colour": "#15803d"},
    {"name": "S5 Gym app", "colour": "#be185d"},
    {"name": "S6 Food, AI & Pro", "colour": "#c2410c"},
    {"name": "S7 Quality", "colour": "#475569"},
    {"name": "S8 Member backend", "colour": "#4d7c0f"},
    {"name": "Milestones", "colour": "#18212b"}
  ],
  "tracks": {
    "M0": "Ground truth",
    "M1": "Production platform",
    "M2": "Momentum foundations",
    "M3": "Member core",
    "M4": "Launch foundations: phone, Hindi, AI, Pro",
    "M5": "Store launch (MVP-M)",
    "M6": "Gym pilot (MVP-G)",
    "M7": "Gym Phase 2 (after the pilot gate)",
    "M8": "Depth and polish",
    "M9": "Exercise media and project complete"
  },
  "syncPoints": [
    {"id": "SP0", "goals": ["AR-1"], "text": "SP0 contract freeze: S8 hands the architecture record, the versioned contract package and the fixture runner to every lane"},
    {"id": "SP1", "goals": ["DS-5"], "text": "SP1 kit + shell freeze: S3 hands tokens, components and both shells to every screen session"},
    {"id": "SP2", "goals": ["G14.app"], "text": "SP2 string catalog: S4 hands t(), the locale formatters and the literal guard to every screen session"},
    {"id": "SP3", "goals": ["MB-1", "MB-2", "MB-3", "MB-4", "MB-5", "MB-6", "MB-7", "G15.api", "G16.api", "G17.api", "G18.api", "G19.api", "G20.api", "G21.api", "G22.api"], "text": "SP3 data contract: a backend goal merges its migrations, commands and regenerated contracts before the screens that use them start"}
  ],
  "config": {
    "subtitle": "From docs/plan/GOALS.md, reconciled 25 Oct 2026. Lanes are parallel Claude Code sessions plus you. Columns are the earliest wave a goal can start.",
    "milestone": "MS-5",
    "milestoneLabel": "Store launch",
    "sizes": {"S": "one short session (half a day or less)", "M": "one full session", "L": "two or three sessions; work through the card's steps in order"},
    "firstStepLabel": "Wave 0",
    "stepLabel": "Wave",
    "workflowHint": "Pick the top Ready goal in your lane and run /run-goal <ID>. A goal is Done only after goal-verifier passes every Done-when box and it is merged to main; a milestone only after milestone-gatekeeper passes its Exit checks and `status.mjs gate MS-n` shows nothing open.",
    "refPlaceholder": "branch, PR or commit, e.g. plan/ds-1-colour-tokens",
    "hubs": [
      {"key": "T", "ids": ["QA-1"], "text": "T = QA-1, the foundation on main"},
      {"key": "C", "ids": ["AR-1"], "text": "C = AR-1, the frozen architecture and contract"},
      {"key": "F", "ids": ["MS-2"], "text": "F = MS-2, Momentum foundations"},
      {"key": "L", "ids": ["MS-5"], "text": "L = MS-5, the store launch"}
    ],
    "acceptanceGates": {"member": "MS-5", "gym": ["MS-6", "MS-7"]},
    "slug": "fitlog-master-plan"
  }
}
```

## How to read a card

- **Lane** is the session that owns the goal ([docs/23 §5](../23-MASTER-PLAN.md#5-lanes-and-file-ownership)).
  `You` means only the owner can do it: accounts, money, legal, devices, decisions.
- **Needs** are goals that must be **Done** first. Ready and blocked are derived from them.
- **Size**: S = a short session, M = one full session, L = two or three sessions.
- **Milestone** is the release the goal ships in. `MS-*` cards are the milestone gates themselves.
- **PRD** names the requirement sections, acceptance scenarios (`ACnn`), budgets (`NF-nn`) and
  screen codes the goal must satisfy. If a card and the PRD disagree, the PRD wins and the card is
  corrected.
- **Existing work** points at local code from 17–19 October that the goal verifies and adopts or
  replaces. It is never evidence on its own.
- **Done when** is the contract. Every box needs evidence a verifier can check
  ([docs/23 §7](../23-MASTER-PLAN.md#7-evidence-and-gates)). One unmet box means not Done.
- **Exit checks** is a milestone's contract. `node scripts/plan/status.mjs gate MS-n` shows its
  open needs and open ledger rows; `milestone-gatekeeper` verifies every box.

Terms used in the boxes: **release build** (a release-variant build of a `main` commit, never a
debug or Expo Go build), **reference device**, **journey suite**, **the standard gates** and
**evidence folder** (`docs/evidence/<ID>/`) are defined in docs/23 §7. How a goal, a milestone, a
release and the whole project are declared done is in
[docs/23 §8](../23-MASTER-PLAN.md#8-declaring-done).

---

## M0 · Ground truth

### OW-1 · Record the selected Momentum direction and its Figma gaps
- **Lane:** You · **Size:** S · **Milestone:** M0 · **Label:** Momentum recorded
- **Needs:** —

**Outcome.** The owner's choice of Momentum is on record (volt lime, dark/light/system, the native
five-tab member shell, the staff shell, no trainer UI), and the designer has the list of frames
still to draw.

**PRD.** §§2, 3, 16, 19; DEC-01 (UI part), DEC-13. [docs/22](../22-UI-MOMENTUM.md) scope delta.

**Scope.** Confirm PROD-01, PROD-02 and TECH-01 in the tracker as the UI decision. Hand the
designer the gaps: O-23 programme templates, O-24 programme offers, full Hindi frames, full iOS
coverage, and the retired T-01–T-05 entry points. Brand clearance stays with DS-6 (DEC-01).

**Done when.**
- [ ] The tracker decision log has an owner-dated entry: Momentum is the only UI direction and the trainer UI is retired
- [ ] `docs/evidence/OW-1/figma-gaps.md` lists every frame still to draw (O-23, O-24, Hindi, iOS), each with the goal that needs it

### OW-2 · Register every external launch dependency
- **Lane:** You · **Size:** S · **Milestone:** M0 · **Label:** launch dependencies
- **Needs:** —

**Outcome.** Every external decision in PRD §27 (DEC-01 to DEC-17) has an owner goal, a gate and a
current state, so no release gate is discovered late. Product scope is already selected
(PROD-01 to PROD-12); this goal does not reopen it.

**PRD.** §27; tracker PROD-02.

**Scope.** Work the OW-2 owner pack. For each DEC: who decides, what proof closes it, by which
milestone, and what stays blocked meanwhile. Record the India region and provider preferences that
are already known. Never record an approval that has not happened.

**Done when.**
- [ ] `docs/evidence/OW-2/dependency-register.md` gives every DEC row in [ACCEPTANCE.md](ACCEPTANCE.md) its current state and the proof that will close it
- [ ] DEC-15 is answered: no legacy-user cutover (its ledger row set to `n/a · <reason>`), or a migration goal is added to this plan
- [ ] No entry claims an approval, account or licence without dated proof

### QA-1 · Land the post-reset foundation on main
- **Lane:** S7 Quality · **Size:** S · **Milestone:** M0 · **Label:** foundation on main
- **Needs:** OW-1

**Outcome.** `main` holds the reset baseline and a reviewed, green foundation, so every later goal
branches from code that exists and passes. From then on `main` is the integration branch
([docs/23 §6](../23-MASTER-PLAN.md#6-branches-and-integration)).

**PRD.** §§21, 23.2, 26.1 (M0).

**Existing work.** Untracked on `v2/develop`: `apps/mobile/`, `packages/domain/`, `supabase/`
(14 migrations), `scripts/backend/`, `.github/workflows/mobile-ci.yml`, `pnpm-lock.yaml` and the
workspace files; records [001](../architecture/001-mobile-foundation.md) and
[002](../architecture/002-connected-member-and-gym.md).

**Scope.**
1. Review the foundation with `code-reviewer` and `security-reviewer`. Fix critical and high
   findings; file the rest against the goals that own them.
2. Commit it in reviewable pieces. Keep build output (`apps/mobile/dist*`, `supabase/.temp`,
   `supabase/.branches`) and secrets out of git.
3. Bring `v2/develop` (the reset and the foundation) onto `main`. The owner performs or approves the
   merge and any push.
4. Map each partly built feature to its goal in the handoff ("Found for other goals"), so no goal
   assumes it is done.
5. Make the backend suites portable. `scripts/backend/*.mjs` call `rtk proxy pnpm exec supabase
   status`; `rtk` is a local developer tool, so CI and other machines need plain
   `pnpm exec supabase status`.

**Done when.**
- [ ] `main` contains the foundation; `git ls-files` shows no build output, and a secret scan of the tree is clean
- [ ] On a fresh clone of `main`, `pnpm install --frozen-lockfile`, `pnpm check` and (local Supabase running) `pnpm backend:test` pass; result lines are in the handoff
- [ ] Android and iOS JavaScript exports pass from the same clone
- [ ] Review reports are in `docs/evidence/QA-1/`, and every finding left open names its owning goal

### AR-1 · Freeze the architecture and the versioned data contract *(new 25 Oct)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M0 · **Label:** contract freeze
- **Needs:** QA-1

**Outcome.** One approved architecture record and one versioned contract package, so member, gym
and client work can run in parallel without guessing interfaces. The PRD requires this freeze
before dependent teams implement.

**PRD.** §§21.1–21.4, 22.1, 26.1 (M0), 26.2; DEC-02 (technical part).

**Existing work.** Local Supabase with RLS and a private schema (002); Zod contracts in
`packages/domain`; generated JSON Schema checked in Postgres (`validated_contracts.sql`).

**Scope.** Decide and record:
- Postgres (Supabase) as the system of record.
- How the RPC surface maps to PRD §21.3: version, error envelope and codes including
  `PRO_REQUIRED`, operation IDs, base revisions, cursor pagination, and decimal and money encoding.
- Workers and scheduler, private object storage, and the AI, messaging and subscription adapters.
- Monitoring.

Version the contract package. Add one fixture-vector runner shared by the TypeScript and SQL tests.
Write the SP3 rule: a contract merges before the screens that use it.

**Done when.**
- [ ] `docs/architecture/003-architecture-freeze.md` covers every PRD §21.1 component and §21.3 rule, and the owner's or an explicitly delegated decision-maker's approval is in the tracker decision log
- [ ] `packages/domain` exports a contract version, and a test fails when a schema changes without a version bump (seen to fail once)
- [ ] All migrations replay from empty to head, and a schema diff against the replay is empty (command and result in the handoff)
- [ ] One shared fixture vector (AC03 volume and e1RM) runs in both the TypeScript tests and a SQL test, from one file

### QA-2 · Reconcile the docs with the code
- **Lane:** S7 Quality · **Size:** M · **Milestone:** M0 · **Label:** docs reconciled
- **Needs:** QA-1, AR-1

**Outcome.** Every current document agrees with `main` and the frozen architecture. Nothing tells a
session to use a deleted path, command or document.

**Scope.** These files: docs/README, 09, 22, 23, RESET-BASELINE, architecture 001 and 002,
implementation/PROGRESS (a derived view of this plan), plan/README, SESSION-PROMPT, INBOX, and the
`.claude/` agents and skills. Historical sections may stay, labelled historical.

**Done when.**
- [ ] `docs/evidence/QA-2/stale-paths.md` records the search (`services/api`, `uv run`, `jest.config.js`, `docs/1[0-9]-`, `Maestro`, `config.py` …) and every hit is fixed or labelled historical
- [ ] The tracker states that the board owns goal status and [ACCEPTANCE.md](ACCEPTANCE.md) owns acceptance results
- [ ] Every command in docs/23 §7 and in the skills runs on `main` as written

### QA-9 · Lint, type and coverage gates that only go up
- **Lane:** S7 Quality · **Size:** M · **Milestone:** M0 · **Label:** lint + coverage
- **Needs:** QA-1

**Outcome.** Parallel sessions cannot quietly lower quality: lint, types and coverage run in CI with
thresholds that only rise.

**Scope.**
- Coverage for `@fitlog/mobile` (all of `src/`, not only theme and ui) and `@fitlog/domain`.
- For the backend suites: SQL function coverage, or an inventory mapping each RPC to its test.
- Thresholds at today's measured values. The 80% target is QA-10's.
- Prettier on touched files only.

**Done when.**
- [ ] `apps/mobile/jest.config.cjs` collects coverage from all of `src/` with thresholds at the measured values, and `pnpm check` fails when one is lowered (seen once)
- [ ] Domain coverage is measured with a threshold, and the backend inventory lists every exposed RPC with its test
- [ ] CI fails on a lint error (seen once, run linked), and the ratchet rule is in docs/23 §9

### PL-1 · Hosted CI green and main protected
- **Lane:** S1 Platform · **Size:** S · **Milestone:** M0 · **Label:** CI green
- **Needs:** QA-1

**Outcome.** GitHub, not just a laptop, says `main` is green, and nothing merges without it.

**Scope.** Run `mobile-ci.yml` on `main`. Add a backend job that starts the local Supabase stack,
replays the migrations and runs `pnpm backend:test`. The owner turns on branch protection with both
jobs required. Pushing is the owner's call.

**Done when.**
- [ ] A green run of both CI jobs on `main`'s head is linked in the tracker
- [ ] A deliberately failing check on a branch is shown to block merging (run linked)
- [ ] Branch protection with the required checks is on (owner; capture in `docs/evidence/PL-1/`)

### MS-0 · Ground truth
- **Lane:** Milestones · **Size:** S · **Milestone:** M0 · **Label:** M0 ground truth
- **Needs:** OW-1, OW-2, AR-1, QA-2, QA-9, PL-1

**Exit.** One UI direction, every external dependency registered, a frozen architecture and
contract, a clean green `main`, docs that agree with the code, and quality gates that only go up.

**Exit checks.**
- [ ] Every goal this gate needs is Done, with its handoff in the tracker
- [ ] On a fresh clone of `main`, `pnpm check` and `pnpm backend:test` pass, and hosted CI is green on the same commit
- [ ] The architecture record is approved and the contract package is versioned
- [ ] `node scripts/plan/build.mjs --check` passes: every card has a contract, and every PRD scenario and decision has a ledger row
- [ ] Every DEC row in the ledger has an owner goal and a recorded state; none claims an unproven approval

---

## M1 · Production platform

### OW-3 · Open the platform accounts
- **Lane:** You · **Size:** M · **Milestone:** M1 · **Label:** platform accounts
- **Needs:** OW-2, AR-1

**Outcome.** The accounts staging needs exist in the owner's name, with spend caps where they bill.
Narrowed on 16 Dec 2026 (D25): the domain, email sender, AI key and Google sign-in clients moved to
OW-3.later, so staging (PL-2) does not wait for accounts the app does not use yet.

**PRD.** §§21.1, 23.2, 27 (DEC-02, DEC-08, DEC-09).

**Do.**
- A Supabase organisation with separate staging and production projects in the chosen region (D1: Mumbai, `ap-south-1`).
- Error monitoring with two projects (app and server); the free plan is enough.
- An Expo/EAS project.

Put spend alerts on everything that bills; a free plan with no card is recorded as such.

**Done when.**
- [ ] `docs/evidence/OW-3/accounts.md` lists the Supabase staging and production projects (separate), the Expo/EAS project and the error-monitoring projects, each with its owner and region, with no secret in it; secrets are in a password manager
- [ ] Each of these accounts has a spend alert, or is recorded as a free plan with no billing (one note or capture per account)

### OW-3.later · Open the deferred accounts *(new 16 Dec)*
- **Lane:** You · **Size:** M · **Milestone:** M1 · **Label:** later accounts
- **Needs:** OW-3

**Outcome.** The accounts that were deferred until the app is built exist in the owner's name. The
owner deferred them on 16 Dec 2026 (D25); until then sign-in uses Supabase only (email and phone,
D24) and email goes through Supabase's built-in sender.

**PRD.** §§5.1, 21.1, 23.2, 27 (DEC-08, DEC-09).

**Do.**
- A domain and DNS.
- Transactional email (SMTP) with a verified sending domain (D12: Resend).
- An AI provider key with a low staging spend cap.
- Google OAuth clients for web, Android and iOS (the Android client needs OW-4's signing key SHA-1).

**Done when.**
- [ ] `docs/evidence/OW-3/accounts.md` lists the domain, email sender, AI provider and Google sign-in clients, each with its owner and region, with no secret in it
- [ ] Spend alerts are set on each of them that bills, the AI key with a low staging cap (one note or capture per account)

### PL-2 · Staging environment end to end
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M1 · **Label:** staging live
- **Needs:** OW-3, PL-1

**Outcome.** A staging backend, deployed from `main` by CI, that a staging build of the app uses for
a day.

**PRD.** §§21.1, 22.1, 23.2.

**Scope.**
- CI applies migrations and server functions to staging from `main`.
- Staging auth settings: redirect URLs, password rule, email templates.
- Private storage buckets.
- `apps/mobile/.env.example` listing every `EXPO_PUBLIC_*` variable.
- No privileged key in any client bundle.
- Error monitoring in the app and on the server.

**Done when.**
- [ ] A CI run deploys `main` to staging and records the migration version (run linked)
- [ ] A staging Android build signs in, logs a workout and a meal, and the rows appear in staging (`docs/evidence/PL-2/`)
- [ ] A scan of the built bundle finds no service-role key, and error monitoring received one app and one server test event

### PL-3 · Auth email that arrives
- **Lane:** S1 Platform · **Size:** S · **Milestone:** M1 · **Label:** email + reset
- **Needs:** PL-2, MB-1, OW-3.later

**Outcome.** Sign-up verification, password reset and email change reach a real inbox from staging.

**PRD.** §5.1.

**Done when.**
- [ ] SPF and DKIM pass for the sending domain (header capture in `docs/evidence/PL-3/`)
- [ ] Verify, reset and email change are each walked on a phone against staging, with captures in `docs/evidence/PL-3/`

### PL-4 · Production environment
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M1 · **Label:** production live
- **Needs:** PL-2

**Outcome.** Production runs apart from staging (identity, data, storage, keys) on the owner's
domain, and deploys only through a required reviewer.

**PRD.** §§22.1, 23.2.

**Done when.**
- [ ] A production deploy passes through the required reviewer, and the public health/version endpoint reports the release over HTTPS
- [ ] Staging and production share no key, bucket or user pool (settings evidence in `docs/evidence/PL-4/`)

### PL-5 · Backups and the restore drill
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M1 · **Label:** restore drill
- **Needs:** PL-4

**Outcome.** A restore has been done once, within the selected RPO of 15 minutes and RTO of 4 hours,
so backups are proven rather than assumed. The erasure signal moved to PL-11 on 23 Dec 2026.

**PRD.** §§22.3, 23.1 (backup row), 23.2; NF-11; DEC-09.

**Done when.**
- [ ] `docs/evidence/PL-5/restore-drill-<date>.md` records a point-in-time restore into an isolated project, the measured RPO and RTO, and yesterday's data found
- [ ] The object and photo backup policy is in the architecture record: a nightly copy, or an explicitly accepted gap (DEC-09)
- [ ] The external erased-accounts register is provisioned, the Vault secrets `ai_worker_url` and `ai_worker_key` that the database uses to wake the worker are set, and a hosted erasure completes with the register (OD23-QA12)
- [ ] The NF-11 and DEC-09 ledger rows have pass results pointing at the drill

### PL-11 · Tell an erased account it was erased *(new 23 Dec)*
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M1 · **Label:** erasure signal
- **Needs:** MS-3

**Outcome.** A phone can tell "this account was erased" from "this token was revoked" (the D17
follow-up, tracker OD19-ER). Split from PL-5 on 23 Dec 2026 because it needs no production project; it
owns the tombstone register.

**PRD.** §§22.3, 23.2.

**Done when.**
- [ ] A versioned RPC `account_erasure_status_v1(p_user)` that works without a session returns `erased` only for an account whose erasure the tombstone register has confirmed, and `unknown` for every other id (live, revoked, never existing) with the same reply shape, is rate-limited and returns nothing else; integration tests on a disposable replay cover a live account, a revoked token, a never-existing id and an erased one
- [ ] It ships with the contract version bump and snapshot, regenerated `database.types.ts` and a row in `docs/evidence/QA-9/rpc-test-inventory.md`, and the retention rule (the signal lasts as long as the tombstone) is written in the architecture record
- [ ] The app tells an erased member so in plain words, and a merely revoked session still asks them to sign in again (screen tests)

### PL-6 · Push notifications switched on
- **Lane:** S1 Platform · **Size:** S · **Milestone:** M1 · **Label:** push on
- **Needs:** PL-2

**Outcome.** Transactional pushes such as "your analysis is ready" go through one server adapter, and
private content never appears on the lock screen. Delivery to a real device needs push credentials
from a Google/Firebase account, which is deferred, so that proof is OW-16.

**PRD.** §19.3.

**Done when.**
- [ ] The server's push adapter builds and sends a push to a test transport, with retries and dead-token removal tested (delivery to a real device moved to OW-16 on 23 Dec 2026)
- [ ] A test shows push payloads carry no meal text, body values or names; with notifications denied, in-app notices still work

### OW-16 · Push credentials and one push on a real phone *(new 23 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M1 · **Label:** push proof
- **Needs:** PL-6

**Outcome.** The push credentials exist and a real push arrives on an Android phone. Split out of PL-6
on 23 Dec 2026: creating the Google/Firebase project is the owner's account step (deferred, 16 Dec).

**Done when.**
- [ ] A push sent through the server's push adapter from staging arrives on an Android device (capture in `docs/evidence/PL-6/`)

### PL-9 · Monitoring, alerts, feature flags and the runbook *(new 25 Oct)*
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M1 · **Label:** ops + runbook
- **Needs:** PL-2

**Outcome.** Operators see problems before members do. They can switch off AI, messaging or the gym
layer without touching workouts, and have a written response for each known incident.

**PRD.** §§23.1 (availability), 23.2; AC32; NF-05, NF-06.

**Done when.**
- [ ] Alerts for the §23.2 signals are defined as checked-in rules, each with a threshold and a route, and one is seen to fire into a local test sink (`docs/evidence/PL-9/`); wiring them to a live monitoring service is OW-19. The signals: errors, latency, outbox age, job failures, AI cost, webhook lag, receipt numbering, deletion and export deadlines, and backup success
- [ ] Feature flags disable AI, messaging and the gym layer while workout logging keeps working (tested)
- [ ] `docs/operations/RUNBOOK.md` covers provider outage, tenant leak, billing mismatch, failed deletion, backup restore and incident or breach, and one is exercised as a drill
- [ ] Logs are redacted and correlated by request and operation ID (a test asserts no phone, meal text or token appears in a log line)

### AI-1 · Production AI provider, guarded
- **Lane:** S6 Food, AI & Pro · **Size:** S · **Milestone:** M1 · **Label:** real AI, guarded
- **Needs:** PL-2

**Outcome.** Deployed environments call the real model through the AI gateway and cannot silently
fall back to a test provider.

**PRD.** §§10, 21.1, 23.2; DEC-08.

**Done when.**
- [ ] A test shows a deployed configuration with the test provider refuses to start
- [ ] The model ID is checked against the provider's current list and pinned in config, and the gateway enforces a monetary spend cap (tested with a tiny cap)

### OW-18 · Real AI key: sample costs on staging *(new 23 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M1 · **Label:** AI cost proof
- **Needs:** AI-1, OW-3.later

**Outcome.** The real provider answers on staging and the cost of a request is known. Split from AI-1: the key is the owner's account step.

**Done when.**
- [ ] The cost of a sample text and a sample photo request on staging is recorded in `docs/evidence/AI-1/cost.md`

### OW-19 · Live alerting and the staging dashboard *(new 23 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M1 · **Label:** alerts live
- **Needs:** PL-9, PL-10

**Outcome.** The alert rules reach a person through a live monitoring service, and the funnel is visible on staging. Split from PL-9 and PL-10: both act on the owner's service accounts.

**Done when.**
- [ ] One alert rule fires from staging and reaches the owner (`docs/evidence/PL-9/`)
- [ ] A staging dashboard shows the launch funnel

### MS-1 · Production platform
- **Lane:** Milestones · **Size:** S · **Milestone:** M1 · **Label:** M1 platform
- **Needs:** PL-3, PL-4, PL-5, PL-6, OW-16, PL-9, PL-11, AI-1, OW-18, OW-19

**Exit.** Staging and production run on the owner's accounts, deployed from `main` by CI, with email,
push, the real guarded AI provider, alerts, flags, a runbook and a proven restore.

**Exit checks.**
- [ ] Every goal this gate needs is Done, with its handoff in the tracker
- [ ] `main`'s head is deployed to staging by CI, and production deploys only through the required reviewer
- [ ] `node scripts/plan/status.mjs gate MS-1` shows no open ledger row (NF-11, DEC-02, DEC-09)
- [ ] The restore drill met RPO ≤15 min and RTO ≤4 h

---

## M2 · Momentum foundations

### DS-1 · Colour tokens and theme
- **Lane:** S3 Design · **Size:** M · **Milestone:** M2 · **Label:** colour tokens
- **Needs:** QA-1

**Outcome.** Every colour comes from Momentum's semantic roles, in dark and light, with a
system/light/dark preference.

**PRD.** §19.1; [docs/22 §4](../22-UI-MOMENTUM.md); [THEMING.md](../THEMING.md).

**Existing work.** `apps/mobile/src/theme/`: `themes/momentum.json`, `theme.ts`,
`ThemeProvider.tsx`, the preference store and their tests. Also `scripts/generate-palette.ts` and
the design-rule lint.

**Done when.**
- [ ] The palette regenerates from seed `#C6F432` by script with no diff, and contrast tests pin every text, action, error, coach and gym pair in both themes, including the light-lime-as-container rule
- [ ] The lint guard rejects a literal colour outside theme files (seen to fail)
- [ ] Today in both themes on an Android release build sits beside Figma page 02 in `docs/evidence/DS-1/`

### DS-2 · Type ramp and fonts
- **Lane:** S3 Design · **Size:** M · **Milestone:** M2 · **Label:** type + fonts
- **Needs:** QA-1

**Outcome.** Words, figures and Hindi each have the right licensed typeface and the Momentum ramp.

**PRD.** §§19.1, 23.1 (text scaling); DEC-16 (font rights); docs/22 §4.

**Existing work.** Google Sans Flex, Roboto Condensed and Noto Sans Devanagari bundled with OFL
notices (002).

**Done when.**
- [ ] The ramp (Display 56/44/36, numbers up to 112) is in the tokens with tests, and the lint guard rejects a literal font size or family (seen to fail)
- [ ] Each bundled font's licence file is in the repo and listed in the in-app licences data
- [ ] English and Devanagari samples render at 100% and 200% text on an Android release build without clipping (`docs/evidence/DS-2/`)

### DS-3 · Motion and haptics
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M2 · **Label:** motion + haptics
- **Needs:** QA-1

**Outcome.** One motion system with spring tokens and haptics. It respects Reduce Motion everywhere
and never slows the set commit.

**PRD.** §§19.1, 23.1 (Reduced Motion); docs/22 §5.

**Done when.**
- [ ] Spring tokens and a shared `useReducedMotion` exist, and with Reduce Motion on every animated primitive renders its end state at once (one test per primitive)
- [ ] Haptics map to moments (confirm on set logged; success on rest end, PR and check-in), each with a non-haptic equivalent, and are tested
- [ ] No animation runs on the set-commit path before the durable acknowledgement (test or trace in the handoff)

### DS-4 · Component kit
- **Lane:** S3 Design · **Size:** L · **Milestone:** M2 · **Label:** component kit
- **Needs:** DS-1, DS-2, DS-3

**Outcome.** Every Momentum component exists once, tested, so screen sessions compose rather than
invent.

**PRD.** §§19.1, 19.3, 23.1 (accessibility); docs/22 §§3–5.

**Existing work.** `apps/mobile/src/ui/`: AppButton, AppText, Card, Choice, Field, Header,
ProgressRing, Screen. The dev gallery.

**Scope.** Wavy progress (linear and circular), the 96 dp primary action, the connected button
group, shape badges, the ring, the AI proposal card (neutral card, violet ink, dashed border), tonal
chips, cards on the corner tokens, Material Symbols Rounded icons, list rows, sheets, dialogs,
banners, and the building blocks of the §19.3 states.

**Done when.**
- [ ] Each component has tests for its states, Reduce Motion, 200% text and its screen-reader label and role
- [ ] Every AI proposal has a visible text label; a tappable proposal has an identifiable text control or a boundary with at least 3:1 contrast, and no proposal state relies on colour or the decorative coach outline alone
- [ ] Touch targets are at least 48 dp, and the logger sizes (96 dp primary, at least 56 dp secondary) are asserted in tests
- [ ] The dev gallery is captured in both themes on an Android release build in `docs/evidence/DS-4/`

### DS-5 · Shell and navigation
- **Lane:** S3 Design · **Size:** M · **Milestone:** M2 · **Label:** shell + tabs
- **Needs:** DS-4

**Outcome.** The app's frame is Momentum on both platforms: the member and staff shells, the
workspace seam, deep-link resolution and safe denial.

**PRD.** §19.1; DEC-12 (minimum OS); docs/22 §§7–8.

**Existing work.** `src/app/(member)/_layout*.tsx`, `src/app/gym/[gymId]/(tabs)/`.

**Done when.**
- [ ] Shell tests cover both tab sets through one `tabsFor(workspace, role)` seam. Member: Today · Train · Food · Progress · Gym, with Gym hidden until enabled and Join gym when unlinked. Staff: Today · Members · Money · Visits · More, with restricted actions absent for front desk
- [ ] Deep-link tests resolve identity, then tenant, consent and entitlement before showing content; a denied or missing route returns to the current workspace
- [ ] The minimum Android and iOS versions and the native dependency versions are in the architecture record, and the DEC-12 (MS-2) ledger row has a pass result

### G14.app · Strings catalog, locale formats and the Hindi spine
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M2 · **Label:** i18n spine
- **Needs:** QA-1, AR-1

**Outcome.** Every screen speaks through `t()` with en-IN and hi-IN formats, so complete Hindi
(G14.hi) is translation work, not a rewrite.

**PRD.** §§2, 5.3, 19.1, 23.1; ID04–ID06.

**Existing work.** `apps/mobile/src/lib/i18n/`: typed `en.ts` and `hi.ts`, with a parity test.

**Done when.**
- [ ] The catalog parity test and a source scan for user-facing literals each fail on a planted literal, and the scan covers every directory that holds screens
- [ ] en-IN and hi-IN formatter tests pass (₹1,00,000, dates, plurals, units)
- [ ] The language preference persists locally and through the profile contract, and docs/23 §9 states the rule: every string on a screen goes through the catalog

### MS-2 · Momentum foundations
- **Lane:** Milestones · **Size:** S · **Milestone:** M2 · **Label:** M2 foundations
- **Needs:** DS-5, G14.app

**Exit.** Tokens, type, motion, the component kit, both shells and the strings catalog are on
`main`. Screen sessions can now run in parallel.

**Exit checks.**
- [ ] Every goal this gate needs is Done, with its handoff in the tracker
- [ ] The colour, font-size and string guards each fail on a planted violation on `main` (the gatekeeper re-runs them)
- [ ] The kit gallery and both shells render in both themes on an Android release build from `main`
- [ ] `node scripts/plan/status.mjs gate MS-2` shows no open ledger row (DEC-12 minimum OS)

---

## M3 · Member core

After the reset, M3 builds the member product rather than restyling one. Each `MB` goal delivers
one domain's schema, policies, commands and contract (SP3). The `SC` and `AP` goals deliver its
screens against the Figma frames. QA-11 and QA-3 prove the result on release builds.

### CT-1 · Exercise catalogue and three starter programmes *(new 25 Oct)*
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M3 · **Label:** exercise content
- **Needs:** AR-1

**Outcome.** At least 200 source-reviewed exercises and three reviewed starter programmes, seeded
idempotently, so a new member can train on day one.

**PRD.** §§6.1, 21.4, 27 (PROD-02 counts); DEC-16 (seed rights); TR01–TR03.

**Existing work.** `supabase/development-catalogue.sql`, a development fixture rather than launch
content.

**Done when.**
- [ ] At least 200 distinct exercises with muscles, equipment, English instructions and source, licence and version metadata; a test counts them and rejects a record without provenance
- [ ] Three starter programmes with prescriptions exist, with the reviewer and date recorded in `docs/evidence/CT-1/`
- [ ] The seed is idempotent and never touches user rows (a test seeds twice over existing user data)
- [ ] Every record has a Hindi name and instructions, or is listed for G14.hi

### MB-1 · Identity, adult onboarding, sessions and preferences *(new 25 Oct)*
- **Lane:** S8 Member backend · **Size:** L · **Milestone:** M3 · **Label:** identity + profile
- **Needs:** AR-1

**Outcome.** Adults create and recover accounts by email, Google or Apple. They finish resumable
onboarding and keep their preferences, and can list and revoke their sessions. Phone sign-in is G13.

**PRD.** §§4.2, 5.1–5.3, 22.1–22.2; ID01–ID06; AC16, AC30 (identity part).

**Existing work.** Email sign-in, signup and reset initiation, and the server-side adult check (002);
`features/auth/`.

**Done when.**
- [ ] Integration tests cover email signup, verify and reset; Google and Apple sign-in through their adapters (local test configuration); unverified email; a reused reset token; and linking without automatic account merge
- [ ] The server rejects under-18 dates of birth, notice versions and acceptances are recorded, and onboarding resumes at the right step after a kill (tests)
- [ ] A revoked session fails on its next request, and a user can read only their own profile (cross-user test)
- [ ] AC16 fixtures (timezone and unit changes, DST and date boundaries) pass in TypeScript and SQL, and the contract is published (SP3)

### MB-1.offline · Open offline beyond one hour, and refuse a removed account *(new 18 Dec)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M3 · **Label:** offline open
- **Needs:** MB-1, SC-5

**Outcome.** An admitted member who last opened the app yesterday and has no signal at the gym opens
the app on their own data instead of the welcome screen (D15). A removed or disabled account is
still refused offline, because a taken-back admission outranks the cached profile (D17, option A).
Both applied by default on 18 Dec 2026, owner may overrule (tracker OD18-D15, OD18-D17).

**PRD.** §§5.1, 20; ID01–ID03; NF-07.

**Existing work.** `apps/mobile/src/data/MemberProvider.tsx` opens offline on a cold start only
within about one hour of the last sign-in refresh (the access token lasts 3,600 seconds). After
that, a failed refresh because of the network sends the member to the welcome screen after about
25 seconds. An independent verifier checked the fix idea in node; it was never run on a phone.

**Done when.**
- [ ] A cold start with no network, more than one hour after the last refresh, opens the admitted account's cached screens and keeps the stored session; a refresh that fails because of the network never discards it (tests with the refresh failing by network, by server refusal and by timeout)
- [ ] D17: a session the server has refused (account deleted, disabled or revoked) is refused on the next start and clears the cache, and the cache never outranks a server refusal; an account that was never admitted on this device is not opened from a cache (tests, mutation-checked)
- [ ] On the reference phone with a release build: sign in, switch the phone to flight mode, wait out the token life (or use the test clock) and cold-start: the member's Today opens in under 3 s with the offline notice, and a disabled test account is refused after the network returns (journey, recorded in `docs/evidence/MB-1.offline/`)

### MB-2 · Exercises, programmes, schedule and occurrences *(new 25 Oct)*
- **Lane:** S8 Member backend · **Size:** L · **Milestone:** M3 · **Label:** plans + schedule
- **Needs:** MB-1, CT-1

**Outcome.** Members customise exercises, build programmes and days, and schedule them. Every
workout attaches to the right planned occurrence.

**PRD.** §§4.1, 6.1–6.3; TR01–TR03; AC15 (training part), AC38.

**Existing work.** Programme snapshots, a rolling one-year schedule horizon and explicit occurrence
selection (002); `scheduling_and_history.sql`.

**Done when.**
- [ ] Custom exercise versions and programme, day and prescription create/edit/order/archive with base revisions pass integration tests, and archived items stay findable
- [ ] AC38 fixtures pass: missed Monday vs Tuesday vs unscheduled, completion up to 7 days late, one session per occurrence, and deletion resets the occurrence
- [ ] AC15, training part: editing or archiving after a completed session leaves its snapshot unchanged (test)
- [ ] Every table has RLS with cross-user tests, and the contract is published (SP3)

### MB-3 · Live logging and the durable offline outbox *(new 25 Oct)*
- **Lane:** S8 Member backend · **Size:** L · **Milestone:** M3 · **Label:** logger + outbox
- **Needs:** MB-2

**Outcome.** A set is durable on the phone the moment the member sees it logged. It survives a
process kill and syncs exactly once.

**PRD.** §§7.1–7.3, 20.1–20.3; TR04–TR07, TR10; AC01, AC14, AC29 (M), AC32 (M); NF-01, NF-07.

**Existing work.** Encrypted local store (SQLCipher with a SecureStore key; IndexedDB with AES-GCM on
web). Serialized mutations, and an outbox with stable identity, base revisions and replay semantics
(002). `src/data/member-store.ts`, `src/data/cache.*.ts`.

**Done when.**
- [ ] Fault tests pass (AC14, AC29 member part): a double tap makes one set; a kill right after local feedback leaves the set there on relaunch; a replay returns the original outcome; changed replay input or a stale revision goes to conflict review
- [ ] Logging out or switching user with queued work never sends it under another account (test)
- [ ] The rest timer, plate calculator and superset rules have domain fixtures, and logging works with the backend down (AC32 member part)

### MB-3.perf · Durable commit p95 on the reference Android device
- **Lane:** You · **Size:** S · **Milestone:** M3 · **Label:** commit speed proof
- **Needs:** MB-3, MB-3.fast, QA-11

**Outcome.** Measured proof that a logged set is durable in under 100 ms on the reference Android
phone. Split out of MB-3 on 6 Dec 2026, at the owner's approval, so the logging and outbox work can
merge before the phone test. It still gates the member core: QA-3 needs it. On 12 Dec 2026 the owner
approved the SC-1 split (D21, D22): the phone run now waits for MB-3.fast, because SC-1 measured the
store's own write at p95 111.8 ms on the CPH2381, and for QA-11, which writes `docs/evidence/devices.md`.
The owner named the OnePlus CPH2381 as the reference Android device (D20, 12 Dec 2026).

**PRD.** NF-01.

**Existing work.** The harness, the emulator figures and the procedure are on MB-3
(`docs/evidence/MB-3/commit-p95-procedure.md`, `scripts/perf/commit-p95.mjs`).

**Done when.**
- [ ] Durable commit p95 is under 100 ms over at least 200 commits in 20 sessions, on a release build on the reference Android device (the OnePlus CPH2381 named in `docs/evidence/devices.md`), recorded in `docs/evidence/MB-3/commit-p95-reference-device.md`, which must say "Meets the bar on the reference device" (an emulator figure never counts)

### MB-3.fast · Durable set-commit path within budget on a phone *(new 12 Dec)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M3 · **Label:** commit write speed
- **Needs:** MB-3

**Outcome.** The store's `logSet` leaves the UI room inside NF-01 on a real phone (MB-3 emulator p95
20.6 ms; SC-1 measured the store path at p95 111.8 ms on a CPH2381). Split out of SC-1 on 12 Dec 2026,
at the owner's approval (D21, D22).

**PRD.** §§20.1, 23.1; NF-01.

**Existing work.** The store-only harness and procedure are on MB-3 (`scripts/perf/commit-p95.mjs`,
`docs/evidence/MB-3/commit-p95-procedure.md`). SC-1's finding is in `docs/plan/runs/SC-1/triage-attempt1.md`.

**Done when.**
- [ ] The store-only harness (`scripts/perf/commit-p95.mjs`) is run on a physical Android phone (the reference device in `docs/evidence/devices.md`) with the heavy member and recorded in `docs/evidence/MB-3.fast/` before any change
- [ ] Store durable-commit p95 is 50 ms or less on that phone over 200 commits in 20 sessions on a release build, with the same harness
- [ ] Durable-before-acknowledge and the AC14 fault tests still pass, and listeners are notified in an order that is tested

### MB-3.merge · Set conflicts per PRD §20.3 *(new 12 Dec)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M3 · **Label:** set merge
- **Needs:** MB-3

**Outcome.** New sets from two devices merge, and a same-set conflict offers Keep server or a reviewed
new correction, never a retry loop. Split out of SC-1 on 12 Dec 2026, at the owner's approval (D21, D22).

**PRD.** §20.3; AC14, AC29 (M).

**Existing work.** The MB-3 outbox review API (`docs/evidence/MB-3/review-api.md`). Today the server
raises 40001 on any workout-revision mismatch, even for a `set.commit` with a new set id, and
`retryOperation` resends the same base revision and fails again.

**Done when.**
- [ ] `set.commit` with a new set id succeeds against a changed workout revision, with no 40001 (integration test with two devices on a disposable replay)
- [ ] Same-set edits and deletes with a stale revision still conflict, and the store has an operation that applies the local version as a new correction on the current server revision after review (tests); `docs/evidence/MB-3/review-api.md` is updated
- [ ] `pnpm backend:test` passes and the contract is published if it changed

### MB-4 · History, corrections and training analytics *(new 25 Oct)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M3 · **Label:** history + analytics
- **Needs:** MB-3

**Outcome.** Members find previous work instantly. Volume, frequency, e1RM, PRs and adherence match
the formula contract and recompute after corrections.

**PRD.** §§8.1–8.2; TR08–TR09; AC02, AC03, AC17.

**Done when.**
- [ ] Shared formula vectors (volume, versioned e1RM, PR, frequency, adherence) pass in TypeScript and SQL from one fixture file, including AC03: 1,920 kg·reps and e1RM 101.333…
- [ ] AC02: the previous occurrence is the latest earlier completed work, never the current draft (test)
- [ ] AC17: deleting or editing the strongest set recomputes the next-best PR and the summaries, and a past session keeps its timestamps and duration unless explicitly corrected (test)

### MB-5 · Food catalogue, diary, recipes and targets *(new 25 Oct)*
- **Lane:** S6 Food, AI & Pro · **Size:** L · **Milestone:** M3 · **Label:** food diary
- **Needs:** MB-1

**Outcome.** Members log food with household portions, quick add, custom foods, recipes and copy,
against effective-dated targets. Unknown values show as unknown.

**PRD.** §§9.1–9.3, 20.1 (drafts), 27 (PROD-12); FD01–FD05; AC04 (manual part), AC15 (food part), AC18.

**Existing work.** Manual meals and targets with online confirmation, and separate unsaved drafts
(002); `features/food/`.

**Done when.**
- [ ] Food versions, servings and household portions, custom foods, quick add, recipes, copy and favourites pass integration tests, with RLS cross-user tests
- [ ] AC18: null macros count as unknown, not zero; coverage is shown; negative remaining is allowed (tests)
- [ ] AC15, food part: editing a food or recipe leaves logged meals unchanged (test)
- [ ] Unsaved drafts survive relaunch and never change totals, and Save needs a connection (tests); the contract is published (SP3)

### MB-6 · Body records, private photos, goals and Today *(new 25 Oct)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M3 · **Label:** body + goals
- **Needs:** MB-4, MB-5

**Outcome.** Body entries, private progress photos and goals are stored and calculated as specified,
and Today agrees with every source.

**PRD.** §§11.1–11.3, 18.1; PG01–PG04; AC05 (Today part), AC19, AC42, AC44 (storage part).

**Done when.**
- [ ] AC19 and AC42 fixtures pass: the latest daily value, means of measured days with the sample count, no interpolation, and the strength-goal rules for load basis, window and baseline
- [ ] Photos are in private storage behind signed URLs, and the 1 GiB / 2,000-image cap reserves atomically under concurrent uploads (AC44 storage part)
- [ ] Today's aggregates equal the source records after edits and deletes (AC05 Today part, test)

### MB-7 · Account lifecycle: export, erasure, notifications and support *(new 25 Oct)*
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M3 · **Label:** export + erasure
- **Needs:** MB-6

**Outcome.** Members export everything and erase their account on the selected timeline. They get
transactional notices and reminders, and can reach support. An erased user never comes back after a
restore.

**PRD.** §§5.3, 19.3, 22.3; AC05 (export and deletion), AC30 (M), AC31 (M, notifications).

**Done when.**
- [ ] An export job produces a complete manifest of every personal entity within 24 hours (a test checks the manifest against the entity list)
- [ ] Erasure follows the §22.3 lifecycle; restoring a pre-erasure snapshot into a scratch database and replaying tombstones does not resurrect the user (test)
- [ ] The notification inbox keeps read and unread state with direct destinations, reminders follow the selected days, time and opt-out, and no fake "missed workout" push exists (tests)
- [ ] The account-deletion request endpoint used by the public web page is tested; QA-5 checks the page in production

### QA-11 · Critical-journey and fault suite on release builds *(new 25 Oct)*
- **Lane:** S7 Quality · **Size:** M · **Milestone:** M3 · **Label:** journey suite
- **Needs:** MB-3, DS-5

**Outcome.** Acceptance scenarios run as scripted journeys on a release build, locally and in CI, with
fault injection, so every result in the ledger can be reproduced.

**PRD.** §§23.1 (reference device, network profile), 23.2 (critical journeys in CI), 25; PD-04.

**Done when.**
- [ ] The journey tool is chosen and recorded, and AC01 and AC14 (including a process kill after local feedback) run on an Android release build from one command
- [ ] CI runs the journeys on an emulator, nightly or on demand, and keeps the results by date (run linked)
- [ ] `docs/evidence/devices.md` names the reference Android device(s) (the owner named the OnePlus CPH2381 on 12 Dec 2026), their OS versions and the fixed network profile
- [ ] A deliberately broken journey fails the suite (seen once)

### SC-1 · Live logger hero loop
- **Lane:** S3 Design · **Size:** L · **Milestone:** M3 · **Label:** logger loop
- **Needs:** MS-2, MB-4

**Outcome.** The screens a member uses every session are built in Momentum with real data: logging,
rest, finish and records. Rewards appear only for real events. Narrowed on 12 Dec 2026, at the
owner's approval (D21, D22): the tap-speed proof moved to SC-1.perf, the full conflict choices to
SC-1.review, and the Light check follows SC-5's accepted Light-token method.

**PRD.** §§7, 8.2 (provisional and final PR), 19.2 (E); AC01, AC14; NF-01. Screens E-03 logger, E-04
rest, E-08 complete, E-11 PR (docs/22 page 02).

**Existing work.** `features/training/WorkoutScreen.tsx`, `app/workout/[id].tsx`. Attempt 1 is on
branch `plan/sc-1-logger-loop` (`docs/plan/runs/SC-1/triage-attempt1.md`).

**Done when.**
- [ ] Screen tests cover data, empty, offline, pending, durable, synced and rejected states, and every string goes through `t()`
- [ ] AC01 and AC14 pass through the UI on an Android release build (journey runs linked in the handoff)
- [ ] A set the server rejects, or a conflict from another device, is listed in the sync centre with Keep server, and with Keep mine wherever the MB-3 review API can honour it (otherwise a hint); it never silently blocks Finish and clears once decided (journey on an Android release build)
- [ ] Each screen sits beside its Figma Dark frame in `docs/evidence/SC-1/` with Build Dark and Build Light, and the Light build is checked against the Momentum Light tokens (owner-accepted method, as SC-5)

### SC-1.perf · Logger tap-to-durable p95 on the reference device *(new 12 Dec)*
- **Lane:** S3 Design · **Size:** S · **Milestone:** M3 · **Label:** logger tap speed
- **Needs:** SC-1, MB-3.perf, QA-11

**Outcome.** A set logged through the real logger is durable in under 100 ms (NF-01), measured on the
reference phone. Split out of SC-1 on 12 Dec 2026, at the owner's approval (D21, D22). QA-3 needs it.

**PRD.** §23.1; NF-01.

**Existing work.** `docs/evidence/SC-1/tools/` and `docs/evidence/SC-1/tap-p95-CPH2381.md` on branch
`plan/sc-1-logger-loop` (attempt 1: tap-to-durable p95 170.6 ms; touch to handler p95 59.9 ms; store
write alone p95 111.8 ms, which MB-3.fast fixes first).

**Done when.**
- [ ] Tap-to-durable p95 through the UI is under 100 ms on the reference device named in `docs/evidence/devices.md` (the OnePlus CPH2381), at least 200 commits in 20 sessions, release build, recorded in `docs/evidence/SC-1.perf/`
- [ ] Touch to handler p95 is reported separately, and the logger's JS-thread work during a commit (the 1 s clock, the wavy progress) has a test or trace showing it does not delay the press handler

### SC-1.review · Correction-on-conflict in the sync centre *(new 12 Dec)*
- **Lane:** S3 Design · **Size:** S · **Milestone:** M3 · **Label:** logger review
- **Needs:** SC-1, MB-3.merge

**Outcome.** The sync centre offers every choice MB-3.merge supports, so a member can settle any set
conflict from the screen. Split out of SC-1 on 12 Dec 2026, at the owner's approval (D21, D22). QA-3
needs it.

**PRD.** §20.3; AC14, AC29 (M).

**Done when.**
- [ ] A set made stale only by another device's new set syncs with no review item (journey on an Android release build)
- [ ] A same-set conflict offers Keep server and Apply as correction through the MB-3.merge API, clears once decided, and never silently blocks Finish (journey and screen tests, strings through `t()`)

### SC-2 · Train, logger details and history
- **Lane:** S4 Member app · **Size:** L · **Milestone:** M3 · **Label:** train + history
- **Needs:** SC-1

**Outcome.** Everything under Train works in Momentum: programmes, the library, the schedule, the rest
of the logger and history.

**PRD.** §§6, 7, 8.1, 19.2 (C, D, E, F); AC01, AC02, AC15, AC38. Screens C-01…C-09, D-01…D-04, E-01,
E-02, E-05, E-06, E-07, E-09, E-10, E-12, E-13 supersets and F-01…F-07 (docs/22 pages 07–08).

**Existing work.** `features/training/`: Train, Programme, ExercisePicker, ExerciseDetail,
CustomExercise, Schedule, History, EditSet and Plates screens.

**Done when.**
- [ ] Each listed screen exists with the §19.3 states and tests, and every string goes through `t()`
- [ ] AC02, AC15 (training part) and AC38 pass through the UI on an Android release build (journey runs linked)
- [ ] Recovery (E-10) resumes an interrupted session after a kill on a release build (journey)
- [ ] The screens in both themes sit beside their Figma frames in `docs/evidence/SC-2/`

### SC-3 · Today, progress, body and goals
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M3 · **Label:** today + progress
- **Needs:** MS-2, MB-6

**Outcome.** Today, analytics, body and goals screens show real data, and the charts work by touch
and by screen reader.

**PRD.** §§8.2, 11, 19.2 (B, G, I/J); AC03, AC05, AC19, AC42. Screens B-01…B-05, G-01…G-07,
I-01…I-06 and J-01…J-04.

**Existing work.** `features/today/`, `features/progress/`.

**Done when.**
- [ ] Each listed screen exists with the §19.3 states and tests, and charts have a touch read-out and a text equivalent (tests)
- [ ] AC03, AC05 (Today part), AC19 and AC42 pass through the UI on an Android release build
- [ ] No screen shows invented progress to a new user (an empty-state test per screen)
- [ ] The screens in both themes sit beside their Figma frames in `docs/evidence/SC-3/`

### SC-3.exif · Upright progress photos: orientation fix *(new 12 Dec)*
- **Lane:** S4 Member app · **Size:** S · **Milestone:** M3 · **Label:** photo orientation
- **Needs:** SC-3

**Outcome.** A portrait camera photo is stored upright. The picker reads the Exif Orientation tag, turns
the picture upright, and only then strips the metadata, so progress photos no longer show sideways.
Follow-up to SC-3's open HIGH finding CR-H4. The owner approved the new native dependency
`expo-image-manipulator` (D23, 12 Dec 2026). It must land before MS-5.

**PRD.** §§11, 18.1 (private progress photos); PG01–PG04.

**Existing work.** `apps/mobile/src/data/image-strip.ts` drops Exif Orientation along with APP1; the
plan (an Orientation reader, a picker `upright()` step, and a device check on a 64×32 Orientation-6
fixture whose stored SOF must be 32×64 with no Exif) is in `docs/plan/runs/SC-3/handoff.md` ("Open",
CR-H4, and the shared-file request). The permission system refused the install in SC-3's session, so
nothing was installed or worked around.

**Done when.**
- [ ] `expo-image-manipulator` is installed in `apps/mobile` at the Expo SDK 57 compatible version, pinned, with the lockfile updated and `docs/architecture/004-minimum-os-and-native-versions.md` regenerated (`node apps/mobile/scripts/native-versions.cjs`); the native-floors test passes
- [ ] Orientation is fixed test-first: the red test fails on the current code, and the tests include a rotated-Exif fixture (a 64×32 JPEG with Orientation 6 is stored as 32×64 with no Exif; Orientations 1 and 3 and a file with no Exif are unchanged or correct), with a mutation check that removing the upright step fails a test
- [ ] A device check on a portrait photo on an Android release build: the stored picture shows upright and carries no Exif or location data (capture in `docs/evidence/SC-3.exif/`)
- [ ] The licences list (`apps/mobile/src/features/settings/licence-texts.ts`, `assets/licenses/`) includes the new dependency if its licence requires it, and `pnpm check` passes

### SC-4 · Food screens
- **Lane:** S6 Food, AI & Pro · **Size:** M · **Milestone:** M3 · **Label:** food screens
- **Needs:** MS-2, MB-5

**Outcome.** Manual food logging works end to end in Momentum. The AI screens belong to AI-3 and
the Pro locked state to G15.app.

**PRD.** §§9, 19.2 (H); AC04 (manual part), AC15 (food part), AC18. Screens H-01…H-05 and H-10…H-16.

**Existing work.** `features/food/`: FoodScreen, AddFoodScreen, TargetsScreen.

**Done when.**
- [ ] Each listed screen exists with the §19.3 states and tests, and every string goes through `t()`
- [ ] AC04 (manual part), AC15 (food part) and AC18 pass through the UI on an Android release build
- [ ] An unsaved meal draft survives an offline relaunch and never changes totals (journey)
- [ ] The screens in both themes sit beside their Figma frames in `docs/evidence/SC-4/`

### SC-5 · Auth and onboarding
- **Lane:** S3 Design · **Size:** M · **Milestone:** M3 · **Label:** auth + onboarding
- **Needs:** MS-2, MB-1

**Outcome.** First run works from splash to the first planned workout. Phone sign-in screens (A-11,
A-12) belong to G13 and gym join (A-13, A-14) to G18.app.

**PRD.** §§5, 19.2 (A auth); AC16; DEC-14. Screens A-01…A-10, including A-07a–f and the A-08 target
review.

**Existing work.** `features/auth/`: AuthScreen, OnboardingScreen; `app/auth/callback.tsx`.

**Done when.**
- [ ] Email, Google and Apple sign-in and sign-up, reset and verify run as journeys on an Android release build against local auth
- [ ] Onboarding resumes at the right step after a kill, and an under-18 user is refused with a clear message (journeys)
- [ ] Target estimates on A-08 stay behind a flag until the DEC-14 review passes, and manual targets always work (tests)
- [ ] Each screen is captured in both themes in `docs/evidence/SC-5/`: the Dark build beside its Dark Figma frame, and the Light build on the same sheet checked against the same tokens (the Figma file has no Light frames for the A-xx screens; the owner accepted this on 6 Dec 2026)

### SC-5.staff · Gym staff skip member onboarding *(new 18 Dec)*
- **Lane:** S3 Design · **Size:** S · **Milestone:** M6 · **Label:** staff skip onboarding
- **Needs:** SC-5, G17.app

**Outcome.** A gym owner, manager or front-desk account with no member profile reaches the gym
screens at once, instead of meeting the six member onboarding steps first (D19, applied by default
on 18 Dec 2026, owner may overrule; tracker OD18-D19). A deep link into a gym screen no longer waits
behind member onboarding for such an account.

**PRD.** §§5.1, 12, 19.2 (A, O).

**Existing work.** After SC-5, a staff account with no member profile is sent to the six-step member
onboarding, and a deep link does not skip it (`features/auth/`, the gym workspace gate in `src/app/`).

**Done when.**
- [ ] A signed-in account whose only role is gym staff, with no member profile, lands on the gym workspace from a normal start and from a deep link, with no member onboarding step shown (screen and route tests, mutation-checked)
- [ ] A new member, and an account that is both staff and member without a profile, still get member onboarding; the under-18 refusal and the resume-after-kill behaviour are unchanged (tests)
- [ ] The staff journey passes on an Android release build in English and Hindi, evidence in `docs/evidence/SC-5.staff/`

### MB-1.google · Real Google sign-in on the phone *(new 20 Dec)*
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M3 · **Label:** native Google sign-in
- **Needs:** MB-1, SC-5, OW-3

**Outcome.** A member taps "Continue with Google" on an Android build and signs in, or links Google from
Security settings, with a real Google account against hosted staging. MB-1 built and tested the adapter
with a local fake issuer; SC-5 draws the buttons only when a credential source exists. This goal writes
the real credential source (the owner approved Google sign-in on staging on 20 Dec 2026, OW-3.later row 6).
Apple stays out: iOS is untested and OW-4 is on hold.

**PRD.** §§5.1; ID01–ID03.

**Existing work.** `src/data/identity-providers.ts` (adapter and `CredentialSource`), `features/auth/provider-sign-in.ts`
and `fake-credentials.ts`; staging has Google enabled with the web client; `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`
is set in `apps/mobile/.env.staging`. An Android OAuth client for `com.fitlog.app` exists for the owner's
dev keystore at `~/.fitlog-keys/fitlog-dev.keystore` (alias `fitlogdev`, password only in the owner's
environment and password manager, never in the repo or a prompt).

**Done when.**
- [ ] Sign-in uses Supabase OAuth (owner, 21 Dec); for linking from Security settings, a native Google credential source returns an ID token for the hashed nonce with the web client id from `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`; it is used only when that id is set, a cancel returns `cancelled`, and the buttons stay hidden when it is not set (unit tests, mutation-checked)
- [ ] The new native dependency is declared, the app config and build still pass `pnpm check`, and no client secret, keystore password or token is read from or written to the repo
- [ ] A dev build can be signed with the owner's dev keystore from a path and password in the environment (`.env.ops` names, documented in `.env.ops.example`), without changing the journey build's own application id or the generated `android/` folder in git
- [ ] `supabase/config.toml` gains a Google provider section that reads its client id and secret from env, `skip_nonce_check = false`, and the local provider suite still passes
The phone walk with a real Google account is OW-24 (OD23-GOOGLE).

### SC-6 · Settings, privacy and account
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M3 · **Label:** settings screens
- **Needs:** MS-2, MB-7

**Outcome.** Every settings screen works in Momentum, including export, deletion, AI permission and
notifications. The Pro screens belong to G15.app.

**PRD.** §§5.3, 19.2 (K), 22; AC05 (export and deletion), AC30 (M), AC31 (M). Screens K-01…K-04,
K-06, K-07, K-07b, K-08 (reconciled to the AI permission setting) and K-10. K-09 connected apps is
P2 (AP-10).

**Existing work.** `features/settings/`: Settings, Profile, Appearance and Sync screens.

**Done when.**
- [ ] Each listed screen exists with the §19.3 states and tests, and every string goes through `t()`
- [ ] Export and account deletion run end to end from the UI on an Android release build (AC05 export and deletion, AC30 member part)
- [ ] With photo and notification permissions denied, at 200% text, with Reduce Motion and with TalkBack, every settings path stays usable (AC31 member part; journey plus audit notes)
- [ ] The licences screen (K-10) lists every bundled font and seed source

### SC-7 · System states
- **Lane:** S3 Design · **Size:** S · **Milestone:** M3 · **Label:** system states
- **Needs:** DS-4

**Outcome.** Each of these states exists once and every screen uses it: empty, filtered empty,
loading, offline, the sync centre, error, not found, session expired, permission primer, conflict and
maintenance.

**PRD.** §§19.3, 20.3; screens L-01…L-08.

**Existing work.** `features/settings/SyncScreen.tsx`.

**Done when.**
- [ ] Each state component has tests, including cached content kept with "Last updated" and a support reference without stack traces
- [ ] A permission primer appears once before the native prompt and never again after denial (test)
- [ ] Every state is captured in both themes in `docs/evidence/SC-7/`

### AP-1 · Manage programmes, exercises and custom foods
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M3 · **Label:** manage menus
- **Needs:** SC-2, SC-4

**Outcome.** Members can rename, duplicate, archive and delete what they own, safely.

**PRD.** §§4.3, 6.1–6.2, 9.2.

**Done when.**
- [ ] Rename, duplicate, archive and delete for programmes, plan days, custom exercises and custom foods each have a test asserting the command and the cache update
- [ ] Destructive actions confirm first, archived items can be found and restored, and a near-duplicate exercise name warns (tests)

### AP-2 · Edit a past session (F-04)
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M3 · **Label:** past-session edit
- **Needs:** SC-2

**Outcome.** Editing a finished session never reopens it as live or stretches its duration.

**PRD.** §8.1; AC17. Screen F-04.

**Existing work.** Completed-set corrections and delete with undo, kept as revision snapshots (002).

**Done when.**
- [ ] A test edits a session from three days ago: its start, end and duration are unchanged unless explicitly corrected
- [ ] AC17 passes through the UI on an Android release build, and analytics and PRs recompute (test)

### AP-2.relink · Relink a finished workout to its planned day *(new 19 Dec)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M3 · **Label:** relink workout
- **Needs:** MB-2, AP-2

**Outcome.** A member can attach a finished workout to the planned day it really belonged to, or move
it to another one, safely: one workout per planned day, no silent overwrite, and the week's adherence
recomputed. This is the half of AC38 (PRD §6.3, "delete/relink") that no goal owned: MB-2's card named
`session.relink` and left it undone, and SC-2 proved only the concurrent-finish and delete parts
because the server has no relink command (tracker handoffs of MB-2 and SC-2). A separate new card is
needed because AP-2 is already running and a relink needs a backend command with a contract bump,
which AP-2's screen-only scope cannot carry.

**PRD.** §§6.3, 8.1, 20; AC38; TR01–TR03.

**Existing work.** MB-2's occurrence rules (explicit selection, seven-day late window, one session per
occurrence, deletion resets the occurrence) and the fixture `packages/domain/fixtures/ac38-occurrences.v1.json`;
AP-2's session detail and edit screens (F-03, F-04).

**Done when.**
- [ ] First, a behaviour-neutral split of `apps/mobile/src/data/member-store.ts` (924 lines, over the 800-line limit of the file-size rule) into focused modules, as its own commit before any relink work: every name it exports keeps its import path, no existing test is edited, deleted or skipped, the mobile suite has the same test count and passes before and after, no coverage threshold is lowered, and the file ends under 800 lines
- [ ] Contract first (SP3): a `session.relink` command (migration, contract version bump and snapshot, regenerated `database.types.ts`, fixture vectors, a row in `docs/evidence/QA-9/rpc-test-inventory.md`) takes the base revisions of the session and of the target occurrence, refuses an occurrence that is Cancelled, already linked to another non-deleted completed session, or outside the PRD §6.3 late window, resets the old occurrence (Pending if due today or later, otherwise Missed), and recomputes both affected weeks' adherence in one transaction
- [ ] Integration tests on a disposable replay cover: a valid relink, an ineligible occurrence, an occupied occurrence (409 with the review choices), a stale revision (409), a concurrent finish against a relink, another user's session (refused), and a replayed command (the original outcome returned); every guard is mutation-checked, and the AC38 fixture gains the relink scenarios, passing in TypeScript and in SQL
- [ ] On the session detail screen the member can move the workout to another planned day: the screen previews each eligible day and what it does to the week's adherence before confirming, shows the 409 choices instead of overwriting, and says what happens offline as PRD §20 requires; screen tests cover data, empty, offline, pending, conflict and rejected states, and every string goes through `t()` in English and Hindi
- [ ] The relink half of AC38 runs as a journey on an Android release build (a new flow under `journeys/flows/`, run linked in `docs/evidence/AP-2.relink/`)

### QA-3 · Member core verified on Android release builds
- **Lane:** S7 Quality · **Size:** L · **Milestone:** M3 · **Label:** verify member core
- **Needs:** SC-1, SC-2, SC-3, SC-4, SC-5, SC-6, SC-7, AP-1, AP-2, AP-2.relink, QA-11, MB-3.perf, SC-1.perf, SC-1.review, MB-1.offline

**Outcome.** The member core is proven on the reference Android device: acceptance journeys, both
themes, large text and the performance budgets. The scenarios and checks an agent could not finish in
QA-3's three sessions (the rest of AC15, AC16, AC29, AC30, AC31 and AC32, TalkBack, Reduce Motion and
daylight contrast on the phone, the new-password keyboard check, and the cold-start delay it found)
moved on 19 Dec 2026 to QA-3.rest. QA-3 holds only what is met.

**PRD.** §§23.1, 25; NF-01, NF-07, NF-10, NF-12; DEC-13.

**Done when.**
- [ ] These member scenarios pass on an Android release build, with results and run links in `docs/evidence/QA-3/`: AC01–AC03, AC04's manual part, AC05's weight, goal and trend part (the export, deletion and recovery deadlines are QA-3.rest's), AC14, AC16's unit change (kg to lb keeps the stored kg and the dates), AC17, AC18, AC19, AC38 and AC42, plus these member parts: AC29's refusal to sign out while work waits and a second member seeing nothing of the first, AC31 at 200% text, and AC32's local logging and replay through a lost reply and an offline start. The rest of AC15, AC16, AC29, AC30, AC31 and AC32 is QA-3.rest's
- [ ] `docs/evidence/a11y-audit.md` has a dated 19 Dec 2026 section with the jest audits (roles, names, 48 dp targets, 200% text, Hindi, Reduce Motion, contrast tokens) and a phone pass at 200% text over Today, Train, Food, Progress, Settings and a logged set (every control named, none under 48 dp), with every finding fixed or accepted with a reason. TalkBack, Reduce Motion on the phone and daylight contrast are QA-3.rest's
- [ ] Set-commit p95, cold start and the Android download size (60 MB or less) are measured on the reference device in `docs/evidence/QA-3/`
- [ ] No member screen renders sample or invented data (the search and the screen tests are listed), and the DEC-13 (MS-3) ledger row has a pass result
- [ ] `docs/PRD.md` matches the 18 Dec 2026 defaults (OD18-D2, OD18-D3, OD18-D20 in the tracker decision log): the minimum-OS line in §23.1 (now "Android 10/iOS 16 pending") says iOS 16.4 and Android 10 and later (build floor API 24), and §23.1 and the DEC-12 row also record that the OnePlus CPH2381 is the reference phone, with a low-end emulator profile standing in for the 4 GB Android 12 class (an agent makes this edit on a clean `docs/PRD.md`)
- [ ] SC-1 bug, found by the QA-11 journeys: the weight typed for the first set of a freshly added exercise is sometimes lost and the set saves at 0 kg. A failing regression test comes first (type a weight, log the first set of a fresh exercise, including a quick tap straight after typing; the committed set carries the typed weight), it is mutation-checked, and the AC01 journey asserts that the first set's chip shows the typed weight and that the stored row has it (run linked in `docs/evidence/QA-3/`)
- [ ] D17 follow-up (default applied 19 Dec, tracker OD19-D17, reversible): when the server refuses a session, the sets logged on the phone and not yet synced are never wiped. They are parked in the phone's encrypted local store, hidden from every screen, never sent while the account is refused, and never seen or sent under another account; if the same account is admitted again they return to its outbox and sync exactly once; if the server confirms the account was erased they are deleted then (AC30). Tests with pending sets cover the refusal, a relaunch, re-admission, a different account signing in and the erased case, and are mutation-checked (removing the parking fails a named test); a phone journey logs offline, has the test account disabled, sees the refusal, re-enables it, and the sets reach the server once (AC14, AC29 member part; docs/23 §9 rule 6)
- [ ] On the reference Android phone, the soft keyboard never covers the focused input or its action button on log in and sign up (each with email and with password), A-11 and A-12: the lower inputs, Password included, can be reached and typed into with the keyboard open, at normal and at 200% text; a screen test covers the avoidance, for the new-password screen too, and the phone captures are in `docs/evidence/QA-3/` (found by MB-1.offline). The new-password screen's phone check is QA-3.rest's
- [ ] The journey flows match the screens: every flow in `journeys/flows/` runs against the current screens (the screens SC-2 changed included), the flows that had drifted since QA-11 are listed in `docs/evidence/QA-3/` and fixed, and one full journey run on the release build passes (run linked). From here the standing rule in docs/23 §9 rule 11 holds: a goal that changes a screen updates its journey flows in the same change

### QA-3.rest · Member core: the scenarios an agent could not finish in QA-3 *(new 19 Dec)*
- **Lane:** S7 Quality · **Size:** M · **Milestone:** M3 · **Label:** member core, the rest
- **Needs:** QA-3

**Outcome.** Everything QA-3 could not prove on the reference phone is proven or honestly recorded:
the member scenarios that need a worker, a second client or a time-zone change, the Android
accessibility checks (Reduce Motion, daylight contrast, the new-password keyboard, TalkBack), and the
slow cold start QA-3 found. Agents do everything they can; no step hands work to the owner. Split out
of QA-3 on 19 Dec 2026 (its handoff, `docs/plan/runs/QA-3/handoff.md`, and `docs/evidence/QA-3/README.md`
list what was met and what was left). QA-3 holds only what is met, so this goal waits for it, and MS-3
waits for both.

**PRD.** §§5.3, 19.3, 22.3, 23.1, 25; AC05 (export and deletion deadlines), AC15, AC16, AC29, AC30,
AC31, AC32; NF-12; DEC-12.

**Existing work.** QA-3's journey harness (`journeys/flows/`, `scripts/journeys/`, the phone lock and
run wrapper under `docs/evidence/QA-3/tools/`), its disposable-replay setup (`fitlog_qa3_replay`, ports
629xx, never the shared 55321 stack), its a11y audit tools and keyboard capture, and the backend suites
`scripts/backend/verify-snapshots.mjs`, `verify-ac16.mjs`, `verify-account.mjs`, `verify-erasure.mjs`
and `account-worker.mjs`.

**Standing rules for every run here.** Only the attached phone, no emulators. Backends are disposable
replays, never the shared 55321 stack. Before a run changes any device setting (animation scales, time
zone, an accessibility service) it reads the current value and writes it to the run log; the run
restores it in a trap that also runs on failure and an interruption, and the log shows both values.
A run that finds a setting not at its saved value restores it before doing anything else.

**Done when.**
- [ ] AC15, AC16's time-zone change, AC30's export and erasure lifecycle, AC32's worker crash and AC29 on two devices offline at once each pass on a disposable replay and, where a member screen shows the behaviour, on the phone, with results and run links in `docs/evidence/QA-3.rest/`:
  - AC15: `verify-snapshots.mjs` re-run; the phone journey edits an exercise and a food after use and checks that the session detail and the diary still show the old prescription, load and nutrition (a part no screen shows is named in the evidence and carried by the replay test)
  - AC16 time zone: a replay test saves entries, changes the member's time zone and finds every stored instant and every start-local date unchanged; on the phone the time zone is changed for the run and restored, and Today, history and the diary keep their dates
  - AC30 export: the account worker runs on the replay, the phone requests the export from Settings, the worker builds it, and the member downloads a file inside the 24 h deadline (measured on the test clock) that holds their data and none of another member's
  - AC30 erasure: the phone requests erasure, the worker erases in the §22.3 order, the phone is refused and shows the signed-out state, and no personal row or object of the member remains while another member's data is untouched
  - AC32 worker crash: the worker is killed (`kill -9`) in the middle of an export job and of an erasure job and started again; each job completes exactly once with no duplicate file or double erase, a set logged on the phone while the worker was down syncs once, and the member sees an accurate state meanwhile
  - AC29 on two devices: the phone and a second client session on the same replay (no second phone, no emulator) both go offline, edit the same set and add to the same workout, then reconnect; each sees an explicit conflict with the review choices, nothing is silently overwritten, each choice reaches its stated end state, and the queue of one account never reaches another
- [ ] Android accessibility on the reference phone, each result in a dated section of `docs/evidence/a11y-audit.md` with every finding fixed or accepted with a reason:
  - Reduce Motion: with the global animator, transition and window animation scales set to 0 for the run (restored after), the journey screens show no looping or large moving animation and every flow still passes
  - AC31 denied permissions and push off: on a fresh install of the journey app each permission prompt (notifications, photos, camera) is denied, and sign-in, logging a set, logging food and Settings still work, a feature that needs a denied permission says so and offers a way on, and in-app notices still appear
  - Daylight contrast: from phone captures of the light theme (Today, Train, the logger, Food, Progress, Settings, sign-in) the WCAG contrast ratio of every text and control colour pair is computed and listed lowest first; each is at least 4.5:1 (3:1 for large text and control borders), or is a finding fixed or accepted with a reason
  - New-password keyboard: a recovery link is generated by the replay's auth admin API (`generate_link`, type recovery) and opened on the phone with an `adb` view intent; with the keyboard open the focused input ends above it and the action button reaches above it after one scroll, at normal and at 200% text (captures in `docs/evidence/QA-3.rest/`), and signing in with the new password works
  - TalkBack: with TalkBack on, sign-in, Today, logging a set, the rest timer, Food and Settings can each be completed by swipe and double tap, every control is announced with a name and role, and the focus order follows the screen; recorded with the phone's accessibility event log and screenshots. Enabling TalkBack means switching an accessibility service, a secure setting on the owner's phone, for the run and restoring it afterwards. That needs the owner's decision recorded in the tracker, OD19-TB ("allow agents to switch TalkBack on during a run and restore it", recommended default allow, reversible, status awaiting owner). **Until OD19-TB reads allowed, this TalkBack item is the only part of the goal that waits**; everything else here runs. If the owner records "not allowed", or the phone refuses the setting from `adb`, the TalkBack pass is recorded in the audit as an accepted finding with that reason and carried by QA-4's device pass
- [ ] Cold start is measured and the cause is settled: the time from tapping the app to Today drawn is measured on the phone (n of at least 30 cold starts each) with the harness's artificial 300 ms RTT proxy removed, and with it present, and the figures and method are in `docs/evidence/QA-3.rest/`; the evidence says whether the about 19 s to Today seen in QA-3 comes from the app or the harness, and a harness fault is fixed. Attempt 1 found the 19 s was the harness and measured Today usable at p95 4.69 s (reference profile) and 4.26 s (direct), so the app-side budget work moved to QA-3.cold on 20 Dec 2026
- [ ] `docs/evidence/QA-3.rest/README.md` lists every scenario and check this goal took from QA-3 with its result and run link (passed, or accepted with its reason), so that this folder and `docs/evidence/QA-3/` together show a result for each M3-owned scenario; no ledger result is written here (QA-4 is the last prover)

### QA-3.cold · Cold start to Today within budget *(new 20 Dec)*
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M3 · **Label:** cold start budget
- **Needs:** QA-3.rest

**Outcome.** A member who taps the app sees Today drawn quickly on the reference phone. QA-3.rest
found the harness caused the 19 s seen in QA-3 and measured the real figure: Today usable at p50
4.54 s and p95 4.69 s on the reference network profile (1024/256 kbps, 300 ms RTT) and p95 4.26 s
direct, against a 3.5 s budget. Its traces put the remainder in the shell: about 2.2 s to the first
Today commit and about 1 s more to the first visible frame. Split out of QA-3.rest on 20 Dec 2026
because it is app work, not evidence work.

**PRD.** §23.1 (the PRD has no member cold-start budget; this goal borrows the gym app's 3.5 s from
NF-04 and records it here); NF-12 is untouched.

**Existing work.** QA-3.rest's cold-start harness (`scripts/journeys/cold-start.mjs`, `run.mjs`,
`--network direct`), its traces and figures in `docs/evidence/QA-3.rest/`, and its parallel-read and
sign-in prefetch changes (`shell/access-prefetch.ts`).

**Standing rules.** Only the attached phone, no emulators; disposable replays, never the shared 55321
stack; the phone lock and the device-setting restore rules of QA-3.rest apply.

**Done when.**
- [ ] The start-up work in the shell is reduced (test first, mutation-checked, offline and sign-out paths unchanged) so that on a clean build of the final commit, n of at least 30 cold starts on the phone show Today drawn with p95 at most 3.5 s on the reference network profile, and "Checking your account" never shows longer than its 10 s bound (`features/auth/deadline.ts`) in any measured start; figures and method are in `docs/evidence/QA-3.cold/`
- [ ] The first tab tap after launch registers in the same runs, and every QA-3 and QA-3.rest journey still passes on the phone (the flows listed in the evidence)
- [ ] If the budget cannot be met after the shell work, the measured figures and the remaining cause are recorded and the owner's decision to accept them is recorded in the tracker, with the budget restated in this card; the goal is then Done on that record, not on a claim of success

**Budget restated (20 Dec 2026, tracker row OD20-CS).** The shell work did not reach 3.5 s drawn. The
budget now reads: Today drawn, as the harness screenshot sees it, p95 at most 4.5 s on the reference
profile and at most 4.1 s direct; and Today committed on the phone's own clock p95 at most 3.5 s. The
closer figure needs one backend call for the whole cold-start read, which is not a goal now.

### MS-3 · Member core
- **Lane:** Milestones · **Size:** S · **Milestone:** M3 · **Label:** M3 member core
- **Needs:** QA-3, QA-3.rest, QA-3.cold

**Exit.** On an Android release build, a member can sign up, plan, log, review history and analytics,
log food by hand, track body and goals, and manage their account. Every M3 acceptance scenario
passes.

**Exit checks.**
- [ ] Every goal this gate needs is Done, with its handoff in the tracker
- [ ] QA-3's and QA-3.rest's evidence together show each M3-owned scenario passing on an Android release build made from `main` after the last M3 merge
- [ ] Set-commit p95 is under 100 ms, the Android download is 60 MB or less, and every open accessibility finding is within budget or accepted
- [ ] Every member table has RLS with cross-user tests, and the client's contract version matches the server's
- [ ] `node scripts/plan/status.mjs gate MS-3` shows no open ledger row (DEC-13 scope)

---

## M4 · Launch foundations: phone, Hindi, AI and Pro

### OW-5 · Start the SMS and WhatsApp registrations
- **Lane:** You · **Size:** M · **Milestone:** M4 · **Label:** DLT + Meta setup
- **Needs:** OW-2

**Outcome.** The long-lead registrations for gym utility messaging are underway early;
they take weeks.

**PRD.** §§5.1, 14.2, 27 (DEC-05).

**Do.** Register the entity and the OTP template on DLT (TRAI) with the chosen SMS provider. Start
Meta Business verification for the WhatsApp platform number. Set real-send budgets.

**Done when.**
- [ ] For the gym messages' SMS fallback (PRD §14.2), the SMS provider can send a DLT-approved utility message to an Indian number (dated proof in `docs/evidence/OW-5/`, no secrets); phone sign-in was removed, so no sign-in code is registered
- [ ] Meta Business verification is approved (dated proof)

### OW-7 · Set the Pro price and the store products
- **Lane:** You · **Size:** S · **Milestone:** M4 · **Label:** Pro price + products
- **Needs:** OW-4

**Outcome.** Member Pro exists as localized subscription products in both stores and the billing
service, so G15 can be wired end to end. Old indicative prices are not approved prices.

**PRD.** §§18, 27 (DEC-06).

**Done when.**
- [ ] The owner-approved price, trial eligibility and SKUs are in the tracker decision log
- [ ] The products are visible in both store consoles and the billing service, with sandbox testers (`docs/evidence/OW-7/`)

### G13.test · Email and phone sign-in, by password or code, on fixed test codes *(new 16 Dec)*
- **Lane:** S2 Backend · **Size:** L · **Milestone:** M4 · **Label:** password or code
- **Needs:** MB-1, SC-5

**Since 23 Dec 2026:** the phone half is removed (OD23-PH): no sign-in by mobile number and no test numbers. The boxes below record what was built on 18 Dec.

**Outcome.** On the sign-in screen a member chooses email or phone, then a password or a one-time
code (D24, 16 Dec 2026). Until SMS is approved (OW-5, deferred) no SMS is sent: phone codes work
only for fixed test numbers whose code never changes, so the owner can always sign in. Email codes
come from Supabase's built-in sender (random, as Supabase allows no fixed email code). Supabase is
the only identity provider until the deferred accounts exist (OW-3.later). The E.164 structure stays
international; the default country is India.

**PRD.** §§5.1 (as amended by D24: email code and phone password added), 14.1, 22; ID01–ID03.
Screens A-01 (method choice), A-11, A-12.

**Done when.**
- [ ] Local auth turns on phone sign-up (placeholder SMS provider) and email codes; the fixed test numbers and codes live only in `supabase/config.toml` and, with an expiry date before launch, in staging's settings (a script records how they are set); a test refuses any test number in the production configuration
- [ ] Integration tests against local auth cover email + password, email + code, phone + code (sign-up and sign-in) and phone + password (after the phone is verified), with wrong and expired codes, the resend wait, the attempt limit and under-18 refusal; no code is ever logged
- [ ] The sign-in screen offers email or phone and password or code; A-11 and A-12 work in English and Hindi with every error state, as journeys on an Android release build against local auth using a fixed test number
- [ ] A scan of the built bundle finds no test number or test code, and `pnpm check` and `pnpm backend:test` pass

### G13 · Phone sign-in for India (+91): real SMS delivery
- **Lane:** S2 Backend · **Size:** L · **Milestone:** M4 · **Label:** phone sign-in
- **Needs:** MB-1, OW-5, PL-2, G13.test

**Outcome.** Phone-only adult accounts receive real codes over SMS and email is optional. The
screens, limits and tests come from G13.test (D24); this goal connects the approved provider. The
E.164 structure stays international while production delivery is +91 only.

**PRD.** §§5.1, 14.1, 22, 27 (DEC-05); ID01–ID03; AC07 and AC23 (phone parts). Screens A-11, A-12.

**Done when.**
- [ ] Safe linking of a phone to an existing account and re-authentication pass integration tests against the approved provider's configuration, and under-18 is refused
- [ ] Provider webhook signatures and abuse limits are tested, and production config refuses non-+91 numbers (test)
- [ ] A real +91 OTP arrives on staging through the approved provider (`docs/evidence/G13/`), and the DEC-05 (MS-4) ledger row has a pass result
- [ ] On an Android release build against staging, A-11 and A-12 receive a real code and show the delivery-failed and rate-limited states (journeys)

### G14.data · Licensed Indian foods and Hinglish search
- **Lane:** S6 Food, AI & Pro · **Size:** M · **Milestone:** M4 · **Label:** Indian food 500+
- **Needs:** MB-5

**Outcome.** At least 500 distinct India-focused foods and dishes with reviewed household conversions
and English, Hindi and Hinglish aliases. Aliases do not inflate the count.

**PRD.** §§9.1, 21.4, 27 (PROD-02, DEC-16).

**Done when.**
- [ ] At least 500 distinct reviewed records carry source, licence and version metadata (count test), and the licensed acquisition record is in `docs/evidence/G14.data/`
- [ ] Missing density or nutrition never becomes 1:1 or 0 (tests)
- [ ] Search fixtures pass for dal/daal, roti/chapati, chawal/rice, paneer and biryani in English, Hindi and Hinglish

### G14.hi · Complete Hindi for every member flow *(new 25 Oct)*
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M4 · **Label:** complete Hindi
- **Needs:** MS-3, G14.app

**Outcome.** Every shipped member flow is complete and natural in Hindi. A qualified reader's review
moved to the owner goal OW-15 on 20 Dec 2026, because the owner skipped the Hindi review for now and no
agent can stand in for a qualified reader. Gym flows are proved at G23 (AC13).

**PRD.** §§2, 5.3, 19.1, 23.1; PROD-02; ID04.

**Done when.**
- [ ] Catalog parity is 100% for member flows, including exercise and starter-programme content (test)
- [ ] Every member screen family is captured in Hindi on an Android release build at 100% and 200% text, without clipping

### OW-15 · Hindi reviewer's sign-off for the member flows *(new 20 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M4 · **Label:** Hindi review
- **Needs:** G14.hi

**Outcome.** A qualified Hindi reader has read every member flow in Hindi once before the public sees
it. Split out of G14.hi on 20 Dec 2026: the owner chose to skip the Hindi review for now, so the
translation and the captures go ahead without it and the launch gate still waits for this review.

**Done when.**
- [ ] A qualified Hindi reviewer's sign-off and date, with their corrections or "no changes", are in `docs/evidence/G14.hi/`

### AI-3 · Food AI: uploads, jobs, proposals and confirmation *(new 25 Oct)*
- **Lane:** S6 Food, AI & Pro · **Size:** L · **Milestone:** M4 · **Label:** food AI
- **Needs:** SC-4, AI-1

**Outcome.** Members describe or photograph a meal, review editable proposals and confirm the rows
they choose. Nothing counts until confirmed, and a failure always leaves a manual path.

**PRD.** §§10.1–10.3, 20.1, 21.3 (AI); FD06–FD09; AC04 (AI part), AC28; NF-09. Screens H-06, H-07,
H-08, H-09, H-18.

**Scope.** Every AI entry point calls the entitlement check that G15.api implements. Until G15.api
lands, only test accounts are entitled.

**Done when.**
- [ ] AC04, AI part: proposals never change totals, corrected confirmed values count exactly once, and raw output stays unchanged (tests)
- [ ] AC28: malformed output, timeouts and a hit cap keep the input and the manual path, and double confirmation gives one result (tests)
- [ ] Uploads are private, size-checked and consent-gated, and accepted status under 1 s server time is asserted (NF-09, `docs/evidence/AI-3/`); ready and terminal timings on staging are OW-20
- [ ] The AI screens pass through the UI on an Android release build against a local replay with the fake provider; the real-provider run is OW-20

### AI-2 · Food-AI accuracy harness
- **Lane:** S6 Food, AI & Pro · **Size:** M · **Milestone:** M4 · **Label:** AI accuracy
- **Needs:** AI-3

**Outcome.** A measured accuracy and cost table for Indian meals, for at least two models. It sets
the launch model and feeds the gym go memo (OW-10) and the register reader (G30).

**PRD.** §§10, 27 (DEC-08).

**Done when.**
- [ ] A re-runnable script and a weighed-meal protocol produce the error per macro and per dish class for two or more models, proven on a fixture set with stand-in providers, in `docs/evidence/AI-2/`; the measured table from real models is OW-22 (OD23-AI2)

### G15.api · Pro entitlements and the AI allowance lifecycle
- **Lane:** S6 Food, AI & Pro · **Size:** M · **Milestone:** M4 · **Label:** entitlements API
- **Needs:** AI-3

**Outcome.** Billable personal AI needs a verified trial or Pro plus current AI permission. The quota
is 20 text and 10 photo analyses per UTC day, with two concurrent jobs. Reserve, consume and release
all use the original day bucket.

**PRD.** §§10.3, 18, 18.1; PR01–PR03; AC12, AC27, AC40, AC44 (Pro part).

**Done when.**
- [ ] AC12: a free user calling an AI route gets `PRO_REQUIRED` and the provider is called zero times (the test counts calls)
- [ ] AC27: pending, success, cancel, restore, replayed and out-of-order webhooks, and refunds all leave the entitlement equal to the verified store state (tests against a stand-in store verifier behind one adapter; the real store is proven in OW-23, OD23-G15)
- [ ] AC40: cancel, permission withdrawal and expiry races reserve, consume or release exactly once in the original bucket (concurrency tests)
- [ ] The contract is published (SP3), and no legacy 20-total AI quota remains
- [ ] A verified purchase emits the `purchase_verified` analytics event once through `private.analytics_emit` (test through the command)

### G15.app · Paywall and guarded Pro flows
- **Lane:** S6 Food, AI & Pro · **Size:** M · **Milestone:** M4 · **Label:** paywall + ProGate
- **Needs:** G15.api, MS-2

**Outcome.** Localized trial, purchase, restore and manage, with honest Free, locked, pending and
verifying states.

**PRD.** §§18, 19.2 (P); AC12, AC27, AC44; DEC-06. Screens P-01…P-04.

**Done when.**
- [ ] Every personal AI entry point checks the server-backed entitlement and permission (one test per entry point)
- [ ] The paywall and Pro states (Free, locked, pending, verifying, restore, manage, conflict) have tests and Android phone captures in `docs/evidence/G15.app/`; the price comes only from the store product, and with no store configured it says purchase is not available. Sandbox purchase and restore are OW-23 (OD23-G15)
- [ ] After Pro ends, a ready proposal can still be confirmed without a new AI call, and nothing is evicted (AC44 Pro part, test)
- [ ] Opening the paywall records the `paywall_opened` analytics event (test through the screen)

### OW-20 · Food AI proven with the real provider *(new 23 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M4 · **Label:** real food AI
- **Needs:** AI-3, OW-3.later

**Outcome.** The food AI flows work with the real model on a release build. Split from AI-3.

**Done when.**
- [ ] The AI screens pass through the UI on an Android release build against staging with the real provider
- [ ] Ready and terminal timings are measured on staging (NF-09, `docs/evidence/AI-3/`)

### MS-4 · Launch foundations
- **Lane:** Milestones · **Size:** S · **Milestone:** M4 · **Label:** M4 phone/Hindi/AI/Pro
- **Needs:** OW-5, G14.data, G14.hi, OW-15, G15.app, AI-2, OW-22, OW-20, OW-23, OW-24

**Exit.** Email and Google sign-in (the owner removed phone sign-in on 21 Dec 2026), complete Hindi, Indian food depth, real guarded food AI and Pro are on
`main`, proven on an Android release build against staging.

**Exit checks.**
- [ ] Every goal this gate needs is Done, with its handoff in the tracker
- [ ] AC04 (in full), AC12, AC27, AC28, AC40 and AC44 pass on an Android release build against staging (evidence linked)
- [ ] An email-code sign-in and a sandbox purchase are shown on the same build
- [ ] `node scripts/plan/status.mjs gate MS-4` shows no open ledger row (DEC-05 phone, DEC-06, DEC-08)

---

## M5 · Store launch (MVP-M)

### OW-4 · Store accounts and signing keys
- **Lane:** You · **Size:** S · **Milestone:** M5 · **Label:** store accounts
- **Needs:** OW-2

**Outcome.** The app can be signed and submitted on both stores.

**Do.**
- Play Console and the Apple Developer Program.
- A real Android upload key, kept out of the repo, with two backups.
- Play App Signing, with both SHA fingerprints on the Android OAuth client.
- Sign in with Apple configured.

**Done when.**
- [ ] Both accounts are active and the upload key's two backups are confirmed (`docs/evidence/OW-4/`, no secrets)

### OW-6 · Legal pages and qualified review for the selected scope
- **Lane:** You · **Size:** M · **Milestone:** M5 · **Label:** legal + review
- **Needs:** OW-2, OW-3, PL-4

**Outcome.** Qualified people have reviewed the terms, the privacy notice and the gym notices, DPA
and retention statements, for an India launch with adult-only accounts and no staff access to
personal health data.

**PRD.** §§22.2, 27 (DEC-03, DEC-04, DEC-14).

**Done when.**
- [ ] Qualified reviewer sign-off and effective notice versions are recorded, and the processor list matches the real accounts (`docs/evidence/OW-6/`)
- [ ] The pages are served over HTTPS and linked in the app, with no placeholder text, and the DEC-04 (MS-5) ledger row has a pass result
- [ ] Estimate suitability (DEC-14) and the gym financial and tax receipt policy (DEC-03) are reviewed by the relevant qualified people

### DS-6 · App icon, splash and store art
- **Lane:** S3 Design · **Size:** S · **Milestone:** M5 · **Label:** icon + store art
- **Needs:** OW-1, OW-2

**Outcome.** The icon, adaptive icon, splash, notification colour and store art are Momentum, under
the cleared final name.

**PRD.** §27 (DEC-01).

**Done when.**
- [ ] The assets are generated by script into `apps/mobile/assets/`, and the owner's approval is recorded
- [ ] The owner's final-name decision (FitLog, risk accepted, 19 Dec 2026) and the open counsel step are recorded in `docs/evidence/DS-6/name-check.md`; the DEC-01 result is written by OW-9, not here

### OW-13 · Review the exercise instructions and starter programmes
- **Lane:** You · **Size:** S · **Milestone:** M5 · **Label:** review exercise texts
- **Needs:** CT-1

**Outcome.** A person has read every exercise instruction and the three starter programmes once
before the public sees them.

**Done when.**
- [ ] Corrections are filed as one list against CT-1 and G14.hi, or "no changes" is recorded in the tracker with the date

### PL-7 · Android store build
- **Lane:** S1 Platform · **Size:** S · **Milestone:** M5 · **Label:** Android store build
- **Needs:** OW-4, PL-4, DS-6

**Outcome.** An AAB signed through Play App Signing and pointing at production is on the Play
internal track.

**Done when.**
- [ ] The internal-track build installs from Play and signs in against production
- [ ] App Links open the app from a browser (`assetlinks.json` served on the domain)

### PL-8 · iOS build and device proof
- **Lane:** S1 Platform · **Size:** L · **Milestone:** M5 · **Label:** iOS build
- **Needs:** OW-4, PL-4, DS-6

**Outcome.** The iOS app is built, signed and proven on a real iPhone. Apple Health is P2 (AP-10).

**Done when.**
- [ ] A TestFlight internal build passes the offline and recovery journeys (AC14; kill mid-set and reopen) on a real iPhone
- [ ] Sign in with Apple and Universal Links work on the device (capture in `docs/evidence/PL-8/`)

### PL-10 · Product analytics events *(new 25 Oct)*
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M5 · **Label:** analytics events
- **Needs:** PL-2, MS-3

**Outcome.** Launch success can be measured without personal data in analytics: signup to first
workout, weekly logging, AI confirmation, history retrieval and conversion.

**PRD.** §§2 (success), 23.3 (events); PD-02 (event catalog).

**Done when.**
- [ ] Every §23.3 member event has a recorder with pseudonymous IDs, a version, a timestamp and the operation ID (one test per event), and every event whose product flow exists is emitted by it; `paywall_opened` and `purchase_verified` are emitted by G15.app and G15.api (OD23-PL10)
- [ ] A test fails if a name, phone, meal text, weight, image URL or health value enters an event payload
- [ ] The event catalog is in `docs/operations/EVENTS.md`, and a checked-in query shows the launch funnel from a test sink; the dashboard on staging is OW-19

### QA-12 · Pre-launch security and privacy review *(new 25 Oct)*
- **Lane:** S7 Quality · **Size:** M · **Milestone:** M5 · **Label:** security review
- **Needs:** MS-3, AI-3

**Outcome.** Before the public can sign up, an independent review finds no open critical or high
security or privacy defect.

**PRD.** §§21.1, 22.1, 23.2. It reviews `main` as it stands; what M4 still adds is reviewed by QA-14 (OD23-QA14).

**Done when.**
- [ ] `docs/evidence/QA-12/security-review-<date>.md` covers RLS and RPC authorization, storage policies, the AI gateway, webhooks, secrets in history, log redaction and dependencies, and every critical or high finding is fixed, except those only the owner can close (the erased-accounts register, provisioned under PL-5; the legal notices, OW-6), which QA-14 checks (OD23-QA12)
- [ ] Every exposed table and RPC has a cross-user denial test (an inventory with test names)
- [ ] The dependency audit shows no unaccepted high or critical advisory, and a secret scan of the full git history is clean

### QA-14 · Security review of what M4 added *(new 23 Dec)*
- **Lane:** S7 Quality · **Size:** S · **Milestone:** M5 · **Label:** security delta
- **Needs:** MS-4, QA-12, PL-5, OW-6

**Outcome.** The purchase, sign-in and provider code that arrived after QA-12 has no open critical or high defect.

**Done when.**
- [ ] A review in `docs/evidence/QA-14/` covers everything merged since QA-12 (purchase webhooks, entitlements, sign-in, provider keys), including whether the sign-in code's attempt and expiry limits hold on the server and not only in the app, and Google sign-in over an unconfirmed email address, and every critical or high finding is fixed (OD23-SIGNIN)
- [ ] Every table and RPC exposed since QA-12 has a cross-user denial test, and the dependency audit and history secret scan are clean again
- [ ] The two findings QA-12 left to the owner are closed: the erased-accounts register (PL-5) and the legal notices (OW-6)

### QA-15 · Licence and source inventory *(new 24 Dec)*
- **Lane:** S7 Quality · **Size:** S · **Milestone:** M5 · **Label:** licence inventory
- **Needs:** MS-3

**Outcome.** Everything FitLog ships is listed with its licence before the store forms are filled. Split from QA-5.

**Done when.**
- [ ] The licence inventory covers every dependency, font and seed source, checked by a script that fails when a new one is unlisted, with every licence compatible with a closed paid app or flagged (`docs/release/LICENCES.md`)

### QA-4 · Release builds on both platforms: acceptance and accessibility
- **Lane:** S7 Quality · **Size:** M · **Milestone:** M5 · **Label:** both platforms
- **Needs:** PL-7, PL-8, MS-3, MS-4

**Outcome.** Every member acceptance scenario passes on Android and iOS release builds against
staging, including with the screen readers.

*Carried from G18.app (21 Dec 2026):* after a successful gym claim, a failed or slow access re-read ends on `/today` or back at setup with no "you joined" message; check it on the release builds. The fix needs `ShellProvider` to expose the refresh outcome (shell lane S3).

**PRD.** §§23.1, 25; every M row; NF-01, NF-05, NF-09, NF-10, NF-12; DEC-12.

**Done when.**
- [ ] Every M row in [ACCEPTANCE.md](ACCEPTANCE.md) has `pass · <date> · Android <build> + iOS <build> · <evidence>` from release builds of one `main` commit
- [ ] VoiceOver and TalkBack passes over the logger, the diary and settings are in the a11y audit, with findings fixed or accepted
- [ ] The NF-01, NF-05, NF-09, NF-10, NF-12 and DEC-12 (MS-5) rows have pass results with measurements on the reference devices
- [ ] AC30's member run includes a backup restore that does not resurrect an erased test account

### QA-5 · Store listings and compliance forms
- **Lane:** S7 Quality · **Size:** M · **Milestone:** M5 · **Label:** listings + forms
- **Needs:** OW-6, OW-13, PL-7, PL-8, MS-3, MS-4, QA-15

**Outcome.** Every store form is filled in from the app that ships and matches its real data flows.

**PRD.** §§22, 26.2; PD-01, PD-06; DEC-16 (fonts and seed content).

**Done when.**
- [ ] `docs/release/STORE-LISTING.md` records each form as submitted, matching OW-6's processor list: Play Data safety, content rating, Apple privacy labels and review notes
- [ ] The app's notice, permission, AI and account-deletion copy matches what the app does (the mismatches listed in `docs/plan/owner-packs/OW-6.md` section 3) (OD23-SIGNIN)
- [ ] Screenshots for both stores come from release builds in both languages, and the listing covers Pro and Hindi
- [ ] The reviewer demo account and the public web account-deletion page both work on production
- [ ] The licence inventory covers every dependency, font and seed source, and the DEC-16 (MS-5), PD-01 and PD-06 rows have pass results

### OW-8 · Recruit the beta testers
- **Lane:** You · **Size:** S · **Milestone:** M5 · **Label:** beta testers
- **Needs:** OW-2

**Outcome.** 12–20 adult testers in India are committed for 14 days, with a feedback channel.

**Done when.**
- [ ] The tester list (kept private) and the feedback channel exist, and the testers know the dates (note in the tracker)

### QA-6 · Beta on both stores
- **Lane:** S7 Quality · **Size:** L · **Milestone:** M5 · **Label:** beta 14 days
- **Needs:** QA-4, QA-5, QA-12, QA-14, OW-8, MS-1, PL-10

**Outcome.** A Play closed test (at least 12 testers for 14 continuous days) and a TestFlight external
beta have run, and their findings are fixed.

**PRD.** §23.1 (crash-free); NF-08.

**Done when.**
- [ ] Play's 14-day requirement is met and TestFlight external passed review (dates in the tracker)
- [ ] Crash-free sessions of 99.5% or more, with the sample count, are recorded in the NF-08 row
- [ ] Every beta finding is fixed, or deferred with a reason in the tracker, and the acceptance suite is re-run after the fixes

### QA-7 · Launch: staged rollout and launch-week watch
- **Lane:** S7 Quality · **Size:** M · **Milestone:** M5 · **Label:** launch
- **Needs:** QA-6

**Outcome.** FitLog is public in India on both stores and watched through its first week.

**PRD.** §§2, 23.1, 23.2; NF-06, NF-07; PD-05.

**Done when.**
- [ ] The India releases on both stores reach 100% through staged and phased rollout
- [ ] The launch-week numbers are in the tracker, with any guardrail breach handled: crash-free rate, error rate, AI cost per user, signup to first set, lost sessions under 0.1%, and set-commit p95
- [ ] The NF-06, NF-07 and PD-05 rows have pass results from production monitoring and the runbook

### MS-5 · Store launch (MVP-M)
- **Lane:** Milestones · **Size:** S · **Milestone:** M5 · **Label:** M5 STORE LAUNCH
- **Needs:** QA-7, SC-3.exif

**Exit.** FitLog is live in India on Google Play and the App Store with the complete MVP-M: Momentum,
four sign-in methods, complete English and Hindi, food AI behind Pro, production infrastructure, and
every member acceptance scenario passing.

**Exit checks.**
- [ ] Every goal this gate needs is Done, with its handoff in the tracker
- [ ] `node scripts/plan/status.mjs gate MS-5` shows no open ledger row: every M scenario, member budget, MS-5 decision and MS-5 deliverable has a pass (or n/a with a reason)
- [ ] The passes name Android and iOS release builds of the version that shipped
- [ ] Both store listings are public in India at 100% rollout

---

## M6 · Gym pilot (MVP-G)

Gym build goals start when their needs are Done. Activating real gyms (G23) also waits for the go
memo (OW-10), approved templates (OW-11) and the member launch (MS-5), because PROD-02 releases
members before gyms. No goal here may add a trainer role or any staff access to personal fitness
data (PROD-01).

### OW-9 · Field validation and frozen pilot cohorts
- **Lane:** You · **Size:** L · **Milestone:** M6 · **Label:** pilot field work
- **Needs:** —

**Outcome.** Real owner and member interviews, five signed India gyms, reviewed baseline registers
and ledgers, and external legal readiness. The product rules are already selected; this is field
evidence, not another question pack.

**PRD.** §§15, 23.3, 27 (DEC-01, DEC-04, DEC-07).

**Scope.** Interview 20–30 owners and 30–50 adult members. Sign a pilot protocol that freezes the
§23.3 windows, denominators, minimum cohorts and exclusions. Capture at least 20 fully observed
baseline renewal terms and at least 50 eligible adults per gym. Record stated Owner Pro price
responses without claiming any purchase.

**Done when.**
- [ ] Interviews, signed terms, baseline samples and counsel notices are in private research records, indexed (without personal data) in `docs/evidence/OW-9/`
- [ ] The pilot metric protocol is signed before day 1, and no unknown outcome is labelled as measured
- [ ] The DEC-04 (MS-6) and DEC-07 (MS-6) gates pass, or pilot activation stays blocked and that is recorded
- [ ] Counsel's India trademark register search for the final name is recorded in `docs/evidence/OW-9/`, and the DEC-01 ledger row has a pass result, or a rename is decided and the DS-6 art regenerated

### OW-10 · Evidence-based gym go/no-go memo
- **Lane:** You · **Size:** S · **Milestone:** M6 · **Label:** gym go memo
- **Needs:** OW-9, AI-2, OW-22

**Outcome.** A written Go or No-go for the trainer-free India gym pilot. This is field readiness, not
the later Scale gate, and the member launch is independent of it.

**Done when.**
- [ ] The memo links the field records, signed gym agreements, qualified notices, baseline evidence and the AI quality and cost report
- [ ] It states Go or No-go with reasons; No-go puts G23 on hold through the normal status workflow

### OW-11 · WhatsApp utility templates approved
- **Lane:** You · **Size:** S · **Milestone:** M6 · **Label:** Meta templates
- **Needs:** OW-5, OW-10

**Outcome.** The invite, receipt, renewal and exit templates are approved by Meta as utility messages
in English and Hindi, using counsel-approved copy.

**Done when.**
- [ ] Each template's approval and ID are recorded in `docs/evidence/OW-11/`, and the DEC-05 (MS-6) ledger row has a pass result

### G16.api · Gym tenancy, operational roles, permissions, audit and jobs
- **Lane:** S2 Backend · **Size:** L · **Milestone:** M6 · **Label:** tenancy API
- **Needs:** AR-1, MB-1

**Outcome.** Organisation and gym tenants with owner, manager and front-desk roles, operational
permissions, audits and jobs, all isolated on the server. There is no trainer role and no path to
personal health data.

**PRD.** §§12.1, 16.1, 20.1.1, 21, 22; GC01; AC09, AC21 (role parts).

**Existing work.** `gym_operations.sql` and `gym_command_guards.sql`: owner workspace, roles read on
each request, private schema (002).

**Done when.**
- [ ] AC09: a foreign tenant ID returns not-found, every staff read or write of private health data is denied, and a retired trainer role value is rejected (tests)
- [ ] Role changes and revocation take effect on the next request (AC21 role part, test)
- [ ] Every gym table and RPC has a cross-tenant test and a per-role test (inventory with test names in the handoff)
- [ ] The contract and migrations are published (SP3)

### G16.app · Personal and operational gym workspaces
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M6 · **Label:** workspace switcher
- **Needs:** G16.api, MS-2

**Outcome.** Staff switch between Personal and the gyms they are permitted, inside the owner, manager
or front-desk shell.

**PRD.** §§12.1, 19.1; AC13 (part). Screens O-01, O-01b.

**Existing work.** `features/gym/WorkspaceScreen.tsx`, `GymProvider.tsx`, `app/gym/[gymId]/(tabs)/`.

**Done when.**
- [ ] Navigation, role-revocation and permission tests cover owner, manager, front desk and member contexts, with restricted actions absent rather than disabled
- [ ] Retired trainer routes cannot be reached by direct link or by a stale workspace preference (test)
- [ ] Both languages, both themes and the §19.3 states are covered

### G17.api · Register, imports, membership and append-only finance
- **Lane:** S2 Backend · **Size:** L · **Milestone:** M6 · **Label:** owner core API
- **Needs:** G16.api

**Outcome.** The register, imports, plans, renewals, freezes, ledger, receipts, export and offboarding
work with the selected date rules and integer money. A reversal corrects a mistake; a refund records
real money returned; principal portions never overlap.

**PRD.** §§12.2–12.3, 13.1–13.5, 20.1.1, 22.3; GC02–GC06; AC06, AC11, AC20, AC21, AC22, AC30 (G),
AC33, AC35, AC36, AC43; NF-02.

**Existing work.** Register search with pagination, plan versions, sold memberships, freezes (atomic
approval, renewal shift, early return), an integer-paise ledger, gap-free receipt numbering, and
refund, reversal and waiver commands (002). `gym_freezes.sql`, `gym_read_models.sql`,
`scripts/backend/verify-gym.mjs`, `verify-freezes.mjs`.

**Done when.**
- [ ] AC06 import: a preview of up to 2,000 rows shows row errors and duplicates, saves only the selected rows, and creates no invite or payment (tests)
- [ ] The AC11, AC20, AC22, AC35, AC36 and AC43 fixtures pass exactly as written, including 50 parallel payments with gap-free receipts and a concurrent refund plus reversal that returns 409
- [ ] AC30 (gym part) and AC33: gym export and offboarding keep members' personal histories, and ledger retention follows policy (tests)
- [ ] Owner list p95 is under 300 ms for a 1,000-member tenant (at least 500 requests, at most 20 concurrent) on staging-like data, recorded in `docs/evidence/G17.api/`; the contract is published (SP3)

### G17.app · Owner, manager and front-desk screens
- **Lane:** S5 Gym app · **Size:** L · **Milestone:** M6 · **Label:** owner screens
- **Needs:** G17.api, G16.app

**Outcome.** The register, imports, plans, dues, payments, receipts, staff, reports and exports work
in Momentum, with role controls, front-desk requests, correction previews and the offline roster.

**PRD.** §§12–13, 19.2 (O), 20.1.1; AC06, AC13, AC21, AC29 (G), AC35–AC37, AC43. Screens O-02…O-11,
O-15…O-17, O-19, O-20.

**Existing work.** `features/gym/`: members, plans, payment, receipt and freeze screens.

**Done when.**
- [ ] The member import takes an uploaded file, not typed or pasted rows: the owner picks a CSV or Excel (.xlsx) file from the phone's storage, sees a preview with row-level errors, and only the selected rows are saved; an empty, oversized, binary, unreadable, wrong-type or header-less file is refused with a clear message in English and Hindi (tests, and a journey on an Android release build with the 150-row sample file)
- [ ] An offline payment gets a provisional acknowledgement only, and authorized reconciliation issues exactly one receipt (AC37 journey)
- [ ] The cached roster stops staff mutations at 24 hours, purges at 72 hours and holds no sensitive fields (tests)
- [ ] Every listed screen works in English and Hindi and both themes, and receipt print, PDF and share are checked on a device

### G17.app.timed · Timed 150-member setup (AC06)
- **Lane:** You · **Size:** M · **Milestone:** M6 · **Label:** timed setup
- **Needs:** G17.app

**Outcome.** Proof that an owner who did not build the app can bring in a real member file and set
up the gym within 90 minutes. Split out of G17.app on 6 Dec 2026, at the owner's approval, so the
owner screens can merge before the timed run. G23 needs it, because AC06 is a gate-level proof.

**PRD.** §12.3; AC06.

**Existing work.** The procedure, the 150-row sample file and the timing sheet are on G17.app
(`docs/evidence/G17.app/timed-setup-procedure.md`, `sample-150-members.csv`).

**Done when.**
- [ ] AC06 timed setup: someone who did not build the app uploads the 150-row member file from the phone's storage (no typing or pasting of rows), then imports and configures 150 members within 90 minutes, with the timing record in `docs/evidence/G17.app/timed-setup-record.md`

### G17.owner · Owner id on the gym command *(new 18 Dec)*
- **Lane:** S2 Backend · **Size:** M · **Milestone:** M6 · **Label:** gym command owner id
- **Needs:** G17.api, G17.app

**Outcome.** Every gym command carries the id of the account that queued it, and the server refuses
a mismatch, so a forced sign-out and new login between the account check and the network send can
never record a payment under the wrong staff name (D16, applied by default on 18 Dec 2026, owner may
overrule; tracker OD18-D16). Low urgency before the pilot; G23 needs it.

**PRD.** §§13, 20.1.1; AC35, AC37.

**Existing work.** `gym_command_v1` (`packages/domain/src/gym.ts`, `apps/mobile/src/data/gym-api.ts`,
migrations `20261017164708_gym_operations.sql` and `20261019120824_gym_api_errors.sql`) sends no account
id. Normal screens cannot trigger the window, because sign-out is blocked while gym work waits.

**Done when.**
- [ ] `gym_command_v1` carries an owner id, the app sends it on every queued command, and the server refuses a command whose owner id differs from the signed-in account with a distinct error (contract, fixtures and `pnpm backend:test` cover match, mismatch, missing and a replayed old command; the new version is published, SP3)
- [ ] A command queued by one account and sent after another account signed in is refused and never applied (app test with the outbox, mutation-checked); commands queued before the change still replay safely

### G18.api · Adult gym linking and purpose-aware utility messages
- **Lane:** S2 Backend · **Size:** L · **Milestone:** M6 · **Label:** join + messages API
- **Needs:** G17.api, G13.test

**Outcome.** Invites, phone-bound claims and gym-branded utility messages through the messaging
adapter. Development uses a test provider; real sends wait for OW-11 at G23.
Phone claims are built and tested on G13.test's fixed test codes; the real-SMS goal G13 is still needed
before the pilot, through MS-4 and MS-5 (changed 21 Dec 2026, the need moved from G13 to G13.test).

**PRD.** §§14.1–14.2, 16.1, 22; GE01–GE03; AC07, AC10 (dispatch adapter), AC23.

**Done when.**
- [ ] AC07 and AC23: a wrong phone, a non-adult, a replayed or expired token, a duplicate identity and an already-linked claim are each rejected or routed idempotently (tests)
- [ ] The messaging purpose guard fails closed (no marketing to gym-supplied numbers), and ambiguous provider results reconcile (tests)
- [ ] A link exposes no personal health data to staff (test), and the contract is published (SP3)
- [ ] H1: a linked member cannot read staff-only notes, tags or `external_id` on their own gym record through `register_read` or any other member-callable route (test, mutation-checked; added by default 18 Dec 2026)

### G18.app · Join gym, gym card and operational permissions
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M6 · **Label:** join + gym card
- **Needs:** G18.api, G17.app

**Outcome.** An invited adult reaches the right gym card after minimal onboarding and controls their
operational permissions. There are no health-sharing switches. The app must move off direct `gym_members` reads (now empty for a linked member): `loadGymAccess` in `apps/mobile/src/shell/access.ts`, `apps/mobile/src/data/gym-api.ts` and `WorkspaceScreen.tsx` use `gym_workspaces_v1` and `my_gym_card_v1`; label the payment reference field as member-visible (G18.api handoff).

**PRD.** §§14.1, 16.1, 19.2 (A gym join, N); AC07, AC13. Screens A-13a/b, A-14, N-01, N-04, N-05, N-10.

**Done when.**
- [ ] AC07 passes on an Android release build in English and Hindi (journey)
- [ ] A declined invite leaves a working personal app, and no trainer, body-sharing or diet fields exist (tests)
- [ ] N-05 explains operational ownership and the private personal-data boundary (screen test and capture)
- [ ] H1: no member-facing gym screen shows a linked member the staff-only notes, tags or `external_id` of their own record (screen test; added by default 18 Dec 2026)

### G18.join · Join a gym without a phone sign-in *(new 23 Dec)*
- **Lane:** S2 Backend · **Size:** M · **Milestone:** M6 · **Label:** join without phone
- **Needs:** G18.api, G18.app

**Outcome.** The owner removed mobile-number sign-in on 21 Dec 2026, and gym linking checked a verified
phone on the account. A member who signed in by email or Google can still join: they enter the invite
code, and the link happens only once someone at that gym confirms it is the right person (or another
route that proves the same). The verified-phone route keeps working where an account has one. From G19.app: the
journeys G19A, G19B, G19C, G19O and G19T still start with phone sign-in and need the email flow.

**PRD.** §§14.1, 16.1; AC07, AC23.

**Done when.**
- [ ] An account with no verified phone can ask to join with an invite code and is linked only after a staff confirmation (or an equally strong proof); the wrong person, a minor, a replayed or expired code, a duplicate identity and an already-linked claim are refused or routed idempotently (tests, mutation-checked), and nothing private is shown to staff
- [ ] The member and staff screens work on an Android release build signed in by email (journey), and the contract is published (SP3)

### G19.api · Visits, historical eligibility and offline reconciliation
- **Lane:** S2 Backend · **Size:** M · **Milestone:** M6 · **Label:** visits API
- **Needs:** G18.api

**Outcome.** QR, staff and device attendance keep the original time, the validation and the
membership evidence at the time of the visit. Operational visits, participation eligibility and
challenge enrolment stay separate.

**PRD.** §§15.1, 17, 20.1.1; GE04; AC08, AC24, AC37, AC39.

**Done when.**
- [ ] AC24 (tampered poster, duplicate import, backdated correction, revoked staff) and AC39 (historical eligibility survives a later expiry) pass (tests)
- [ ] No raw user coordinates reach requests, storage or logs (test), and an attendance failure never blocks a personal workout
- [ ] Import idempotency and eligibility state versions are tested, and the contract is published (SP3)

### G19.app · Check-in, visits and offline operational review
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M6 · **Label:** check-in + visits
- **Needs:** G19.api, G18.app

**Outcome.** Member check-in and staff attendance work offline within the permitted roster
freshness, with truthful pending, unverified and Needs attention states.

**PRD.** §§15.1, 20.1.1; AC08, AC13, AC37; NF-03, NF-04. Screens N-02, N-03, O-12, O-13.

The cold-start budget moved to G19.cold on 23 Dec 2026 (OD23-G19CS): what is left of it is outside this goal's lane.

**Done when.**
- [ ] AC08: scan to durable result p95 is under 3 s on the reference device with the fixed 3G profile (`docs/evidence/G19.app/`)
- [ ] A stale cache cannot grant staff writes, and the original time and eligibility reasons can be inspected (tests)

### G19.cold · Gym card opens within the cold-start budget *(new 23 Dec)*
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M6 · **Label:** gym cold start
- **Needs:** G19.app

**Outcome.** A linked member's cached gym card is actionable quickly even on a slow network. Split
from G19.app on 23 Dec 2026 with the budget unchanged: after G19.app's work, the reference profile
reads 3.98 s (direct 2.87 s), and what remains is the account gate and the profile read at store open,
both before the gym code runs. Opening from the phone's copy needs a security decision. Also carried from G19.app's verifier (low): a Settings sign-out
while an access read is in flight can save the gym link again; some sign-out paths do not clear the
kept links (onboarding, eligibility, NewPasswordScreen back to login, a session lost without a
refusal), so use a removal counter and one clear on every sign-out path; and `clearCachedCard`
returns early on an empty snapshot.

**PRD.** §§20.1.1, 23.1; NF-03.

**Done when.**
- [ ] Gym cold start to a cached, actionable gym card has p95 under 3.5 s over at least 30 cold starts on the reference device with the fixed 3G profile, on the phone's own clock (`docs/evidence/G19.cold/`)
- [ ] Whatever opens from the phone's copy never shows another account's data, is dropped on sign-out, erasure or an auth refusal, and never opens a staff write (tests, security review)

### G20.api · Attendance-based retention and renewal dispatch
- **Lane:** S2 Backend · **Size:** M · **Milestone:** M6 · **Label:** retention API
- **Needs:** G19.api

**Outcome.** Operational absence and praise lists with data-quality confidence and evidence-based
precision, and once-only renewal reminders in gym local hours.

**PRD.** §§14.2, 15.2, 23.3; GE05–GE06; AC10, AC11 (coverage), AC36 (reminders), AC41 (precision
fixture).

**Done when.**
- [ ] AC10: one logical dispatch per due key, within 09:00–20:00 gym time; replays send nothing twice; invalidated reminders are suppressed (tests)
- [ ] The Jan 31 → Feb 28 inclusive example and its reminder dates match finance, and the 4 verified / 2 false alarm / 4 unknown example gives 4/6 precision (tests)
- [ ] Owner alerts expose no training, nutrition or body detail (test), and the contract is published (SP3)

### G20.app · Today's calls and follow-up outcomes
- **Lane:** S5 Gym app · **Size:** S · **Milestone:** M6 · **Label:** today's calls
- **Needs:** G20.api, G17.app

**Outcome.** O-14 lists permitted utility follow-ups with their confidence explained. Contact and
absence-verification outcomes are separate, and the member's calling or chat app opens only when
staff tap.

**PRD.** §15.2; AC11, AC13. Screen O-14.

**Done when.**
- [ ] Unknown evidence never becomes a confirmed absence, and contact and verification outcomes are separate fields (tests)
- [ ] The calling or chat app opens only on a deliberate tap, and no automated AI call exists (test)

### G21.api · Owner/manager programme offers and member-owned copies
- **Lane:** S2 Backend · **Size:** M · **Milestone:** M6 · **Label:** programme offers API
- **Needs:** G18.api, MB-2

**Outcome.** Owners and managers version gym templates and offer them to linked adults, and see the
offer state only. Accepting makes one private, member-owned copy. Trainer assignment, private reads
and staff measurement writes are withdrawn; GT01–GT04 are retired.

**PRD.** §§6, 16.2; AC09, AC26.

**Done when.**
- [ ] AC26: a v1 offer stays v1 after a v2 edit, accepting twice yields one owned copy, and the copy survives unlink, offboarding and template archive (tests)
- [ ] Staff cannot read the member's edits or performance on the copy, or record measurements, and trainer role values are invalid (tests)
- [ ] The contract and permissions are published (SP3)

### G21.app · Programme template and offer screens
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M6 · **Label:** programme offer screens
- **Needs:** G21.api, G18.app

**Outcome.** Owners and managers manage templates and offers under More → Programmes. Members preview,
accept or decline a gym offer.
From G20.app (added 23 Dec 2026): on Today's calls, drop the loaded lists after a refusal (42501) so a retry never redraws old names and contact buttons, and clear a hidden capture-evidence choice when a capture gap appears while the outcome sheet is open.

**PRD.** §16.2; AC13, AC26. Screens O-23 and O-24 (to be drawn; see OW-1's gap list) and N-06.

**Done when.**
- [ ] AC26 passes through the UI in English and Hindi and both themes, covering accept, decline, withdrawn and error states
- [ ] No T-route, trainer roster, coaching dashboard or measurement editor exists (route test)
- [ ] O-23 and O-24 are built from frames the designer delivered (frames drawn by an agent in the owner's Figma file count, OD23-FR); the frames exported so far (hub, O-23a/b/c, O-23 empty and error, O-24 and O-24a) are captured beside them in `docs/evidence/G21.app/`, with the four O-24 state captures present and their frames moved to G21.frames (OD23-G21FR)

### G21.frames · Export the four O-24 state frames *(new 23 Dec)*
- **Lane:** S5 Gym app · **Size:** S · **Milestone:** M6 · **Label:** O-24 state frames
- **Needs:** G21.app

**Outcome.** The four O-24 state frames sit beside their captures, and any difference in substance is
fixed or recorded. The Figma Starter plan's monthly tool-call quota refused every read and `use_figma`
call (tried 23 Dec); upgrading costs money, so this waits for the quota to reset or for the owner to
export the frames (OD23-G21FR).

**PRD.** §16.2. Screen O-24.

**Done when.**
- [ ] Frames 112:1267, 112:1284, 112:1301 and 112:1318 (Figma file `wukPwvkAsdpqByti0HNdDs`) are exported to `docs/evidence/G21.app/figma/` and each is compared with its capture
- [ ] Differences in substance are fixed or recorded (known one: 112:1267 shows each member's eligibility in the list; the app shows it after picking)
- [ ] The O23-6 archive confirmation, which rests on 112:1284, is closed

### G22.api · Optional challenges, independent streaks and referrals
- **Lane:** S2 Backend · **Size:** M · **Milestone:** M6 · **Label:** challenges API
- **Needs:** G19.api

**Outcome.** Gym challenges are opt-in. The ordinary private visit streak does not depend on
enrolment. Referrals have deterministic attribution and historical eligibility.

**PRD.** §17; GE07–GE08; AC25, AC39.

**Done when.**
- [ ] AC25 and AC39 pass: streaks without a challenge, opt-out and rejoin, a later expiry, a backdated freeze and the fixed tie rule (tests)
- [ ] Minors, unverified visits and visits frozen at occurrence never rank, and no phone or health field is exposed (tests); the contract is published (SP3)

### G22.app · Challenge, leaderboard and referral screens
- **Lane:** S5 Gym app · **Size:** M · **Milestone:** M6 · **Label:** challenge screens
- **Needs:** G22.api, G19.app

**Outcome.** Members see their gym's challenge and their standing, share gym-named cards and refer
friends.

**PRD.** §17; AC25. Screens O-18, N-07, N-08.

**Done when.**
- [ ] Standings and referral screens work in English and Hindi and both themes, with masked names (tests)
- [ ] Share cards show the gym name, and no name when the member opts out (test)

### G23 · India five-gym pilot release
- **Lane:** S7 Quality · **Size:** L · **Milestone:** M6 · **Label:** pilot release
- **Needs:** G17.app, G17.app.timed, G17.owner, SC-5.staff, G18.app, G18.join, G19.app, G19.cold, G20.app, G21.app, G21.frames, G22.app, OW-6, OW-10, OW-11, MS-5

**Outcome.** The gym MVP (owner, manager, front desk and member gym) runs in five signed India gyms,
with complete English and Hindi, clear operational permissions, and no trainer or private-health
sharing.
From G20.api (added 23 Dec 2026): call the renewal and alert sweeps once per gym; defer a reminder with a stale end date before judging it frozen; re-plan reminders voided by a renewal that was later cancelled; and settle how gym join, opt-out and linking verify a phone now that phone sign-in is removed.
From G20.app (added 23 Dec 2026): `gym_calls_v1` must leave archived members out of the absence and praise alerts (the app only filters them today).
From G18.join (added 23 Dec 2026): if invite delivery fails after the member asks, the member still sees "pending" while staff get `code_revoked` (a new invite clears it); visit history is keyed to the register row, so an account linked after an unlink sees earlier check-ins on that row; G19B, C, O, T and G18W, the staff unlink button and the decline dialog were not run on a phone. The join route does not prove control of the register number (tracker OD23-JOIN).
From G21.app (added 23 Dec 2026): some G18.app cards use the default text colour on the lime accent card (`GymCardScreen.tsx`, `GymPermissionsScreen.tsx`, `join/JoinGymFlow.tsx`), the pattern that made the offer screens unreadable in dark; fix and check in both themes.
From G19.cold (added 23 Dec 2026): with a run-out access token the cached card is only 94 ms inside the 3.5 s budget (p95 3406 ms on the phone clock); dropping the phone's copies is not durable if the app is killed first; a bare 401/403 that is not a server refusal closes the app but keeps that account's copies for a later offline start; a first profile read with no saved profile has no deadline; and an admission after a failed check does not start a sync.
From AP-6 (added 24 Dec 2026): a gym visit mark or check-in sent after the account is banned but before the app learns of it is filed as needing attention; since 24 Dec the account that queued it can send it again or remove it. A payment refused this way can still only be removed, so staff re-enter it (OD23-RESEND).

**PRD.** §§23, 25, 26.2; every G row; NF-02–NF-04; DEC-03, DEC-04, DEC-05, DEC-13; PD-02, PD-03,
PD-04, PD-07, PD-08.

**Done when.**
- [ ] Every G row gated at MS-6 has `pass · <date> · Android <build> + iOS <build> · <evidence>` from release builds of one `main` commit, including AC13 in Hindi on the low-end reference device
- [ ] The NF-02, NF-03 and NF-04 rows have pass results, and every gym route has a tenant-isolation test (inventory)
- [ ] `docs/operations/PILOT-RUNBOOK.md`, the staff guide and member help exist, and the legal, provider and template proofs are linked in the DEC-03, DEC-04 (MS-6), DEC-05 (MS-6) and DEC-13 (MS-6) rows
- [ ] The pilot protocol and baselines are frozen before day 1, each gym's start date and timezone are recorded, and the PD rows gated at MS-6 have pass results

### MS-6 · Gym pilot (MVP-G)
- **Lane:** Milestones · **Size:** S · **Milestone:** M6 · **Label:** M6 gym pilot
- **Needs:** G23

**Exit.** The gym MVP runs in the five pilot gyms with every gym acceptance scenario passing. With
MS-5, **the expanded MVP is complete**. The pilot gate (OW-12) decides what comes next.

**Exit checks.**
- [ ] Every goal this gate needs is Done, with its handoff in the tracker
- [ ] `node scripts/plan/status.mjs gate MS-6` shows no open ledger row: every G scenario except the pilot-outcome rows (MS-7), the gym budgets, and the MS-6 decisions and deliverables
- [ ] Five gyms are live, with signed agreements and day-1 records
- [ ] No trainer or private-health route can be reached (AC09 and AC26 evidence)

---

## M7 · Gym Phase 2 (only after the pilot says Scale)

If OW-12 decides Fix or Stop, the P2 goals go on hold with the memo as the reason. MS-7 is then
declared with `--override "OW-12 <decision>"`, so Phase 2 does not block depth (M8) or media (M9).

### OW-12 · Measure the pilot and decide Scale, Fix or Stop
- **Lane:** You · **Size:** L · **Milestone:** M7 · **Label:** pilot gate call
- **Needs:** MS-6

**Outcome.** A written ten-week Scale, Fix or Stop decision against PRD §23.3's frozen denominators.

**Gate.** Every gym needs a day-60 adult link rate of at least 40% (minimum cohort 50) and weekly
personal logging of at least 25% (minimum cohort 20), and the aggregates must pass too. All five
gyms need at least 20 fully observed baseline and pilot expiry samples. At least three gyms must
improve renewal by at least 5 percentage points, and at least two owners must accept the stated
Owner Pro price. Incomplete windows or samples mean Fix and extend, never an invented 0%. Security,
cost and operational guardrails must pass.

**Done when.**
- [ ] The AC34, AC41 and DEC-07 (MS-7) rows have pass results: the memo has stable denominators, per-gym counts, window versions, costs and incidents, and discloses no private health detail
- [ ] The signed memo states Scale, Fix or Stop. Scale unblocks P2; Fix or Stop puts the P2 goals on hold with the memo as the reason
- [ ] No protocol change removed observed non-renewers from a denominator

### G24 · Owner Pro operational AI assistance
- **Lane:** S6 Food, AI & Pro · **Size:** L · **Milestone:** M7 · **Label:** Owner Pro
- **Needs:** OW-12, G15.api, G20.api

**Outcome.** Gym-entitled help with permitted operational questions about the register, dues and
attendance: risk explanations and reviewed utility-message drafts. Nothing is sent automatically and
nothing analyses member health. The diet digitizer and plan copilot are withdrawn.

**PRD.** §24 (Owner Pro row); PR04; DEC-17.

**Done when.**
- [ ] Every AI call checks gym entitlement, role and the cost cap, and no request can reach personal health tables (tests)
- [ ] Grounding, prompt-injection, confirmation and utility-purpose negative cases pass, and nothing is sent automatically
- [ ] The P2 acceptance fixtures are signed off by the owner and pass, and the DEC-17 (MS-7) row has a pass result

### G25 · Member AI set logging and weekly review
- **Lane:** S6 Food, AI & Pro · **Size:** L · **Milestone:** M7 · **Label:** member AI
- **Needs:** OW-12, G15.app

**Outcome.** Pro members log sets by text or voice (confirm-only), and get a weekly AI review and
ask-your-data.

**PRD.** §§24, 24.1 (member AI rows); PR04. Screens P-06, P-06b.

**Done when.**
- [ ] Nothing the AI proposes is saved without the member's confirmation, and the manual set-commit p95 is unchanged (tests and measurement)
- [ ] The weekly review and ask-your-data use only the user's own records, state their coverage and link to their sources (tests)
- [ ] The P2 acceptance fixtures are signed off and pass

### G26 · AI calling (closed until approved)
- **Lane:** S6 Food, AI & Pro · **Size:** L · **Milestone:** M7 · **Label:** AI calling
- **Needs:** OW-12, G24

**Outcome.** The Owner Pro usage tier for AI calls, with consent, disclosure, triggers, outcomes,
metering and retention. It ships only with counsel's opinion and a vendor contract.

**PRD.** §24 (AI calling row); DEC-11. Screen O-22.

**Done when.**
- [ ] Counsel's opinion, the vendor contract and the calls consent purpose are recorded, and the DEC-11 row has a pass result
- [ ] Calls happen only with that consent, within quiet hours and caps, with opt-out and human handoff, and never to minors or unconsented numbers (tests)

### G27 · Online collection and autopay
- **Lane:** S2 Backend · **Size:** L · **Milestone:** M7 · **Label:** online payments
- **Needs:** OW-12, G17.api

**Outcome.** Members pay fees online through an approved provider that settles directly to the gym.
FitLog never holds the money.

**PRD.** §24 (online collection row); GC07; DEC-10.

**Done when.**
- [ ] The provider and gym onboarding are approved with settlement direct to the gym, and the DEC-10 row has a pass result
- [ ] One verified payment creates exactly one receipt despite webhook replay, and autopay needs explicit consent with revocation (tests)

### G28 · Web console and multi-branch
- **Lane:** S5 Gym app · **Size:** L · **Milestone:** M7 · **Label:** web console
- **Needs:** OW-12, G17.app

**Outcome.** Owners run the desk from a browser, and multi-branch gyms switch branches explicitly.

**PRD.** §24 (web and multi-branch row).

**Done when.**
- [ ] The web console uses the same policies and passes the same tenant and role isolation tests as the app
- [ ] Branch switching is explicit, and organisation totals need organisation scope (tests)

### G29.api · Operational retention depth without coaching
- **Lane:** S2 Backend · **Size:** L · **Milestone:** M7 · **Label:** retention depth API
- **Needs:** OW-12, G22.api

**Outcome.** Automatic device feeds, break mode, a voluntary expiring passport, cohorts, approved
broadcast credits and a gym-owned WhatsApp sender. PT packs, assessments and the coaching floor view
are out of the committed roadmap.

**PRD.** §§24, 24.2 (gym P2 rows).

**Done when.**
- [ ] Device feeds, break mode, the passport, cohorts, broadcast credits and the gym-owned sender each have numeric or state fixtures, permission and idempotency tests, and a published contract
- [ ] The broadcast source guard, the caps and the revocable passport pass, and no removed coaching endpoint exists

### G29.app · Operational retention depth screens
- **Lane:** S5 Gym app · **Size:** L · **Milestone:** M7 · **Label:** retention depth screens
- **Needs:** G29.api, G22.app

**Outcome.** N-09 break mode, the voluntary passport, and the cohort, broadcast, device-feed and
sender screens. There is no PT pack, assessment day, coaching floor or trainer workspace.

**PRD.** §24; screen N-09.

**Done when.**
- [ ] Every retained feature passes its P2 acceptance in both languages and both themes
- [ ] Removed coaching frames are not reused to show private health data

### G30 · Paper-register reader (the one free AI)
- **Lane:** S6 Food, AI & Pro · **Size:** M · **Milestone:** M7 · **Label:** register reader
- **Needs:** OW-12, AI-2, OW-22

**Outcome.** An owner photographs the paper register and gets member rows to confirm. It is free
because it is how a gym goes live.

**PRD.** §24 (paper-register row). Screen O-06b.

**Done when.**
- [ ] Accuracy on real registers is measured with the AI-2 harness and meets the agreed gate
- [ ] Nothing is imported without row-by-row confirmation through the normal import, and the images stay private (tests)

### G31 · Gym-bought member seats *(new 25 Oct)*
- **Lane:** S2 Backend · **Size:** M · **Milestone:** M7 · **Label:** gym seats
- **Needs:** OW-12, G15.api

**Outcome.** A gym can fund Pro seats for its members without gaining any access to their health
data.

**PRD.** §24 (gym-bought seats row).

**Done when.**
- [ ] Seat allocation and removal are audited and never grant health access (tests)
- [ ] Member data survives losing a seat, and fallback ownership of a personal subscription is defined before any sale (decision log and test)

### MS-7 · Gym Phase 2
- **Lane:** Milestones · **Size:** S · **Milestone:** M7 · **Label:** M7 Phase 2
- **Needs:** G24, G25, G26, G27, G28, G29.app, G30, G31

**Exit.** Phase 2 has shipped with its acceptance, or OW-12 decided Fix or Stop and Phase 2 is held.

**Exit checks.**
- [ ] OW-12 is Done and its signed memo is linked
- [ ] On Scale, every goal this gate needs is Done and its P2 acceptance fixtures pass. On Fix or Stop, each P2 goal is On hold citing the memo, and this gate is declared with `--override "OW-12 <decision>"`
- [ ] `node scripts/plan/status.mjs gate MS-7` shows each row (AC34, AC41, DEC-07, DEC-10, DEC-11, DEC-17) as pass, or n/a with the memo as the reason

---

## M8 · Depth and polish

### AP-3 · Progression engine: next session's targets, by rule
- **Lane:** S4 Member app · **Size:** L · **Milestone:** M8 · **Label:** progression engine
- **Needs:** MS-3

**Outcome.** When a session opens, the targets are already right and each one says why.

**PRD.** §§24 (progression row), 24.1; DEC-17. The rules come from training methodology, never from
AGPL code (openGym).

**Done when.**
- [ ] Linear, double progression through a rep range, an AMRAP top set, added time and bodyweight reps have shared vectors that pass in TypeScript and SQL; missed reps never advance the load; a stall proposes a deload
- [ ] The starter programmes carry structured rules, the logger shows each target and its reason, the member can override it, and performed sets are never rewritten (tests)
- [ ] AP-3's DEC-17 fixtures and results are recorded for the MS-8 row; AP-5, the last prover, closes it

### AP-4 · Muscle body map
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M8 · **Label:** body map
- **Needs:** MS-3

**Outcome.** Exercise detail, muscle balance and the session summary show the muscles worked on a
body diagram.

**PRD.** §24 (body map row); DEC-16. Screens D-02, G-05, E-08.

**Done when.**
- [ ] D-02, G-05 and E-08 show the map with an accessible text equivalent (tests)
- [ ] We convert the outlines ourselves from a permissively licensed source such as MuscleMap (MIT), never by copying openGym's conversion, and the notice is in the in-app licences

### AP-5 · Small parity wins and imports
- **Lane:** S3 Design · **Size:** M · **Milestone:** M8 · **Label:** parity wins
- **Needs:** MS-3, AP-3

**Outcome.** The small things lifters notice, and a way in from other apps.

**PRD.** §§21.4, 24 (parity row); DEC-17.

**Done when.**
- [ ] Opt-in keep-awake, one-off date reschedule, and e1RM v2 (no estimate above 12 reps, stored formula versions) each have tests, and old values keep their version
- [ ] FitNotes, Strong and Hevy workout imports and the food CSV import preview units, timezone and duplicates before saving (tests per format)
- [ ] The DEC-17 (MS-8) row has a pass result

### AP-6 · Offline reads
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M8 · **Label:** offline reads
- **Needs:** MS-3

**Outcome.** History, analytics and the diary show the last known data offline, with how stale it is.

**PRD.** §24 (broad offline reads row).

**Done when.**
- [ ] History, analytics and the diary open after a cold start in airplane mode with a last-sync time (journey on a release build)
- [ ] Gym and staff data are not cached offline beyond PRD §20.1.1 (test)

### AP-7 · Barcode scanner (H-17)
- **Lane:** S6 Food, AI & Pro · **Size:** M · **Milestone:** M8 · **Label:** barcode scanner
- **Needs:** MS-3

**Outcome.** Packaged food is logged by scanning, through the normal portion review and confirmation.

**PRD.** §24 (barcode row); DEC-16. Screen H-17.

**Done when.**
- [ ] Permission, product, portion review and a normal confirmed item work, an unknown product offers custom or manual entry (journey on the phone; the code may be typed), and a scanned code reaches the same product path (tests); the optical scan of a real packet is OW-21
- [ ] The database licence and attribution are recorded and shown in K-10, and the DEC-16 (MS-8) row has a pass result

### AP-8 · Home-screen widgets
- **Lane:** S3 Design · **Size:** M · **Milestone:** M8 · **Label:** widgets
- **Needs:** MS-3

**Outcome.** Today's workout and protein on the home screen on Android and iOS. Watch apps stay out
of scope.

**PRD.** §24 (widgets row).

**Done when.**
- [ ] Android widgets refresh after a committed set or meal and never show stale figures as live (device recording); the iOS widget proof is OW-17
- [ ] The lock-screen privacy choice and the deep links work (tests)

### AP-10 · Health Connect and Apple Health *(new 25 Oct)*
- **Lane:** S1 Platform · **Size:** M · **Milestone:** M8 · **Label:** health apps
- **Needs:** MS-3

**Outcome.** Body weight syncs with Health Connect and Apple Health, with the types the member
chooses. It starts with weight.

**PRD.** §24 (health and wearables row); DEC-13. Screen K-09.

**Done when.**
- [ ] Weight reads and writes use explicitly selected types, de-duplicate by external ID, keep source provenance and cannot loop (tests)
- [ ] Revoking stops sync without erasing personal history, and a device recording shows a sync on Android; the Apple Health proof is OW-17

### AP-11 · Exercise substitution *(new 25 Oct)*
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M8 · **Label:** substitution
- **Needs:** MS-3

**Outcome.** When equipment is busy, the member picks a suitable substitute and keeps honest history.

**PRD.** §24 (substitution row); TR11.

**Done when.**
- [ ] Suggestions filter by equipment, movement and primary muscles and say why each fits; the member chooses (tests)
- [ ] Old performed sets are preserved, and the new exercise keeps its own history (test)

### AP-12 · Nutrition depth *(new 25 Oct)*
- **Lane:** S6 Food, AI & Pro · **Size:** M · **Milestone:** M8 · **Label:** nutrition depth
- **Needs:** MS-3

**Outcome.** Available micronutrients are shown honestly, and any personalised suggestion is
explained and approved.

**PRD.** §24 (nutrition depth row); FD10.

**Done when.**
- [ ] Available micronutrients carry their source units and nullability, and unknowns never become zero (tests)
- [ ] Any personalised suggestion needs explicit inputs, an explanation, the user's approval and a recorded qualified review
- [ ] The AI permission screen (K-08) matches the shipped food AI and offers withdrawal (AI-3 follow-up)

### QA-8 · Close the accessibility findings deferred at launch
- **Lane:** S7 Quality · **Size:** S · **Milestone:** M8 · **Label:** a11y follow-up
- **Needs:** MS-5

**Outcome.** No accessibility finding accepted for launch stays open indefinitely.

**Done when.**
- [ ] Every a11y finding accepted at QA-3, QA-3.rest, QA-4 or QA-6 is closed or re-dated in the a11y audit, each with a device recording

### QA-10 · Client coverage to 80%
- **Lane:** S7 Quality · **Size:** L · **Milestone:** M8 · **Label:** coverage 80%
- **Needs:** QA-9, MS-3

**Outcome.** The 80% coverage target is met and held by CI.

**Done when.**
- [ ] The global coverage thresholds for `@fitlog/mobile` (`apps/mobile/jest.config.cjs`) and `@fitlog/domain` are at 80%, and CI passes

### OW-17 · iOS proof for widgets and Apple Health *(new 23 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M8 · **Label:** iOS device proof
- **Needs:** AP-8, AP-10

**Outcome.** The widgets and the Apple Health sync work on a real iPhone. Split from AP-8 and AP-10: it needs an iPhone and an Apple developer account.

**Done when.**
- [ ] Device recordings on iOS show the widgets refreshing after a committed set or meal and a weight sync with Apple Health

### OW-21 · Scan one real packet on the phone *(new 23 Dec)*
- **Lane:** You · **Size:** XS · **Milestone:** M8 · **Label:** real barcode scan
- **Needs:** AP-7

**Outcome.** The camera reads a physical barcode. Split from AP-7: nobody can hold a packet in front of the test phone during an agent run.

**Done when.**
- [ ] A build containing AP-7 scans one real packaged food and the product card appears, with a capture in `docs/evidence/AP-7/`

### OW-22 · Measure food-AI accuracy and pick the launch model *(new 23 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M4 · **Label:** real AI accuracy
- **Needs:** AI-2, OW-3.later

**Outcome.** The accuracy and cost of real models on weighed meals are measured, and the launch model
is chosen. Split from AI-2 (OD23-AI2): there is no AI provider key until OW-3.later.

**Done when.**
- [ ] The AI-2 harness runs on real weighed meals with at least two real models, with error per macro and dish class and measured cost, in `docs/evidence/AI-2/`
- [ ] The chosen launch model, its measured cost and the spend cap are in the tracker decision log, and the DEC-08 ledger row has a pass result

### OW-24 · Google sign-in walked on the phone *(new 24 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M4 · **Label:** real Google sign-in
- **Needs:** MB-1.google

**Outcome.** A real Google account signs in, out and links on a current build. Split from MB-1.google: it needs the owner's Google account.

**Done when.**
- [ ] On the phone, a current build against hosted staging: sign in with Google and reach Today, sign out, sign in again, cancel the Google tab and stay signed out, and link Google to an email account (staging current, manual linking on), recorded in `docs/evidence/MB-1.google/` with no password or token

### OW-23 · Prove Pro with the real store *(new 23 Dec)*
- **Lane:** You · **Size:** S · **Milestone:** M4 · **Label:** real purchase
- **Needs:** OW-7, G15.app

**Outcome.** A real sandbox purchase gives Pro, and a refund takes it away. Split from G15.api and G15.app.

**Done when.**
- [ ] The store adapter verifies real store notifications, and pending, cancel, replayed and refunded purchases leave the entitlement equal to the store's state (AC27, `docs/evidence/G15.app/`)
- [ ] `store-v1/verify` is rate limited before a real store adapter is enabled (test)
- [ ] Sandbox purchase and restore work on Android and iOS, including pending verification and conflicts, and the DEC-06 ledger row has a pass result

### MS-8 · Depth and polish
- **Lane:** Milestones · **Size:** S · **Milestone:** M8 · **Label:** M8 depth
- **Needs:** AP-3, AP-4, AP-5, AP-6, AP-7, AP-8, AP-10, AP-11, AP-12, OW-17, OW-21, QA-8, QA-10

**Exit.** Progression by rule, the body map, parity wins and imports, offline reads, barcode,
widgets, health apps, substitution, nutrition depth and the coverage target have all shipped.

**Exit checks.**
- [ ] Every goal this gate needs is Done, with its handoff in the tracker
- [ ] Each P2 member feature's acceptance fixtures are signed off and pass on release builds of both platforms
- [ ] `node scripts/plan/status.mjs gate MS-8` shows no open ledger row (DEC-16 barcode and map licences, DEC-17 member P2)

---

## M9 · Exercise media and project complete

### OW-14 · Choose the exercise media source
- **Lane:** You · **Size:** S · **Milestone:** M9 · **Label:** pick media source
- **Needs:** MS-7, MS-8

**Outcome.** One licensed source for exercise images or animations, chosen after everything else is
done (owner, 7 Oct 2026).

**Options.**
- RepDB community edition: free, 609 exercises, flat stills, credit required.
- RepDB Standard: $499 one-time, with looping animations.
- Gym visual: about $0.90 a GIF, around $270 for 297 exercises or $1,190 for the full set.
- The owner's own artwork.

openGym's mirror and the GIFs redistributed in hasaneyldrm's dataset are not licensed to FitLog.

**Done when.**
- [ ] The licence is bought or accepted, and a dated copy of it is stored outside the public repo

### AP-9 · Exercise media in the app
- **Lane:** S4 Member app · **Size:** M · **Milestone:** M9 · **Label:** exercise media
- **Needs:** OW-14

**Outcome.** Exercises show their image or animation in the library, the detail screen and the logger.

**PRD.** §24 (exercise media row); DEC-16.

**Done when.**
- [ ] Every library exercise has licensed media or an explicit "unavailable" state, and accessible instructions remain
- [ ] No media file is in git, credits are in About and the licences list, and the DEC-16 (MS-9) row has a pass result

### QA-13 · Maintenance handoff and known limitations *(new 25 Oct)*
- **Lane:** S7 Quality · **Size:** S · **Milestone:** M9 · **Label:** final handoff
- **Needs:** AP-9

**Outcome.** Whoever maintains FitLog next has everything they need, and nothing open is hidden.

**PRD.** §26.2 (last bullet); PD-08.

**Done when.**
- [ ] `docs/operations/HANDOFF.md` lists known limitations, deferred items, every outstanding external decision, and how to run and maintain each system
- [ ] `node scripts/plan/status.mjs ledger --open` prints only the PD-08 (MS-9) row, and this goal sets it to pass

### MS-9 · Project complete
- **Lane:** Milestones · **Size:** S · **Milestone:** M9 · **Label:** M9 complete
- **Needs:** AP-9, QA-13

**Exit.** Everything in this plan has shipped or has been closed by a recorded decision, and the PRD's
condition for a complete project holds: no required acceptance scenario fails and no release-blocking
decision is blank.

**Exit checks.**
- [ ] MS-0 to MS-8 are Done, and every goal is Done or On hold citing OW-12's memo
- [ ] `node scripts/plan/status.mjs ledger --open` prints nothing: every row is pass, or n/a with a reason
- [ ] The maintenance handoff is merged, and the tracker records the project-complete declaration

---

## Not planned

These have no goal on purpose. Adding one needs a new approved scope and a PRD change first.

- **Trainer role and private gym health access.** GT01–GT04 and T-01–T-05 are retired (PROD-01).
- **Coaching depth.** PT and session packs, assessments, the coaching floor view and the diet/plan
  copilot are removed (PRD §24).
- **Ads.** P3 only, after a separate specification and review (PR06).
- **Legacy-user migration.** Planned only if DEC-15 says existing users will be redirected.
