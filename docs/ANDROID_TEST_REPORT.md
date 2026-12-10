# Android app — test report

Branch `feature/android-app`. Status words mean exactly this:
**Passed**: run and succeeded · **Failed**: run and did not succeed ·
**Not tested**: not run · **Blocked**: could not be run in the environment available.

Nothing below was tested on a phone or emulator: the build machine had no USB
device attached and cannot run an emulator. Every "Passed" is an automated check
on the build machine.

## Summary

| Area | Result |
|---|---|
| Android build (debug APK, R8-minified release APK) | Passed |
| Android JVM unit tests | Passed, 17/17 |
| Android lint | Passed, 0 errors / 0 warnings |
| APK inspection and secret scan | Passed |
| Website unit tests (Vitest) | Passed, 93/93 |
| Website typecheck, lint, production build | Passed |
| Website + bridge end-to-end (Chromium) | Passed, 31/31 |
| `/.well-known/assetlinks.json` | Passed |
| On a physical phone (17 checks) | Blocked |
| Failed checks | None outstanding (7 defects found and fixed, see below) |

## Automated checks

### Android

| Check | Command | Result |
|---|---|---|
| Unit tests: bridge protocol (7), link routing (5), trusted origin (4), language cookie (1) | `./gradlew testDebugUnitTest` | Passed 17/17 |
| Lint | `./gradlew lintDebug` | Passed, no issues (2 `MergeRootFrame` suppressions, justified in the layouts) |
| Debug APK | `./gradlew assembleDebug` | Passed: `com.lnuuv.mafia.debug`, 1.0.0-debug (code 1), 8.4 MB |
| Release APK, minified | `./gradlew assembleRelease` | Passed: `com.lnuuv.mafia`, 1.0.0 (code 1), 1.4 MB, unsigned (no release key, by design) |
| Manifest | `aapt2 dump` | Passed: minSdk 26, target 36; permissions INTERNET, ACCESS_NETWORK_STATE, CAMERA, VIBRATE; only `MainActivity` exported (plus AndroidX ProfileInstaller, guarded by the system-only DUMP permission); `allowBackup=false`; release not debuggable; App Links filter `autoVerify` for `/j/`, `/room/`, `/join` |
| Secret scan of both APKs | grep for service-role / secret keys, server key, private keys, JWTs, Google API keys | Passed: none found; no Supabase reference at all |
| Signature | `apksigner verify` | Passed (debug key, APK Signature Scheme v2) |

### Website

| Check | Command | Result |
|---|---|---|
| Unit tests, including new `assetlinks` and `native` tests | `npm test` | Passed 93/93 |
| Typecheck | `npm run typecheck` | Passed |
| Lint | `npm run lint` | Passed |
| Production build | `npm run build` | Passed; `/.well-known/assetlinks.json` registered |
| Asset links | `curl` against `next start` | Passed: `[]` by default; with `ANDROID_CERT_SHA256` set → statement for `com.lnuuv.mafia`; malformed values dropped; HTTP 200 `application/json` with no redirect |

### End-to-end: website and Android bridge (`android/e2e/bridge-e2e.mjs`)

Chromium, production build of the site, the app's real `bridge.js`, and a mock
of the native side that records every message. Room data comes from the real
game engine. This verifies the web half of every native feature and the
website's unchanged behaviour; it does not run the Kotlin code.

| # | Check | Result |
|---|---|---|
| W1–W4 | Website without the app: no bridge, web QR scanner opens, no app-only hints, in-game room renders, offline strip shown, no page errors | Passed |
| A1 | Bridge present, frozen, handshake sent | Passed |
| A2–A3 | Settings: missing voice explained → system voice installer; hint clears when the voice is installed | Passed |
| A4 | Narrator test → native text-to-speech request (English) | Passed |
| A5 | Vibration test → native vibration `[180, 90, 180]` | Passed |
| A6 | Back on a plain page → app's own fallback (page declares it manages back) | Passed |
| A7 | Share sheet, keep-awake on/off, stop speech | Passed |
| A8, A20, A22 | No page errors | Passed |
| A9–A12, A23 | Join: native scanner used; camera denied explained; closing the scanner changes nothing; a room QR opens the room; a QR for another site is rejected; phone without camera explained | Passed |
| A13 | In-game room renders, screen kept awake | Passed |
| A14–A15 | In game, back asks before leaving; back again closes the question and stays | Passed |
| A16 | Returning from the background refetches the game | Passed |
| A17 | Offline: only the app's banner (no duplicate) | Passed |
| A18 | Confirming goes Home without leaving the room (no request sent) | Passed |
| A19 | Back on Home is left to the app (moves to the background) | Passed |
| A21 | Lobby: back goes Home directly | Passed |
| R1–R4 | Arabic: right-to-left page, Arabic voice hint, Arabic narration (`lang=ar`), Arabic leave question | Passed |

