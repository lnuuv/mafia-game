-- =====================================================================
-- MAFIA — delete abandoned rooms sooner (2026-12-11)
-- Safe to run more than once.
-- =====================================================================
-- A room was deleted only when it expired (2 days after it was created, or a
-- day after its last game started). Now a room that nobody has opened for
-- 12 hours is deleted too, with its members, games and clips (cascades).
-- Recorded player names (tts_cache) are kept: they are reused in every later
-- game, and are deleted after a year without use.

create or replace function private.cleanup_rooms(p_limit int)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_deleted int;
begin
  delete from public.rooms
   where id in (
     select r.id
       from public.rooms r
      where r.expires_at < now()
         or (r.created_at < now() - interval '12 hours'
             and not exists (
               select 1 from public.room_members m
                where m.room_id = r.id and m.last_seen_at > now() - interval '12 hours'))
      order by r.expires_at
      limit p_limit);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function private.cleanup_rooms(int) from public;

create or replace function public.cleanup_expired()
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform private.cleanup_rooms(500);
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.tts_cache where last_used_at < now() - interval '365 days';
end;
$$;
revoke all on function public.cleanup_expired() from public, anon, authenticated;

-- request_cleanup runs with the caller's rights (anon + server key header), so
-- it keeps its own statements instead of calling the private helper.
create or replace function public.request_cleanup()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.is_server() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.rooms
   where id in (
     select r.id
       from public.rooms r
      where r.expires_at < now()
         or (r.created_at < now() - interval '12 hours'
             and not exists (
               select 1 from public.room_members m
                where m.room_id = r.id and m.last_seen_at > now() - interval '12 hours'))
      order by r.expires_at
      limit 200);
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.tts_cache where last_used_at < now() - interval '365 days';
end;
$$;
revoke all on function public.request_cleanup() from public;
grant execute on function public.request_cleanup() to anon, authenticated, service_role;
