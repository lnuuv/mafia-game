# Database schema

The schema is in `supabase/migrations/20261207000001_init.sql`; later files in that folder harden it (quotas, cleanup, privileges). Every table has **Row Level Security enabled**, with a single policy that allows access only to the game server (`private.is_server()`). Browsers never read tables directly; they talk to the Next.js API.

## Server authentication

| Object | Purpose |
|---|---|
| `private.server_keys` | One row with the SHA-256 hash of `MAFIA_SERVER_KEY`. |
| `private.is_server()` | `true` when the request is made as `service_role` (read from the `role` setting, because `current_user` inside this SECURITY DEFINER function is always its owner), or when the `x-mafia-server-key` header hashes to the stored value. |

The API sends the key as a header together with the project's publishable key, so the deployment does not need the service-role key. Rotating the key means one `insert … on conflict do update`; see [DEPLOYMENT](DEPLOYMENT.md).

## Tables

| Table | Key columns | Notes |
|---|---|---|
| `roles` | `id`, `default_faction`, `is_unique`, `night_step`, `card` | Reference data for the 15 roles. |
| `rooms` | `code` (6 chars, unique), `channel_id`, `mode`, `status`, `locked`, `allow_join_by_code`, `settings` (jsonb), `current_game_id`, `version`, `expires_at` | `channel_id` is a random UUID used as the realtime topic, so it cannot be guessed from the room code. |
| `room_invitations` | `room_id`, `token_hash`, `uses`, `revoked_at` | Stores only the SHA-256 of the HMAC-derived token. |
| `room_members` | `room_id`, `kind` (player/local/device/director/moderator), `display_name`, `name_key`, `is_host`, `seat`, `session_token_hash`, `language`, `last_seen_at` | Names are unique per room (normalised `name_key`), with at most one host per room. |
| `games` | `room_id`, `game_number`, `mode`, `status`, `phase`, `round`, `version`, `state` (jsonb), `settings`, `winner` | The authoritative engine state. `version` provides optimistic concurrency. |
| `game_players` | `(game_id, member_id)`, `seat`, `role_id`, `faction`, `statuses`, `alive`, `death_round`, `death_cause` | Relational projection of the players in a game. |
| `lover_relationships` | `game_id`, `member_a`, `member_b` | The Lovers status link. |
| `game_phases` | `game_id`, `round`, `phase`, `started_at`, `ended_at` | Phase history. |
| `player_actions` | `game_id`, `round`, `step`, `actor_id`, `action_kind`, `target_id` | Night actions. |
| `accusations` | `game_id`, `round`, `accuser_id`, `accused_id`, `withdrawn_at` | |
| `votes` | `game_id`, `round`, `ballot`, `voter_id`, `target_id` (null = abstain), `weight` | Unique per ballot and voter. |
| `game_events` | `game_id`, `seq`, `type`, `visibility`, `payload` | Append-only engine event log. |
| `admin_audit_log` | `room_id`, `game_id`, `member_id`, `action`, `details` | Moderator interventions (`MOD_*`) and forced game ends. |
| `audio_assets` | `room_id`, `event_key`, `language`, `mime_type`, `byte_size` (≤ 1 MiB), `data` (bytea) | Custom narrator clips. The file type is checked by magic bytes on upload. |
| `tts_cache` | `key` (sha256), `kind` (`name`), audio bytes, `byte_size`, `last_used_at` | Recorded player names for the narrator, kept a year after their last use. At most 64 MiB in total (`private.enforce_tts_quota`). |
| `rate_limits` | `key`, `window_start`, `count` | Fixed-window counters. |
| `profiles` | `id` (= `auth.users.id`), `email`, `username`, `username_key` (unique), `full_name`, `age`, `friend_code` (8 chars, unique), `channel_id` | One per account. `username_key` ignores case, spacing, Arabic short vowels and the tatweel. `channel_id` is the account's random realtime topic. |
| `account_sessions` | `user_id`, `token_hash`, `refreshed_at`, `expires_at` | Game sign-in sessions (SHA-256 of the cookie token). At most 20 per account (`private.trim_account_sessions`). |
| `friendships` | `(requester_id, addressee_id)`, `status` (`pending`/`accepted`), `responded_at` | One row per pair in either direction. At most 300 per account (`private.enforce_friend_limit`). |
| `room_friend_invites` | `room_id`, `from_user`, `to_user` (unique per room), `expires_at` | "Come and play" invitations between friends, valid 3 hours. |

`room_members.account_id` links a seat to the account that took it (unique per room).

## Functions

| Function | Description |
|---|---|
| `hit_rate_limit(key, window_seconds, max)` | Atomically increments a counter and returns `false` when the caller is over the limit. |
| `create_game(room_id, expected_room_version, …)` | Creates the game, its players and its first events, then points the room at the game, all in one transaction. |
| `commit_game_state(game_id, expected_version, state, events, …)` | Optimistic commit. Returns the new version, or `null` on conflict. Projects events into the history tables. |
| `private.project_events(game_id, events)` | Maps engine events to `player_actions`, `votes`, `accusations`, `game_phases`, `game_players` and so on. |
| `cleanup_expired()` | Deletes expired rooms and rooms nobody has opened for 12 hours (with cascades, at most 500 per run, via `private.cleanup_rooms`), old rate-limit windows, recorded names unused for a year, expired sign-in sessions and friend invitations, friend requests unanswered for 90 days, and sign-ups that never got a profile. Scheduled hourly when `pg_cron` is available. |
| `request_cleanup()` | Server-only cleanup (the same rules, at most 200 rooms per call) that runs with the caller's own rights. The server calls it on about one room creation in twenty, so data never piles up if the cron job is missing. |
| `delete_auth_user(user_id)` | Server-only (checks `private.is_server()`). Deletes a Supabase Auth user, which cascades to the profile and everything tied to it. Used to delete an account and to undo a half-finished sign-up. |
| `private.enforce_audio_quota()` | Trigger on `audio_assets`: at most 40 clips and 20 MiB per room, and 300 MiB in total. |

## Retention

Rooms expire 2 days after creation (`expires_at`, pushed to at least a day after each game starts). A room is deleted earlier when no member has been seen in it for 12 hours (`room_members.last_seen_at`). Deleting a room cascades to all of its data. Recorded player names in `tts_cache` are not tied to rooms and stay for a year after their last use. Accounts stay until the player deletes them; their sessions last 180 days from the last week they were used.
