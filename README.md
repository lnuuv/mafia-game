# Mafia — مافيا

A multiplayer **Mafia** party game for phones: four ways to play, fifteen roles plus the Lovers status, a narrator, and full **Arabic (RTL) and English** support.

لعبة **مافيا** جماعية للهواتف: أربعة أنماط لعب، خمسة عشر دوراً إضافةً إلى حالة العشّاق، راوٍ صوتي، ودعم كامل للعربية والإنجليزية.

| | |
|---|---|
| **Stack** | Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind CSS 4 · Supabase (Postgres, RLS, Realtime) · Vercel |
| **Game engine** | Pure TypeScript state machine in `src/engine` (no I/O, fully unit-tested) |
| **Security model** | Server-authoritative: every client gets a view built for exactly what it may know |
| **Clients** | Any phone browser (installable PWA on iPhone) · native **Android app** in `android/` |

## Game modes

1. **One phone (pass-and-play)**: one device is passed around. Each player sees their card and acts in private.
2. **Automatic director**: every player uses their own phone. A separate screen (TV or tablet) narrates and runs the game, so nobody has to sit out.
3. **Player host**: every player uses their own phone. The host also plays and controls the flow (start, pause, advance), but never sees hidden information.
4. **Human moderator**: an external moderator has full control: manual, random or mixed role assignment, a live dashboard, kill/revive, and tie resolution.

## Features

- **Roles**
  - 15 roles: Mafia, Mafia Boss, Deceiver, Hypnotist, Citizen, Detective, Nurse, Guardian, Witch, Sniper, Avenger, Spy, Mayor, Jester and Survivor.
  - **Lovers** is a *status*: lovers keep their own roles and factions, can be on opposite sides, and die together.
  - See [docs/ROLE_SYSTEM.md](docs/ROLE_SYSTEM.md).
- **Settings and balancing**
  - Configurable rules with presets: Classic, Beginner, Advanced, Chaos and Custom.
  - A live balance check that gives warnings and recommended role setups.
- **Phases**
  - Full phase flow: Role reveal → Night → Morning → Discussion → Accusation → Defense → Voting → Elimination → Game over.
  - Server-authoritative timers.
- **Voting**
  - Secret or public voting.
  - Tie rules: re-vote, new defense, no elimination, random, or the moderator decides.
- **Narrator and alerts**
  - Uploaded custom clips, otherwise a recorded narrator (three voices to choose from) that says player names.
  - Subtitles, mute and volume controls.
  - Vibration alerts that fall back to a sound or a screen flash.
- **Joining rooms**
  - Join by QR code, invitation link (an HMAC token) or room code.
  - Rejoin codes let a player move to another device.
  - Automatic reconnection.
- **Accounts and friends** (optional)
  - Sign up with an email, a username (your name in every game), your name and age. Passwords are hashed by Supabase Auth; a forgotten password is reset with a 6-digit code sent by email.
  - Each account has a friend ID. Friends add each other by ID, QR code or link, and invite each other into a room with one tap.
- **How to play**
  - A guide with a page for every role.
  - Device settings: sound, narrator, vibration, motion and keep-awake.

## Quick start

```bash
npm install
cp .env.example .env.local          # fill in the Supabase values
node scripts/generate-server-key.mjs # prints MAFIA_SERVER_KEY + the SQL to register it
npm run dev
```

Apply `supabase/migrations/*.sql` to your Supabase project, then run the SQL printed by the key script. The full guide is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Android app

`android/` is a Kotlin app that runs the same game against the same backend, so
Android, iPhone and browser players share rooms. It adds what a web view lacks:
the phone's voice for the narrator, the share sheet, a native QR scanner,
vibration, keep-awake, back-button handling and an offline screen.

```bash
cd android && ./gradlew assembleDebug   # → app/build/outputs/apk/debug/app-debug.apk
```

Installing on a phone, signing a release and verified links: [docs/ANDROID.md](docs/ANDROID.md).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run lint` | ESLint (Next.js + React hooks rules) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest: engine, security, i18n, schemas, crypto |
| `node scripts/smoke-test.mjs <url>` | End-to-end API test: plays a full game against a running deployment |
| `node android/e2e/bridge-e2e.mjs` | Website + Android bridge end-to-end test in Chromium (see docs/ANDROID.md) |

## Documentation

- [ARCHITECTURE](docs/ARCHITECTURE.md): layers, data flow, realtime and timers
- [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md): tables, functions and RLS
- [GAME_RULES](docs/GAME_RULES.md): phases, voting, ties and win conditions
- [ROLE_SYSTEM](docs/ROLE_SYSTEM.md): roles, factions, statuses and how to add a role
- [SECURITY](docs/SECURITY.md): threat model and anti-cheat
- [DEPLOYMENT](docs/DEPLOYMENT.md): Supabase and Vercel setup
- [IMPLEMENTATION_PLAN](docs/IMPLEMENTATION_PLAN.md): milestones and status
- [ANDROID](docs/ANDROID.md): building, installing, signing and testing the Android app
- [ANDROID_ARCHITECTURE](docs/ANDROID_ARCHITECTURE.md): why a native shell around the web game, and how its bridge is secured
- [ANDROID_TEST_REPORT](docs/ANDROID_TEST_REPORT.md): what was tested, what was fixed, what still needs a phone

## Card art

The card images in `public/assets/cards` are SVG files traced from the supplied artwork: a full-size card and a lighter 480×720 thumbnail in `thumb/`. (`scripts/convert-cards.mjs` made the earlier WebP cards.)
