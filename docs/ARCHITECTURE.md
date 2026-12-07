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
| Server | `src/server` | Sessions, rooms, invitations, rate limits, persistence, realtime signalling, audio and TTS. Server-only (`import 'server-only'`). |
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

For each cue the narrator tries these sources in order:
1. A custom uploaded clip.
2. Server TTS, if configured.
3. Browser `speechSynthesis`.

The texts come from `messages/*.json` (`narrator.*`).
