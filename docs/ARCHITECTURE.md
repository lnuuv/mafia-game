# Architecture

```
Browser (React client components)
   │  fetch /api/*  (httpOnly session cookie)          ▲ "sync" ping (no payload)
   ▼                                                    │
Next.js route handlers (src/app/api) ──► src/server ──► Supabase Postgres (RLS: server only)
                                         │                 │
                                         └─► src/engine    └─► Supabase Realtime broadcast
                                             (pure TS)
```

## Layers

| Layer | Path | Responsibility |
|---|---|---|
| Engine | `src/engine` | Pure game logic: settings, presets, balance, distribution, phases, night resolution, voting, wins and **views**. No I/O, deterministic with an injected RNG and clock. |
| Server | `src/server` | Sessions, rooms, invitations, rate limits, persistence, realtime signalling, uploaded clips and recorded player names. Server-only (`import 'server-only'`). |
| API | `src/app/api` | Thin route handlers: validate input with zod (`src/lib/schemas.ts`), call the server layer, return JSON. |
| Client state | `src/client` | `useRoom` (sync), realtime subscription, preferences, narrator, haptics and sound. |
| UI | `src/components`, `src/app` | Screens for every mode and phase, the lobby, the guide and settings. |
| i18n | `messages/*.json`, `src/i18n` | next-intl. The locale is stored in a cookie (Arabic by default) and `dir` is set on `<html>`. |

## Engine contract

```ts
applyCommand(state, actor, command, { now, rng }) → { state, events, changed }
buildView(state, actor) → GameView   // { viewer, permissions, public, me, holder, admin }
```

- **Actors**: `player` (with `isHost` in Mode 3), `device` (Mode 1), `director` (Mode 2), `moderator` (Mode 4), `system` (timers).
- **Permissions** are computed per mode and actor (`src/engine/permissions.ts`). The Mode 3 host never gets an `admin.*` permission.
- **Night resolution** runs in fixed priority order: hypnosis, then frames, then protection, then kills, then reactive effects (lovers), then investigations.
- The phase machine is defined in `src/engine/phases.ts` (`TRANSITIONS`).

## Persistence and concurrency

- Each game is one row in `games`: its `state` is JSONB with a `version`.
- Commands follow a read → apply → `commit_game_state(game, expected_version, …)` cycle. The commit RPC returns `null` when another writer won, and the server retries up to 6 times with backoff.
- Engine events are projected into relational history tables (`player_actions`, `votes`, `game_events`, …) inside the same transaction.

## Synchronisation

- **Notify, then fetch.** After every committed change the server broadcasts an empty `sync` event on the room's random channel (`room-<channel_id>`). Clients then refetch `/api/rooms/<code>/state`. No game data ever travels over realtime, so a channel subscriber learns nothing.
- **Polling fallback**:
  - every 15 s normally
  - every 4 s without realtime
  - every 3 s for night controllers
- An extra refetch also happens when a timer ends and when the tab regains focus or connectivity.
- **Server-authoritative timers.** Phases carry `endsAt` (server time).
  - Clients estimate the clock offset from `serverNow` to draw countdowns.
  - Expiry is enforced lazily: any state read or command first applies a `TICK` if a deadline has passed.
  - "Fake" night steps for absent roles use a hidden `fakeEndsAt`, so nobody can tell which roles are in the game.

## Narration

The narrator plays cues from `public.narration` on controller devices only (by default): the shared phone, the director, the moderator, or the Mode 3 host.

For each cue the narrator plays a custom clip uploaded by the host if there is one, otherwise the recorded narrator voice (`src/lib/narration-plan.ts`). There is no device text-to-speech: a line without a recording is only shown as a subtitle.

The texts come from `messages/*.json` (`narrator.*`).

### Recorded narrator voice

- **Voices:** George, Brian and Daniel (`src/lib/narrator-voice.json`); each device picks one in Settings. Where the chosen voice is not recorded in the game's language yet, George speaks instead.
- **Fixed lines** are MP3 recordings shipped with the site in `public/assets/audio/narrator/<voice>/<lang>/`, listed in `src/lib/narration-clips.json`. `scripts/generate-narration.mjs` records them with ElevenLabs and only re-records lines whose text, voice or settings changed. Lines with a player name are recorded in two parts around the name (`deaths#pre`, `vote_eliminated#post`); `src/lib/narration-lines.mjs` decides the parts for both the script and the app.
- **Player names** are recorded by the server, once per name, voice and language, in the same voice and settings (`src/lib/narrator-voice.json`), and kept in `tts_cache` for a year after their last use (`GET /api/rooms/<code>/voice/<memberId>?lang=&voice=`). The narrating device fetches every player's name as soon as the player is in the lobby, so nothing waits during the game.
- A line with names plays as part + name + part, back to back through Web Audio so there is no gap around the name. If a name cannot be fetched, the nameless version of the line plays instead; the subtitle still shows the name.
- The service worker caches the recordings (`/assets/`), and the narrating device downloads them once in the background.
- After editing a `narrator.*` message, run the script again; a test fails while a shipped recording no longer matches its text. It checks the month's remaining ElevenLabs credits first (`--dry-run` shows the cost; `--voices` and `--only` record part of it).

## Accounts and friends

- Accounts are optional; playing without one works as before. Sign-up, sign-in and the password reset code go through Supabase Auth, called by the server (`src/server/account.ts`). The server keeps its own sessions (`account_sessions`), so the browser never holds a Supabase token.
- `src/lib/account.ts` holds the shared rules (username, password, age, friend ID) and API types; the forms and the API use the same zod schemas.
- A signed-in player's username fills the name when creating or joining a room, and the seat remembers the account (`room_members.account_id`).
- Friends (`src/server/friends.ts`): requests by friend ID, QR code or the `/f/<ID>` link; inviting a friend into a lobby creates a `room_friend_invites` row and pings the friend's own realtime channel (`user-<channel_id>`, payload-free like room pings). `InviteNotices` shows the invitation on any page; accepting joins the room under the username.
- Pages: `/account` (sign in, sign up, profile), `/account/forgot` (reset code), `/friends`, `/f/[code]`.
