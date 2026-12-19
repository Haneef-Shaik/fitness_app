#!/bin/zsh
# QA-3: keeps a journey run's results small before they are committed. Maestro writes, per flow, a command list (with every typed value
# and flow variable), a manifest, a per-step view tree and a long debug log; none is evidence a reader needs, and the command lists can
# hold a synthetic account's password. What stays: summary.json, junit.xml, each journey's server.json, proxy-log.json and actions.json,
# each flow's .log and .xml, and the screenshots.
#   zsh prune-run.sh <run results dir>
[[ -d $1 ]] || { echo "usage: prune-run.sh <run dir>"; exit 2; }
find "$1" -type f \( -name commands.json -o -name manifest.json -o -name maestro.log \) -delete
find "$1" -type d -name screen-hierarchy -prune -exec rm -rf {} +
find "$1" -type d -name screenshots -prune -exec rm -rf {} +
find "$1" -type d -empty -delete
echo "pruned $1: $(find "$1" -type f | wc -l | tr -d ' ') files, $(du -sh "$1" | cut -f1)"
