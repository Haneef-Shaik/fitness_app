# Handoff — MB-1.google · Real Google sign-in on the phone        attempt 1 · plan/mb-1-google · d0bc98a5 (plus this file)

**Outcome claimed.** The native Google credential source, the dev-keystore build, the Google provider section and the link UI are built and tested, and a real Google sign-in and a cancel were driven on the phone; "reach Today", the in-app sign-out and the link journey are **blocked by hosted staging** (it has no member database and manual linking is off), which only the owner can fix.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A native Google credential source returns an ID token for the hashed nonce with the web client id from `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`; it is used only when that id is set, a cancel returns `cancelled`, and the buttons stay hidden when it is not set (unit tests, mutation-checked) | yes | `apps/mobile/src/features/auth/google-credentials.ts` (source), `provider-sign-in.ts` (`providerConfiguration`: Android and non-blank id only), native module `apps/mobile/modules/fitlog-google-credential` (Credential Manager `GetSignInWithGoogleOption.setNonce`, cancel resolves null). Tests: `google-credentials.test.ts`, `provider-config.test.ts`, `provider-link.test.ts` (nonce: sheet gets `sha(raw)`, Auth gets raw; cancel sends nothing), `auth-flow.test.tsx` (Google drawn, Apple not; no button without a source). `pnpm check`: 281 suites, 5103 tests pass. Mutation table below. |
| The new native dependency is declared, the app config and build still pass `pnpm check`, and no client secret, keystore password or token is read from or written to the repo | yes | Native dependency: the local Expo module declares `androidx.credentials:credentials`, `credentials-play-services-auth` 1.5.0 and `googleid` 1.1.1 in `modules/fitlog-google-credential/android/build.gradle` (autolinked from `modules/`; `app.config.ts` needs no change). `pnpm check` exit 0; `expo export --platform ios --platform android` exit 0 ("Exported: .expo/export-native"); a full Gradle release build compiled the module (classes4.dex holds `FitlogGoogleCredentialModule`). No secret: the web client id is public, there is no client secret in the app; evidence files grepped for names, emails, tokens; reviewer found none. |
| A dev build can be signed with the owner's dev keystore from a path and password in the environment (`.env.ops` names, documented in `.env.ops.example`), without changing the journey build's own application id or the generated `android/` folder in git | yes | `scripts/journeys/build-dev-apk.mjs` reads `ANDROID_DEV_KEYSTORE_PATH`, `ANDROID_DEV_KEY_ALIAS`, `ANDROID_DEV_KEYSTORE_PASSWORD` (optional `ANDROID_DEV_KEY_PASSWORD`); names documented in `.env.ops.example`. Real run with the owner's names (they were present in `.env.ops` at 13:10 on 20 Dec): `built ...fitlog-dev-arm64-v8a.apk (56364833 bytes, sha256 bfb8262a...) signer SHA-1 3d33b848...0108`, package `com.fitlog.app` (`docs/evidence/MB-1.google/dev-apk-record.json`). Mechanism also proved earlier with a throwaway keystore: apksigner SHA-1 equalled the keystore's keytool SHA-1. `build-apk.mjs` (journey id `com.fitlog.app.journeys`) is untouched; `apps/mobile/android/` stays git-ignored; `node --test scripts/journeys/*.test.mjs` 145 pass. |
| `supabase/config.toml` gains a Google provider section that reads its client id and secret from env, `skip_nonce_check = false`, and the local provider suite still passes | yes | `[auth.external.google]` with `client_id = "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)"`, `secret = "env(...GOOGLE_SECRET)"`, `skip_nonce_check = false`, `enabled = false` (the CLI refuses an enabled provider with no id, and CI has no secret). Test: `identity-suites.test.mjs` last test. `pnpm backend:test:replay` on the disposable `fitlog_mb1_replay` (564xx): "MB-1 replay: all 6 suites passed ... the replay was stopped". Also verified on a replay that `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=true` plus dummy id and secret makes GoTrue report google enabled (`google enabled in settings: true`). The shared 55321 stack was not touched. |
| On the attached phone with a build signed by the dev keystore: sign in with Google against hosted staging and reach Today, sign out, sign in again, and link Google to an email account; a cancelled picker leaves the member signed out (journey, recorded in `docs/evidence/MB-1.google/`, no test account password or token in it) | **no (partial)** | Done on the phone (`docs/evidence/MB-1.google/README.md` has the table): Google button drawn, Apple not (`01-...png`); real Credential Manager picker opened; **cancel leaves the member signed out on the welcome screen, no error** (`02-...png`, `ui-after-cancel.txt`); picking the account and agreeing returned to the app signed in, running the account gate (`03-...png`); a second sign-in after reinstall behaved the same (`04-...png`). **Not done:** reach Today, in-app sign-out, link. Cause, with proof: hosted staging has none of the app's database (`staging-schema-probe.txt`: `account_status_v1`, `complete_onboarding_v1`, `save_setup_step_v1`, `begin_identity_link_v1` 404, table `notice_versions` missing), so the onboarding gate shows "Couldn't load this" and the member cannot reach Today, Settings or sign-out. Also `security_manual_linking_enabled` is false on staging (read-only Management API), so `linkIdentity` cannot work there yet. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| none listed by `status.mjs show MB-1.google` | | | | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| always | `pnpm check` (coverage ratchet, format, typecheck, lint, domain + mobile tests, plan build) | exit 0; 281 suites, 5103 tests pass; coverage 89.24% statements, 90.61% lines |
| backend | `pnpm backend:test:replay` (disposable replay, with the Google section present and no env set) | all 6 suites passed; replay stopped |
| backend config | `node --test scripts/backend/identity-suites.test.mjs auth-config.test.mjs check-auth-config.test.mjs`; `node scripts/backend/check-auth-config.mjs` | 32 pass; "auth config ok" |
| native bundle | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 |
| journeys scripts | `node --test scripts/journeys/*.test.mjs` | 145 pass, 0 fail |
| native build | `node scripts/journeys/build-dev-apk.mjs ...` (Gradle `assembleRelease`) | BUILD SUCCESSFUL twice (throwaway key, then the owner's dev key) |
| not run | `pnpm backend:test` in full (not needed beyond the replay: only `config.toml` and a test changed under `supabase/` and `scripts/backend/`) | |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-1 | Adapter, `CredentialSource`, nonce flow, `begin_identity_link_v1` guard | yes; used unchanged except `AvailableProviders` (a provider with no slot is `unavailable`) |
| SC-5 | Buttons drawn only when a credential source exists | yes; now per provider, so Google shows without Apple |
| OW-3 / 20 Dec | Hosted staging has Google enabled with the web client | yes for Auth (`external_google_enabled` true, nonce check on); **no** for the database (no member schema) and manual linking (off) |
| Card | Android OAuth client for `com.fitlog.app` registered for the dev keystore | yes: the picker opened and returned a token that Auth accepted, with the key `3d33b848...0108` |

## Mutation checks
Each guard was broken on purpose and a named test failed (script run from the scratchpad; source restored after each):
- cancel returns null → throws: `google-credentials › returns null ... when the member cancels the picker`
- hashed nonce replaced / web client id replaced: `... asks the picker for an ID token for the hashed nonce, with the web client id`
- Google-only check removed: `... serves Google only`; blank-token check removed: `... refuses an empty answer`; build-without-id check removed: `... refuses to be built without a web client id`; id not trimmed: `... trims the web client id`
- native module name changed: `... asks for the native module by the name the Kotlin module and its config declare`
- buttons-hidden gate (id check) removed: `provider-config › offers nothing while the web client id is unset or blank`; Android check removed: `... offers nothing off Android`
- adapter unavailable-provider guard removed (sign-in and link): `identity-providers › a provider with no credential source is unavailable`
- Apple button forced on: `auth-flow › draws only the providers the build can offer` and `... draws no provider button without a credential source`
- begin-link request skipped: `provider-link › links by recording the request ...` and `... does not link when the server refuses`
- link card shown without a source / cancel shown as failure / taken copy removed: `account-security-screen › draws nothing about Google...`, `... a cancelled picker leaves the account ...`, `... says so when that Google account belongs to another FitLog account`
- identities not read: `account-api › reads email, phone, verification ...`
- welcome no-account copy removed: `auth-flow › a phone with no Google account is told to add one`
- config nonce check flipped / literal id: `identity-suites › config.toml carries the Google provider section`
- build script: missing-name check, keystore-in-repo check, release signing line, test-flag refusal, allowlist, prebuild env without keystore, operator names not passed on, bundle fake-flag check each killed by a named `build-dev-apk.test.mjs` test.

## Review findings left open
- Medium (fixed): keystore reached `expo prebuild` and `apksigner`; test-flag guard was a denylist; welcome screen showed generic copy for a native failure; native module name not pinned by a test. All fixed in `d95245a5` with tests.
- Low · `identity-providers.ts` link path · linking needs no recent re-authentication (a stolen live session could link an attacker's Google). Server guard (per-user intent, 10 minutes, consumed on use) is sound; adding re-auth belongs to MB-1's migration, not this goal. Left; for the owner's judgement.
- Low · `LinkGoogleCard.tsx:17` · `linked` state is seeded once from the prop (latent; the screen mounts after identity loads). Left.
- Low · `build-dev-apk.mjs` · `parseEnvFile` reads plain `NAME=value` lines only (no inline comments, no `export`); `build()` is ~55 lines; `applicationId` in the record is a constant. Left; the script's tests cover its pure parts.
- Low · gate error screen has no sign-out (pre-existing, `MemberProvider` / `OnboardingGate`), which is why the phone run needed `adb uninstall`. Not mine.
- Low · the Kotlin module has no unit test (needs a Credential Manager fake); its cancel mapping is evidenced on the phone, and a jest test pins its name, package, argument order and the `ERR_NO_ACCOUNT` code.

## Left undone, and why
- Reach Today, sign out, sign in again (in-app), link Google to an email account (last Done-when box). Blocked by hosted staging, see above. Not worked around: applying migrations or changing auth settings on hosted staging is outside this goal and forbidden by the run rules.
- No ledger row to write.

## Found for other goals
- OW-3 / platform lane (S1): hosted staging has no app schema. Apply the repository migrations to the staging project (`supabase db push` against the staging ref in `.env.ops`).
- OW-3 / platform lane: turn manual linking on for the staging project (`security_manual_linking_enabled`), as the local replay already does (`enable_manual_linking = true`). The same will be needed for production before Google linking ships.
- Quality lane (S7): the phone is shared; at 13:14 to 13:17 the journeys app (`com.fitlog.app.journeys`) came to the front repeatedly while I drove my build, and two of my taps (Back, one tap on its welcome screen) landed in it. Nothing was typed or changed in it. Runs on the reference phone should take a lock.
- Onboarding gate: an account that cannot reach the server for its first load has no sign-out on the error panel.

## Requests for other lanes' files
- S5 (settings): I added `features/settings/LinkGoogleCard.tsx` (new, mine) and a one-line mount plus `providers` on `Identity` in `AccountSecurityScreen.tsx` / `account-api.ts`, because the card's outcome and last box need "link from Security settings". Please keep them when merging SC-6 work.
- S1 (`.gitignore`, `supabase/config.toml`, `.env.ops.example`): `.gitignore` gets `!.env.ops.example` and the file is tracked here. **Merge trap:** the owner's main checkout holds an untracked `.env.ops.example` (and untracked `scripts/env/status.mjs`); git will refuse to merge over an untracked file of the same name. Move or delete the untracked `.env.ops.example` before the integrator merges (this branch's copy has all its names plus the four `ANDROID_DEV_*` names). `scripts/env/status.mjs` is not in this diff and will list the new names by itself.
- S3: `AuthFlow.tsx` draws buttons per provider now.

## Decisions forced (for the tracker decision log)
- Local Expo module over a library. The free `@react-native-google-signin/google-signin` has no nonce support on Android (a paid feature); `react-native-credentials-manager` rejects a cancel with the same code as any failure; the Nitro library sets the nonce in `configure()`. A 60-line module gives a typed cancel and a per-request nonce, and adds nothing to `package.json`.
- `[auth.external.google]` ships `enabled = false`, because the Supabase CLI refuses an enabled provider with no id and CI holds no secret; local real-Google testing sets `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=true` with the id and secret.
- The dev build is a separate script from the journey build (`com.fitlog.app` + owner key vs `com.fitlog.app.journeys` + debug key), and the journey suite still refuses `com.fitlog.app`.

## Traps hit
- `.env.ops.example` is git-ignored by `.env.*`; it exists only untracked in the main checkout. Fixed with an exception, see above.
- Hosted staging is not migrated: Google sign-in works at Auth but the app cannot proceed.
- The phone is shared with the journeys app; check `dumpsys window | grep mCurrentFocus` before tapping. `pm clear` is refused on this phone; use `adb uninstall com.fitlog.app` (it removes only my dev install).
- `uiautomator dump` right after a window change can return the previous window; screenshots were the check.
- The owner consented ("Agree and share") to FitLog on the owner's own Google account during the journey; this is a persistent grant in that account and can be removed in the Google account's security settings.
- Prettier run on whole folders reformatted unrelated files; reverted before commit.
