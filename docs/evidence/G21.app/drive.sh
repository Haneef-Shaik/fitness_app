# G21.app evidence: helpers for the captures on the owner's phone, under /private/tmp/fitlog-phone.lock, journeys app id only.
# Source it from the repo root: `. docs/evidence/G21.app/drive.sh`. It changes no phone setting.
export PATH=$PATH:$HOME/Library/Android/sdk/platform-tools
G21=${G21:-$(pwd)/docs/evidence/G21.app}
SERIAL=f24d6dbc
PKG=com.fitlog.app.journeys
a() { adb -s $SERIAL "$@"; }
# true only while the journeys app has the focus: nothing else of the phone is ever tapped or captured
mine() { a shell dumpsys window | grep -q "mCurrentFocus=.*$PKG/"; }
# tap the first element whose text or description equals $1 (add --contains for a part)
tp() { mine || { echo "not in $PKG"; return 1; }; local xy; xy=$(node $G21/ui.mjs find "$@" | head -1); [[ -n $xy ]] || { echo "not found: $1"; return 1; }; a shell input tap ${=xy}; sleep ${W:-3}; }
texts() { mine || { echo "not in $PKG"; return 1; }; node $G21/ui.mjs texts; }
# capture without the status bar (it shows the owner's notification icons)
shot() { mine || { echo "not in $PKG, no capture: $1"; return 1; }; a exec-out screencap -p > $G21/captures/$1.png; python3 -I -c 'import sys; from PIL import Image; p=sys.argv[1]; i=Image.open(p); i.crop((0,150,i.width,i.height)).save(p)' $G21/captures/$1.png || { rm -f $G21/captures/$1.png; return 1; }; echo "shot $1"; }
link() { a shell am start -W -a android.intent.action.VIEW -d "fitlog://$1" $PKG >/dev/null; sleep ${W:-5}; }
typeit() { mine || return 1; local t=$1; while [[ -n $t ]]; do a shell input text "'${t[1,8]}'"; t=${t[9,-1]}; sleep 0.4; done; }
