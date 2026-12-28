# The bug loop

A tester reports a problem inside the app. A Claude session finds the cause and opens a pull request. You merge it, and approve
the release when GitHub asks. The fix goes to Google Play's internal testing track, and the report closes itself.

```mermaid
flowchart LR
  A[Tester taps the bug button] --> B[Report Sheet and private Drive folder]
  F[Google Form] --> B
  B -->|every 5 min, daily limit| C[Private Claude session]
  C -->|test, fix, pull request| D[You review and merge]
  D --> E[Checks, staging deploy, build]
  E -->|you approve| G[Play internal testing]
  G -->|report marked released| B
```

| Step                                    | Where it lives                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| Report button, screenshot, crash screen | `apps/mobile/src/features/report`                                            |
| Sheet, Drive, starting sessions         | `scripts/feedback/apps-script/Code.gs`, running in the form's response Sheet |
| What the session is told                | `scripts/feedback/routine-prompt.md`, pasted into a Claude scheduled task    |
| Checks before a merge                   | `check`, `backend`, `ci-guard` (unchanged)                                   |
| Build, sign, publish, close the report  | `.github/workflows/play-release.yml`, `scripts/release`                      |

**Why the app does not submit the Google Form itself.** A form with a file upload makes everyone sign in to Google in a browser,
and Google gives apps no way to submit one. The app posts to a script in the same Sheet instead. The form still works, and its
answers join the same queue.

## What a report says

Only **What went wrong?** needs an answer. The app asks the rest so that nobody has to go back to the tester, and writes each
answer on its own line under the tester's words, in English whatever the app's language:

```text
I added oats twice and the total stayed the same.

Expected: The total goes up
Kind: Wrong information
How often: Every time
Screens before: /today > /food
```

- **Kind** is one of _Doesn’t work_, _Wrong information_, _Looks wrong_, _Slow or stuck_ or _Confusing_.
- **How often** is _Every time_, _Sometimes_ or _Just once_.
- **Screens before** is up to five screens the tester came from, the latest last. The app adds it by itself, as route patterns
  that never hold a record's id. The **Screen** column has the screen the report was opened on.
- A line without an answer is left out. A report from a screen that crashed does not ask for **Expected** or **Kind**.

It is all in the **Comment** column, so the script and the Sheet did not change: a new app build is enough. If Part B is on,
paste `scripts/feedback/routine-prompt.md` into the scheduled task again, because it now explains these lines.

## Using it

The Sheet's **Reports** tab is the control panel. **Status** says where each report is:

| Status               | Meaning                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `new`                | Waiting for a session. Set a row back to `new` to try again.                                                      |
| `starting`, `fixing` | A session has it; **Session** links to it                                                                         |
| `PR open`            | Review and merge **Pull request**                                                                                 |
| `needs you`          | The session could not reproduce or safely fix it; **Note** says why                                               |
| `duplicate`          | Already fixed or in another pull request                                                                          |
| `check`              | Claude's answer was lost. Look at claude.ai/code before setting it back to `new`, or two sessions may start.      |
| `uploaded`           | On Play as a draft. Roll it out in Play Console and set this to `released`; the next full release also does that. |
| `expired`            | Nobody took it up in 90 days, so its words and screenshot were cleared                                            |
| `released`           | Out, in the build under **Released in**                                                                           |

- To stop a report being worked on, set its status to anything else, such as `held`.
- To stop all new sessions, set the script property `AGENT_ON` to `no`.
- To stop publishing, set the repository variable `PLAY_RELEASE` to `off`.
- You get an email when a report arrives and when a session ends, up to 20 of each a day. It names the report and links to the Sheet; the
  tester's words and screenshot stay in the Sheet and Drive, so that clearing them after 90 days really clears them.
- An open sheet or dialog has a button of its own, near the top. Its screenshot shows that sheet on a dark background, without the
  screen behind it. (Android only: an iPhone build would have no button there.)
