#!/bin/zsh
# MS-2 evidence: build the two Android release APKs from the current checkout.
#   gallery  EXPO_PUBLIC_KIT_GALLERY=1: the kit gallery replaces the first screen. No backend configured.
#   app      no gallery flag: the normal app. Points at the local Supabase stack as an emulator sees it
#            (http://10.0.2.2:55321) and, for this evidence build only, the generated (gitignored) AndroidManifest
#            gets usesCleartextTraffic="true", because a release build refuses plain-http calls and the local
#            stack has no TLS. Nothing under android/ is committed.
# usage: zsh build-apks.sh <out dir> [gallery] [app]    (needs JDK 17, the Android SDK, and the local stack up)
set -eu
OUT=$1
REPO=$(cd "$(dirname "$0")/../../.." && pwd)
MOBILE=$REPO/apps/mobile
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH=$JAVA_HOME/bin:$PATH
variants=(${@:2})
[[ ${#variants} -eq 0 ]] && variants=(gallery app)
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
    export EXPO_PUBLIC_SUPABASE_URL=http://10.0.2.2:55321
    export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(cd $REPO && pnpm exec supabase status -o json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).PUBLISHABLE_KEY))')
    sed -i '' 's|<application |<application android:usesCleartextTraffic="true" |' android/app/src/main/AndroidManifest.xml
    grep -q usesCleartextTraffic android/app/src/main/AndroidManifest.xml
  fi
  (cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a)
  cp android/app/build/outputs/apk/release/app-release.apk $OUT/fitlog-$variant.apk
  echo "$variant: $(stat -f %z $OUT/fitlog-$variant.apk) bytes, sha256 $(shasum -a 256 $OUT/fitlog-$variant.apk | cut -d' ' -f1)"
}
for v in $variants; do build $v; done
