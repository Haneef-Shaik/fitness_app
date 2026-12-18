#!/bin/zsh
# SC-1 box 3: build the tap-to-durable benchmark release APK (EXPO_PUBLIC_TAP_BENCHMARK=1).
# Same recipe as docs/evidence/MB-3/commit-p95-procedure.md, with its own application id (com.fitlog.app.tapbench), so it
# can never replace, or be uninstalled over, the real app. No backend: the benchmark runs offline on a synthetic account.
# usage: zsh build-tap-apk.sh <absolute out dir>
set -eu
OUT=$1
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
MOBILE=$REPO/apps/mobile
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH=$JAVA_HOME/bin:$PATH
[[ $OUT == /* ]] || { echo "out dir must be absolute"; exit 2; }
mkdir -p $OUT
cd $MOBILE
echo "building from $(git -C $REPO rev-parse HEAD)"
pnpm exec expo prebuild --platform android --no-install --clean >/dev/null
git -C $REPO checkout -- apps/mobile/package.json
sed -i '' 's|// extraPackagerArgs = \[\]|extraPackagerArgs = ["--reset-cache"]|' android/app/build.gradle
grep -q 'extraPackagerArgs = \["--reset-cache"\]' android/app/build.gradle
sed -i '' "s/applicationId 'com.fitlog.app'/applicationId 'com.fitlog.app.tapbench'/" android/app/build.gradle
grep -q "applicationId 'com.fitlog.app.tapbench'" android/app/build.gradle
unset EXPO_PUBLIC_KIT_GALLERY EXPO_PUBLIC_GYM_PILOT EXPO_PUBLIC_TARGET_ESTIMATES EXPO_PUBLIC_COMMIT_BENCHMARK
unset EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY EXPO_PUBLIC_AUTH_FAKE_OIDC_URL
(cd android && EXPO_PUBLIC_TAP_BENCHMARK=1 NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
cp android/app/build/outputs/apk/release/app-release.apk $OUT/fitlog-sc1-tapbench.apk
echo "tapbench: $(stat -f %z $OUT/fitlog-sc1-tapbench.apk) bytes, sha256 $(shasum -a 256 $OUT/fitlog-sc1-tapbench.apk | cut -d' ' -f1)"
