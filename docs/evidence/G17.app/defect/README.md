# Imported member ids: defect found, fixed in G17.api-fix1, proved on a device

**Status: fixed.** The two screenshots in this folder are kept as history.

## What was wrong (6 Dec 2026)
`import.commit` derived member, membership and charge ids with `md5(...)::uuid`. `md5` sets no UUID version or variant bits, so only about one id in eight was a valid UUID. The app (and its contract) rejects the rest. After importing the 150-row sample on a replay, 138 of the 150 ids were invalid, the Members list showed "Couldn't load this" for the whole gym (`members-list-after-import-dark.png`, `members-list-after-import-light.png`), and a link to such a member's page, payment, renewal or correction fell back to Today.

## The fix
Main commit 0c72648 carries migration `20261212090600_g17_derived_uuid.sql`: derived ids now carry the version and variant bits.

## Proved on a device after the fix
Fresh replay (`fitlog_g17app_replay`, 590xx) built from the merged HEAD, so it includes the migration; `seed-gym.mjs` with `IMPORT_PROOF=1`:
- preview of the 150-row sample: 150 valid, 0 errors; commit: 150 saved, 0 errors;
- **imported members: 150; ids that are not valid UUIDs: 0**;
- on the emulator (release build of the merged HEAD, signed in as the importing owner): the Members list loads and shows the imported members (`../captures/fixed-members-list-after-import-dark.png`), and a link to the member's page opens the member, not Today (`../captures/fixed-member-detail-link-dark.png`, member 8, id version 3, variant 9).
