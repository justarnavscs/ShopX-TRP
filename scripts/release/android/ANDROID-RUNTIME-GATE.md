# ShopX Android release checks (Solo and Team)

Run the commands below from this directory. This is a source-only test harness, not a release, build pipeline, or substitute for testing on real phones. It does not sign an APK, publish a package, read real shop data, or send staff invitations outside its synthetic fixture. Only use disposable test AVDs. CI should never install or erase anything on a developer's daily phone.

## Runner and candidate prerequisites

- Use GitHub's standard `ubuntu-24.04` hosted runner or an owner-controlled Linux runner with KVM. GitHub documents Android hardware acceleration on its hosted Linux runners. Use a dedicated English portrait Android emulator. API 33 with a root-capable **Google APIs image** is the documented fixture path below. Do not use a Google Play image for this trust fixture. Preserve the physical-device gate separately.
- Run Node.js 24, Python 3.11+, OpenSSL and official SDK tools: `platform-tools`, `emulator`, `build-tools;35.0.0`; for this test profile use `system-images;android-33;google_apis;x86_64`. Verify the emulator starts with hardware acceleration and capture the runner image/SDK versions for the release record. Use the official SDK and licenses; no third-party action is required.
- Choose the intended production ID per app and pin the owner's **public** signing certificate SHA-256. Sign privately, then run the following before exercising a release candidate. Keep passwords, private keys, caches, synthetic server logs, screenshots and test APKs private. An exact candidate SHA-256 recorded below is not the public certificate fingerprint.

```sh
export ANDROID_BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.0"
SHOPX_RELEASE_EDITION=team bash verify-release-apk.sh "$TEAM_ID" "$TEAM_CERT_SHA256" "$TEAM_APK"
SHOPX_RELEASE_EDITION=solo bash verify-release-apk.sh "$SOLO_ID" "$SOLO_CERT_SHA256" "$SOLO_APK"
```

When upgrading, also pass the previous release APK as the fourth argument to the static gate, and complete the exact same-signer in-place upgrade on a separate device with synthetic data. Do not call an old preview app or a static gate a production release.

## Team: isolated HTTPS checkout

Clone Team at the exact server commit being tested. Use fresh AVD state with a unique name, no snapshots, no real accounts, and no other attached devices. Create the temporary fixture root and server certificate on the host:

```sh
box=$(mktemp -d)
cert_file=$(bash create-team-fixture-tls.sh "$box/tls" | tail -1)
```

Start the **dedicated** Android 33 AVD with `-writable-system -no-snapshot`. Keep the fixture LAN private: the server binds only to loopback, and Android Emulator uses `10.0.2.2` to reach that loopback. Install only the **public** temporary CA in that disposable OS trust store. Never install this CA on a real phone or modify the release APK's certificate handling. Example for the dedicated emulator, with its emulator serial in `serial`:

```sh
case "$serial" in emulator-[0-9][0-9][0-9][0-9]) ;; *) exit 2 ;; esac
test "$(adb -s "$serial" shell getprop ro.kernel.qemu | tr -d '\r')" = 1
test "$(adb -s "$serial" shell getprop ro.build.version.sdk | tr -d '\r')" = 33
adb -s "$serial" root
adb -s "$serial" wait-for-device
adb -s "$serial" disable-verity
adb -s "$serial" reboot
adb -s "$serial" wait-for-device
# Wait for full boot before remounting.
until [ "$(adb -s "$serial" shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 1; done
adb -s "$serial" root
adb -s "$serial" wait-for-device
adb -s "$serial" remount
adb -s "$serial" push "$box/tls/$cert_file" "/system/etc/security/cacerts/$cert_file"
adb -s "$serial" shell chmod 644 "/system/etc/security/cacerts/$cert_file"
adb -s "$serial" shell restorecon "/system/etc/security/cacerts/$cert_file"
adb -s "$serial" reboot
adb -s "$serial" wait-for-device
until [ "$(adb -s "$serial" shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 1; done
```

Fail if system trust cannot be installed, if either HTTPS stack rejects the fixture, or if AVD boot exceeds the CI job timeout. Do not disable Android TLS checks or tell WebView to ignore certificate errors. Android 14+ changes the trust-store layout; this CA setup is for Android 33 only. Use a trusted test-server hostname or a supported trust fixture separately for newer emulator images.

With the same host and serial, run the fixture and smoke gate in one shell. The ready file is 0600, carries random synthetic credentials, and is deleted on host shutdown. Do not echo its contents. This is an exact APK install **without** automatically allowing test-only builds or replacing an existing install.

```sh
node team-fixture.mjs "$TEAM_CHECKOUT" "$box/tls" 18787 "$box/ready.json" &
fixture=$!
trap 'kill -TERM "$fixture" 2>/dev/null || true; wait "$fixture" 2>/dev/null || true; rm -rf "$box"' EXIT
for n in $(seq 1 50); do
  test ! -s "$box/ready.json" || break
  kill -0 "$fixture" || exit 1
  sleep .2
done
test -s "$box/ready.json"
SHOPX_DISPOSABLE_EMULATOR=1 python3 android-runtime-smoke.py team \
  --serial "$serial" --package "$TEAM_ID" --apk "$TEAM_APK" --sha256 "$TEAM_APK_SHA256" \
  --team-ready "$box/ready.json"
```

The test uses the actual native server-address form, staff sign-in and Team checkout. It accepts only when the same server's owner can read the new ₹10.25 receipt and stock has changed from 2 to 1, then the unchanged APK reconnects after process restart. The synthetic cashier is provisioned by the private fixture's real owner/invite/join endpoints. This is not a test of the email delivery path, a physical staff phone, or real banking.

## Solo: first launch and restart offline

Use a separate, fresh disposable emulator; put it in airplane mode and turn off both Wi-Fi and data. Give it no shop data. The script refuses to run if a route to an external IP is usable. Pass the exact candidate ID, APK and digest:

```sh
SHOPX_DISPOSABLE_EMULATOR=1 python3 android-runtime-smoke.py solo \
  --serial "$solo_serial" --package "$SOLO_ID" --apk "$SOLO_APK" --sha256 "$SOLO_APK_SHA256"
```

This gate checks first launch and process restart offline only. It does not claim native printing, camera permissions, document picker or cloud backups, upgrade, multi-device Wi-Fi, Play compliance, a live Team deployment, or protection from all failures. Run the physical release-device checklist for each applicable feature. Neither an emulator pass nor a preview is permission to publish a stable APK.

## Primary references

- [GitHub standard Linux runner Android acceleration](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
- [Android Emulator command options](https://developer.android.com/studio/run/emulator-commandline)
- [Android Emulator loopback addressing](https://developer.android.com/studio/run/emulator-networking-address)
- [Official AOSP emulator remount guidance](https://android.googlesource.com/platform/system/core/+/refs/heads/android13-mainline-adbd-release/fs_mgr/README.overlayfs.md)
- [Android system trust and network security configuration](https://developer.android.com/privacy-and-security/security-config)
- [App signing and same-signer updates](https://developer.android.com/studio/publish/app-signing)
