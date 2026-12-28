# Owner inbox · 24 December 2026

**DRAFT, for you to review. Not legal or financial advice.**

**Where things stand.** 90 of 146 goals are done. The security review (QA-12) is merged. No agent goal is running, and the only one ready, production (PL-4), needs your yes. Most of the road to launch now runs through your items below, many of which you parked until the app was built.

**Today: do item 1.1. It takes a few minutes.**

## 1. Do these first

### 1.1 PL-2 · Replace the rejected Supabase token (staging is out of date)

Supabase now answers "401 Invalid access token". The token worked on 23 Dec at 11:46 UTC. Staging (the test copy of the server) is stuck at the version from commit `9e3a745d`. It is missing every database change since, including the security review's fixes. **Do not trust any staging test until this is fixed.** Production is untouched.

1. Open https://supabase.com/dashboard/account/tokens, signed in to the Supabase account that shows the project `fitness_log_staging`. Choose **Generate new token**, name it `fitlog-staging`, and copy it.
2. On your Mac, open `/Users/Adya/personals/fitness_app/.env.ops`. Delete everything after `SUPABASE_ACCESS_TOKEN=` on that line, paste the new token there, and save.
3. Open https://github.com/Haneef-Shaik/fitness_app/settings/environments. Choose **staging**, then edit the secret `SUPABASE_ACCESS_TOKEN` and paste the token.
4. If that secret is not there, it is under **Settings > Secrets and variables > Actions** instead. If it is in both places, update both.
5. Go to **Actions > Staging deploy > Run workflow**, choose branch `main`, and run it.

- Put the token only in those places and your password manager. Never in chat or a document.
- **Then:** the next agent session applies the new sign-in settings to the hosted server. Nothing for you to do there.
- **Done when:** the "Staging deploy" run is green. Nothing to tick.
- **If you say "go":** there is no other choice to make. Only you can create the token.

### 1.2 Then, what holds up the most

"Directly waiting" means goals that name this one as a need. More sit behind those.

| Order | Goal | Your part | Directly waiting |
|---|---|---|---|
| 1 | OW-3.later | Domain, email sender, AI key | 4 |
| 2 | PL-4 | One sentence: yes to production (decision 2.1) | 5 |
| 3 | OW-4 (on hold, section 4) | Pay for the two store accounts | 3 |
| 4 | OW-5 (on hold, section 4) | SMS and WhatsApp registration | 3 |

### OW-3.later · Domain, email sender and AI key

Google sign-in for staging is already set up.

1. Buy a domain from any domain seller, using your own name and card.
2. Create an account at https://resend.com, add the domain, and copy the DNS records it shows into your domain seller's DNS page.
3. Create an API key at https://console.anthropic.com and set a low monthly spend limit, plus a spend alert.
4. Keep passwords and keys in your password manager. Tell an agent the domain name (not the keys), and it will say where each key goes and write `docs/evidence/OW-3/accounts.md`.

- Before you tick: an agent checks which Google sign-in clients are still missing. The one for the store version needs OW-4.
- **Done when:** the domain, sender, AI key and sign-in clients are listed there, with spend alerts. Then `node scripts/plan/status.mjs set OW-3.later done --who You`.
- **If you say "go":** an agent gives you the screen-by-screen list. You do all payments.

### 1.3 Ready now

**OW-6 · Legal notices (start early)**

The legal notices in the app are still placeholders. They need your text, checked by a qualified reviewer.
The drafts are written: [owner-packs/OW-6.md](owner-packs/OW-6.md). It has 21 blanks and a list of places where the app and the drafts do not yet match.
1. Copy the file somewhere private. This repository is public, so do not put your name or address in it here.
2. Fill the blanks, such as your legal name and contact address.
3. Send it to a qualified reviewer and give the agent the approved text.
- **Done when:** the reviewed text is in the app and online, and the sign-off is in `docs/evidence/OW-6/`. Going online needs production (PL-4) first. Then `node scripts/plan/status.mjs set OW-6 done --who You`.
- **If you say "go":** the drafts stay unpublished until you bring the approved text. Nothing is paid.

**OW-21 · Scan one real food packet (a few minutes)**
1. Say "go". An agent installs the app on your phone. It uses a throwaway server if staging is not fixed yet.
2. Open the food scanner and scan any packet with a barcode.
- **Done when:** the product card appears and the capture is in `docs/evidence/AP-7/`. Then `node scripts/plan/status.mjs set OW-21 done --who You`.