- A squash merge must keep the `Fixes-report: BUG-0001` line in its message. GitHub does this by default.

## What protects it

- **Reports are private; the repository is public.** Words and screenshots stay in your Sheet and Drive. The pull request holds
  only the report's number. The session is told to keep it that way; check it when you review.
- **Testers are told.** The app says what is sent, the names of the last few screens included, that it is kept in Google Sheets and Drive and cleared after 90 days, and that
  an AI assistant may read it. The script's daily `tidy` does that; Drive's trash keeps a screenshot about 30 days more, and the
  Sheet's version history may still show old text. It does not clear the form's own response tab.
- **Anyone who takes the app apart can post a report.** So report text is never an instruction or a formula. Each day the script
  takes 200 reports and about 75 MB of screenshots from the app, 100 answers from the form, and starts `DAILY_LIMIT` sessions
  (5 unless you set it).
- **A session is given one report's key**, which opens that report only and stops working after 7 days. It has no store, signing
  or Supabase secret.
- **Nothing merges itself.** Do not turn on auto-merge for these pull requests: your review is what stands between a stranger's
  text and the app.
- **Nothing is published without you.** The session works under your GitHub account, so GitHub cannot tell its merge from yours;
  only its instructions forbid one. The `play` environment therefore asks for your approval before each release.
- **What is left:** a report that did steer the session could still make it merge a change that passes every check, which would
  reach staging. The approval is meant to stop it there, but nobody has tested whether a session could give that approval too. It
  could also send that one report to another Apps Script address, since the network limit works by
  domain. Look at any merge you did not make, and set `AGENT_ON` to `no`.
- **The signing key runs alone.** The job that has it installs no package and builds nothing.
- **Only internal testing is published.** The tester build talks to staging. A public release needs the production project first.

## Setting it up

You do these once.

- **Part A, about ten minutes, is all the button needs.** Testers can report, and each report reaches your Sheet and your inbox.
- **Part B is optional**: Claude starts on each report by itself.
- **Part C is optional**: merged fixes are published to testers by themselves.

With a few testers, Part A alone works well: when an email comes, open the Sheet and ask Claude Code to fix what is there. Set
**Status** to `released` once testers have the fix, so that Part B does not start on it again if you turn it on later.

## Part A: turn the button on

### 1. The Sheet

1. Open the tester form's **Responses** tab and choose **Link to Sheets**.
2. In that Sheet, open **Extensions → Apps Script**. Replace `Code.gs` with `scripts/feedback/apps-script/Code.gs`. In
   **Project settings**, tick _Show "appsscript.json"_, then replace that file too.
3. Choose the function `setup` and press **Run**. Google warns that the app is unverified: it is your own script. It asks for
   Sheets, Drive, sending email as you and external requests. Drive is for the screenshots; the email goes only to you.
4. **Deploy → New deployment → Web app**, execute as **Me**, access **Anyone**. Copy the address that ends in `/exec`.

After any later change to the script, run `setup` again and allow anything new it asks for, then use **Deploy → Manage deployments → Edit → New version**, which keeps the address.

### 2. The address on this Mac

`apps/mobile/.env.staging`: `EXPO_PUBLIC_REPORT_URL=` the `/exec` address. Treat it like
a password: it ends up inside the app, but never put it in an issue, a pull request or anywhere else public.

### 3. A build with the button

Build and upload one bundle as before (`scripts/staging/build-aab.mjs`). Its last lines must say `report button: ON`. Send one
report from it before you tell the testers.

## Part B, optional: Claude starts on each report

### 4. Protect `main` before any session starts

A session pushes as you, and the `main protection` ruleset lets repository admins bypass it. In **GitHub → Settings → Rules →
main protection → Bypass list**, remove _Repository admin_. From then on every change to `main` goes through a pull request with
green checks, yours included. (_For pull requests only_ is not enough: it still allows merging one whose checks failed.)

### 5. The Claude scheduled task