## Defects found and fixed during testing

| # | Defect | Found by | Fix |
|---|---|---|---|
| 1 | Crash risk on Android 8.0–9: the scanner's haptic tick used an Android 10 API | Lint (NewApi) | Version check, plain short vibration before Android 10 |
| 2 | Theme used an Android 8.1 attribute on Android 8.0 | Lint (NewApi) | Removed; edge-to-edge sets the bar style |
| 3 | Narrator could stay silent: the speech polyfill was skipped when the WebView exposes a non-working `speechSynthesis` | E2E A4 | The app always routes speech to Android text-to-speech |
| 4 | Speech from a previous page could continue after navigating | E2E A7 | `cancel()` always stops native speech; the app stops speech when a new page loads |
| 5 | A back press right after leaving a room was swallowed (URL changes before the room screen unmounts) | E2E A19 | The room's handler only acts while the URL is a room |
| 6 | No themed (monochrome) icon on Android 13+ | Lint | Monochrome layer generated from the emblem |
| 7 | Two "connection lost" banners in the app | Review, then E2E A17 | The page hides its strip while the app shows its banner |

## Physical phone — Blocked

The work ran in a cloud build machine. The phone is connected to the owner's
laptop, which was not connected to this session, so `adb` could not see it.

| Item | Result |
|---|---|
| Device detected (`adb devices -l`) | Blocked: laptop not connected |
| USB debugging authorised | Not tested |
| Android version | Unknown |
| Installation | Not tested |
| Package ID | `com.lnuuv.mafia.debug` (read from the built APK) |
| Installed version | None; the APK is 1.0.0-debug, version code 1 |
| APK location | `android/app/build/outputs/apk/debug/app-debug.apk` after `./gradlew assembleDebug` |
| Launched on the phone | Not tested |

| # | Requested check | On the phone | Covered meanwhile by |
|---|---|---|---|
| 1 | Installation and startup | Blocked | APK build and manifest inspection |
| 2 | Home page and navigation | Blocked | E2E (join → room → Home) |
| 3 | Creating a game room | Blocked | Production API smoke test (server side) |
| 4 | Joining an existing room | Blocked | E2E A11, production API smoke test |
| 5 | Arabic RTL | Blocked | E2E R1–R4 |
| 6 | English LTR | Blocked | E2E A1–A23 |
| 7 | Screen scaling and touch | Blocked | — |
| 8 | Back button | Blocked | E2E A6, A14–A15, A18–A19, A21 (web half); native fallback not run |
| 9 | Keyboard | Blocked | — |
| 10 | Camera permission and QR scanning | Blocked | E2E A9–A12, A23 (web half); CameraX scanner not run |
| 11 | Audio | Blocked | E2E A4, R2 (request reaches the bridge); no sound heard |
| 12 | Vibration | Blocked | E2E A5 (request reaches the bridge) |
| 13 | Background and reopen | Blocked | E2E A16 (web half) |
| 14 | Network loss and reconnection | Blocked | E2E A17, W3 (web half); native offline screen not run |
| 15 | Session restoration | Blocked | — |
| 16 | Multiplayer with web users | Blocked | Same backend and rooms by design; not exercised across devices |
| 17 | Stability | Blocked | — |

### Also not tested

- Kotlin behaviour inside a real WebView: bridge injection, native text-to-speech
  output, CameraX scanning, file chooser, splash, insets and keyboard, process-death
  restore, renderer-crash recovery.
- App Links verification (needs a release key and `ANDROID_CERT_SHA256` on a deployed site).
- A signed release install (no release key exists, by design).
- The web changes on the live site: they are on this branch only, not deployed.

## To finish on the phone

With the laptop connected (or in a Claude session on the laptop), follow
[ANDROID.md → Install on a phone over USB](ANDROID.md#install-on-a-phone-over-usb),
then run checks 1–17 above while watching
`adb logcat -s MafiaApp:V MafiaBridge:V MafiaNarrator:V MafiaScanner:V MafiaWeb:V AndroidRuntime:E`.
Until the web part is deployed, the app runs against today's production site:
narration, sharing, vibration and keep-awake work through the bridge's
polyfills, and the back button uses the app's own prompt in rooms. The in-page
extras (native scanner on the join page, voice hint, dialogs closing on back,
the in-page leave question, resume refresh) need the deployed web changes. Testing them
first needs the site from this branch, e.g. a local server as described in
[ANDROID.md → Pointing the app at a local web server](ANDROID.md#pointing-the-app-at-a-local-web-server).