**G17.app.timed · Timed setup of a gym with 150 members (session of 2 to 3 hours)**
1. Pick one person who has never worked on FitLog.
2. Say "go". An agent sets up a throwaway gym on your Mac's phone emulator (this does not need staging) and gives you the sign-in and timing sheet.
3. The person follows `docs/evidence/G17.app/timed-setup-procedure.md`. No help from you or anyone.
- **Done when:** 90 minutes or less, and the sheet is saved as `docs/evidence/G17.app/timed-setup-record.md`. Then `node scripts/plan/status.mjs set G17.app.timed done --who You`.
- **If you say "go":** as above. The gym pilot needs it.

**OW-24 · Google sign-in on your phone (after item 1.1, a few minutes)**
1. Plug the phone into the Mac, unlock it, and tell an agent "walk OW-24".
2. When the Google sign-in tab appears, pick your account.
- The sign-in itself is built. This is the walk on a real phone. The agent also checks that staging allows linking a Google account.
- **Done when:** you reach Today, sign out, sign in again, cancel the Google tab and stay signed out, and link Google to an email account. The agent records it in `docs/evidence/MB-1.google/`. Then `node scripts/plan/status.mjs set OW-24 done --who You`.
- **If you say "go":** as above.

**OW-13 · Read the exercise texts**
The review sheet is ready: [owner-packs/OW-13.md](owner-packs/OW-13.md), with all 238 exercises and the three starter programmes.
1. You, or a qualified reader, write corrections under the items that need them, or "no changes".
2. Give it back to an agent.
- **Done when:** the result is filed. Then `node scripts/plan/status.mjs set OW-13 done --who You`.

**OW-8 · Beta testers**
1. Now: list 12 to 20 adults in India who could test for 14 days. Keep the list private.
2. Later, when an agent gives you the dates, send this draft: "I am testing my fitness app, FitLog, for 14 days from [date]. Can you use it and tell me what breaks? Reply yes with the email you use for your app store."
3. Pick one feedback channel, such as a chat group.
- **Done when:** they have agreed and know the dates. Then `node scripts/plan/status.mjs set OW-8 done --who You`.
- **If you say "go":** start the list now.

**OW-9 · Gym field work and legal checks (long)**
1. Say "go". An agent drafts the interview questions, pilot agreement and counsel brief first.
2. Book counsel, including the India trademark search for "FitLog".
3. Interview 20 to 30 gym owners and 30 to 50 members, and sign five gyms.
- **Done when:** records are indexed (no personal data) in `docs/evidence/OW-9/`. Then `node scripts/plan/status.mjs set OW-9 done --who You`.

## 2. Decisions

**Only you can settle these:**
- **OW-24:** the Google sign-in walk on your phone (section 1.3).
- **Open Food Facts:** contact email and usage form before store release (2.2).
- **PL-4:** production needs your explicit yes (2.1).
- **PL-4 and PL-5, erased-accounts register:** needs your cloud account before launch (2.1).
- **OW-6, legal notices:** your text and a qualified reviewer's (section 1.3).
- **Refused gym payment (decided, OD23-RESEND):** in one rare case a refused payment can only be removed and entered again. On purpose, because it is money. You can reverse it.
- **OW-14 exercise pictures (decided, your 7 Oct instruction):** chosen after everything else.

### 2.1 PL-4 · Set up production?

Production needs your explicit yes. It runs on your own domain, so OW-3.later comes first.

| Option | What happens |
|---|---|
| **Not yet (recommended until you have a domain)** | No cost or risk. Backups, the online legal pages and store builds wait. |
| Yes | Agents set up production. The backup drill (PL-5) will likely need a paid plan; you approve any payment first. |

- **Also needed before launch (PL-4, PL-5):** a separate register of erased accounts, kept outside the hosted server, in a cloud account of yours. When you say yes, an agent recommends the service and lists the sign-up steps. You create the account; agents do the rest.
- **To say yes, reply:** "Yes, set up production (PL-4)".
- **If you say only "go" or nothing:** production stays off.
- **Done when:** the agents tick PL-4 and PL-5.

### 2.2 QA-5 · Open Food Facts contact email (before store release)

The barcode scanner uses this free food database. It asks apps to send a contact email and fill in a short usage form. Nothing has been sent.

| Option | What happens |
|---|---|
| **A separate app address on your domain (recommended)** | Your personal email stays private. It can also serve as the app's support contact. Needs the domain. |
| Your personal email | Can be done now, but your address goes out with each barcode lookup. |
| Neither | The scanner does not meet their request and could be limited. |

1. Create the address.
2. Say "go". An agent adds it and drafts the usage form for you to submit.
- **Done when:** the form is submitted and noted in the store listing record (QA-5).
- **If you say "go":** the separate address.

### 2.3 QA-5 · Licences to confirm before store release

