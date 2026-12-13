# Deployment

## 1. Supabase

1. Create a project (any region; choose the Vercel function region closest to it).
2. Apply the migrations in order, in the SQL editor or with `supabase db push`:
   - `supabase/migrations/20261207000001_init.sql` (schema, RLS, functions)
   - `supabase/migrations/20261207000002_schedule_cleanup.sql` (hourly cleanup via `pg_cron`)
3. Generate the server key and register its hash:
   ```bash
   node scripts/generate-server-key.mjs
   ```
   Run the printed `insert into private.server_keys …` statement in the SQL editor. Keep the printed `MAFIA_SERVER_KEY` secret.
4. Copy the **Project URL** and the **publishable key** (Settings → API).
5. Player accounts (Authentication in the dashboard):
   - **Sign In / Providers → Email**: allow new users to sign up, keep the Email provider on, and turn **Confirm email** off (the game signs players in right after sign-up).
   - **Emails → Reset password**: paste `supabase/templates/reset-password.html` (it sends the 6-digit code `{{ .Token }}` instead of a link).
   - **Emails → SMTP settings**: Supabase's built-in sender only mails the project's team members, a few emails an hour. For everyone else, add a free SMTP sender, for example a Gmail account made for the game with an app password (`smtp.gmail.com`, port 587), or Brevo's free plan.

> Alternative: set `SUPABASE_SERVICE_ROLE_KEY` instead of `MAFIA_SERVER_KEY`. RLS is then bypassed by the service role. The server-key setup is preferred because it keeps the most powerful key out of the deployment.

## 2. Environment variables

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✓ | `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | ✓ | Publishable/anon key (safe in the browser; RLS blocks direct access). |
| `MAFIA_SERVER_KEY` | ✓* | Server-only secret (*or `SUPABASE_SERVICE_ROLE_KEY`). Also used to derive invitation and rejoin codes, so rotating it invalidates existing invites. |
| `NEXT_PUBLIC_SITE_URL` | – | Canonical URL for links. Defaults to the request origin. |
| `TTS_PROVIDER`, `TTS_API_KEY` | – | Records player names for the narrator: `elevenlabs` and its API key (mark it Sensitive). The voices and model come from `src/lib/narrator-voice.json`, so names match the recorded lines. Without a key, lines with names are played without the name. |

## 3. Vercel

1. Import the GitHub repository as a new project (framework: Next.js; defaults are fine).
2. Add the environment variables above for *Production* and *Preview*.
3. Deploy, then open `/api/health`. It should return `{"ok":true,"configured":true,"database":true}`.
4. Optional: run the end-to-end check against the deployment:
   ```bash
   node scripts/smoke-test.mjs https://<your-app>.vercel.app
   ```

## Local development

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run dev                  # http://localhost:3000
npm test && npm run lint && npm run typecheck && npm run build
```

## Rotating the server key

Run `node scripts/generate-server-key.mjs` again, execute the SQL, update `MAFIA_SERVER_KEY` in Vercel and redeploy. Existing invitation links stop working; hosts can create new ones from the lobby.
