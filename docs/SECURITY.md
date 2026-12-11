# Security and anti-cheat

## Principles

1. **The server is the only source of truth.** The browser never computes game outcomes and never receives the full game state.
2. **Least knowledge.** `buildView(state, actor)` builds a view per viewer (see [ROLE_SYSTEM](ROLE_SYSTEM.md#visibility)). Hidden information never leaves the server: other players' roles, the mafia's choice, votes in secret mode, and night results.
3. **No data over realtime.** Broadcasts are empty `sync` pings on an unguessable channel; clients then fetch their own authorised view.
4. **Assets don't leak.** A card's artwork is requested only after the player flips their own card. Night steps for absent roles still run ("fake steps"), so timing reveals nothing.

## Identity and sessions

- Joining issues a random 256-bit session token in an **httpOnly, SameSite=Lax, Secure** cookie scoped to the room (`mf_<CODE>`, 48 h). The database stores only its SHA-256.
- **Invitations**: the token is HMAC(server secret, invitation id), 128 bits. Only its hash is stored. The host can revoke it and issue a new one at any time.
- **Rejoin codes**: 6 characters derived by HMAC, compared in constant time, and rate-limited. Rejoining rotates the session token, which logs out the old device.
- Room codes use an unambiguous 31-character alphabet. Joining by code alone can be turned off (invite-only), and rooms can be locked.

## Authorisation

- Every command is checked twice: by the API (membership, host rights) and by the engine (permission matrix per mode and actor, phase, alive state, legal targets, uses left).
- The Mode 3 host has flow permissions only. Admin commands (`MOD_*`) require the moderator actor in Mode 4 and are written to `admin_audit_log`.

## Input handling

- Every request body is validated with zod. Names are stripped of control and invisible characters and length-limited. Request bodies are capped at 64 KiB.
- There is no endpoint that speaks arbitrary text. The server records only names of players in the caller's room, so nobody can spend the voice allowance on anything else.
- Uploaded audio is limited to 1 MiB. Its MIME type is detected from magic bytes, not trusted from the client.
- Narrator clips are stored in the database, so they have quotas: 40 clips and 20 MiB per room, and 300 MiB for the whole database. The server checks the room quota, and a database trigger enforces both (`private.enforce_audio_quota`).
- State-changing requests from other origins are rejected (`Origin` / `Sec-Fetch-Site` checks), in addition to the SameSite cookies.

## Rate limits

These limits are enforced in Postgres, so they work across serverless instances:

| Action | Limit |
|---|---|
| Create room | 10 / 10 min / IP |
| Room lookup | 40 / min / IP |
| Invite lookup | 30 / min / IP |
| Join | 30 / 10 min / IP |
| Rejoin | 10 / 10 min / IP and 30 / 10 min / room |
| Commands | 120 / min / session |
| Uploads | 20 / 10 min / host, 60 / hour / IP, 150 / day / IP |
| Recorded names | 200 / 10 min / member; at most 150 new names a day and 800 in 30 days in total |

IP addresses are hashed before they are used as keys.

## Database

- RLS is on for every table, with server-only policies. The publishable key alone cannot read or write anything.
- The server proves itself with `x-mafia-server-key`, whose hash is kept in a private schema that browsers cannot reach.
- No personal data is collected beyond display names. Rooms and all their data expire after 2 days.
- The API roles hold no `TRUNCATE`, `REFERENCES` or `TRIGGER` privileges (`TRUNCATE` would ignore RLS).
- A game snapshot larger than 2 MB is refused (`games_state_size_chk`).

### Settings outside the code

These live in the Supabase and Vercel dashboards, not in migrations:

- Supabase Authentication: turn off new sign-ups. The game has no accounts, and open sign-ups let anyone create users and trigger emails.
- Supabase Database: enforce SSL, and block direct database connections in Network Restrictions (the app only uses the HTTPS API).
- Vercel Firewall: enabled, with the AI bots ruleset set to deny, a rule that blocks scanner paths (`/.env`, `/.git`, `/wp-…`, `/phpmyadmin`, …), a limit of 30 room creations per 10 minutes per IP, and a limit of 1500 `/api/` requests per minute per IP. A full party on one WiFi peaks around 700 per minute, so the general limit stays well above it.

## HTTP headers

- Content-Security-Policy that allows `'self'` and Supabase only
- `X-Frame-Options: DENY`
- `Referrer-Policy`
- HSTS
- `Permissions-Policy`, which allows the camera for QR scanning only
- `Cache-Control: no-store` on every API response

## Tests

- `src/engine/__tests__/security.test.ts`: view-leak tests for every mode and phase.
- `tests/*.test.ts`: token and crypto properties, input validation, QR link parsing (foreign origins are rejected), and i18n completeness.
- `scripts/smoke-test.mjs`: end-to-end checks against a live deployment:
  - non-members get 401
  - forged invites are refused
  - cross-site POSTs get 403
  - players get no admin data
  - roles stay hidden in every phase
