#!/bin/zsh
# AP-2 box 2: the Android release APK for the owner's phone against the disposable AP-2 replay (not the shared stack).
# Adapted from docs/evidence/AP-1/tools/build-journey-apk.sh: cleartext traffic is allowed in the generated (gitignored) manifest
# because the local backend has no TLS, and the replay URL as the phone sees it through adb reverse (http://127.0.0.1:62421) and
# the replay's local publishable key are baked in. Its own application id, so the owner's app is never touched. Never distribute it.
# usage: zsh build-journey-apk.sh <absolute out dir> <replay project dir>
set -eu
OUT=$1 REPLAY=$2
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
MOBILE=$REPO/apps/mobile
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH=$JAVA_HOME/bin:$PATH
[[ $OUT == /* ]] || { echo "out dir must be absolute"; exit 2; }
KEY=$(node $REPO/docs/evidence/AP-2/tools/replay.mjs key $REPLAY)
[[ -n $KEY ]] || { echo "no publishable key from the replay"; exit 3; }
mkdir -p $OUT
cd $MOBILE
echo "building from $(git -C $REPO rev-parse HEAD)"
pnpm exec expo prebuild --platform android --no-install --clean >/dev/null
git -C $REPO checkout -- apps/mobile/package.json
sed -i '' 's|// extraPackagerArgs = \[\]|extraPackagerArgs = ["--reset-cache"]|' android/app/build.gradle
sed -i '' "s/applicationId 'com.fitlog.app'/applicationId 'com.fitlog.app.ap2journey'/" android/app/build.gradle
grep -q "applicationId 'com.fitlog.app.ap2journey'" android/app/build.gradle
grep -q 'extraPackagerArgs = \["--reset-cache"\]' android/app/build.gradle
unset EXPO_PUBLIC_KIT_GALLERY EXPO_PUBLIC_GYM_PILOT EXPO_PUBLIC_TARGET_ESTIMATES EXPO_PUBLIC_COMMIT_BENCHMARK
unset EXPO_PUBLIC_TAP_BENCHMARK EXPO_PUBLIC_AUTH_FAKE_OIDC_URL
export EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:62421   # the phone reaches the replay through adb reverse
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$KEY
sed -i '' 's|<application |<application android:usesCleartextTraffic="true" |' android/app/src/main/AndroidManifest.xml
grep -q usesCleartextTraffic android/app/src/main/AndroidManifest.xml
(cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
cp android/app/build/outputs/apk/release/app-release.apk $OUT/fitlog-ap2-journey.apk
echo "journey: $(stat -f %z $OUT/fitlog-ap2-journey.apk) bytes, sha256 $(shasum -a 256 $OUT/fitlog-ap2-journey.apk | cut -d' ' -f1)"
