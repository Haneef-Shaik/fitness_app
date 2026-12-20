# PL-2 box 1: a CI run deploys to staging and records the migration version

Run: https://github.com/Haneef-Shaik/fitness_app/actions/runs/50656247919 (workflow "Staging deploy", conclusion success,
20 Dec 2026, job `staging` in the `staging` environment).

Steps, all success: checkout, setup-node, pnpm, install, "Apply the migrations and deploy the functions to staging, and
record the migration version", "Set the staging auth settings", "Build the staging app bundle (public values only)",
"Scan the staging bundle for a privileged key", "Keep the deploy record".

Recorded (artifact `staging-deploy-record`, copied to `hosted-run-deploy-record.json`):
migration version `20261221090000` = the newest migration file in the repo, 49 of 49 applied, functions
`monitoring-check-v1` and `personal-image-url-v1`.

Honest scope: the run was triggered by a push to the throwaway branch `plan/pl-2-proof`, which is `plan/pl-2` plus one
commit that adds a branch trigger (the workflow only triggers on `main` and by hand). It deployed the content of
`plan/pl-2`, not `main`. The earlier proof runs 50655569412 and 50656070603 failed at the bundle-scan step (the scan's
false positives on supabase-js, fixed since; `mutations.md`). The same workflow runs on `main` after integration.
