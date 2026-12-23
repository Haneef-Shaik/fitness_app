# Handoff — AP-7 · Barcode scanner (H-17)        attempt 1 · plan/ap-7 · app code at 345d4369; later commits are docs only

**Outcome claimed.** A member scans (or types) a food barcode, sees the product from Open Food Facts with its
attribution, reviews the portion on the ordinary sheet and gets a normal confirmed item; an unknown barcode leads to a
custom food or a quick add.

**One gap, up front.** The camera has **never decoded a real barcode**, on the phone or anywhere. The phone journey
drives permission, the live preview, and everything after the number, which it types. The scan callback is proved by
component tests with a fake camera only. One scan of a real packet on a phone closes it.

Client only: no migration, contract 0.29.0 not used, no `packages/domain` or `src/data` change, no new dependency
(`expo-camera` and `expo-web-browser` were already there).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Permission, scan, product, portion review and a normal confirmed item work, and an unknown product offers custom or manual entry (journey) | no: optical scan outstanding; every other part proven | Release-build journey `AP7` of 345d4369 on the OnePlus CPH2381, `PASS: 1 passed, 0 failed` (`docs/evidence/AP-7/journey.md`, `summary.json`, captures). Scan callback: `barcode-screen.test.tsx` ("reads product barcodes only, never QR codes", "is looked up once, reviewed, then saved…", "reports one barcode once, and a misread does not lock the scanner") |
| The database licence and attribution are recorded and shown in K-10, and the DEC-16 (MS-8) row has a pass result | Yes | `docs/evidence/AP-7/licence-barcode.md`; K-10 "Barcode scanning" section with links, English and Hindi (`licences-screen.test.tsx` "(AP-7)" tests, plus the existing Open Food Facts source card); ledger row written |

## How it works
- Lookup order: the member's own food already saved from this barcode (no request) → Open Food Facts
  `GET /api/v2/product/<barcode>` from the phone. Shop (restricted circulation) numbers are never looked up.
- Sent: the barcode and `BarcodeFoodLogger/1.0`. No cookie, token or member data.
- On **Add** (never on scan) the app sends the existing `food.save` (the member's own food, source line with licence,
  barcode and product page) and then `meal.log`. The ids are kept per barcode, so a retry after a lost reply replays.
