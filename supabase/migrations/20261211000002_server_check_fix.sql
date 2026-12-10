-- =====================================================================
-- MAFIA — server check fix and least-privilege cleanup (2026-12-11)
-- Safe to run more than once.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Recognise the service role
-- ---------------------------------------------------------------------
-- is_server() is SECURITY DEFINER, so inside it current_user is always the
-- function's owner and `current_user = 'service_role'` was never true. A
-- deployment using SUPABASE_SERVICE_ROLE_KEY (the documented alternative to
-- MAFIA_SERVER_KEY) was therefore refused by every server-only function.
-- The role PostgREST switched to is still visible in the `role` setting.
-- Clients cannot set it: PostgREST takes it from the signed JWT.
create or replace function private.is_server()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(current_setting('role', true), '') = 'service_role'
      or exists (
        select 1
        from private.server_keys k
        where k.key_hash = encode(
          extensions.digest(
            coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-mafia-server-key', ''),
            'sha256'),
          'hex')
      );
$$;
revoke all on function private.is_server() from public;
grant execute on function private.is_server() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. request_cleanup() without elevated rights
-- ---------------------------------------------------------------------
-- The server already has delete access through RLS, so the function does
-- not need SECURITY DEFINER. Room deletes cascade to all room data.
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
   where id in (select id from public.rooms where expires_at < now() order by expires_at limit 200);
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.tts_cache where created_at < now() - interval '30 days';
end;
$$;
revoke all on function public.request_cleanup() from public;
grant execute on function public.request_cleanup() to anon, authenticated, service_role;
