# Google Play: store listing and form answers

The one place for what FitLog says on Google Play. It covers the build for `com.haneefshaik.fitlog` on the staging service
(testers' build), checked against the app on 27 December 2026. Rules were read from Google's help pages the same day.

**This is a record of answers, not a finished goal.** QA-5 and OW-6 stay open: the notices are not legally reviewed, the
production service does not exist yet, and the Hindi and Pro parts of the listing are on hold.

## Where each item stands

| Play Console item  | Answer                                                | State on 27 Dec 2026                                                                                           |
| ------------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Ads                | No ads                                                | Saved, not sent for review                                                                                     |
| Advertising ID     | Not used (`AD_ID` is not in the manifest)             | Saved, not sent for review                                                                                     |
| Government apps    | No                                                    | Saved, not sent for review                                                                                     |
| Financial features | None (recording gym dues is not on Google's list)     | Saved, not sent for review                                                                                     |
| Health apps        | Activity and fitness; Nutrition and weight management | Saved, not sent for review                                                                                     |
| App category       | App, Health & Fitness                                 | Saved, not sent for review                                                                                     |
| Data safety        | See the table below                                   | Draft with every answer in; submit only when account deletion works on the hosted service and its page is live |
| Privacy policy     | `https://haneef-shaik.github.io/fitness_app/privacy/` | Waiting: the page is not published                                                                             |
| Sign in details    | See below                                             | Waiting: the owner adds the reviewer password                                                                  |
| Content ratings    | See below                                             | Waiting: the owner accepts the IARC terms                                                                      |
| Target audience    | 18 and over only                                      | Waiting: opens after Sign in details                                                                           |
| Contact details    | A public support email                                | Waiting: the owner chooses the address                                                                         |
| Store listing      | See below                                             | Text, icon, graphic and six screenshots saved, not sent for review                                             |

## Listing text

**App name** (30 at most): `FitLog: Workout & Food Log`

**Short description** (80 at most): `Log your workouts, meals and body weight, and see your progress over time.`

**Full description** (4,000 at most):

```text
FitLog is a log for your training, food and body weight, kept in one place.

WORKOUTS
• Log weight and reps set by set, with last time's numbers in view
• Rest timer between sets
• Follow a ready-made plan, build your own, or start without one
• Exercise library with instructions, and your own exercises
• See a personal best when you reach it

FOOD
• Log meals and see calories, protein, carbs and fat against targets you set
• Scan a barcode to look up a packaged food
• Save your own foods and recipes

PROGRESS
• Charts for each lift, with your estimated one-rep max
• Body weight and measurements over time
• Goals, and optional progress photos
• Optional body-weight sync with Health Connect

YOUR DATA
• Log workouts without a connection; they sync when you are back online
• Bring your history from FitNotes, Strong, Hevy or a spreadsheet
• No ads
• Remove single records, or delete your whole account, in the app

You need a FitLog account, and you must be 18 or over.

FitLog is not a medical device and does not diagnose, treat, cure, or prevent any medical condition. Calorie and one-rep-max
figures are estimates. Ask a healthcare professional before you start a training or eating plan, or for any medical advice.
```

Barcode results come from Open Food Facts and are credited in the app.

**Not claimed, on purpose:** AI features, the gym desk, push messages, Pro and Hindi. They are off or on hold in this build.

## Pictures

Made by `apps/mobile/scripts/brand/generate_brand_assets.py` from real captures of the release build with the fictional demo
account (`docs/evidence/store-listing/captures`). All in `apps/mobile/assets/store/`.

| File                           | Alt text (140 at most)                                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| `play-icon-512.png`            | (no alt text field)                                                                             |
| `feature-graphic-1024x500.png` | FitLog name and logo with the line "Log every rep. Earn every record."                          |
| `phone-screenshot-1.png`       | Workout screen after a logged bench press set, with a rest timer at 1:25 and the next set below |
| `phone-screenshot-2.png`       | New personal best screen for barbell bench press, 82.5 kg for 5 reps                            |
| `phone-screenshot-3.png`       | Chart of one lift over 90 days, showing the bench press estimated max going up                  |
| `phone-screenshot-4.png`       | Food diary for a day with calories, protein, carbs and fat against targets, and meals           |
| `phone-screenshot-5.png`       | Train screen with the next planned workout and a Start a workout button                         |
| `phone-screenshot-6.png`       | Progress screen with three of four workouts done this week and best lifts                       |

The badge shape in the icon and pictures has no confirmed licence (`docs/release/LICENCES.md`). Settle that before production.

## Data safety

Encrypted in transit: yes. Accounts: password, emailed code, Google. Deletion page:
`https://haneef-shaik.github.io/fitness_app/delete-account/`. **Nothing is "shared"**: Supabase, Sentry and Google Sheets/Drive
process data for FitLog, and Open Food Facts gets a barcode only when the person scans one.

| Data type                    | What it is                                | Required? | Purposes                                         |
| ---------------------------- | ----------------------------------------- | --------- | ------------------------------------------------ |
| Name                         | Profile name                              | Required  | App functionality, account management            |
| Email address                | Sign-in                                   | Required  | App functionality, account management            |
| User IDs                     | Account ID, pseudonymous event code       | Required  | App functionality, analytics, account management |
| Phone number                 | Gym register entries                      | Optional  | App functionality                                |
| Other info                   | Date of birth (18+ check)                 | Required  | App functionality, security and compliance       |
| Other financial info         | Dues and payments a gym records           | Optional  | App functionality                                |
| Photos                       | Progress photos, report screenshots       | Optional  | App functionality, analytics                     |
| Health info                  | Weight, measurements, food                | Optional  | App functionality                                |
| Fitness info                 | Workouts, plans, experience               | Required  | App functionality, personalization               |
| App interactions             | First-party usage events                  | Required  | Analytics                                        |
| In-app search history        | Food search words, not stored (ephemeral) | Required  | App functionality                                |
| Other user-generated content | Notes, problem reports                    | Optional  | App functionality, analytics                     |
| Crash logs                   | Sentry                                    | Required  | Analytics                                        |
| Diagnostics                  | Sentry, ML Kit                            | Required  | Analytics                                        |
| Device or other IDs          | Sentry and ML Kit installation IDs        | Required  | Analytics                                        |

Not collected: location, contacts, calendar, messages, audio, video, files, web history, installed apps.

## Health Connect

Only `READ_WEIGHT` and `WRITE_WEIGHT` are requested, and each direction is off until the person turns it on. The Console asks
only for the read reason:

> FitLog is a workout, food and body-weight log. If the user turns on reading from Health Connect in Settings > Connected apps,
> FitLog reads body-weight entries recorded by other apps or a smart scale and adds them to the user's own weight log, so they do
> not have to type each weigh-in again. The weights are used only to draw the user's weight trend and show progress towards a
> weight goal they set. Reading is optional and off by default, and the user can turn it off at any time. The data is shown only to
> that user. It is not used for advertising, sold, or used for credit, insurance or employment decisions.

Health Connect's own "privacy policy" links open the policy page through `PrivacyPolicyActivity`
(`apps/mobile/plugins/with-health-sync.js`).

## Content rating (the owner answers; it accepts IARC's terms)

Category: all other app types. Violence, sexual content, language, drugs, gambling: no. People interacting or sharing content
with each other: no while the Gym tab is off (`EXPO_PUBLIC_GYM_PILOT`); answer again before turning it on. Sharing location: no.
Buying digital goods: no.

## Sign in details

Choose "All or some functionality is restricted". Make the account, then copy both values from the private file into the form:

```bash
node scripts/staging/test-user.mjs create --env-file .env.ops --credentials ~/.fitlog/play-reviewer.env
```

Never write the password in this repository; it is public. Instructions for the form:

> Tap "I already have an account", keep "Use a password", enter the email and password, and tap "Log in". The account is already
> set up. No code, payment or location is needed. Health Connect is optional: Settings > Connected apps.

## Steps left, in order

1. Merge the deletion change, so staging runs the worker that a real store accepts.
2. Set up the deletion register and finish one hosted deletion ([DELETION-REGISTER.md](../operations/DELETION-REGISTER.md)).
3. Choose the host for the public pages, before the next bundle: the app has the policy address built in, so moving the page later
   needs another bundle. A host that can send headers serves all of them, `web/account-deletion/` included. If it is not GitHub
   Pages, change `apps/mobile/src/lib/legal-links.json` and the address in the Data safety draft.
4. Choose the public support email, link the hosted deletion page from the deletion instructions, and publish the pages:

   ```bash
   node scripts/release/store-pages.mjs --contact <email> --date <YYYY-MM-DD> --out <empty folder>
   ```

5. In the Console: privacy policy, sign-in details, contact email, content rating, target audience (18 and over), then submit the
   Data safety draft.
6. Upload a bundle built from this change (version code 10 or higher). Older bundles have no privacy policy link in the app.
7. In Publishing overview, send the changes for review.
8. Start a closed test. A personal developer account needs 12 testers opted in for 14 days in a row before it can ask for
   production access.

## What blocks a truthful release

- **Account deletion does not finish on the hosted service.** A request is accepted and queued, but the external deletion register
  is missing, so the account is never erased. [DELETION-REGISTER.md](../operations/DELETION-REGISTER.md) has the steps; the store
  needs the owner's own AWS account. The deletion page and the Data safety answer are only true once a hosted deletion finishes. The
  pages promise no time limit, but the app’s own delete screen does. (Exports had the same fault and work since 27 December.)
- **Deletion without the app is not hosted.** `web/account-deletion/` is built and tested: the member signs in there and starts the
  deletion. It takes a password, so its host must send the headers in its `_headers` file (they forbid framing). GitHub Pages cannot;
  Cloudflare Pages and Netlify can. Members who only use Google need an emailed code there, so they also wait for the email sender.
  Until it is hosted, a deletion asked for by email cannot be carried out: the server starts one only from the member's own recent
  sign-in. Host it, and link it from the deletion page, before the deletion page or the privacy policy is published: both offer
  deletion by email.
- **Before publishing the pages:** decide how to erase one hidden record when somebody writes in. The pages offer it and no delete
  guard covers personal rows, but there is no tool or tested procedure for it.
- **Checked on staging on 27 December:** Supabase's API lists no backups and point-in-time recovery is off (the 90 days on the pages is
  an upper limit; the Pro plan keeps 7 days). The database stores no sign-in audit rows. How long Supabase keeps its own platform logs
  was not checked. Check all three for production.
- **Emailed codes reach only the project's own team** until an email sender is configured. Outside testers must use Google sign-in.
- **Production** also needs its own service, the legal review in OW-6, terms of service in the app, and the badge licence.

## Google's rules used

- [User data and account deletion](https://support.google.com/googleplay/android-developer/answer/10144311),
  [deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111)
- [Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469)
- [Health apps declaration](https://support.google.com/googleplay/android-developer/answer/14738291),
  [health content policy](https://support.google.com/googleplay/android-developer/answer/16679511),
  [Health Connect](https://support.google.com/googleplay/android-developer/answer/12991134)
- [Financial features](https://support.google.com/googleplay/android-developer/answer/13849271)
- [Target audience](https://support.google.com/googleplay/android-developer/answer/9867159)
- [Listing text](https://support.google.com/googleplay/android-developer/answer/9898842),
  [pictures](https://support.google.com/googleplay/android-developer/answer/9866151)
- [Testing before production](https://support.google.com/googleplay/android-developer/answer/14151465)
