#!/bin/sh
# SPDX-License-Identifier: MIT OR Apache-2.0
# Create a private Linux candidate. This script does not sign, install or publish it.
set -eu
fail(){ printf 'ShopX DEB build: %s\n' "$*" >&2; exit 1; }
[ "$#" -eq 3 ] || fail 'Usage: build-deb.sh MAJOR.MINOR.PATCH ELECTRON_ZIP ABSOLUTE_OUTPUT_DEB'
version="$1"; runtime_zip="$2"; output="$3"
printf '%s\n' "$version" | LC_ALL=C grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' ||
  fail 'Stable version must be MAJOR.MINOR.PATCH'
case "$runtime_zip" in /*) ;; *) runtime_zip="$PWD/$runtime_zip";; esac
case "$output" in /*.deb) ;; *) fail 'Output must be an absolute .deb path';; esac
[ ! -e "$output" ] && [ ! -L "$output" ] || fail 'Output already exists'
[ -f "$runtime_zip" ] || fail 'Electron ZIP missing'
electron_version=45.7.0
# Official Electron v45.7.0 release SHA-256 for the Linux x64 zip.
# See https://github.com/electron/electron/releases/tag/v45.7.0
electron_sha=12d485d751fd7b301898d7186704f8826e639d9d246be12edc7f3bb0090e768d
sha=$(sha256sum -- "$runtime_zip"); [ "${sha%% *}" = "$electron_sha" ] || fail 'Electron ZIP checksum mismatch'
[ "$(dpkg --print-architecture)" = amd64 ] || fail 'This recipe currently supports only Debian amd64'
# Explicitly break here rather than quietly generating a package from stale web assets.
root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd -P)
case "$output" in "$root/"*) fail 'Write the package outside the checkout';; esac
(cd "$root"; node stamp.mjs --check)
source_commit=$(git -C "$root" rev-parse HEAD) || fail 'A source checkout is required for build provenance'
git -C "$root" diff --exit-code HEAD -- dist packaging/desktop packaging/linux >/dev/null || fail 'Checked-in web assets have been modified'
[ -z "$(git -C "$root" status --porcelain=v1 --untracked-files=all -- dist packaging/desktop packaging/linux)" ] ||
  fail 'Unexpected web assets in checkout'
created_at=$(git -C "$root" show -s --format=%ct HEAD)
export SOURCE_DATE_EPOCH="$created_at"
umask 022
outdir=$(dirname -- "$output")
stage_tmp=$(mktemp -d "$outdir/.shopx-build.XXXXXX")
trap 'rm -rf -- "$stage_tmp"' 0
trap 'exit 1' HUP INT TERM
stage="$stage_tmp/deb"
package=shopx-trp-solo
runtime="$stage/usr/lib/$package"
app="$runtime/resources/app"
mkdir -p "$runtime" "$stage/DEBIAN" "$stage/usr/bin" "$stage/usr/share/applications" \
  "$stage/usr/share/icons/hicolor/512x512/apps" "$stage/usr/share/doc/$package"
unzip -q "$runtime_zip" -d "$runtime"
[ "$(cat "$runtime/version")" = "$electron_version" ] || fail 'Wrong bundled Electron version'
[ -x "$runtime/electron" ] || fail 'Bundled runtime is not executable'
# Chromium's pinned upstream helper needs root ownership and mode 4755 in the
# installed DEB. Set archive mode only; dpkg-deb --root-owner-group supplies
# root ownership. No privileged maintainer hooks or sandbox bypasses.
helper="$runtime/chrome-sandbox"
[ -f "$helper" ] && [ ! -L "$helper" ] && [ -x "$helper" ] || fail 'Bundled sandbox helper is missing or unsafe'
chmod 4755 "$helper"
rm -f -- "$runtime/resources/default_app.asar"
mkdir -p "$app/dist"
cp "$root/packaging/desktop/main.cjs" "$app/main.cjs"
cp -R "$root/dist/." "$app/dist/"
printf '{"name":"%s","version":"%s","private":true,"main":"main.cjs"}\n' "$package" "$version" > "$app/package.json"
cp "$root/LICENSE" "$stage/usr/share/doc/$package/copyright"
cp "$root/dist/icon-512.png" "$stage/usr/share/icons/hicolor/512x512/apps/$package.png"
cat > "$runtime/launch-shopx" <<'APP'
#!/bin/sh
set -eu
unset ELECTRON_RUN_AS_NODE NODE_OPTIONS
self=$(readlink -f -- "$0")
exec "$(dirname -- "$self")/electron" "$@"
APP
chmod 755 "$runtime/launch-shopx"
ln -s "../lib/$package/launch-shopx" "$stage/usr/bin/$package"
cat > "$stage/usr/share/applications/$package.desktop" <<DESKTOP
[Desktop Entry]
Version=1.0
Name=ShopX TRP Solo
Exec=$package
Icon=$package
Type=Application
Categories=Office;
Terminal=false
DESKTOP
cat > "$stage/DEBIAN/control" <<CONTROL
Package: $package
Version: $version
Architecture: amd64
Maintainer: ShopX TRP maintainers <220994350+justarnavscs@users.noreply.github.com>
Section: utils
Priority: optional
Depends: libnss3, libatk1.0-0 (>= 2.24), libatk-bridge2.0-0, libdbus-1-3, libdrm2, libxkbcommon0, libx11-6, libxcomposite1, libxdamage1, libxext6, libxfixes3, libxrandr2, libxshmfence1, libgtk-3-0t64 | libgtk-3-0, libgbm1, libasound2t64 | libasound2, libcups2t64 | libcups2
Description: Local retail POS, inventory and bookkeeping
 ShopX TRP Solo stores company records in the local desktop profile.
CONTROL
printf 'source=%s\nelectron=%s\nelectron_sha256=%s\n' "$source_commit" "$electron_version" "$electron_sha" \
  > "$stage/usr/share/doc/$package/build-info"
# Use coherent archive timestamps to make identical build inputs reproducible.
find "$stage" -exec touch -h -d "@$SOURCE_DATE_EPOCH" {} +
dpkg-deb --root-owner-group -Zxz -z3 --threads-max=2 --build "$stage" "$stage_tmp/candidate.deb"
sha=$(sha256sum -- "$stage_tmp/candidate.deb")
printf 'Private candidate SHA-256 %s\n' "${sha%% *}"
# Link rather than overwrite if another build writes the same output concurrently.
ln -- "$stage_tmp/candidate.deb" "$output"
