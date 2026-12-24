# OW-6 owner pack: terms, privacy notice and gym notices

**DRAFT, for the owner to review. Not legal, tax or medical advice.** Nothing here has been checked by a qualified
person. Do not publish it as it stands. It describes what the repository does on 24 December 2026, which is not the
same as what is switched on for real users: there is no public release yet.

## What you do

1. Copy this file to a private place **outside this repository**, and fill in the blanks of section 1 in that copy. This
   repository is public: your name, address and contacts must not be committed. They become public only on the published
   pages, once you approve them.
2. Read section 3. Each line is a place where the app and the drafts do not yet agree. Each needs an app fix or a change of
   wording before publishing.
3. Send sections 2 to 7 of your private copy to a lawyer. Send points R2 and R6 to an accountant, and R3 to a person
   qualified in nutrition or exercise.
4. Record each sign-off in `docs/evidence/OW-6/`: the reviewer's role or firm, the date, the versions reviewed and their
   comments. Add a personal name only if the reviewer agrees. Keep addresses, signatures and fee letters out.

**What closes OW-6** (from `docs/plan/GOALS.md`): sign-off and effective notice versions recorded, with a processor list
that matches the real accounts; the pages served over HTTPS and linked in the app with no placeholder text; estimate
suitability and the gym receipt and tax policy reviewed. The gym data agreement and financial retention have their own
sign-off later (OW-9 and G23). OW-6 also waits on OW-2, OW-3 and PL-4.

**If you only say "go":** the drafts stay as written, unpublished; suggested targets and receipt tax stay off; gym records
are all kept (your 18 December default).

## 1. Blanks only you can fill

| ID | What is missing |
|---|---|
| B1 | Who runs FitLog: the legal name and type (person or company) |
| B2 | Postal address to print |
| B3 | Public contact for privacy and support |
| B4 | Who handles complaints, how to reach them, and how fast they answer |
| B5 | Which law applies and where disputes are heard (reviewer to advise) |
| B6 | Date each document takes effect |
| B7 | Version label for each document |
| B8 | Web addresses for the terms, privacy notice, gym notices and account deletion page |
| B9 | How long backup copies really last, once backups are set up |
| B10 | How long gym records are kept (membership, payment, receipt, visit, message and invite records) |
| B11 | How long usage events, crash reports, server logs, access records and consent history are kept |
| B12 | Pro price, billing period and free trial (seven days is selected; no price is approved) |
| B13 | Refund wording for Pro |
| B14 | Your commitment on selling data, sharing it for advertising, and marketing messages |
| B15 | AI provider's terms: how long it keeps what is sent, whether it trains on it, and where it processes it |
| B16 | Who on your side can open stored data, and when |
| B17 | How you tell people about a change, and how much warning they get |
| B18 | What you do and whom you tell after a data breach (reviewer to advise) |
| B19 | Liability limit, warranty wording, and when you may suspend or close an account (reviewer to draft) |
| B20 | Who is legally responsible for gym records: the gym, FitLog, or both (reviewer to advise) |
| B21 | Where sign-in emails are sent from at launch (Resend is selected, not set up) |

Reviewers are not named in the notices. Their sign-off goes in `docs/evidence/OW-6/` (step 4).

## 2. What the reviewer must look at

| ID | Point |
|---|---|
| R1 | Whether these notices meet the law that applies to an India launch, including personal and health data, consent, withdrawal, access, correction, deletion, complaints and breach notice. |
| R2 | **Gym receipts and tax (DEC-03).** Receipt content and numbering, refund notes, corrections, and tax treatment. Tax lines are off until this review passes. FitLog records payments a gym received; it does not collect gym money. |
| R3 | **Estimate suitability (DEC-14).** The formula for suggested calorie and macro targets, its explanation and its warnings. Suggestions are off. Members type their own targets. |
| R4 | Adults only. Age rests on a date of birth the person types. A gym may import a person whose age it records as "unknown". |
| R5 | **Gym roles (DEC-04).** Who is responsible for gym records, the agreement a gym must accept, and what a gym must tell its members before importing their details. |
| R6 | How long to keep financial and other gym records, and what a member's deletion request can and cannot remove. |
| R7 | Records kept after account deletion (section 5, "Deleting your account"). |
| R8 | Data processed outside India: crash reports are set to a United States region, and other services may process abroad. |
| R9 | **Google's own terms.** ML Kit barcode scanning, Google sign-in and Google Play services come under Google's terms, not an open-source licence. The store data safety forms must allow for them. See `docs/release/LICENCES.md`. |
| R10 | Open Food Facts: the phone contacts it directly, and its database licence (ODbL) has share-alike conditions. |
| R11 | The AI notice and consent wording, and whether the in-app text is enough on its own. |
| R12 | Gym messages: the basis for receipts and renewal reminders, and whether they may be on by default. |
| R13 | Subscriptions: trial, renewal, cancellation and refund wording against store rules and Indian law. |
| R14 | Licence items still marked "to confirm" in `docs/release/LICENCES.md`. |