- Nothing is filled in: unstated nutrients stay unknown, kcal is not worked out from kJ, ml is never read as g.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| DEC-16, barcode database and body-map licences (MS-8) | Android release build of 345d4369 and licence tests, 23 Dec 2026 | pass | `docs/evidence/AP-7/licence-barcode.md`; `docs/plan/runs/AP-4/handoff.md` and `verdict-attempt1.md` (body map: PASS, both boxes) | Yes (AP-7 is the last prover) |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` | at 345d4369, exit 0; mobile 367 suites, 6593 tests; coverage 91.39 statements, 87.85 branches, 86.56 functions, 92.78 lines; format, lint, types, domain tests and plan build clean |
| CI scripts | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail (at 004d1af5; no script changed since) |
| Journey runner | `pnpm journeys:test` | 318 pass, 0 fail (at 004d1af5; no script changed since) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | at 345d4369, exit 0; iOS 2982, Android 3026 modules (3066 at 004d1af5; cause of the difference not looked into) |
| Journeys on the phone | `--only AP7`, `--only MSF` (commands in `journey.md`) | AP7 PASS 1/0 on the build of 345d4369; MSF PASS 1/0 on the build of 004d1af5 |

`pnpm backend:test` not required: the diff touches no `supabase/`, `packages/domain/`, `scripts/backend/` or
`apps/mobile/src/data/`. The shared 55321 stack was not used.

MSF was rerun because the new "Scan a barcode" row moved "Quick add" down the add-food sheet. `perm-2-log-food`
(same taps as MSF) and `sn-3-edit-food` (taps the unmoved first row) were not rerun.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MS-3 (needs) | Done | Yes, per `status.mjs show AP-7` |
| AP-4 handoff | Body map: MIT × 2, notices in the app | Yes: the notices are still in `artwork-licences.ts`, `licences-screen.test.tsx` passes, and AP-4's independent `verdict-attempt1.md` is PASS. Licence texts not re-fetched |
| G14.data | Open Food Facts is ODbL, credited in K-10 | Yes; the terms page fetched today is byte-identical to its 12 December fetch |
| G19.app | `expo-camera` is wired; its camera path was never exercised on a phone | Yes; this goal adds the live preview and permission prompt on the phone, still no decode |

## Mutation checks
Each guard was broken on purpose, `jest src/features/food` with the licences and app-config tests run, and the file
restored. All 41 were killed; none survived.

| Guard broken | First failing test |
|---|---|
| check digit verified; case code refused; all zeros refused | readBarcode › refuses a wrong check digit, other lengths, letters, all zeros and a case code |
| shop number never looked up | no product to log › asks no one about a shop's own barcode |
| saved food means no request | uses the member's own saved food for the barcode, with no lookup and no second copy |
| late answer dropped; answer belongs to this scan | guards › shows neither the last product nor a late answer…; …does not show one product's answer while the next is being looked up |
| ids kept per barcode | guards › keeps a barcode's ids when it is scanned again… |
| scan once; no QR types | guards › reports one barcode once…; reads product barcodes only, never QR codes |
| digits only in URL; no cookies; generic client name; timeout | lookupProduct › refuses anything but digits; sends the barcode and a generic client name…; gives up on a slow reply |
| 404 is unknown; 429 is busy | lookupProduct › tells a missing product from a busy, failing or unreachable service |
| nutrient ceiling; stated unit wins; mass pack beats category; serving in same unit; needs energy or macro | parseOffProduct tests of the same names |
| no half characters; control characters stripped | parseOffProduct › never cuts a character in half; custom food › survives a link that repeats a parameter… |
| own foods only; archived not reused; whole-number match | savedFoodFor › never takes an archived food, someone else's… |
| copy drops barcode; link barcode verified; EAN-8 keeps its reading; edit ignores link | CustomFoodScreen: from a barcode (AP-7) tests |
| save before log; save happens; no favourite before saved | logs nothing when saving the food fails…; is looked up once, reviewed, then saved… |
| quick add replaced; typed number checked; disclosure shown | offers a custom food or quick add…; says so when the number typed is not a barcode; waits while the permission is unknown… |
| scanner entry; licence notice; camera wording | opens the barcode scanner for the chosen meal and date; says where scanned barcodes are looked up…; app.config camera test |
| permission read again on return from Settings | camera permission › reads the permission again when the member comes back from Settings |
| attribution link only for database food; link failure said | keeps that link for a saved food from the database…; links the attribution to the product's page… |

Red first: the barcode, lookup, parsing and saved-food tests failed on missing modules; the screen suite failed on the
missing screen; the licence, camera-wording, custom-food and review-finding tests failed before their fixes; the journey
server check failed on the missing export. History does not show this: tests and code share commits. Screen tests added
after review for behaviour that already held are proved by the mutations only.

## Review findings
`code-reviewer`, `security-reviewer` and `tdd-guide` ran on the first two commits. The code and security reviews had no
critical or high finding. The `tdd-guide` raised six High: one real bug (a scanned EAN-8 losing its barcode tag) and five
test gaps. All six, and its Mediums and the other reviewers' findings listed as fixed, are in f7ebc624. A second
`code-reviewer` pass over `295e54fc..HEAD` (app code, which covers f7ebc624, 004d1af5 and 345d4369) found no critical,
high or medium; `security-reviewer` did not re-read those commits.

After the reviews, one defect was found by reading the dependency: `useCameraPermissions` reads the permission once, so a
member who allowed the camera in Settings came back to "camera is off". Fixed in 345d4369, with a test. The trip to
Settings and back was not driven on the phone.

Left open (low, informational):
- `off-client.ts` — no `redirect: 'error'`: a redirect from Open Food Facts would be followed.
- iOS may add its own `Accept-Language` header to the request (not verified).
- `useBarcodeScan.ts` — a dismissed, never-added product leaves its portion draft on the device.
- `useBarcodeScan.ts` — ids are kept per barcode but the product is fetched again; if the save committed, the reply was
  lost and the database record changed before the rescan, the server refuses the reused id until the screen is reopened.
- `clean-text.ts` — joiner characters (ZWJ, ZWNJ, soft hyphen) become spaces, which can split a Hindi name.
- `saved-food.ts` — a duplicated, corrected copy of a scanned food is not found by a later scan (by design; a product
  choice to revisit).

## Left undone, and why
- **Optical decode on a device** (above). Nothing could be put in front of the lens. To close: with a build containing
  345d4369, scan one real packet on a phone and see the product card appear.
- **iOS** not run on any device or simulator.
- Dark theme, Hindi and 200% text not looked at on the phone. Hindi strings are unreviewed (OW-13).
- The G14.data catalogue (`food_source_off`, 498 products) is not consulted: the live database holds them, and its seed
  is not in the migrations. It would let those products be found when Open Food Facts is unreachable.
- Logging needs a connection, as all food commands do. A barcode already saved is *found* offline.
- UPC-E is expanded in code and unit-tested; no real UPC-E pack was tried.

## Found for other goals
- **Privacy declarations (QA-5 / store forms / privacy notice):** Open Food Facts is now a recipient of the barcode and,
  as with any request, the phone's IP address. The scan screen and K-10 say so; the Data & privacy screen does not.
- **Owner, before a store release:** Open Food Facts asks for `AppName/Version (contact e-mail)` as the User-Agent and a
  short usage form. Neither the product name nor a person's address is sent, and nothing was submitted.
- The camera usage description changed (both platforms).

## Requests for other lanes' files
None outstanding. Edited outside S6, each needed by the card: `lib/i18n/barcode-copy.ts` and two lines each in `en.ts`,
`hi.ts` (S4); `features/settings/LicencesScreen.tsx` (S5, the card names K-10); `shell/routes.ts` (S3, the new route);
`app.config.ts` (camera wording) and its test; `journeys/`, `scripts/journeys/` and `ACCEPTANCE.md` (S7).

## Decisions forced (for the tracker decision log)
- **Barcode database: Open Food Facts, live from the phone** (free, ODbL). No proxy, no server cache.
- **A logged scan becomes the member's own private food** with the licence and product link in its source line. G14.data
  kept ODbL data out of members' foods for its bulk import; a single record a member scanned and confirmed for themselves
  is treated differently. For counsel with the G14.data share-alike question.
- **Attribution links open in an in-app browser tab** (`expo-web-browser`), because only the gym contact module may hand a
  link to the system (`no-automated-call.test.ts`); that rule is unchanged.
- **Generic User-Agent** until the owner chooses a name and contact to publish.

## Traps hit
- Zod 4: an object key typed `z.unknown()` is still required; optional fields need `.optional()`.
- The scratchpad directory is shared with other agents' runs; a `replay/` folder there already belonged to another goal
  (not touched). I wrote `mutate.py`, `mutations.txt`, `stack.mjs`, `z.mjs` and files under `off/` at its top level
  without checking whether they existed, so a parallel run's copy of any of those may have been overwritten. Later work
  is in the private folder `ap7run/`.
