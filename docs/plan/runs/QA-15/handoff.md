# Handoff — QA-15 · Licence and source inventory        attempt 2 · plan/qa-15 · (code at 87251db6)

**Outcome claimed.** Everything FitLog ships is listed in [LICENCES.md](../../../release/LICENCES.md) with a licence that is
allowed, a named allowance for the project's own material, or a flag. `pnpm check` fails when something new is unlisted.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| The inventory covers every dependency, font and seed source, checked by a script that fails when a new one is unlisted, with every licence compatible with a closed paid app or flagged | yes, with the limits below | `scripts/quality/licences.mjs`, `scripts/quality/licences.test.mjs`, `docs/release/LICENCES.md`, the mutations below |

## What attempt 1 missed, and the fix
1. Assets, vendored files and Edge modules were not judged. One allowed-or-flagged rule now covers them, with native
   libraries, content and seed sources. Edge entries carry a licence and a flag, shown in Flags. The project's own
   `LicenseRef` entries are named allowances in the policy.
2. `apps/mobile/modules/*` was only read for Gradle coordinates. Podspec dependencies, prebuilt binaries and
   `files()`/`fileTree()` references are now read.
3. Seed SQL was not read. Each seed file is listed and pinned by its hash; `[db.seed]` paths and migrations that
   insert catalogue rows must be listed; the development seed is excluded from release, and its source in a migration or
   the app fails the check. Images, fonts and sounds under the app source must be listed.
4. Status wording reached the screen untranslated. It now goes through `t()` (English and Hindi; the Hindi is not
   reviewed). The CameraX BSD-3-Clause notice is noted on screen as not on file.
5. The report's legal remarks are worded as items to confirm.

6. Gradle's `release*` configurations were not read, and a content file with no `source` key went unnoticed. Both are
   covered: every file under `content/` is named by the registry or listed in the policy.

Each round of failing tests is its own `test(QA-15):` commit, followed by the fix.

## Mutations (each applied to the repository, then reverted)
```
### 1a. GPL asset group with its flag removed, after write
$ node scripts/quality/licences.mjs check   (exit 1)
App icons and splash mark: GPL-3.0 is not allowed and has no flag

### 1b. AGPL vendored file, after write
$ node scripts/quality/licences.mjs check   (exit 1)
Android widget progress ring: AGPL-3.0 is not allowed and has no flag

### 1c. GPL Edge Function module with its flag removed, after write
$ node scripts/quality/licences.mjs check   (exit 1)
npm:@sentry/deno@8.55.2: GPL-3.0 is not allowed and has no flag

### 1d. the same with its flag kept: allowed, and listed in Flags (the intended allowed-or-flagged rule)
$ node scripts/quality/licences.mjs check   (exit 0)
licence inventory: ok
| Edge Function | npm:@sentry/deno@8.55.2 | GPL-3.0 | no, server only | Licence to confirm before release. |

### 2a. unlisted podspec dependency in a local module
$ node scripts/quality/licences.mjs check   (exit 1)
unlisted native dependency: pod:MutationPod

### 2b. dropped .aar in a local module
$ node scripts/quality/licences.mjs check   (exit 1)
unlisted native dependency: binary:modules/fitlog-google-credential/android/libs/dropped.aar

### 2c. files() jar in a local module
$ node scripts/quality/licences.mjs check   (exit 1)
unlisted native dependency: file:modules/fitlog-google-credential/libs/x.jar

### 2d. releaseImplementation in a local module
$ node scripts/quality/licences.mjs check   (exit 1)
unlisted native dependency: x.y:z

### 3a. new seed SQL with a new source
$ node scripts/quality/licences.mjs check   (exit 1)
unlisted seed file: supabase/seeds/mutation.sql

### 3b. development seed edited to add a source
$ node scripts/quality/licences.mjs check   (exit 1)
supabase/development-catalogue.sql changed: review its sources, then update its sha256

### 3c. excluded development source reaching a migration
$ node scripts/quality/licences.mjs check   (exit 1)
FitLog-authored-development-v1 is excluded from release but is in supabase/migrations/29990101000000_mutation.sql

### 3d. new image under apps/mobile/src
$ node scripts/quality/licences.mjs check   (exit 1)
unlisted asset: src/features/mutation.png

### 3e. new content file with a licence and no source key
$ node scripts/quality/licences.mjs check   (exit 1)
unlisted content file: foods/mutation.json
```

## Gates
- `pnpm check`: exit 0. Jest 413 suites and 7298 tests; domain 551; quality 124; the other script tests 22, 81 and 169;
  no failures. Run after the last code change.
- `expo export` for android and ios with source maps (app dependencies unchanged since): exit 0 each. `node scripts/quality/licences.mjs bundle` on the
  output: exit 0, 111 packages, none of the excepted build tools among them.

## Limits and items to confirm
- The transitive Gradle and CocoaPods graphs are not resolved; only direct declarations are listed.
- Native libraries marked `unverified` in the report have no licence text on disk. The app says their licence is not
  confirmed yet.
- The origin of the Momentum shapes, used in the app icon and store graphics, is to be confirmed.
- ML Kit, Google Identity and Google Play services are under proprietary terms.
- The CameraX BSD-3-Clause notice is to be added.
- A seed written as a script rather than SQL, outside `content/`, is not detected. `scripts/backend/seed-development.mjs`
  is one; it uses the same excluded development source.
- The licences screen is tested in Jest, not on a device.
- `scripts/quality/gate-wiring.mjs` lists the new test among the quality files.
- The DEC-16, PD-01 and PD-06 ledger rows are not touched; QA-5 keeps them.

## Follow-up, 24 December 2026

The CameraX BSD-3-Clause notice is now on screen (branch `fix/licence-notices`), with libyuv's published text at a pinned
revision; which libyuv revision is inside `camera-core` 1.6.0 is not known. The origin and licence of the Momentum shapes
are still not established and stay flagged.
