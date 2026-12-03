#!/bin/bash
# PL-1 dry run of the backend job, step 1: a scratch clone at the branch head, as actions/checkout gives it
# (fetch-depth 0, only the checked-out branch local), plus a push event whose `before` is main.
set -euo pipefail
SRC="$1"     # the worktree
DEST="$2"    # scratch clone dir (must not exist)
BEFORE="$3"  # main's head, the push's previous head
git clone --quiet --no-local "$SRC" "$DEST"
cd "$DEST"
git remote remove origin
HEAD_SHA="$(git rev-parse HEAD)"
cat > "$DEST/../event.json" <<JSON
{"before":"$BEFORE","after":"$HEAD_SHA","ref":"refs/heads/main"}
JSON
echo "clone at $HEAD_SHA; branches: $(git branch --format='%(refname:short)' | tr '\n' ' ')"
