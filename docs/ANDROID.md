# Android app — build, install, sign, test

The Android app is a small native Kotlin shell (`android/`) around the same web
game that runs on https://mafia-game-bay.vercel.app, with a native bridge for the
things a WebView cannot do (device voice, share sheet, QR scanner, back button…).
Why it is built this way: [ANDROID_ARCHITECTURE.md](ANDROID_ARCHITECTURE.md).

|  | Debug build | Release build |
|---|---|---|
| Package | `com.lnuuv.mafia.debug` | `com.lnuuv.mafia` |
| Version | `1.0.0-debug` (code 1) | `1.0.0` (code 1) |
| Signed with | the debug key of the machine that built it | your release key (see [Signing](#release-signing)) |
| Installs next to the other | yes | yes |

Minimum Android 8.0 (API 26), target Android 16 (API 36). Permissions: Internet,
network state, camera (asked only when you scan a QR code), vibration.

## Requirements

- JDK 17 or newer (Android Studio's bundled JDK 21 works).
- Android SDK with platform 36 (Android Studio installs it; or `sdkmanager "platforms;android-36"`).
- `adb` (Android SDK Platform-Tools) to install on a phone.

Open the `android/` folder in Android Studio, or use the Gradle wrapper from a terminal.

## Build

```bash
cd android
./gradlew assembleDebug
```

The APK is `android/app/build/outputs/apk/debug/app-debug.apk`.

Checks (JVM unit tests and Android lint):

```bash
./gradlew testDebugUnitTest lintDebug
```

## Install on a phone over USB

1. On the phone: **Settings → About phone →** tap **Build number** 7 times, then
   **Settings → System → Developer options → USB debugging** on.
2. Connect the USB cable and check that exactly one device is listed:

   ```bash
   adb devices -l
   ```

   `unauthorized` means the phone is showing an **Allow USB debugging?** prompt:
   unlock the phone, tick *Always allow from this computer*, tap **Allow**.
   If several devices are listed, add `-s <serial>` to every `adb` command below.
3. Install (`-r` keeps the app's data when updating):

   ```bash
   adb install -r android/app/build/outputs/apk/debug/app-debug.apk
   ```

4. Check what is installed, then start it:

   ```bash
   adb shell dumpsys package com.lnuuv.mafia.debug | grep -E "versionName|versionCode"
   ```

   ```bash
   adb shell monkey -p com.lnuuv.mafia.debug 1
   ```

5. Logs while testing (app, bridge, narrator, scanner, the page's console in
   debug builds, crashes):

   ```bash
   adb logcat -s MafiaApp:V MafiaBridge:V MafiaNarrator:V MafiaScanner:V MafiaWeb:V AndroidRuntime:E
   ```

**If installation fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`**, a debug build
signed by another computer is already on the phone (every machine has its own
debug key). Android only replaces an app with one signed by the same key.
Uninstalling the old one deletes its data (open rooms on that phone), so it is
your call; to do it: `adb uninstall com.lnuuv.mafia.debug`, then install again.
The release package is separate and is never affected.

## Pointing the app at a local web server

By default every build loads the production site. To try web changes before
they are deployed, run the site on your computer and let the phone reach it
through the USB cable:

```bash
npm run dev
```

```bash
adb reverse tcp:3000 tcp:3000
```

```bash
cd android && ./gradlew assembleDebug -Pmafia.origin=http://localhost:3000
```

Plain `http` is accepted only for `localhost`, `127.0.0.1` and `10.0.2.2`, and
only in debug builds. Invitation links keep using the public host and are mapped
onto the local origin. Note that a local server uses whatever Supabase project
your `.env.local` points to: with the production credentials, the rooms you
create are real rows in the shared database (they expire after 48 hours).

## Release signing

No signing key is in the repository and none should ever be. Create your own
upload/release key once and **back it up** (a lost key means existing installs
can no longer be updated):

```bash
keytool -genkeypair -v -keystore ~/keys/mafia-release.jks -alias mafia -keyalg RSA -keysize 4096 -validity 10000
```

Then either create `android/keystore.properties` (git-ignored):

```properties
storeFile=/home/you/keys/mafia-release.jks
storePassword=…
keyAlias=mafia
keyPassword=…
```

or set `MAFIA_KEYSTORE_FILE`, `MAFIA_KEYSTORE_PASSWORD`, `MAFIA_KEY_ALIAS` and
`MAFIA_KEY_PASSWORD` in the environment (for CI). Build and verify:

```bash
cd android && ./gradlew assembleRelease
```

```bash
apksigner verify --print-certs app/build/outputs/apk/release/app-release.apk
```

Without signing configuration `assembleRelease` produces
`app-release-unsigned.apk`, which Android will not install.

Before each release, raise `versionCode` (and `versionName`) in
`android/app/build.gradle.kts`.

## Verified links (App Links)

Invitation and room links (`/j/…`, `/room/…`, `/join`) can open directly in the
app. Android verifies this against `https://mafia-game-bay.vercel.app/.well-known/assetlinks.json`,
which the website serves from `src/app/.well-known/assetlinks.json/route.ts`.
Until it lists your signing certificate it returns `[]` and links open in the
browser (the app still joins by code or QR).

1. Get the SHA-256 fingerprint of the release certificate:

   ```bash
   keytool -list -v -keystore ~/keys/mafia-release.jks -alias mafia | grep SHA256
   ```

2. In Vercel, add the environment variable `ANDROID_CERT_SHA256` with that value
   (comma-separate several during a key rotation; `ANDROID_DEBUG_CERT_SHA256`
   does the same for the debug package) and redeploy. Fingerprints are public
   values, not secrets.
3. On the phone, after installing the release build:

   ```bash
   adb shell pm verify-app-links --re-verify com.lnuuv.mafia
   ```

   ```bash
   adb shell pm get-app-links com.lnuuv.mafia
   ```

   The host should be listed as `verified`.

The route only exists once the web part of this work is merged and deployed.

## Web integration and its tests

The website detects the app through `window.MafiaNative` (see
`src/client/native.ts`); in a browser nothing changes. Web tests:

```bash
npm test && npm run typecheck && npm run lint
```

`android/e2e/bridge-e2e.mjs` drives a running build of the site in Chromium with
the app's real `bridge.js` and a mock of the native side, for both the website
(no bridge) and the app (bridge present), in English and Arabic. It needs
Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`):

```bash
npm run build && npx next start -p 3100
```

```bash
node android/e2e/bridge-e2e.mjs
```

Its room data (`room-fixture.json`) is produced by the real game engine; after
engine changes, regenerate it with `npx vitest run --config android/e2e/vitest.config.mts`.

## Launcher icon

Generated from `public/icons/icon-512.png` (adaptive icon plus the monochrome
layer used by Android 13+ themed icons):

```bash
node scripts/generate-android-icons.mjs
```

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| The narrator is silent in Arabic | The phone has no Arabic text-to-speech voice. Install one in the phone's text-to-speech settings (Google Speech Services → Arabic). Once the web part of this work is deployed, the game's **Settings** page detects this and its **Install a voice** button opens the system installer. |
| "Camera access was denied" when scanning | Camera permission was refused. The scanner offers **Open settings**; or type the room code. |
| "No connection" screen | The phone is offline or the site is unreachable; the app retries by itself when the network returns, or tap **Retry**. |
| Native features missing (silent narrator, no share sheet) on an old phone | The bridge needs a current **Android System WebView** (update it from the Play Store). Without it the game still works as a plain web page. |
| Back button leaves the app on the home screen | Intended: on Home, back moves the app to the background and keeps its state. |
