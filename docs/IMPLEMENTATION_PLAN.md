# Implementation plan

| # | Milestone | Status |
|---|---|---|
| 1 | Card art: mapped the supplied images to role ids and converted them to WebP (full size and thumbnails), plus app icons | ✅ |
| 2 | Engine: types, settings, presets, balance analysis, distribution (random, manual, mixed), phase machine, night steps and resolution, voting and ties, win conditions, statuses, Lovers, per-viewer views | ✅ |
| 3 | Engine tests: flow, night, voting, distribution, security (view leaks) | ✅ |
| 4 | Database: schema, RLS, server key, RPCs (create/commit with optimistic concurrency), event projection, rate limiting, cleanup job | ✅ |
| 5 | Server and API: rooms, invitations (QR, link, code), join, rejoin, sessions, room and game commands, lazy timers, realtime ping, audio uploads, optional TTS, health | ✅ |
| 6 | UI: home, create, join (QR scanner), invitation page, lobby (invite, players, settings, balance, clips), the game screens for all four modes, moderator dashboard, guide with role pages, device settings, error pages | ✅ |
| 7 | i18n: complete Arabic (default, RTL) and English, with a key-parity test | ✅ |
| 8 | Narrator (uploaded clips, recorded voices with player names), alerts (vibration, sound, flash), wake lock, PWA manifest and service worker | ✅ |
| 9 | Quality: lint, type check, unit tests, an end-to-end smoke test, and manual browser checks of every mode | ✅ |
| 10 | Docs, GitHub repository, Vercel deployment | ✅ |

## Possible next steps

- Spectator links (read-only public view for people who are not playing).
- Playwright UI tests running against preview deployments in CI.
- More roles using the reserved `cursed` status.
- Game history and statistics per device.
