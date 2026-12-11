# Android app: architecture decision

Status: accepted · Branch: `feature/android-app`

> **Update (2026-12):** the website no longer uses text-to-speech. The narrator plays recorded voices (see ARCHITECTURE.md, Narration), so the app's native TTS (`device/Narrator.kt`, the `tts.*` bridge messages and the `speechSynthesis` polyfill in `bridge.js`) is never called. It can be removed in the next APK build.

## Context (verified against the real project)

| Fact | Evidence | Consequence |
|---|---|---|
| The UI is Next.js 16 App Router with **server components** that read the `NEXT_LOCALE` cookie (`getLocale`, `getTranslations`), a `redirect()` in `/room/[code]`, and dynamic routes without `generateStaticParams`. | `src/app/**/page.tsx`, `src/i18n/request.ts` | `output: 'export'` would break i18n, routing and every page that is not a client component. A static bundle means rewriting the pages as client pages. |
| All game logic and every secret live behind the Next.js API (`src/server`, `server-only`). Clients never talk to tables. | `src/server/*`, RLS `server_only` on every table | The Android client must use the same `/api/*` routes. A second backend would duplicate the security model. |
| Identity is an **httpOnly, SameSite=Lax cookie per room** (`mf_<CODE>`), and state-changing requests are rejected when `Origin` ≠ host. | `src/server/session.ts`, `src/server/http.ts` | A client served from another origin (`https://localhost`, `capacitor://`) needs CORS, a non-cookie token and relaxed origin checks: a second auth path to secure and maintain. Same-origin pages need **no backend change**. |
| Realtime carries only payload-free `sync` pings; data is always refetched over HTTPS. | `src/client/realtime.ts` | No mobile-specific realtime work beyond reconnect and refetch on resume. |
| Production has **server TTS off** (`/api/tts` → `available:false`), so the narrator uses the device voice. | live check | In an Android WebView there is **no working `speechSynthesis`** (MDN compat data: `webview_android: false`; some WebView versions expose the object but it has no voices and never speaks). A plain wrapper would have a silent narrator. |
| `navigator.share` does not exist in Android WebView. | MDN compat data | The invite "Share" button disappears in a plain wrapper. |
| The QR scanner uses `getUserMedia` + BarcodeDetector/jsQR. | `src/components/QrScanner.tsx` | In a WebView this works only if the app grants camera access; a native scanner is more reliable. |
| Clip upload uses `<input type="file">`. | `src/components/lobby/ClipManager.tsx` | A WebView does nothing on file inputs unless the app implements a file chooser. |
| The game cannot be played offline: even pass-and-play state is server-authoritative. | `src/server/game-service.ts` | Bundling the UI would not make the game work offline; it would only change how the "no connection" screen is drawn. |

## Options evaluated

| Option | Reuse of UI / logic | Android UX | Backend impact | Maintenance | Verdict |
|---|---|---|---|---|---|
| **1. Capacitor, bundled static export** | Engine reusable; every server page must be rewritten as client pages | Good (plugins) | CORS + token auth + origin rules: a second security path | Two release trains (APK and site) can drift apart on API versions | ✗ Breaks the App Router architecture and the cookie security model |
| **1b. Capacitor with `server.url` (remote site)** | Full | Good | None | Capacitor documents `server.url` as a live-reload setting "not intended for use in production"; its bridge is not origin-restricted by default | ✗ Same result as option 5 but against the framework's intended use |
| **2. React Native / Expo** | Engine types only; ~5 000 lines of TSX, Tailwind styling and i18n rebuilt | Native | None (RN fetch has no Origin header and keeps cookies) | Every game feature implemented twice, forever | ✗ Cost far exceeds the benefit; high risk of rule drift between clients |
| **3. Kotlin + Jetpack Compose UI** | None (UI and i18n rebuilt in Kotlin) | Best | None | Same duplication as RN, in a second language | ✗ Same reasons, larger rewrite |
| **4. Trusted Web Activity** | Full | Chrome's engine; but no native bridge, no control of the back button, URL bar unless Digital Asset Links verify, depends on the user's browser supporting TWA | `assetlinks.json` only | Low | ✗ Cannot provide native QR, TTS fallback control, back-button protection or reliable session handling |
| **5. Native Kotlin shell + existing web UI served from Vercel + origin-restricted native bridge** | **Full**: same pages, same API, same cookies | Native splash, system bars, insets, keyboard, back handling, offline screen, file chooser, camera permission, deep links, native TTS, share sheet, haptics, keep-awake, native QR scanner | **None required** (optional `assetlinks.json` for verified links) | One web codebase; the app picks up web releases immediately; the native layer is small and stable | **✓ Chosen** |

## Decision

A **small native Android application (Kotlin, AndroidX)** hosts the existing web UI from the production origin in a hardened `WebView` and adds a **native capability bridge** that only the trusted origin can use.

