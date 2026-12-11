#!/bin/zsh
# SC-3 attempt 2 journey helpers (emulator-5600 only). Source it:  source docs/evidence/SC-3/tools/j2.sh
#   note "<line>"   a step taken (not a check) in journeys/run-a2.log
#   c <name> <expectations...>   a real check: tools/check.mjs (PASS/FAIL with what was seen)
#   open <path>  deep link fitlog://<path>;  d <args>  drive.mjs;  shot <name>  journeys/<name>.png
SC3=$(cd "$(dirname "${(%):-%x}")/.." && pwd)
note() {
  local name=${SC3_LOG:-run-a2.log}
  [[ $name =~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*\.log$' ]] || { print -u2 "SC3_LOG must be a bare .log file name"; return 2; }
  print -r -- "$(date +%H:%M:%S) step: $*" | tee -a $SC3/journeys/$name
}
c() { node $SC3/tools/check.mjs "$@"; }
d() { node $SC3/tools/drive.mjs "$@"; }
open() { adb -s emulator-5600 shell am start -a android.intent.action.VIEW -d "fitlog://$1" com.fitlog.app >/dev/null; sleep 3; note "open fitlog://$1"; }
shot() { node $SC3/tools/drive.mjs shot $SC3/journeys/$1.png && note "screenshot journeys/$1.png"; }
