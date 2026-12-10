-- =====================================================================
-- MAFIA — hardening after a security and capacity review (2026-12-11)
-- Safe to run more than once.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Least privilege for the API roles
-- ---------------------------------------------------------------------
-- The server reaches the tables through PostgREST, which never needs
-- TRUNCATE, REFERENCES or TRIGGER. TRUNCATE in particular ignores Row Level
-- Security, so the API roles should not hold it at all.
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Storage quotas for narrator clips
-- ---------------------------------------------------------------------
-- Clips are stored in the database, so uploads must not be able to fill it.
-- Per room: 40 clips and 20 MiB. Whole database: 300 MiB of clips.
-- Replacing a clip (same cue and language) does not count twice, which also
-- covers the BEFORE INSERT pass of an INSERT ... ON CONFLICT DO UPDATE.
create or replace function private.enforce_audio_quota()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_room_clips int;
  v_room_bytes bigint;
  v_total_bytes bigint;
begin
  select count(*), coalesce(sum(byte_size), 0)
    into v_room_clips, v_room_bytes
    from public.audio_assets
   where room_id = new.room_id
     and not (event_key = new.event_key and language = new.language);
  if v_room_clips + 1 > 40 or v_room_bytes + new.byte_size > 20 * 1048576 then
    raise exception 'audio_quota' using errcode = 'P0001';
  end if;

  select coalesce(sum(byte_size), 0)
    into v_total_bytes
    from public.audio_assets
   where not (room_id = new.room_id and event_key = new.event_key and language = new.language);
  if v_total_bytes + new.byte_size > 300 * 1048576 then
    raise exception 'storage_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_audio_quota() from public;

drop trigger if exists audio_assets_quota on public.audio_assets;
create trigger audio_assets_quota
  before insert or update of room_id, event_key, language, byte_size, data on public.audio_assets
  for each row execute function private.enforce_audio_quota();

-- ---------------------------------------------------------------------
-- 3. Size guard for game snapshots
-- ---------------------------------------------------------------------
-- A real snapshot is tens of KB. Anything near 2 MB means something went
-- wrong; refuse it instead of letting rows grow without bound.
alter table public.games drop constraint if exists games_state_size_chk;
alter table public.games
  add constraint games_state_size_chk check (pg_column_size(state) <= 2097152) not valid;
alter table public.games validate constraint games_state_size_chk;

-- ---------------------------------------------------------------------
-- 4. Cleanup that always runs
-- ---------------------------------------------------------------------
-- Bounded batches, so one run never holds long locks.
create or replace function public.cleanup_expired()
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.rooms
   where id in (select id from public.rooms where expires_at < now() order by expires_at limit 500);
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.tts_cache where created_at < now() - interval '30 days';
end;
$$;
revoke all on function public.cleanup_expired() from public, anon, authenticated;

-- The server calls this now and then, in case the cron job is missing.
create or replace function public.request_cleanup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_server() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform public.cleanup_expired();
end;
$$;
revoke all on function public.request_cleanup() from public;
grant execute on function public.request_cleanup() to anon, authenticated, service_role;

-- Hourly job (re-created if it was never scheduled).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'mafia-cleanup') then
      perform cron.schedule('mafia-cleanup', '17 * * * *', 'select public.cleanup_expired()');
    end if;
  end if;
end
$$;
