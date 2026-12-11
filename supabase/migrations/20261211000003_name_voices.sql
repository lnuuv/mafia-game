-- =====================================================================
-- MAFIA — recorded player names for the narrator (2026-12-11)
-- Safe to run more than once.
-- =====================================================================
-- Narrator lines are now recordings shipped with the site. Only player names
-- are synthesised, once per name and voice, and kept in tts_cache for later
-- games. Entries stay for a year after their last use instead of 30 days.

alter table public.tts_cache add column if not exists kind text not null default 'line';
alter table public.tts_cache add column if not exists byte_size int;
alter table public.tts_cache add column if not exists last_used_at timestamptz not null default now();
update public.tts_cache set byte_size = octet_length(data) where byte_size is null;
alter table public.tts_cache alter column byte_size set not null;

alter table public.tts_cache drop constraint if exists tts_cache_kind_chk;
alter table public.tts_cache add constraint tts_cache_kind_chk check (kind in ('line', 'name'));
alter table public.tts_cache drop constraint if exists tts_cache_size_chk;
alter table public.tts_cache
  add constraint tts_cache_size_chk check (byte_size between 1 and 262144 and byte_size = octet_length(data));

-- Counting new names per day and month (the allowance check) uses this.
create index if not exists tts_cache_kind_created_idx on public.tts_cache (kind, created_at);

-- At most 64 MiB of synthesised speech in total.
create or replace function private.enforce_tts_quota()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_total bigint;
begin
  select coalesce(sum(byte_size), 0) into v_total from public.tts_cache where key <> new.key;
  if v_total + new.byte_size > 64 * 1048576 then
    raise exception 'storage_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_tts_quota() from public;

drop trigger if exists tts_cache_quota on public.tts_cache;
create trigger tts_cache_quota
  before insert or update of byte_size, data on public.tts_cache
  for each row execute function private.enforce_tts_quota();

-- Cleanup: keep speech for a year after its last use.
create or replace function public.cleanup_expired()
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.rooms
   where id in (select id from public.rooms where expires_at < now() order by expires_at limit 500);
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.tts_cache where last_used_at < now() - interval '365 days';
end;
$$;
revoke all on function public.cleanup_expired() from public, anon, authenticated;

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
  delete from public.tts_cache where last_used_at < now() - interval '365 days';
end;
$$;
revoke all on function public.request_cleanup() from public;
grant execute on function public.request_cleanup() to anon, authenticated, service_role;
