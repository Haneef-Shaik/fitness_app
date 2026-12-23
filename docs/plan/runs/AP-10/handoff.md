# Handoff — AP-10 · Health Connect and Apple Health   attempt 1 · plan/ap-10-health-sync · code at 74bf15ea, rebased onto main 7dcb47a2

**Outcome claimed.** Body weight syncs between FitLog and the phone's health app, in the directions the member turns on, from a
new Connected apps screen (K-09). Shown on an Android phone with Health Connect. The Apple Health code and configuration are
written and unit-tested against the library's surface; nothing about it has run on an iPhone (OW-17).

## Done when

| Box | Met | Evidence |
|---|---|---|
| Weight reads and writes use explicitly selected types, de-duplicate by external ID, keep source provenance and cannot loop (tests) | yes | Types: only Weight can be asked for (`health-plugin.test.ts`, `platform-android.test.ts`, `platform-ios.test.ts`). Dedupe by external id: `plan.test.ts`, `verify-health-weight.mjs`, unique index `body_entries_external_uq`. Provenance: `packages/domain/src/health.test.ts`, `body-goal-commands.test.ts`, `api-ap10.test.ts`, `body-screens.test.tsx`. No loop: `plan.test.ts` (own marked records never read, imported entries never written), `sync.test.ts` (second run does nothing). Mutations: `docs/evidence/AP-10/mutations-*.txt` |
| Revoking stops sync without erasing personal history, and a device recording shows a sync on Android; the Apple Health proof is OW-17 | yes | `sync.test.ts` "stops when access is removed, and leaves every entry as it was"; `docs/evidence/AP-10/device.md` steps 8 to 10, `device-sync.webp`, `device-key-moments.webp` |

## Acceptance evidence

`status.mjs show AP-10` names no ledger row, and none was written.

## Gates