The licence check is in place. It left these open:

- **App icon and store graphics (still open):** the repository shows the badge outline is an export from the Momentum Figma file, and the design notes call the shapes Material 3 Expressive. It does not show which kit or file they came from, or under what licence. **Default:** keep the item flagged and have it confirmed before release; if you know the source, tell an agent.
- **Phone libraries:** some have no licence text on disk, so the app says their licence is not confirmed. The camera library's BSD-3-Clause notice has been added.
- **Google parts:** ML Kit, Google sign-in and Play services come under Google's own terms. Include them when your reviewer reads the legal notices (OW-6).

## 3. Escalations

No goal has been handed to you by triage. The token (item 1.1) is the one fault that needs you.

## 4. Waiting, on hold and later

### Outside world

| Goal | Waiting on | Since | What you do, and if you say "go" |
|---|---|---|---|
| G21.frames | Figma's free monthly quota | 23 Dec | **Default: wait.** An agent retries after the reset. Do not pay. To speed up: in [Figma](https://www.figma.com/design/wukPwvkAsdpqByti0HNdDs/?node-id=112-1267), export frames 112:1267, 112:1284, 112:1301 and 112:1318 as PNG into `docs/evidence/G21.app/figma/`. The agent compares and ticks it. |

Nothing else has started. These clocks begin when you act: counsel 2 to 4 weeks, DLT 1 to 2 weeks, Meta 1 to 3 weeks, trademark search 1 to 2 weeks, beta 14 days, App Review, gym pilot 10 weeks.

### On hold

- **OW-4 (store accounts):** holds up the store builds and the Pro price. **Default: stays parked until you say "start OW-4".** Then: register at https://play.google.com/console and https://developer.apple.com/programs, pay both fees, and an agent guides the app signing key and its two backups. Done when both are active and the backups confirmed; then `node scripts/plan/status.mjs set OW-4 done --who You`.
- **OW-5 (SMS and WhatsApp):** holds up launch foundations and gym messages. **Default: stays parked until you say "start OW-5".** The SMS part is now only for gym messages; no sign-in code is registered. Then: start Meta verification at https://business.facebook.com. Done when the proofs are in `docs/evidence/OW-5/`; then `node scripts/plan/status.mjs set OW-5 done --who You`.
- **G14.hi and OW-15 (Hindi):** your choice of 20 Dec, do Hindi once the whole app is ready. The store launch waits for both. Partial work is kept on branch `plan/g14-hi`. Say "start Hindi" to resume.
- **G13 (real SMS sign-in):** dropped with phone sign-in. Nothing to do.

### Later: each needs something else first

On "go", an agent prepares the steps for that goal. Where the last column says "you tick", run `node scripts/plan/status.mjs set <ID> done --who You`.

| Goal | Comes after | Your steps | Done when (you tick) |
|---|---|---|---|
| OW-16 push on a real phone | Item 1.1; Google/Firebase account | Follow "Set it up once" in [PUSH-MESSAGES.md](../operations/PUSH-MESSAGES.md), then send yourself a message with `pnpm notify`. | Capture in `docs/evidence/PL-6/` |
| OW-19 live alerts | Item 1.1 | 1. An agent sets up one alert to your email. 2. Confirm you got it. | Alert received and staging dashboard shows the sign-up-to-use steps |
| OW-18 AI cost | OW-3.later, item 1.1 | An agent runs one text and one photo request; you check the cost. | Cost in `docs/evidence/AI-1/cost.md` |
| OW-20 real food AI | OW-3.later, item 1.1 | Try a described meal and a photo on your phone. | Screens and timings recorded |
| OW-22 pick the AI model | OW-3.later | 1. Weigh some real meals as the protocol says. 2. An agent compares two or more models; you pick. | Choice, cost and spend cap logged |
| OW-7 Pro price | OW-4 | Choose price, trial and who qualifies; create the products in both stores. | Products visible with test users |
| OW-23 real test purchase | OW-7 | Buy, restore and refund with a store test account. | Recorded in `docs/evidence/G15.app/` |
| OW-17 iPhone proof | Store account, an iPhone | Record the widgets and the Apple Health sync. | Recordings saved |
| OW-10 gym go or no-go | OW-9, OW-22 | An agent drafts the memo from your records; you decide. | Signed memo |
| OW-11 WhatsApp messages | OW-5, OW-10 | Submit the drafted messages to Meta. | Approvals in `docs/evidence/OW-11/` |
| OW-12 scale, fix or stop | 10-week pilot | Review the results and decide. | Signed memo |
| OW-14 exercise pictures | Everything else | Pick the licensed source. | Licence saved outside the repo |