## 3. Where the app and the drafts do not yet match

Fix the app, or change the draft, before publishing.

| # | Mismatch |
|---|---|
| M1 | The sign-up screen asks people to accept the Terms and Privacy Policy but shows only version names. There is no text or link to read. |
| M2 | "Terms and privacy" in the app opens the About screen. No pages are published. |
| M3 | The recorded versions are development placeholders. I found no screen that asks an existing account to accept a newer version. Gym and challenge notice versions are placeholders too. |
| M4 | The delete screen says personal data is erased within 30 days. That promise, including after a backup restore, is not yet confirmed on the hosted service (PL-5). Do not publish it until it is. |
| M5 | The delete screen says backups expire within 90 days. No backup arrangement is set up to show this. |
| M6 | The delete screen lists membership, dues, receipts and visits as kept. More is kept (see section 5). |
| M7 | The export does not include what gyms hold about you (register details, membership, payments, receipts, visits), usage events, join requests or push registration. Do not call it "all your data". |
| M8 | The phone's camera permission text says the camera only reads codes. Members can also use it to photograph a meal for AI. |
| M9 | Deleting an AI analysis can leave a copy of its text behind on a retried request. |
| M10 | The gym permissions screen says messages go by SMS or WhatsApp. Neither service is set up, so none are sent. |
| M11 | The adults-only rule is checked from a typed date of birth for members. For gym imports, "unknown" age is accepted. |
| M12 | No removal period is set for gym membership, money, visit, invite and message records, usage events, or the phone numbers in them. (The gym's activity log has only a minimum: until one year after the gym closes.) |
| M13 | Deleting an account does not remove crash reports already sent, or weights already copied to Apple Health or Health Connect. |
| M14 | The web page for deleting an account without the app is not hosted. |
| M15 | The in-app AI text says photos are deleted "within 30 days". Automatic deletion only starts once a photo is 30 days old. The product document also says a photo saved to the diary is kept longer; the app's rule has no such exception. |

## 4. DRAFT terms of use

**FitLog terms of use** (DRAFT) · Version [B7] · In effect from [B6] · [B8]

**Who we are.** FitLog is run by [B1], [B2]. Contact: [B3].

**Who may use FitLog.** You must be 18 or older and give your true date of birth.

**What FitLog does.** It helps you record workouts, food, body measurements, goals and progress photos. If your gym uses
FitLog, you can also see your membership, dues, receipts and visits, and check in.

**Not medical advice.** FitLog is a record-keeping tool. It does not diagnose, treat or prescribe. Food values, AI
suggestions and progress figures can be wrong. Check them, and ask a qualified person before changing your diet or training
if you have a health concern.

**Your account.** Keep your sign-in details private. Record only your own information, unless you are gym staff using the
gym tools for your gym.

**Your content.** What you record is yours. You let us store and process it to run the features you use.

**AI food suggestions.** Optional, part of FitLog Pro, and off until you allow it. The AI proposes; nothing is added to
your diary until you confirm it. There are daily limits (now 20 text and 10 photo requests, counted per UTC day). Do not
submit faces, names or other private details.

**FitLog Pro.** Price and period: [B12]. It is bought through your app store and renews until you cancel there. A free
trial, where you are eligible, is [B12]. Refunds: [B13]. Deleting your FitLog account does **not** cancel a store
subscription.

**Gyms.** Your gym is a separate business. Its fees, services, refunds and rules are between you and the gym. FitLog records
what the gym enters. It does not take gym payments.

**Fair use.** Do not break into, overload or copy the service, use another person's account, or enter false gym records.

**Food data from others.** Some food information comes from USDA FoodData Central and Open Food Facts. It may be incomplete
or wrong.

**Changes, ending and responsibility.** [B17] [B19]

**Law and complaints.** [B5] [B4]

## 5. DRAFT privacy notice

**FitLog privacy notice** (DRAFT) · Version [B7] · In effect from [B6] · [B8]

FitLog is run by [B1], [B2]. Privacy contact: [B3]. FitLog is for people aged 18 or older.

### What we hold

| About | What |
|---|---|
| Sign-in | Email address, password (stored in scrambled form by our sign-in system) or emailed code, sign-in method, sign-in dates and devices |
| Profile | Name, date of birth, time zone, language, units, your answers on notices and permissions |
| Training | Exercises, plans, schedules, workouts, sets and corrections |
| Food | Meals, your own foods and recipes, favourites, targets |
| Body and goals | Weight and other measurements, goals, progress photos |
| AI | The words or photo you submit, the suggestions, your corrections, daily counts |
| Gym | See the gym notices in section 6 |
| Gym staff and owners | Email used for a staff invitation, gym role and its history, and a log of actions taken for the gym |
| Pro | Your subscription status from the app store, or access we gave you |
| Running the app | Inbox notices, a push address for your phone if notifications are on, crash reports, request records |
| Usage events | A short list of events (for example, an import or a payment recorded) under a random code. The code can still be linked back to your account or gym record by us, so it is not anonymous |

Body, food, training and photo records can reveal things about your health. **Gym staff cannot see them.** They are not
public and there is no social feed. The app contains no advertising software. [B14]

People who run FitLog's systems are able to access stored data. [B16]

### Why we use it

To run the features you ask for, keep your account secure, find and fix faults, see whether features are being used, run a
gym's records for that gym, and meet legal duties.

### Choices and phone permissions

- **Camera:** food barcodes, your gym's poster code, and a meal photo for AI if you choose.
- **Photos and files:** only the file you pick (a progress or meal photo, or a gym's import file).
- **Notifications:** optional. The lock-screen message is general and carries no health details.
- **Weight sync:** optional, with Apple Health or Health Connect. Weight only, in the direction you turn on. Weights read
  from your phone are saved to your FitLog history.
- **Widgets:** today's workout and protein can show on your home screen, and on the lock screen only if you allow it.
- **Location and microphone:** FitLog does not ask for them.

Your phone keeps a copy of some records so the app works offline, in an encrypted database.

### AI food suggestions

Off until you allow it. When on, the words or photo you submit go to an AI service, without your name, email or account
number. Location and camera details are removed from the photo first. AI meal photos are deleted automatically soon after
30 days, and uploads you never send soon after 24 hours. Your text and the results stay until you delete them or your account. The provider: Anthropic
(planned, not switched on). [B15] You can turn AI off; waiting requests are stopped and meals already added stay.

### Barcode lookup

When you scan a food barcode, your phone asks Open Food Facts directly. Only the barcode number is sent, not your account or
diary. Like any web request, it shows your internet address.

### Who else handles data

| Service | What for | What it gets | Status |
|---|---|---|---|
| Supabase | Database, sign-in, files, server functions | All account data | Set up in Mumbai, India. Not yet open to the public |
| Sentry | Crash and error reports | Technical error details; designed to filter out contact details and what you logged | Set up, United States region. Not yet open to the public |
| Open Food Facts | Barcode lookup | Barcode number and your internet address | In the app |
| Google (ML Kit, Play services) | Barcode scanning and Android system services | Under Google's own terms | In the Android app |
| Expo, then Google or Apple | Delivering notifications | Push address and a general message | Planned, not live |
| Anthropic | AI food suggestions | Submitted text or photo | Planned, not live |
| Resend | Sign-in emails | Email address and the message. [B21] | Planned, not live |
| Google sign-in, Apple sign-in | Signing in | What you approve at sign-in | Planned, not live |
| Google Play, Apple App Store | Subscriptions | Purchase details | Planned, not live |
| SMS and WhatsApp provider (not chosen) | Gym receipts and reminders | Phone number and message | Planned, not live |
| Backup and deletion-record storage (not chosen) | Recovery, and keeping deleted accounts deleted | A copy of data; for deletion records, account code and time only | Planned, not live |

Some of these may process data outside India. Expo is also used to build the app.

### How long we keep it

- Your personal records: until you delete them or your account.
- Exports: available for 48 hours.
- AI photos: deleted automatically soon after 30 days. AI text and results: until deleted.
- Backup copies: [B9].
- Gym records: [B10]. At present none is removed on a timer. The gym's activity log is kept at least until one year after the
  gym closes.
- Usage events, crash reports, logs, access records and consent history: [B11].

### Getting a copy, correcting and deleting

**Correct:** edit your records in the app. For gym records, ask the gym.

**Export:** ask in Settings. A file is prepared within 24 hours and can be downloaded for 48 hours. It covers your profile,
consents, training, food, body records, goals, AI requests, notices and subscription records, and lists your photos for
download while signed in. It does **not** include records your gym holds or our usage events. For those, contact [B3].

### Deleting your account

Delete it in Settings, after signing in again. You are signed out everywhere at once and cannot undo it. Your personal data
is erased within 30 days; backup copies expire within [B9]. If you are the only owner of a gym, hand it over or close it
first. You can also request deletion at [B8].

**What remains:**

- your gym's records of you: register entry, membership, payments, receipts, visits, messages, invites, offers, and your
  history of linking to the gym and joining challenges. Phone numbers in them remain;
- if you worked for a gym: your staff role history and the gym's log of actions you took, under an internal account code;
- an internal account code, the record of the deletion, and a log of export downloads, without your name or contact details;
- copies you took or that left FitLog: downloaded files, weights in your phone's health app, store purchase records and crash
  reports already sent.

Retention of what remains: [B10] [B11].

### Complaints, changes and incidents

[B4] · [B17] · [B18]

## 6. DRAFT gym notices

### 6a. Notice to a gym member (DRAFT) · Version [B7] · [B8]

**Who has your details.** Your gym, [gym's name, filled per gym], uses FitLog for its member records. [B20]

**If your gym added you before you had FitLog.** The gym may have typed or uploaded: your member number, name, phone number,
email, whether you are an adult, join date, labels, staff notes, plan, membership dates and any amount you owe. You may have
no FitLog account. To see, correct or remove these, ask your gym first, or contact [B3].

**What the gym's staff can see.** Their own records of you: the details above, payments, receipts, freezes, visits, and
reminders about absence or renewal worked out from them. What each person sees depends on their role. If you accept a
programme they offer, they see that you accepted or declined.

**What they can never see.** Your workouts, food, body measurements, goals, photos and AI history.

**Linking your account.** You choose to join with an invite code. A staff member may need to confirm it is you. Your email is
shown to them only if you turn that on. The gym keeps its own register entry whether or not you link.

**Check-ins.** A visit records the date and time and how it was recorded (by staff, by your scan, or from a file from the
gym's entry device). The app does not use your location.

**Messages.** Receipts and renewal reminders, not marketing. You can turn them off in Gym permissions. Sending is planned and
not live.

**Challenges.** Optional. Others in the challenge, the owner and managers see the name you choose, your visit-day count and
rank. The gym can still tell who a nickname belongs to. You can leave at any time.

**Leaving.** Leaving ends the link and your in-app view of that gym. The gym keeps its records. Deleting your FitLog account
does not delete them. You can ask the gym to remove them; some may have to be kept, and you should be told why. [B10]

### 6b. Notice to a gym (DRAFT) · Version [B7] · [B8]

For the owner of a gym. It is not the data agreement, which the reviewer must draft (R5, OW-9).

- **Before you add people:** tell them you are using FitLog and give them notice 6a. Add only adults. Confirm each person's
  age; do not leave it as "unknown" to get round this. [B20]
- **Import only what you need:** member number, name, phone, email, age status, join date, plan and dates, amount owed and
  labels. You must have the right to share it.
- **Staff notes and labels:** do not write health, body, diet or other sensitive details.
- **Access:** give each staff member their own account and the lowest role that works, and remove it when they leave.
- **Money:** FitLog records what you received. It does not collect money, file tax or give tax advice. Receipt tax is off.
  Check your receipts and records with your accountant.
- **Your copy:** an owner can export the gym's records as spreadsheet files, available for 48 hours. You are responsible for a
  downloaded copy.
- **Member requests:** answer requests to see, correct or remove details. A removal request can be logged in FitLog for review;
  logging it does not delete anything.
- **Leaving FitLog:** export first. After offboarding, the gym's records become read-only. Retention: [B10].

## 7. Where the statements came from

| Topic | Repository source |
|---|---|
| Scope, adults only, retention and legal gates | `docs/PRD.md` sections 5, 10, 16, 22; decisions DEC-03, DEC-04, DEC-14 |
| Export and account deletion | `supabase/migrations/20261215090200_mb7_export.sql`, `20261215090300_mb7_erasure.sql`, and later registry entries |
| AI | `supabase/functions/_shared/ai/`, `supabase/migrations/20270102090000_ai3_food_analysis.sql`, app AI copy |
| Gym records, joining, messages, challenges | `supabase/migrations/*_g17_*`, `*_g18_*`, `*_g19_*`, `*_g20_*`, `*_g22_*`; app gym copy |
| Crash reports, push, barcode, health, camera | `apps/mobile/src/lib/monitoring.ts`, `supabase/functions/_shared/monitoring.ts` and `push/`, barcode copy and client, `apps/mobile/app.config.ts` |
| Usage events | `docs/operations/EVENTS.md`; the PL-10 note in `docs/09-PROJECT-TRACKER.md` |
| Services and regions | `docs/evidence/OW-3/accounts.md`; tracker decisions D1, D11, D12 |
| Open items | `docs/evidence/QA-12/security-review-2026-12-24.md` |
| Licences and Google terms | `docs/release/LICENCES.md` |

The repository does not show whether the server functions, timers and secrets needed for exports, deletion and photo removal
are all working on a hosted project. Confirm that before publishing any time limit.
