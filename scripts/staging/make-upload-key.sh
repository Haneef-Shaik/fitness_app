#!/usr/bin/env bash
# Creates the Play upload key once, with a password you type, and records where it is in .env.ops (git-ignored).
# The key lives outside the repository. Keep two backups of the file and the password (OW-4).
#   bash scripts/staging/make-upload-key.sh
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
env_file="${ENV_FILE:-$repo/.env.ops}"
store="${KEYSTORE:-$HOME/.fitlog/fitlog-upload.jks}"
alias_name=fitlog-upload
keytool="${KEYTOOL:-/opt/homebrew/opt/openjdk@17/bin/keytool}"

[ -f "$env_file" ] || { echo "Not found: $env_file" >&2; exit 1; }
[ -e "$store" ] && { echo "A key already exists at $store; nothing changed." >&2; exit 1; }

read -r -s -p "Choose a password for the key (6 or more characters): " first; echo
read -r -s -p "Type it again: " second; echo
[ "$first" = "$second" ] || { echo "The two did not match; nothing changed." >&2; exit 1; }
[ "${#first}" -ge 6 ] || { echo "Too short; nothing changed." >&2; exit 1; }

umask 077
mkdir -p "$(dirname "$store")"
STORE_PASSWORD="$first" "$keytool" -genkeypair -keystore "$store" -storetype PKCS12 -alias "$alias_name" \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=FitLog" \
  -storepass:env STORE_PASSWORD -keypass:env STORE_PASSWORD

rest="$(grep -v -E '^ANDROID_UPLOAD_(KEYSTORE_PATH|KEY_ALIAS|KEYSTORE_PASSWORD)=' "$env_file" || true)"
{
  printf '%s\n' "$rest"
  printf 'ANDROID_UPLOAD_KEYSTORE_PATH=%s\n' "$store"
  printf 'ANDROID_UPLOAD_KEY_ALIAS=%s\n' "$alias_name"
  printf 'ANDROID_UPLOAD_KEYSTORE_PASSWORD=%s\n' "$first"
} > "$env_file.new"
mv "$env_file.new" "$env_file"

echo "Done. Key: $store"
echo "Back up that file and the password in two places."
