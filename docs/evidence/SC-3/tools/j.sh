#!/bin/zsh
# SC-3 journey helpers for emulator-5600 only. Source it:  source docs/evidence/SC-3/tools/j.sh
#   log "<line>"         append a timed line to docs/evidence/SC-3/journeys/run.log (and print it)
#   shot <name>          screenshot to docs/evidence/SC-3/journeys/<name>.png
#   open <path>          open a deep link in the app: fitlog://<path>
#   d <drive args...>    node drive.mjs <args> (tap, fill, wait, has, texts, back, scroll)
#   expect "<text>" [--contains]   log PASS or FAIL for a text on screen
SC3=$(cd "$(dirname "${(%):-%x}")/.." && pwd)
JOURNEYS=$SC3/journeys
mkdir -p $JOURNEYS
log() { print -r -- "$(date +%H:%M:%S) $*" | tee -a $JOURNEYS/run.log; }
shot() { node $SC3/tools/drive.mjs shot $JOURNEYS/$1.png && log "screenshot journeys/$1.png"; }
open() {
  adb -s emulator-5600 shell am start -a android.intent.action.VIEW -d "fitlog://$1" com.fitlog.app >/dev/null
  sleep 3
  log "open fitlog://$1"
}
d() { node $SC3/tools/drive.mjs "$@"; }
expect() {
  if node $SC3/tools/drive.mjs wait "$1" 12 ${2:+$2} 2>/dev/null; then log "PASS on screen: $1"; else log "FAIL not on screen: $1"; fi
}
