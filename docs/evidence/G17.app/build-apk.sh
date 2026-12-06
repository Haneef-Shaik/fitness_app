#!/bin/zsh
# G17.app evidence (derived from docs/evidence/MS-2/build-apks.sh): build the app APK against the G17.app replay (default http://10.0.2.2:59021, or BACKEND_URL).
#   gallery  EXPO_PUBLIC_KIT_GALLERY=1: the kit gallery replaces the first screen. No backend configured.
#   app      no gallery flag: the normal app, a RELEASE build (assembleRelease), not a debug build. Points at the
#            local Supabase stack as an emulator sees it (http://10.0.2.2:59021) or at BACKEND_URL, and, for this evidence build only, the generated (gitignored) AndroidManifest
#            gets usesCleartextTraffic="true", because a release build refuses plain-http calls and the local
#            stack has no TLS. Nothing under android/ is committed.
# usage: REPLAY_DIR=<replay dir> [BACKEND_URL=http://<host>:59021] zsh build-apk.sh <out dir>
#        (needs JDK 17, the Android SDK and the replay up; BACKEND_URL defaults to the emulator's host alias 10.0.2.2.
#        Only http://10.0.2.2:59021 was run. A LAN address for a real phone is untested; the manifest flag below allows
#        plain http to any host, so cleartext is not what would stop it, reachability is.)
set -eu
OUT=$1
REPO=$(cd "$(dirname "$0")/../../.." && pwd)
MOBILE=$REPO/apps/mobile
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH=$JAVA_HOME/bin:$PATH
variants=(app)
mkdir -p $OUT
cd $MOBILE
echo "building from $(git -C $REPO rev-parse HEAD)"

build() {
  variant=$1
  pnpm exec expo prebuild --platform android --no-install --clean >/dev/null
  # Metro keys its transform cache on the gallery flag only, not on other EXPO_PUBLIC_ values: start each build cold.
  sed -i '' 's|// extraPackagerArgs = \[\]|extraPackagerArgs = ["--reset-cache"]|' android/app/build.gradle
  grep -q 'extraPackagerArgs = \["--reset-cache"\]' android/app/build.gradle
  if [[ $variant == gallery ]]; then
    export EXPO_PUBLIC_KIT_GALLERY=1
    unset EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  else
    unset EXPO_PUBLIC_KIT_GALLERY
    export EXPO_PUBLIC_SUPABASE_URL=${BACKEND_URL:-http://10.0.2.2:59021}
    export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(cd $REPO && pnpm exec supabase status -o json --workdir $REPLAY_DIR 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).PUBLISHABLE_KEY))')
    sed -i '' 's|<application |<application android:usesCleartextTraffic="true" |' android/app/src/main/AndroidManifest.xml
    grep -q usesCleartextTraffic android/app/src/main/AndroidManifest.xml
  fi
  (cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
  cp android/app/build/outputs/apk/release/app-release.apk $OUT/fitlog-$variant.apk
  echo "$variant: $(stat -f %z $OUT/fitlog-$variant.apk) bytes, sha256 $(shasum -a 256 $OUT/fitlog-$variant.apk | cut -d' ' -f1)"
}
for v in $variants; do build $v; done
