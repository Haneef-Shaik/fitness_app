#!/bin/zsh
# G13.test evidence: the Android release APK against the disposable G13 replay (fitlog_g13_replay, 607xx), not the shared stack.
# Adapted from docs/evidence/SC-3.exif/tools/build-journey-apk.sh: cleartext traffic is allowed in the generated (gitignored)
# manifest because the local backend has no TLS; the replay URL as the emulator sees it (http://10.0.2.2:60721) and the replay's
# local publishable key are baked in through EXPO_PUBLIC_* at bundle time. For the local emulator only; never distribute it.
# usage: zsh build-apk.sh <absolute out dir> <replay project dir>
# Settings: G13_API_PORT (60721) and G13_PROJECT (fitlog_g13_replay) name the replay whose URL and key are baked in.
set -eu
API_PORT=${G13_API_PORT:-60721}
PROJECT=${G13_PROJECT:-fitlog_g13_replay}
OUT=$1 REPLAY=$2
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
MOBILE=$REPO/apps/mobile
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH=$JAVA_HOME/bin:$PATH
[[ $OUT == /* ]] || { echo "out dir must be absolute"; exit 2; }
grep -q "project_id = \"$PROJECT\"" $REPLAY/supabase/config.toml || { echo "$REPLAY is not the replay $PROJECT"; exit 2; }
KEY=$(cd $REPO && pnpm exec supabase status -o json --workdir $REPLAY 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);if(j.API_URL!==`http://127.0.0.1:${process.argv[1]}`)process.exit(3);process.stdout.write(j.PUBLISHABLE_KEY)})' $API_PORT)
[[ -n $KEY ]] || { echo "no publishable key: the replay API is not on port $API_PORT, or it is not running"; exit 3; }
mkdir -p $OUT
cd $MOBILE
echo "building from $(git -C $REPO rev-parse HEAD)"
pnpm exec expo prebuild --platform android --no-install --clean >/dev/null
git -C $REPO checkout -- apps/mobile/package.json
sed -i '' 's|// extraPackagerArgs = \[\]|extraPackagerArgs = ["--reset-cache"]|' android/app/build.gradle
grep -q 'extraPackagerArgs = \["--reset-cache"\]' android/app/build.gradle
unset EXPO_PUBLIC_KIT_GALLERY EXPO_PUBLIC_GYM_PILOT EXPO_PUBLIC_TARGET_ESTIMATES EXPO_PUBLIC_COMMIT_BENCHMARK
unset EXPO_PUBLIC_TAP_BENCHMARK EXPO_PUBLIC_AUTH_FAKE_OIDC_URL
export EXPO_PUBLIC_SUPABASE_URL=http://10.0.2.2:$API_PORT
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$KEY
sed -i '' 's|<application |<application android:usesCleartextTraffic="true" |' android/app/src/main/AndroidManifest.xml
grep -q usesCleartextTraffic android/app/src/main/AndroidManifest.xml
(cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
cp android/app/build/outputs/apk/release/app-release.apk $OUT/fitlog-g13.apk
echo "journey: $(stat -f %z $OUT/fitlog-g13.apk) bytes, sha256 $(shasum -a 256 $OUT/fitlog-g13.apk | cut -d' ' -f1)"
