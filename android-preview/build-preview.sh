#!/usr/bin/env bash
# SPDX-License-Identifier: MIT OR Apache-2.0
set -euo pipefail
: "${JAVA_HOME:?JDK 21}" "${BT:?official Android build-tools directory}" "${ANDROID_JAR:?official API 35 android.jar}" "${PREVIEW_KEYSTORE:?external private signing key}" "${PREVIEW_KEY_ALIAS:?signing alias}" "${PREVIEW_KEY_PASSWORD_FILE:?external restricted password file}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/.." && pwd)"
for key_path in "$PREVIEW_KEYSTORE" "$PREVIEW_KEY_PASSWORD_FILE"; do
  resolved="$(realpath -- "$key_path")"
  case "$resolved" in "$repo"|"$repo/"*) echo 'Keep signing material outside the checkout.' >&2; exit 1;; esac
done
node "$repo/stamp.mjs" --check
umask 077
mkdir -p "$here/out"
work="$(mktemp -d "$here/out/build.XXXXXX")"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work"/{objects,dex,assets,res/mipmap-xxxhdpi}
cp -R "$repo/dist" "$work/assets/web"
cp "$repo/dist/icon-512.png" "$work/res/mipmap-xxxhdpi/shopx_icon.png"
export PATH="$JAVA_HOME/bin:$PATH"
javac --release 8 -classpath "$ANDROID_JAR" -d "$work/objects" "$here/src/me/arnite/shopx/solo/preview/MainActivity.java"
jar cf "$work/classes.jar" -C "$work/objects" .
"$BT/d8" --lib "$ANDROID_JAR" --min-api 26 --release --output "$work/dex" "$work/classes.jar"
"$BT/aapt2" compile --dir "$work/res" -o "$work/resources.zip"
"$BT/aapt2" link -o "$work/unsigned.apk" -I "$ANDROID_JAR" --manifest "$here/AndroidManifest.xml" -A "$work/assets" -0 wasm "$work/resources.zip"
(cd "$work/dex" && zip -X -q "$work/unsigned.apk" classes.dex)
"$BT/zipalign" -P 16 -f 4 "$work/unsigned.apk" "$work/aligned.apk"
"$BT/apksigner" sign --ks "$PREVIEW_KEYSTORE" --ks-key-alias "$PREVIEW_KEY_ALIAS" --ks-pass "file:$PREVIEW_KEY_PASSWORD_FILE" --v4-signing-enabled false --out "$work/candidate.apk" "$work/aligned.apk"
"$BT/apksigner" verify --verbose --min-sdk-version 26 "$work/candidate.apk"
"$BT/zipalign" -c -P 16 4 "$work/candidate.apk"
mv "$work/candidate.apk" "$here/out/ShopX-TRP-Solo-Android-Preview.apk"
