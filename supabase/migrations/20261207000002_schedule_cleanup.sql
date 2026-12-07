-- Hourly housekeeping: deletes expired rooms (cascading to all their data),
-- old rate-limit windows and stale TTS cache entries.
-- Idempotent; skipped when pg_cron is not available.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if exists (select 1 from cron.job where jobname = 'mafia-cleanup') then
      perform cron.unschedule('mafia-cleanup');
    end if;
    perform cron.schedule('mafia-cleanup', '17 * * * *', 'select public.cleanup_expired()');
  end if;
end
$$;