```
┌──────────── Android app (com.lnuuv.mafia) ─────────────┐
│ MainActivity                                          │
│  ├─ WebView ──────────── https://mafia-game-bay.vercel.app (same pages, same /api, same cookies)
│  │   └─ bridge.js (document-start, trusted origin only)│
│  │        window.MafiaNative · speechSynthesis → native TTS · navigator.share polyfill
│  ├─ WebMessageListener "MafiaNativeBridge" (trusted origin, main frame only)
│  ├─ Native TTS · Share sheet · Haptics · Keep-awake · Clipboard
│  ├─ ScannerActivity (CameraX + ZXing, camera permission on demand)
│  ├─ Back handling · Offline screen · Splash · Insets/IME · Deep links
│  └─ CookieManager (session cookies persisted and flushed on pause)
└────────────────────────────────────────────────────────┘
            │ HTTPS (same origin, cookies, Origin = host)
            ▼
   Vercel: Next.js pages + /api/* (unchanged) ──► Supabase yaxxsmlsoxlusbvjceyr (unchanged, RLS server-only)
```

### Why this is the best fit

- **One game, one backend, one set of rules.** Android and web use the same pages, API routes, session cookies, rate limits, RLS and anti-cheat views. Android and iPhone players join the same rooms because they are the same rooms.
- **No new attack surface on the backend.** The cookie stays httpOnly and SameSite=Lax; the Origin check stays as it is; no CORS, no tokens in JavaScript, no keys in the APK (the APK contains no Supabase key at all).
- **No version skew.** A multiplayer game whose API evolves cannot afford old APKs speaking an old protocol. The UI ships with the API it was built for; the APK only provides device capabilities behind a versioned bridge.
- **Real Android behaviour where the web cannot provide it**: device voice (WebView has none), share sheet (WebView has none), native QR scanning with proper permission handling, file chooser, back-button protection, offline screen, splash, edge-to-edge insets and keyboard, deep links, cookie persistence, lifecycle-aware refresh.
- **Graceful in both directions.** The app works with today's production site (polyfills make the narrator and sharing work without any web change). Web pages detect the bridge (`window.MafiaNative`) and enable native extras; in browsers nothing changes.

### What is reused, adapted, added

| Reused unchanged | Adapted (web, browser behaviour unchanged) | Added |
|---|---|---|
| Engine, server, API routes, sessions, RLS, realtime, all screens, i18n, card art, PWA for iPhone | `src/client/native.ts` (typed bridge); Modal and in-game back handling; native QR entry point; narrator/feedback/wake-lock use native when present; refetch on app resume; `/.well-known/assetlinks.json` route | `android/` project; `bridge.js`; docs |

### Security model of the bridge

- `WebViewCompat.addWebMessageListener` and `addDocumentStartJavaScript` are registered **only for the trusted origin**, and the listener ignores messages from sub-frames. Other origins never see `MafiaNativeBridge` or `MafiaNative`.
- Navigation outside the trusted origin opens the system browser; non-HTTPS schemes are refused; TLS errors are never bypassed; mixed content is blocked; file and content access are disabled.
- Bridge methods are capability-only (speak, vibrate, share text, scan a QR, keep screen on, copy text). A scanned QR value is returned to the page, which still validates it with `parseScanned` (foreign origins rejected).
- `allowBackup=false`: session cookies are not copied to other devices by Android backup.
- The APK contains no secret: no Supabase key, no server key, no signing material (checked by scanning the built APKs; see docs/ANDROID.md).

### Back button

Android's back button is routed to the page first (`back` event → handlers registered with `MafiaNative.onBack`, newest first), then to a native fallback if the page does not handle it within 600 ms:

| Where | Result |
|---|---|
| A dialog is open | The dialog closes |
| Room, game running | "Leave the game screen?" (the game keeps running; Home lists the room) → Home |
| Room, lobby / not joined / error | Home |
| Other pages (create, join, settings, guide) | Previous page (WebView history), else Home |
| Home | The app moves to the background (state kept; never killed) |

Leaving the screen never leaves the room: no API call is made, the session cookie stays, and the player can come back. An older web build without the integration still gets a native "Leave the game screen?" prompt in rooms.

### How Android and web share the backend

Both clients call `https://mafia-game-bay.vercel.app/api/*` from the same origin with the same httpOnly room cookie. The Vercel functions talk to Supabase `yaxxsmlsoxlusbvjceyr` with the server key, exactly as before. No Supabase or Vercel configuration change is required for the app to work.

### Firebase

The repository contains no Firebase code or configuration, and the game has no push-notification feature (players are in the same room, phones in hand, with realtime pings and polling). Firebase is therefore **not used**. FCM would be the right tool if "it's your turn" notifications for backgrounded phones are wanted later; it would only carry a payload-free "open the app" nudge, never game data.

### Maintenance

- Web features ship once, on Vercel, and reach Android immediately.
- The native layer changes only when a device capability is added. The bridge has a version number (`MafiaNative.version`) and per-feature capability flags, so web code can feature-detect.
- Gradle version catalog, AndroidX only, one small decoding library (ZXing core). No Google Play services dependency, so the app also works on devices without them.
