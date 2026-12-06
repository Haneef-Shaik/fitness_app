#!/bin/zsh
# G17.app evidence: walk the SC-5 member onboarding of a fresh account on emulator-5558. A seeded staff account has no member
# profile, and the app asks for one before anything else; a deep link to a gym screen does not skip it. The same choices each
# time: metric units, some experience, 3 days a week, full gym, "be consistent", no food targets, no plan.
# usage: zsh onboard.sh      (run after signin.sh; run from anywhere)
HERE=$(cd "$(dirname "$0")" && pwd)
tap() { # tap <text> [seconds to wait]: the first node with exactly that text
  local xy
  xy=$(node $HERE/ui.mjs find "$1" | head -1) || true
  [[ -n $xy ]] || { echo "not found: $1"; exit 1; }
  adb -s emulator-5558 shell input tap ${=xy}
  sleep ${2:-3}
}
tap "Next"
tap "Some experience"; tap "Next"
tap "3"; tap "Full gym"; tap "Next"
tap "Be consistent"; tap "Next"
tap "Skip" 6
tap "No food targets for now" 8
tap "I will choose later" 10
tap "Open Today" 8
node $HERE/ui.mjs texts | head -4
