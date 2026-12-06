#!/bin/zsh
# G17.app evidence: type a CSV file into the focused text field of the emulator-5558 app, slowly, with `adb input text`.
# usage: zsh type-csv.sh <csv file>      (tap the "CSV text" box on the Import screen first)
# Emulator-5558 only. Fast typing drops characters; this sends 6 characters at a time with a pause and never splits a
# space (typed as %s). Checked on 4 short lines only. The 150-row sample (16.5 KB) is about 23 minutes of typing and was NOT
# tried with this script; a mangled paste is caught by the Import screen (it shows error rows instead of "150 ready").
set -eu
FILE=$1
adbx() { adb -s emulator-5558 shell "$@"; }
[[ $(adb -s emulator-5558 emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-mb3 ]] || { echo "emulator-5558 is not fitlog-mb3"; exit 2; }
typeit() {
  local t=${1// /%s} n
  while [[ -n $t ]]; do
    n=6
    [[ ${t[n]} == % ]] && n=7
    adbx input text "'${t[1,n]}'"
    t=${t[n+1,-1]}
    sleep 0.5
  done
}
while IFS= read -r line || [[ -n $line ]]; do
  typeit "$line"
  adbx input keyevent 66
  sleep 0.5
done < "$FILE"
