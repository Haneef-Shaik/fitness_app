#!/bin/zsh
# SC-5 evidence: build the Android release APK of the app against the disposable SC-5 replay project (not the shared
# stack). Adapted from docs/evidence/MS-2/build-apks.sh; read that README for what differs from a plain release build:
#   - android:usesCleartextTraffic="true" is added to the generated (gitignored) manifest, because the local backend has no TLS;
#   - the replay API URL (as the emulator sees it, http://10.0.2.2:56921) and the replay's local publishable key are baked in;
#   - EXPO_PUBLIC_AUTH_FAKE_OIDC_URL points at the journey driver's mint endpoint (http://10.0.2.2:56931), which turns on the
#     local fake Google/Apple credential source. This APK is for the local emulator only and must never be distributed.
# usage: zsh build-apk.sh <absolute out dir> <replay project dir> [estimates]
#   `estimates` also sets EXPO_PUBLIC_TARGET_ESTIMATES=1 (the DEC-14 flag, for the flag-on capture only).
set -eu
OUT=$1 REPLAY=$2 VARIANT=${3:-default}
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
MOBILE=$REPO/apps/mobile
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH=$JAVA_HOME/bin:$PATH
[[ $OUT == /* ]] || { echo "out dir must be absolute"; exit 2; }
grep -q 'project_id = "fitlog_sc5_replay"' $REPLAY/supabase/config.toml || { echo "$REPLAY is not the SC-5 replay"; exit 2; }
KEY=$(cd $REPO && pnpm exec supabase status -o json --workdir $REPLAY 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);if(j.API_URL!=="http://127.0.0.1:56921")process.exit(3);process.stdout.write(j.PUBLISHABLE_KEY)})')
[[ -n $KEY ]] || { echo "no publishable key from the replay"; exit 3; }
mkdir -p $OUT
cd $MOBILE
echo "building from $(git -C $REPO rev-parse HEAD)"
pnpm exec expo prebuild --platform android --no-install --clean >/dev/null
sed -i '' 's|// extraPackagerArgs = \[\]|extraPackagerArgs = ["--reset-cache"]|' android/app/build.gradle
grep -q 'extraPackagerArgs = \["--reset-cache"\]' android/app/build.gradle
unset EXPO_PUBLIC_KIT_GALLERY EXPO_PUBLIC_GYM_PILOT EXPO_PUBLIC_TARGET_ESTIMATES
export EXPO_PUBLIC_SUPABASE_URL=http://10.0.2.2:56921
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$KEY
export EXPO_PUBLIC_AUTH_FAKE_OIDC_URL=http://10.0.2.2:56931
[[ $VARIANT == estimates ]] && export EXPO_PUBLIC_TARGET_ESTIMATES=1
sed -i '' 's|<application |<application android:usesCleartextTraffic="true" |' android/app/src/main/AndroidManifest.xml
grep -q usesCleartextTraffic android/app/src/main/AndroidManifest.xml
(cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
cp android/app/build/outputs/apk/release/app-release.apk $OUT/fitlog-sc5-$VARIANT.apk
echo "$VARIANT: $(stat -f %z $OUT/fitlog-sc5-$VARIANT.apk) bytes, sha256 $(shasum -a 256 $OUT/fitlog-sc5-$VARIANT.apk | cut -d' ' -f1)"
cd $REPO && git checkout -- apps/mobile/package.json
