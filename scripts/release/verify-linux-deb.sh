#!/bin/sh
# SPDX-License-Identifier: MIT OR Apache-2.0
# Inspect a DEB without installing it. Supply a trusted SHA-256 from the build job.
set -eu
fail(){ printf 'DEB gate: %s\n' "$*" >&2; exit 1; }
[ "$#" -eq 5 ] || fail 'Usage: verify-linux-deb.sh DEB SHA256 PACKAGE SEMVER ARCH'
deb=$1 sha=$2 package=$3 version=$4 arch=$5
[ -f "$deb" ] || fail 'Package missing'
case "$deb" in /*) ;; *) deb="$PWD/$deb";; esac
case "$package" in shopx-trp|shopx-trp-solo) ;; *) fail 'Not a stable ShopX Solo package ID';; esac
printf '%s\n' "$version" | LC_ALL=C grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' ||
  fail 'Stable version must be MAJOR.MINOR.PATCH'
case "$arch" in amd64|arm64) ;; *) fail 'Unsupported arch';; esac
printf '%s\n' "$sha" | LC_ALL=C grep -Eq '^[0-9a-f]{64}$' || fail 'Expected lowercase SHA-256'
actual=$(sha256sum -- "$deb")
[ "${actual%% *}" = "$sha" ] || fail 'Artifact checksum mismatch'
assert_field(){
  [ "$(dpkg-deb --field "$deb" "$1")" = "$2" ] || fail "Unexpected $1"
}
assert_field Package "$package"
assert_field Version "$version"
assert_field Architecture "$arch"

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' 0
trap 'exit 1' HUP INT TERM
dpkg-deb --control "$deb" "$tmp/control"
for hook in preinst postinst prerm postrm; do
  [ ! -e "$tmp/control/$hook" ] || fail "Unexpected privileged maintainer hook: $hook"
done
LC_ALL=C dpkg-deb --contents "$deb" > "$tmp/contents"
# Validate archive metadata, not the ownership after unprivileged extraction.
LC_ALL=C awk -v helper="./usr/lib/$package/chrome-sandbox" '
  $6 == helper { count++; if ($1 != "-rwsr-xr-x" || $2 != "root/root" || NF != 6) bad=1 }
  $6 != helper && ($1 ~ /[sS]/) { bad=1 }
  END { exit !(count == 1 && !bad) }
' "$tmp/contents" || fail 'Sandbox helper archive ownership or mode is unsafe; unexpected privileged file'
dpkg-deb -x "$deb" "$tmp/root"
launcher=$(realpath -e -- "$tmp/root/usr/bin/$package") || fail 'No installed launcher'
case "$launcher" in "$tmp/root/"*) ;; *) fail 'Launcher escapes installed package';; esac
[ -f "$launcher" ] && [ -x "$launcher" ] || fail 'Installed launcher is not an executable file'
desktop="$tmp/root/usr/share/applications/$package.desktop"
[ -f "$desktop" ] || fail 'Desktop catalog entry missing'
LC_ALL=C grep -Fqx -- "Exec=$package" "$desktop" || fail 'Desktop catalog entry must use the packaged launcher'
printf 'Validated DEB metadata and files: %s %s (%s), %s\n' "$package" "$version" "$arch" "$sha"