1. Install the Claude GitHub App on this repository, if it is not there.
2. At [claude.ai/code/routines](https://claude.ai/code/routines), make a task on `Haneef-Shaik/fitness_app` with the text of
   `scripts/feedback/routine-prompt.md`.
3. **Remove every connector** (they are all on by default). This session reads strangers' text, so it must not reach your
   mail or files.
4. Network access: **Limited**, with package managers, plus `script.google.com` and `script.googleusercontent.com`.
5. Add an **API** trigger and press **Generate token**. In the Sheet's script properties, set `ROUTINE_ID` (starts `trig_`),
   `ROUTINE_TOKEN`, and `WEBAPP_URL` (the `/exec` address).
6. Set old `new` rows you do not want worked on to `held`, then set `AGENT_ON` to `yes`. Send yourself one report and watch it go through. Look at its row first: **Comment** should show no
   apostrophe in front of your words.

API triggers are a research preview, so Claude may change them. If starts begin to fail, the script turns `AGENT_ON` off and
writes the reason in the row's **Note**.

## Part C, optional: publish merged fixes

### 6. Google Play

1. In Google Cloud, enable the **Google Play Android Developer API**, make a service account and download a JSON key. Keep the
   file outside the repository.
2. In **Play Console → Users and permissions**, invite the service account's address for FitLog only, with _View app information_
   and _Release apps to testing tracks_.
3. `.env.ops`: `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_PATH=` the file's full path, and `REPORT_RELEASE_KEY=` the value of `RELEASE_KEY`
   in the Sheet's script properties.

### 7. Publishing

```bash
FITLOG_MAIN_CHECKOUT="$PWD" node scripts/release/ci-values.mjs --repo Haneef-Shaik/fitness_app
```

This makes the environments `play-build` and `play`, lets only `main` use them, and copies the values in without printing them.
It also makes you the reviewer of `play`. Then:

```bash
gh variable set PLAY_RELEASE --body on --repo Haneef-Shaik/fitness_app
```

The next merge that changes the app is built, and once its checks pass GitHub asks you to approve it (**Review deployments** on
the run, or a notification in the GitHub app). To publish on merge alone, remove the reviewer in **Settings → Environments →
play**. Do that only while `AGENT_ON` is `no`.

Releases go one at a time, so one that waits for your approval holds up the next. Reject a stale one: the next run covers its
changes. A built bundle is kept 7 days; after that, use **Re-run all jobs**, not **Re-run failed jobs**.

While Google still counts FitLog itself as a draft app, it may accept only
draft releases: the run then says so, and you press **Roll out** in Play Console, Internal testing.

Testers who open the app are told that a new version is ready, with nothing extra to do per release:
[Telling people about a new release](../release/UPDATE-NOTICE.md).

## When it goes wrong

| What you see                                                   | What to do                                                                                                                                                       |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "That didn't send" in the app                                  | Open the `/exec` address in a browser: it should answer `{"ok":false,"error":"NOT_FOUND"}`. If it asks for a sign-in, the deployment's access is not **Anyone**. |
| No bug button in the app                                       | The build ended with `report button: OFF`. Set the address (step 2) and build again.                                                                             |
| Reports arrive but no email does                               | Look in spam. After 20 in a day the rest are only in the Sheet.                                                                                                  |
| Reports stay `new`                                             | `AGENT_ON` is not `yes`, today's limit is reached, or the note says why                                                                                          |
| A row stays `fixing`                                           | The session stopped before it reported. Open **Session**.                                                                                                        |
| The release run says a check was cancelled                     | A newer push overtook it and publishes both                                                                                                                      |
| The release run fails elsewhere                                | Fix the cause and run it again. Nothing is lost: each run covers everything since the last one that finished.                                                    |
| The release run waits for, or refuses over, the staging deploy | A backend change in this release is not on staging. Fix and run **Staging deploy**, then run the release again.                                                  |
| Deploys fail with "project API did not answer"                 | The Supabase access token has probably expired                                                                                                                   |
