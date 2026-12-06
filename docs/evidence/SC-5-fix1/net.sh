#!/bin/zsh
# SC-5-fix1 evidence: switch the network of emulator-5556 (AVD fitlog-ms2) only. usage: zsh net.sh off|on
# `off` is airplane mode; `on` leaves it. It never touches another emulator.
set -eu
case ${1:-} in
  off) adb -s emulator-5556 shell cmd connectivity airplane-mode enable ;;
  on) adb -s emulator-5556 shell cmd connectivity airplane-mode disable ;;
  *) echo "usage: zsh net.sh off|on"; exit 2 ;;
esac
sleep 3
echo "airplane_mode_on=$(adb -s emulator-5556 shell settings get global airplane_mode_on | tr -d '\r')"
