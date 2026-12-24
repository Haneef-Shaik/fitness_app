# The bug loop

A tester reports a problem inside the app. A Claude session finds the cause and opens a pull request. You merge it. The fix is
published to Google Play's internal testing track, and the report closes itself.

```mermaid
flowchart LR
  A[Tester taps the bug button] --> B[Report Sheet and private Drive folder]
  F[Google Form] --> B
  B -->|every 5 min, daily limit| C[Private Claude session]
  C -->|test, fix, pull request| D[You review and merge]
  D --> E[Checks and staging deploy]
  E --> G[Play internal testing]
  G -->|report marked released| B
```

| Step | Where it lives |
|---|---|
| Report button, screenshot, crash screen | `apps/mobile/src/features/report` |
| Sheet, Drive, starting sessions | `scripts/feedback/apps-script/Code.gs`, running in the form's response Sheet |
| What the session is told | `scripts/feedback/routine-prompt.md`, pasted into a Claude scheduled task |
| Checks before a merge | `check`, `backend`, `ci-guard` (unchanged) |
| Build, sign, publish, close the report | `.github/workflows/play-release.yml`, `scripts/release` |

**Why the app does not submit the Google Form itself.** A form with a file upload makes everyone sign in to Google in a browser,
and Google gives apps no way to submit one. The app posts to a script in the same Sheet instead. The form still works, and its
answers join the same queue.

## Using it

The Sheet's **Reports** tab is the control panel. **Status** says where each report is:

| Status | Meaning |
|---|---|
| `new` | Waiting for a session. Set a row back to `new` to try again. |
| `starting`, `fixing` | A session has it; **Session** links to it |
| `PR open` | Review and merge **Pull request** |
| `needs you` | The session could not reproduce or safely fix it; **Note** says why |
| `duplicate` | Already fixed or in another pull request |
| `check` | Claude's answer was lost. Look at claude.ai/code before setting it back to `new`, or two sessions may start. |
| `released` | Out, in the build under **Released in** |

- To stop a report being worked on, set its status to anything else, such as `held`.
- To stop all new sessions, set the script property `AGENT_ON` to `no`.
- To stop publishing, set the repository variable `PLAY_RELEASE` to `off`.
- A squash merge must keep the `Fixes-report: BUG-0001` line in its message. GitHub does this by default.

## What protects it

- **Reports are private; the repository is public.** Words and screenshots stay in your Sheet and Drive. The pull request holds
  only the report's number. The session is told to keep it that way; check it when you review.
- **Anyone who takes the app apart can post a report.** So report text is never an instruction or a formula, 200 reports a day
  are accepted, and at most `DAILY_LIMIT` sessions (5) start a day.
- **A session is given one report's key**, which opens that report only and stops working after 7 days. It has no store, signing
  or Supabase secret.
- **Nothing merges itself.** Do not turn on auto-merge for these pull requests: your review is what stands between a stranger's
  text and the app.
- **Only internal testing is published.** The tester build talks to staging. A public release needs the production project first.

## Setting it up

You do these once. They need your Google, Claude and GitHub accounts. Steps 1 to 3 turn the button on; 4 and 5 start the
agent; 6 and 7 publish by themselves.

### 1. The Sheet

1. Open the tester form's **Responses** tab and choose **Link to Sheets**.
2. In that Sheet, open **Extensions → Apps Script**. Replace `Code.gs` with `scripts/feedback/apps-script/Code.gs`. In
   **Project settings**, tick *Show "appsscript.json"*, then replace that file too.
3. Choose the function `setup` and press **Run**. Google warns that the app is unverified: it is your own script. It asks for
   Sheets, Drive and external requests. Drive is for the screenshots.
4. **Deploy → New deployment → Web app**, execute as **Me**, access **Anyone**. Copy the address that ends in `/exec`.
5. In **Project settings → Script properties**, add `WEBAPP_URL` with that address. Copy the value of `RELEASE_KEY`.

After any later change to the script, use **Deploy → Manage deployments → Edit → New version**, which keeps the address.

### 2. The two values on this Mac

- `apps/mobile/.env.staging`: `EXPO_PUBLIC_REPORT_URL=` the `/exec` address.
- `.env.ops`: `REPORT_RELEASE_KEY=` the `RELEASE_KEY` value.

### 3. A build with the button

Build and upload one bundle as before (`scripts/staging/build-aab.mjs`), or finish steps 6 and 7 and let the workflow do it.

### 4. Protect `main` before any session starts

A session pushes as you, and the `main protection` ruleset lets repository admins bypass it. In **GitHub → Settings → Rules →
main protection → Bypass list**, change *Repository admin* from **Always allow** to **For pull requests only**. From then on
every change to `main` goes through a pull request with green checks, yours included.

### 5. The Claude scheduled task

1. Install the Claude GitHub App on this repository, if it is not there.
2. At [claude.ai/code/routines](https://claude.ai/code/routines), make a task on `Haneef-Shaik/fitness_app` with the text of
   `scripts/feedback/routine-prompt.md`.
3. **Remove every connector** (they are all on by default). This session reads strangers' text, so it must not reach your
   mail or files.
4. Network access: **Limited**, with package managers, plus `script.google.com` and `script.googleusercontent.com`.
5. Add an **API** trigger and press **Generate token**. In the Sheet's script properties, set `ROUTINE_ID` (starts `trig_`) and
   `ROUTINE_TOKEN`.
6. Set `AGENT_ON` to `yes`. Send yourself one report and watch it go through.

API triggers are a research preview, so Claude may change them. If starts begin to fail, the script turns `AGENT_ON` off and
writes the reason in the row's **Note**.

### 6. Google Play

1. In Google Cloud, enable the **Google Play Android Developer API**, make a service account and download a JSON key. Keep the
   file outside the repository.
2. In **Play Console → Users and permissions**, invite the service account's address for FitLog only, with *View app information*
   and *Release apps to testing tracks*.
3. `.env.ops`: `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_PATH=` the file's full path.

### 7. Publishing

```bash
FITLOG_MAIN_CHECKOUT="$PWD" node scripts/release/ci-values.mjs --repo Haneef-Shaik/fitness_app
```

This makes the `play` environment, lets only `main` use it, and copies the values in without printing them. Then:

```bash
gh variable set PLAY_RELEASE --body on --repo Haneef-Shaik/fitness_app
```

The next merge that changes the app is published. While Google still counts FitLog itself as a draft app, it may accept only
draft releases: the run then says so, and you press **Roll out** in Play Console, Internal testing.

## When it goes wrong

| What you see | What to do |
|---|---|
| "That didn't send" in the app | Open the `/exec` address in a browser: it should answer `{"ok":false,"error":"NOT_FOUND"}`. If it asks for a sign-in, the deployment's access is not **Anyone**. |
| Reports stay `new` | `AGENT_ON` is not `yes`, today's limit is reached, or the note says why |
| A row stays `fixing` | The session stopped before it reported. Open **Session**. |
| The release run says a check was cancelled | A newer push overtook it and publishes both |
| The release run fails elsewhere | Fix the cause and run it again. Nothing is lost: each run covers everything since the last one that finished. |
| Deploys fail with "project API did not answer" | The Supabase access token has probably expired |
