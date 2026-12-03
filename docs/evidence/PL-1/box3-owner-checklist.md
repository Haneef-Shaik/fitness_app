# PL-1 box 3 · Branch protection on `main`: owner checklist

**State: owner-blocked.** Only the repository admin can change these settings, and `gh` on the development machine is not authenticated. The full reasoning is in [hosted-proof-procedure.md §3](hosted-proof-procedure.md#3-box-3-branch-protection-on-main-owner). This is the short form.

**Before you start:** box 1 must have run. GitHub offers a check for selection only after it has run once on the repository.

## Required check names

These are the job IDs. No job sets a `name:`, so GitHub reports each check under its job ID.

| Required check | Workflow (display name) | File |
|---|---|---|
| `check` | Mobile foundation | `.github/workflows/mobile-ci.yml` |
| `backend` | Backend replay | `.github/workflows/backend-ci.yml` |
| `ci-guard` | CI guard | `.github/workflows/ci-guard.yml` |

## Settings (GitHub → repository → Settings → Rules → Rulesets → New branch ruleset)

The classic Settings → Branches rule works too; the same values apply.

- [ ] Target: the default branch (`main`); enforcement status **Active**
- [ ] Bypass list: **empty**. For a classic rule, turn on "Do not allow bypassing the above settings"
- [ ] **Restrict deletions:** on
- [ ] **Block force pushes:** on
- [ ] **Require a pull request before merging:** on, with required approvals **0** (one maintainer; decision M2)
- [ ] **Require status checks to pass:** on
  - [ ] "Require branches to be up to date before merging": on
  - [ ] add `check`, `backend` and `ci-guard`, each with source **GitHub Actions** (not "any source")

## Also recommended (Settings → Actions → General)

- [ ] **Fork pull request workflows from outside collaborators:** "Require approval for all outside collaborators". A fork pull request runs its own copy of the guard that judges it (`ci-guard.yml`), so it could loosen the guard and the workflows together. Approval means a person looks at the pull request before any of its code runs. This is the security review's low finding L3; the repository is public

## Captures to save in `docs/evidence/PL-1/`

Show no token, secret or personal data.

- [ ] `branch-protection.png`: a screenshot of the saved ruleset or rule, showing the three checks, their source and the empty bypass list
- [ ] If an authenticated `gh` is available (read-only):
  - [ ] `gh api repos/Haneef-Shaik/fitness_app/commits/<box-1 head sha>/check-runs --jq '.check_runs[] | {name, app_id: .app.id, app: .app.slug}' > check-sources.json`
  - [ ] Ruleset: `gh api repos/Haneef-Shaik/fitness_app/rulesets`, then `gh api repos/Haneef-Shaik/fitness_app/rulesets/<id> > ruleset.json`. It must show `enforcement: "active"`, `bypass_actors: []`, and the three contexts, each with an `integration_id`
  - [ ] Classic rule instead: `gh api repos/Haneef-Shaik/fitness_app/branches/main/protection > branch-protection.json`
- [ ] Without `gh`, the unauthenticated read `https://api.github.com/repos/Haneef-Shaik/fitness_app/branches/main` shows `"protected": true` for a public repository. Save it as `branch-main.json`. It is weaker evidence than the captures above: it does not list the required checks

## What changes once this is on

`main` moves **only through pull requests**: no direct push, and no local fast-forward pushed by the coordinator or integrator. Every later goal is integrated by:
1. pushing its branch;
2. opening a pull request;
3. waiting for the three checks;
4. merging in the web UI;
5. confirming the post-merge push runs.

Decide this before turning protection on (handoff, "Decisions forced").
