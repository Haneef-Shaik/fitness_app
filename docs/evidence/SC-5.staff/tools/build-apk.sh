#!/bin/zsh
# SC-5 evidence: build the Android release APK of the app against the disposable SC-5.staff replay project (not the shared
# stack). Adapted from docs/evidence/MS-2/build-apks.sh; read that README for what differs from a plain release build:
#   - android:usesCleartextTraffic="true" is added to the generated (gitignored) manifest, because the local backend has no TLS;
#   - the replay API URL (as the emulator sees it, http://10.0.2.2:62021) and the replay's local publishable key are baked in;
#     local fake Google/Apple credential source. This APK is for the local emulator only and must never be distributed.
set -eu
OUT=$1 REPLAY=$2 VARIANT=${3:-default}
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
MOBILE=$REPO/apps/mobile
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH=$JAVA_HOME/bin:$PATH
[[ $OUT == /* ]] || { echo "out dir must be absolute"; exit 2; }
grep -q 'project_id = "fitlog_sc5s_replay"' $REPLAY/supabase/config.toml || { echo "$REPLAY is not the SC-5.staff replay"; exit 2; }
KEY=$(cd $REPO && pnpm exec supabase status -o json --workdir $REPLAY 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);if(j.API_URL!=="http://127.0.0.1:62021")process.exit(3);process.stdout.write(j.PUBLISHABLE_KEY)})')
[[ -n $KEY ]] || { echo "no publishable key from the replay"; exit 3; }
mkdir -p $OUT
cd $MOBILE
echo "building from $(git -C $REPO rev-parse HEAD)"
pnpm exec expo prebuild --platform android --no-install --clean >/dev/null
sed -i '' 's|// extraPackagerArgs = \[\]|extraPackagerArgs = ["--reset-cache"]|' android/app/build.gradle
grep -q 'extraPackagerArgs = \["--reset-cache"\]' android/app/build.gradle
unset EXPO_PUBLIC_KIT_GALLERY EXPO_PUBLIC_TARGET_ESTIMATES
export EXPO_PUBLIC_GYM_PILOT=1
# The phone reaches the replay through `adb reverse tcp:62021 tcp:62021`, so its own 127.0.0.1:62021 is the host's replay.
export EXPO_PUBLIC_SUPABASE_URL=${BACKEND_URL:-http://127.0.0.1:62021}
# A journey build installs beside the owner's own builds, never over them: its own application id.
sed -i '' "s|applicationId 'com.fitlog.app'|applicationId 'com.fitlog.app.sc5s'|" android/app/build.gradle
grep -q "applicationId 'com.fitlog.app.sc5s'" android/app/build.gradle
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$KEY
sed -i '' 's|<application |<application android:usesCleartextTraffic="true" |' android/app/src/main/AndroidManifest.xml
grep -q usesCleartextTraffic android/app/src/main/AndroidManifest.xml
(cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
cp android/app/build/outputs/apk/release/app-release.apk $OUT/fitlog-sc5s-$VARIANT.apk
echo "$VARIANT: $(stat -f %z $OUT/fitlog-sc5s-$VARIANT.apk) bytes, sha256 $(shasum -a 256 $OUT/fitlog-sc5s-$VARIANT.apk | cut -d' ' -f1)"
cd $REPO && git checkout -- apps/mobile/package.json