| Gate | Where | Result |
|---|---|---|
| `pnpm check` | `74bf15ea`, rebased on `main` `7dcb47a2` (later commits are documents only) | exit 0; mobile 406 suites, 7,163 tests; domain 546 |
| `expo export` for iOS and Android | `74bf15ea` | exit 0 |
| Android release build (journey build, AP-8's widget plugins and this one together) | `b5002b43` (one JavaScript-only change since) | BUILD SUCCESSFUL; minSdk 26; health permissions READ_WEIGHT and WRITE_WEIGHT only. Built, not run on a phone |
| `pnpm backend:test:replay-ap10` (health weight, body, account suites, SQL lint, contracts) | fresh disposable replay, before the rebase | exit 0 |
| The `backend:test` chain's suites on a replay: 37 of 40 (`verify.mjs`, `verify-gym.mjs` and `verify-freezes.mjs` take no target, so they were **not run**) | fresh disposable replay, before the rebase, which changed nothing under `supabase/`, `scripts/backend/` or `packages/` | all 37 pass. 35 in one run; the two fixture suites take no target on the command line and were run through their exported checks |
| `node --test scripts/backend/*.test.mjs`; `check-sql-sources.mjs` | before the rebase | 389 pass; 76 migrations, 75 unchanged |
| `node --test scripts/ci/*.test.mjs`; `plan/build.mjs --check` | `b5002b43` | 133 pass; match |

`pnpm backend:test` itself was not run: it drives the shared 55321 stack, which this run was told not to touch.

## Inherited and used

MB-6 `body.save` and body entries (replaced with the three provenance keys added, nothing else changed); the member store and
outbox; the journey build and replay scripts; the settings screen patterns for K-screens.

## Mutation checks

- `mutations-core.txt`: seven on loop, dedupe, revocation and single-flight, on the final code. All caught.
- `mutations-review.txt`: eleven on the guards added after review. All caught.
- `mutations-session.txt`: four on who is signed in during a run. All caught.
- `mutations-sql.txt`: six on the migration's guards, on a disposable replay. All caught, and the restored suite passes.

## Review findings, closed

`code-reviewer`, `security-reviewer` and `tdd-guide` ran on the diff at `791527ce` (`26c02711` before the rebase). No critical finding. The high ones and these
are fixed in `6834f68d`, `145a132f` and `206a2d01`: two records of one weigh-in both imported; a skipped copy returning after an
edit; Stop or sign-out ignored by a running sync; a sync before the first load; a written copy left behind when its entry moved
before the window; the probe flag missing from `.env.example` (this failed a CI test) and from Metro's cache key; the listed
missing tests. The fixes themselves were not sent back to the reviewers. A later second opinion on them found that the sign-out check added
there used the store's server-held check, which on a cold start waits or refuses: a sync could stall, or skip writing offline.
Fixed in `74bf15ea` (it asks the phone's own session, and stops only on another account or none).

## Review findings left open

| Severity | Where | Finding | Why it is left |
|---|---|---|---|
| Medium | `apps/mobile/src/features/auth/session-actions.ts:63` | An account erased **from another device** leaves this phone's sync choice and record ids (no weights) under its key. A deletion requested on this phone does clear them | The fix was written and reverted: clearing from the auth erasure path failed existing auth and data suites, at least partly because their AsyncStorage mocks have no `removeItem`. It is auth's sensitive path, for a key that holds no health value |
| Low | `apps/mobile/src/features/health/ConnectedAppsScreen.tsx:118` | A second account on a shared phone that turns Read on imports the health app's weights, which may be the first person's. The system asks only once per app | Needs a product decision and copy; each account already has to turn it on itself |
| Low | `apps/mobile/src/features/health/sync.ts:164` | A failure while reading also stops that run's writing, and a failure while writing hides the imports already done | Retried on the next run; nothing is lost or duplicated |
| Low | `apps/mobile/src/features/health/sync.ts:99` | A weight the server already had (second phone, stale list) is counted as "added" | Wording of a count only; needs `saveBody` to return the server's answer |
| Low | `apps/mobile/src/features/settings/DeleteAccountScreen.tsx` | The deletion screen does not say that weights already copied to the health app stay there | Account copy belongs with the erasure wording (PL); Stop's message already says it |
| Low | `apps/mobile/plugins/with-health-sync.js:43` | The permission dialog's privacy link opens the app, not a privacy explanation | Store-release work (MS-8); nothing is published |
| Low | `apps/mobile/src/features/health/platform.ios.ts:30`, the plugin, the migration | Untested: the types passed to HealthKit's status calls; that the plugin's HealthKit options and minSdk step are applied; in SQL, a null `sourceApp`, the table checks reached directly, two concurrent saves of one id | Below the Done-when boxes; the unique index backs the concurrent case |
| Low | `apps/mobile/src/features/health/ConnectedAppsScreen.tsx:81` | `HealthSyncSettings` is over the 50-line guide | Readability only |

## Left undone, and why

- Apple Health on an iPhone: OW-17 (no Apple account).
- The K-09 frame in Figma was **not viewed**: the Figma connector refused further calls on its plan's limit. The screen follows
  the card and the existing settings screens, and needs a look against the frame.
- Hindi strings are written and not reviewed by a Hindi reader (OW-13).

## How it behaves, where the card did not say

- A sync looks back 30 days from the first time a direction is turned on, and runs only while the app is open.
- An imported weight is copied once. A later change or deletion in the health app is not applied to FitLog.
- Two weights at one instant within 10 g are treated as one measurement.
- Stop keeps what was copied on both sides.

## Found for other goals

- `ACCEPTANCE.md`, row DEC-13 (MS-3): its note says the only member import surface is `/import-history` and that there is no
  connected-health screen. `/connected-apps` now exists. The note needs a line from whoever owns the ledger.
- MS-8 / store release: Health Connect needs Play's health-permissions declaration and a privacy screen for the rationale
  intent; HealthKit needs App Store review text.
- OW-17 should check: the two permission prompts, that a rewrite with a higher sync version replaces the sample, that a removal
  of an already-deleted sample does not fail, and that "Allow again" works (iOS never reports a refused read, and there is no
  "Open Apple Health" button).

## Requests for other lanes' files

None outstanding. Shared files were changed directly, in the smallest diff: `package.json` (the chain and a replay script),
`apps/mobile/package.json` and the lockfile (three dependencies), `app.config.ts` (one plugin entry), `metro.config.js`,
`.env.example`, ADR 004, `en.ts`/`hi.ts` (one spread each), `SettingsScreen.tsx` (one row), `account-device.ts`,
`BodyEntryScreen.tsx`, `shell/routes.ts`, `app/_layout.tsx`; in the data lane `api.ts`, `body-goal-commands.ts`,
`database.types.ts`; the migration `20270111090000_ap10_health_weight.sql`, which replaces `private.body_save` and adds three
columns and an index to `body_entries`; `packages/domain` (`bodyEntrySchema` gains the three fields, contract 0.33.0); and
`scripts/backend` (a suite, a replay and its test).

**Two repository guards were edited, on purpose.** `no-invented-data.test.ts` now allows `app/connected-apps.tsx` by exact path,
as AP-5 did for `/import-history`; its title says so. `offline-cache-inventory.test.ts` lists the new settings file.

## Rebased onto AP-8

`main` moved to `7dcb47a2` (AP-8, widgets) during this run, and the branch was rebased onto it on the coordinator's instruction.
Three of the twelve commits had conflicts, all resolved by keeping both sides: `apps/mobile/package.json` (dependencies),
`pnpm-lock.yaml` (regenerated; additions only against `main`), `root-layout-gate.test.tsx` (all upkeeps asserted) and
`account-device.ts` with its test (`clearWidgets` beside `clearHealthSettings`). `app.config.ts`, `_layout.tsx`, the shell
test, the device-write inventory and ADR 004 merged by themselves; the version table regenerated to the same text. The
pre-rebase head is kept at `refs/ap10/pre-rebase` (`65fc4bec`). No migration or contract number collides.

The device run used an APK built before the rebase and before `74bf15ea` (see `device.md`, "Changes after this APK").

## Decisions forced

- Minimum Android install level rises from API 24 to 26 (Health Connect's library). The supported floor is already 29 (ADR 004).
- `react-native-health-connect` 5.2.0, not 6.x, which needs React Native 0.89.
- HealthKit and Nitro are left out of the Android build and loaded only on iOS.

## Traps hit

- Sub-agents of one session share the scratchpad; another run overwrote my `check.log`. Use a folder of your own in it.
- A background command's "exit code 0" is its last pipe's. Print `pnpm check`'s own status.
- Targeted jest runs missed three repository guards under `src/data` and `features/gym/calls`. Run the whole suite before
  claiming anything.
- This OnePlus refuses `pm revoke` from the shell; revoke on Health Connect's page for the app.
