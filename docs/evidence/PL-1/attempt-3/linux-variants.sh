#!/bin/bash
# PL-1 attempt 3: on the disposable Linux clone left by linux-repro.sh, show which CLI flags print the JSON
# summary when no AI agent is detected (as on a GitHub runner), and that an agent variable is what changed it.
#   $1  the clone linux-repro.sh made ($DIR/repo)   $2  output log
set -u
REPO="$1"; OUT="$2"
cd "$REPO" || exit 3
if git remote get-url origin > /dev/null 2>&1; then echo "REFUSING: not the scratch clone"; exit 3; fi
grep -q '^project_id = "fitlog_pl1_linux_20261203"' supabase/config.toml || { echo "REFUSING: not the disposable project"; exit 3; }
docker run --rm --network host \
  -v /var/run/docker.sock:/var/run/docker.sock -v "$REPO:$REPO" -w "$REPO" \
  -e CI=1 -e GITHUB_ACTIONS=true \
  node:22-bookworm bash -c '
    set -u
    apt-get update -qq > /dev/null && apt-get install -y -qq docker.io > /dev/null 2>&1
    corepack enable > /dev/null 2>&1
    json() { grep -E "^\{" | cut -c1-200; }
    pnpm exec supabase start > /dev/null 2>&1; echo "start exit $?"
    for flags in "" "--agent yes" "--output-format json" "--output-format json --agent no"; do
      echo "== db diff --local --schema public,private,storage --strict-coverage $flags"
      pnpm exec supabase db diff --local --schema public,private,storage --strict-coverage $flags 2>&1 | json; echo "-- exit ${PIPESTATUS[0]}"
      echo "== db lint --local --schema public,private --level warning $flags"
      pnpm exec supabase db lint --local --schema public,private --level warning $flags 2>&1 | json; echo "-- exit ${PIPESTATUS[0]}"
    done
    echo "== db lint, no flag, AI_AGENT=1 in the environment"
    AI_AGENT=1 pnpm exec supabase db lint --local --schema public,private --level warning 2>&1 | json; echo "-- exit ${PIPESTATUS[0]}"
    # The fixed arguments inside an agent session: still exactly one summary line each.
    echo "== db diff … --output-format json --agent no, with AI_AGENT=1 and CLAUDECODE=1"
    AI_AGENT=1 CLAUDECODE=1 pnpm exec supabase db diff --local --schema public,private,storage --strict-coverage --output-format json --agent no 2>&1 | json; echo "-- exit ${PIPESTATUS[0]}"
    echo "== db lint … --output-format json --agent no, with AI_AGENT=1 and CLAUDECODE=1"
    AI_AGENT=1 CLAUDECODE=1 pnpm exec supabase db lint --local --schema public,private --level warning --output-format json --agent no 2>&1 | json; echo "-- exit ${PIPESTATUS[0]}"
    pnpm exec supabase stop --no-backup > /dev/null 2>&1; echo "stopped: $?"
  ' > "$OUT" 2>&1
echo "done: $OUT"
