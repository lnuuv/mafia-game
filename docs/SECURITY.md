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

### Player accounts

- Accounts are optional. **Supabase Auth** stores the email and a bcrypt hash of the password and sends the password reset code; the game never sees or stores a password.
- The server signs in to Supabase on the player's behalf, then drops that Supabase session and opens its own: a random 256-bit token in an httpOnly cookie (`mf_account`, 180 days, extended weekly while used). Only its SHA-256 is stored (`account_sessions`). At most 20 sessions per account.
- **Password reset**: a code from the email (6 digits by default, valid one hour) sets a new password and signs out every other device. The request answers the same whether or not the email has an account. The game allows 5 tries per email every 10 minutes, and Supabase limits tries per IP on top of that.
- Deleting an account asks for the password again, then removes the Supabase user, which cascades to the profile, sessions, friends and invitations.
- Name, age and email are visible only to their owner. Other players see the username and friend ID only. Looking up a friend ID requires being signed in.
- Seats remember the account that took them, so a signed-in player who opens the room on another phone gets the same seat back (instead of using a rejoin code).
- A friend's invitation to a room lets that one account in even when the room is invite-only; it expires after 3 hours or when used.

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
| Sign up | 5 / hour / IP and 5 / hour / email |
| Sign in | 20 / 10 min / IP and 10 / 10 min / email |
| Reset code: send | 8 / hour / IP and 3 / hour / email |
| Reset code: use | 10 / 10 min / IP and 5 / 10 min / email |
| Friends | 60 actions / 10 min, 60 ID lookups / 10 min, 40 room invitations / 10 min per account |

IP addresses and emails are hashed before they are used as keys. Supabase Auth adds its own limits (see Authentication → Rate Limits).

## Database

- RLS is on for every table, with server-only policies. The publishable key alone cannot read or write anything.
- The server proves itself with `x-mafia-server-key`, whose hash is kept in a private schema that browsers cannot reach.
- Without an account, no personal data is collected beyond display names. Rooms and all their data expire after 2 days. Accounts keep an email, username, name and age until the player deletes the account.
- The API roles hold no `TRUNCATE`, `REFERENCES` or `TRIGGER` privileges (`TRUNCATE` would ignore RLS).
- A game snapshot larger than 2 MB is refused (`games_state_size_chk`).

### Settings outside the code

These live in the Supabase and Vercel dashboards, not in migrations:

- Supabase Authentication: sign-ups on, **Confirm email** off, the reset password template from `supabase/templates/reset-password.html`, and a custom SMTP sender (see DEPLOYMENT.md). All sign-ups go through the game server, which rate-limits them; the publishable key could also call Supabase Auth directly, so keep Supabase's own Auth rate limits on.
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
