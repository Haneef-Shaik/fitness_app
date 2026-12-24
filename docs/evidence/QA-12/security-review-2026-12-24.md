# QA-12 · Pre-launch security and privacy review, 24 December 2026

## Verdict

**The review does not pass yet.** Every critical or high defect that code can close is fixed and tested. Two high items are
still open, and both block a public launch:

- **H4** the tombstone register an account erasure needs is not provisioned (PL-5); the code is complete;
- **H5** the legal notices are placeholders (OW-6, the owner).

This document names open items in one line each. It gives no reproduction steps for them.

## Scope and method

`main` up to df8dc2e0 plus this goal's changes, reviewed as PRD §§21.1, 22.1 and 23.2 ask and as the card limits it
(OD23-QA14: what M4 still adds is QA-14's). G15.app merged during the review; it adds no migration or function, and its app
code is not reviewed here. Tests ran on disposable local Supabase replays with synthetic accounts. No hosted project or
cloud service was called, so hosted settings, edge behaviour and the operator's accounts are **not** verified here. A fix
takes effect on a hosted project only once its migration, settings and functions are deployed there.

## Findings

| # | Severity | Finding | State |
|---|---|---|---|
| H1 | High | A password set before the address was confirmed was kept | Fixed: `20270113090000_qa12_unproven_password.sql`; `verify-unproven-password.mjs` (10 checks). A narrower case is open below |
| H2 | High | Email sign-in codes were too weak | Fixed: eight digits, 30 minutes (`supabase/config.toml`, `hosted-auth.mjs`); `check-auth-config.mjs`, `verify-signin.mjs`. A limit is open below |
| H3 | High | A crafted link could stall the app (GHSA-qr28-fpjm-wq7f) | Fixed: `decode-uri-component` 0.5.1 with a CommonJS patch; `hostile-link.test.ts` |
| H4 | High | The account jobs had no hosted driver, and a deployed worker had no tombstone register, so no export or erasure could finish | **Code complete and proven locally; provisioning open** (below) |
| H5 | High | The legal notices are placeholders and a third-party disclosure is missing | **Open**, OW-6 |
| M1 | Medium | The CI guard on the gateway token setting could miss an entry | Fixed: `function-gateway.mjs`, `function-gateway.test.mjs` |
| M2 | Medium | A code confirmation on the security screen did not lapse (found reviewing this goal's own change) | Fixed: `account-security-screen.test.tsx` |
| M3 | Medium | The code confirmation in settings did not keep the app's code life, attempt cap and resend wait (found reviewing this goal's own change) | Fixed: `confirm-by-code.test.tsx` |
| L1 | Low | The hosted auth settings differed from staging and local on confirming an email change | Fixed: `hosted-auth.mjs` |

H4 was first rated critical by the sweep of earlier handoffs. It is rated high here because no data reaches another person
and no production project exists; it is still a launch blocker.

## What changed for members

- A member who confirms an address late has no stored password. The app says so (`account_password_set_v1`,
  `password-notice.test.ts`, `eligibility-screen.test.tsx`), and account deletion and the security screen accept an emailed
  code in its place. `verify-unproven-password.mjs` proves that such a member signs in, sets a new password and deletes the
  account.
- The app accepts a code of six to eight digits, with copy that names no length (en, hi), so an app build does not have to
  change in step with a server's setting. The config and hosted settings say eight. `verify-signin.mjs` compares each mailed
  code with the running Auth's own setting and passed on a replay at six and at eight.

## Account erasure and the tombstone register

`worker-v1` runs the account jobs, woken by the database (`20270113090100_qa12_account_wake.sql`). A queued erasure
retries until it completes, and a missed deadline raises an alert (`20270113090200_qa12_erasure_retries.sql`).

`_shared/account/register.ts` writes the register of 003 3.3 over the S3 API: one object per erased actor, holding the
actor id, the erasure time and the job id, written once under a compliance-mode retention lock, its retention lengthened on
a repeat. Settings are Edge secrets (`TOMBSTONE_S3_URL`, `_REGION`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, optional
`TOMBSTONE_RETENTION_DAYS`, 120 or more). With none set the erasure stays queued and deletes nothing; with some set it is
refused as misconfigured.

| Proof | Result |
|---|---|
| `tombstone-register.test.mjs` | 8 tests against a local write-once stand-in |
| `verify-erasure-register.mjs` | 3 checks: a failed append deletes nothing; a completed erasure leaves one entry with no personal field; the restore procedure removes a returned account using the stored entries |
| Deployed `worker-v1` with its real signer, against the stand-in on a disposable replay (run by hand, not in CI) | job `succeeded`, receipt `object-lock:<actor>.json`, account gone; the request was signed (SigV4) over `if-none-match` and both object-lock headers |

**Not proven:** a real store's lock and permission behaviour. The stand-in imitates it; 003 §12's store check belongs to
provisioning.

## RLS and RPC authorization

- [denial-inventory.md](denial-inventory.md): every exposed table, the storage routes, every database function a client can
  call or that runs as its owner, and every Edge Function, each with a named cross-user test in
  `scripts/backend/verify-denials.mjs`, a step of `pnpm backend:test`.
- The list is read from the live catalog. A new grant, a table without row level security, an overload, a function open
  without a session, a storage policy, a public bucket, a realtime publication, a definer function without a pinned
  `search_path` or an owner-rights view that a client can read fails the suite.
- A refused read has the owner's same read as its control, and the member's and the gym's rows are compared before and
  after the denied calls. The two tables a client may write (`exercises`, `profiles`) are attempted with a row or change
  that the caller's own account is accepted with. A gym owner also aims their own gym at another gym's objects.
- Where the control is weaker: on the other tables a write is refused by the absent grant, which has no positive control;
  of `apply_operation_v1`'s operation kinds four are attempted and one (`body.delete`) is shown to work; some refusals accept
  more than one error code, so a call refused for a badly formed argument would not be told apart.
- Mutation checks, each failing its named check: an unlisted table and function; an open read policy on `body_entries`; an
  open insert policy on `exercises`; a new column grant on `profiles`; a removed ownership filter in `account_export_get`;
  a removed gym filter in `gym_challenge_command`.
- No cross-user read or write was found.

## Storage policies

There is no policy on `storage.objects`, so no client can read, list, write or delete an object directly; the one bucket,
`personal-images`, is private (`denial: storage objects`, which also tries to sign, copy and move another member's object).
Addresses are signed by `personal-image-url-v1` only after `image_access_v1` allows the member
(`denial: function personal-image-url-v1`). An upload address lives 7,200 s and cannot be revoked (Storage's limit,
recorded in the function); finalize refuses an expired reservation and deletes what arrived.

## AI gateway

The provider key is a function secret. A member's text or photo goes to a provider only when `AI_PROVIDER=test` or
`AI_MEMBER_INPUT_APPROVED=DEC-08`, with no account id or address. Entitlement, AI permission, the two-open-jobs and hourly
limits and the spend cap are enforced in the database (`ai_accept`). The answer is validated against a schema; nothing is
logged but ids, outcomes and codes. Provider retention terms (DEC-08) are unsettled, so member input stays refused.

## Webhooks and internal functions

- `billing-webhook-v1` is the only function with the gateway token check off. It has no store adapter (DEC-06), so it
  answers 503 and reads nothing. With one, the adapter checks the signature before anything is written and the state applied
  is the one the store answers when asked, so a replayed or reordered notification cannot move an entitlement backwards.
  The signature check itself does not exist yet: QA-14 reviews it.
- `worker-v1`, `push-dispatch-v1`, `ai-check-v1` and `monitoring-check-v1` refuse a member, no session and an unsigned
  service-role claim (401).

## Secrets in history

`gitleaks git --log-opts="--all"` reported 31 findings and `trufflehog git --no-verification` several more. Each was read;
**none is a real secret**. Kinds: passwords of throwaway accounts on a disposable replay recorded by the QA-3 journeys,
slug keys, invented tokens with signatures too short to be real, look-alike strings in scrubbing and scanning tests,
session ids, a lock-file checksum and synthetic connection strings. `.gitleaksignore` names each by fingerprint, so the
same command now reports no leaks and a new value in the same file is still reported. This goal rewrote no history.

The scanner has no rule for Supabase secret keys, so every blob, commit and tag was also searched for `sb_secret_`, `sbp_`
and the CLI's default JWT secret. One value is the Supabase CLI's built-in local development key (public, the same on every
install); the others are fixtures and look-alike strings; there is no access token.

One earlier rewrite exists (3 December 2026, recorded in the QA-9 handoff): GitHub push protection stopped the CLI's local
development keys in `scripts/ci/annotate.test.mjs`, and they were shortened before pushing. Nothing needs rotating.

## Log redaction

Functions write only through `_shared/log.ts`, a fixed set of fields with no message, body or header
(`function-logs.test.mjs`). Server monitoring drops the request, user and extras, cuts long text and keeps no request
breadcrumbs (`monitoring.ts`). Database warnings name an event, table and SQLSTATE only.

## Dependencies

`pnpm audit` reported 1 critical, 16 high, 20 moderate and 8 low. After the overrides in `pnpm-workspace.yaml`,
`pnpm audit --audit-level high` passes: 1 low, 12 moderate, 3 high accepted.

| Package | Advisory | Decision |
|---|---|---|
| decode-uri-component | GHSA-qr28 (high) | Fixed, 0.5.1 patched to CommonJS (H3) |
| cross-spawn (critical), node-forge, ws | several | Fixed by overrides within the same major |
| parse5 7 | GHSA-wp8c (high) | Accepted: only jsdom under jest-expo, on this repository's own test documents |
| domutils 3 | GHSA-42h4, GHSA-67qx (high) | Accepted: only css-select under `react-native-svg/css`, which the app never imports (neither package is in the Android or iOS source map of `expo export`) |

The Edge Functions' `npm:` imports (`@anthropic-ai/sdk@1.24.0`, `@sentry/deno@8.55.2`, and `aws4fetch@1.0.20`, added by
this goal for the register) audit clean. The moderate and low advisories were not triaged.

## Open medium and low items

Collected from `docs/plan/runs/*/handoff.md` and this review, and checked against the code by reading, not by test.

| Severity | Item | Where it stands |
|---|---|---|
| Medium | A password set before confirmation can still be kept in a narrow case (H1) | Open |
| Medium | Wrong email codes are not capped per account (H2) | Open |
| Medium | The server does not ask for a recent sign-in to change a password | Open |
| Medium | Linking a sign-in method asks for no recent sign-in | Open |
| Medium | Joining by invite does not verify the register phone number | Accepted, OD23-JOIN |
| Medium | Some stored data has no retention period | Open, part accepted OD18-D5 |
| Medium | No application-level rate limit beyond the platform's defaults | Open |
| Medium | The member export omits some data that gyms hold | Open |
| Medium | Operator access is not separated by environment | Accepted, PL-2-H2 |
| Medium | Until the register exists, pending erasures keep an alert firing that can hide another failure | Open, ends with H4 |
| Low | No CI step runs `pnpm audit`, so the overrides and a new advisory are checked only by hand | Open |
| Low | Google sign-in over an address that is registered but unconfirmed is not tested | Open |
| Low | The code confirmation in settings does not compare the returned account with the one that asked | Open |
| Low | Lowering the register's retention setting makes a repeat append of an existing entry fail for a while | Open, noted in `register.ts` |
| Low | The register takes a store's success answer at its word | Provisioning's store check |
| Low | `account_password_set_v1` answers an unexpired token of a revoked session, about that account only | Open |
| Low | An export that used up its attempts and was replaced by a later one still raises a missed-deadline alert at 24 hours | Open |
| Low | The history scan has no rule for Supabase secret keys; it was searched by hand | Open |
| Low | The web account-deletion page is not hosted | QA-5 and the launch goals |
| Low | No operator rebind of a purchase; no store reconciliation or rate limit on `store-v1/verify` | Latent: no store adapter (QA-14) |
| Low | The AP-10 session check lets a health sync continue after an error or 2 s; writes stay owner-bound | Open |
| Low | Health sync choice survives an erasure made on another device | Open |
| Low | `import.commit` does not re-check the mode after a demotion; gym export carries account ids | Open |
| Low | Several queued gym and programme commands are not bound to the signed-in account on a shared phone | Open |
| Low | Legacy `complete_onboarding` skips the current-notice check | Open |
| Low | Erasure-status limit stores unsalted address hashes and trusts `cf-connecting-ip` | Open |
| Low | "Already exists" confirms another member's leaked record id; desk staff can test a referrer's address | Open |
| Low | A poster photo can forge a check-in; a declined offer can be re-sent; invite text takes the gym's name | Open |
| Low | A member can pre-claim a catalogue id and block a seed; gym switches hide leave and withdraw in the app | Open |
| Low | After sign-out: pushes, cached progress photos, receipt PDFs, widget figures or a queued card save may remain | Open |
| Low | `allowBackup` and `SYSTEM_ALERT_WINDOW` in the release build; nothing stops probe flags in a store build | QA-5 |
| Low | Offline roster limits trust the device clock; deleting an AI analysis leaves its retry's text copy | Open |
| Low | `session.finish` without a status raises a database error instead of a refusal | Open |
