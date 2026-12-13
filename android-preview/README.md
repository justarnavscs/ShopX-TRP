# ShopX TRP Solo Android preview

This wrapper runs the bundled Solo workspace on Android 8+ at a reserved local HTTPS origin. Company records stay in the app's WebView profile. App updates with the same package ID and signing key are designed to keep that profile; clearing app storage or uninstalling removes it. The preview is not a production or store release.

Use **Settings → Encrypted device backups** to save or open a password-protected file. Android asks you to pick the location. Pick a local folder or Google Drive if Android already exposes it. ShopX does not connect to Google or store Google credentials in the APK. It uses no network or broad storage permissions. The preview limits encrypted documents to 2 MB; use the browser for a larger company. Test file selection and recovery with sample records before using real data. Native document-provider behavior and camera or printer workflows are not guaranteed by the Chromium simulation.

## Build

Use JDK 21, Android API 35 and compatible Android build-tools. Run `npm ci --ignore-scripts` and `npm run build:release` from the repository root before building. Set `JAVA_HOME`, `BT` (build-tools directory), and `ANDROID_JAR`. Supply `PREVIEW_KEYSTORE`, `PREVIEW_KEY_ALIAS` and `PREVIEW_KEY_PASSWORD_FILE` using existing private signing material stored outside this repository. Do not commit or share a signing key or password. Run `./android-preview/build-preview.sh` on Linux. The output is a signed test APK under `android-preview/out/`.

`node test/android-picker-simulated.mjs` exercises the web half using an emulated message port. It does not replace a physical Android install, same-key upgrade, or document-provider test.
