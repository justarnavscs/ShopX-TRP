# Linux release verification · ShopX TRP Solo

Run this on a disposable desktop VM for each supported Linux architecture and oldest
supported distribution. The installed desktop test assumes the packaged Electron
application uses a secure, fixed `shopx-app://desk` origin. It requires a working
Linux display and normal sandbox support. Do not disable the Chromium sandbox or use
the hosted web app to get the gate to pass.

## 1. Build, verify and install the artifacts

For the repeatable Debian amd64 build, fetch the official
[Electron v45.7.0 Linux x64 ZIP](https://github.com/electron/electron/releases/tag/v45.7.0).
The builder pins the exact upstream SHA-256 and checks that the commit's web
assets are current and unmodified. Use Node 24, Git, unzip and dpkg-deb 1.22.12
or newer on a Debian Linux amd64 build runner.

```sh
sh packaging/linux/build-deb.sh "$VERSION" "$ELECTRON_ZIP" "$DEB"
```

The shared Electron shell is in `packaging/desktop/main.cjs`. This Linux recipe
emits a candidate, not a signed or approved release. It does not
build an AppImage. The native shell does not grant camera permissions or modify
browser profile data from the web app. Transfer existing books using encrypted
backup. Camera and actual OS printer behavior need separate release work.

Obtain SHA-256 from the trusted build run, not from an untrusted mirror.
For the DEB, verify package name, stable version, architecture, shipped desktop
entry and absence of privileged maintainer scripts:

```sh
sh scripts/release/verify-linux-deb.sh "$DEB" "$DEB_SHA256" shopx-trp-solo "$VERSION" amd64
```

In the VM only, use the distribution package manager to install that exact DEB.
Verify that the launcher appears in the desktop menu and works under a clean,
unprivileged account. The VM should not have Node installed system-wide; run the
test harness using a separate project-local Node 24 distribution. For the
AppImage, independently match its trusted checksum and launch the file directly
using native FUSE. Do not substitute its unpacked files.

## 2. Run the native checkout smoke test

Disable the VM’s external network before launching the app, after installing the
dependencies, to confirm a fully offline boot. In the source checkout of the candidate's exact commit, use the locked
Playwright test dependency (`npm ci --ignore-scripts`). The hosted DEB workflow also repeats the smoke test from a cold profile inside a separate Linux network namespace containing only loopback, with no IPv4 or IPv6 default route. This does not replace the physical-device drill. The test will execute
the bundled desktop runtime and create/delete an isolated synthetic profile;
it does not read another user's browser profile, create real books or issue
payment requests.

```sh
node scripts/release/test-installed-linux-solo.mjs deb /usr/bin/shopx-trp-solo shopx-app://desk "$VERSION"
node scripts/release/test-installed-linux-solo.mjs appimage "$APPIMAGE_ABSOLUTE_PATH" shopx-app://desk "$VERSION"
```

The smoke test also exports an encrypted backup through the installed UI, restores into a separate new profile, rejects a wrong passphrase without changing the new company, then checks exact workspace records after a restart. The test supplies only the native save-dialog path. Pass means the actual launcher started, browser access to Node was absent, the
app was on the expected local origin, checkout generated a ₹25.00 receipt while
offline, and both the transaction and stock change persisted on restart. A
metadata pass, a partial application launch, or a pass using an unpacked
AppImage never replaces this result.

## 3. Finish the platform release

Separately verify an in-place upgrade from the previous supported build, plus
uninstall behavior, encrypted backup export/restore, printing and any advertised
camera support. Use only synthetic company records. Publish the resulting native
artifacts, checksums, provenance and compatibility notes only after matching
platform checks pass. This is not a build workflow, a signature, a private
preview distribution step, or approval to publish a release.
