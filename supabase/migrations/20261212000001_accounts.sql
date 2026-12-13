-- =====================================================================
-- MAFIA — player accounts and friends (2026-12-12)
-- Safe to run more than once.
-- =====================================================================
-- Sign-in itself is Supabase Auth (auth.users): it stores the email and a
-- bcrypt hash of the password, and sends the 6-digit password reset code.
-- The game keeps its own data next to it:
--   profiles          username, name, age and friend ID of each account
--   account_sessions  sign-in sessions of the game (cookie token, hashed)
--   friendships       friend requests and friends
--   room_friend_invites  "come and play" invitations sent to friends
-- Everything is server-only, like the other tables.

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254),
  username text not null check (char_length(username) between 3 and 20),
  -- Normalised username for uniqueness (case, spacing and Arabic marks ignored).
  username_key text not null unique check (char_length(username_key) between 3 and 40),
  full_name text not null check (char_length(full_name) between 1 and 60),
  age smallint not null check (age between 6 and 120),
  -- Public ID that friends type, scan or open as a link.
  friend_code text not null unique check (friend_code ~ '^[A-Z2-9]{8}$'),
  -- Random realtime channel for this account; carries payload-free pings only.
  channel_id uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.account_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  refreshed_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists account_sessions_user_idx on public.account_sessions (user_id);
create index if not exists account_sessions_expires_idx on public.account_sessions (expires_at);

create table if not exists public.friendships (
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);
-- One row per pair, whichever side asked first.
create unique index if not exists friendships_pair_idx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_addressee_idx on public.friendships (addressee_id);

create table if not exists public.room_friend_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  from_user uuid not null references public.profiles (id) on delete cascade,
  to_user uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 hours',
  unique (room_id, to_user)
);
create index if not exists room_friend_invites_to_idx on public.room_friend_invites (to_user, expires_at);
create index if not exists room_friend_invites_from_idx on public.room_friend_invites (from_user);

-- Room seats remember the account that took them (lets a signed-in player
-- return to the same seat from another phone).
alter table public.room_members
  add column if not exists account_id uuid references public.profiles (id) on delete set null;
create unique index if not exists room_members_account_idx
  on public.room_members (room_id, account_id) where account_id is not null;
create index if not exists room_members_account_id_idx
  on public.room_members (account_id) where account_id is not null;

-- ---------------------------------------------------------------------
-- Row Level Security: server-only, like every other table
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles', 'account_sessions', 'friendships', 'room_friend_invites'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists server_only on public.%I', t);
    execute format(
      'create policy server_only on public.%I for all to anon, authenticated using ((select private.is_server())) with check ((select private.is_server()))',
      t);
  end loop;
end $$;

revoke truncate, references, trigger on public.profiles, public.account_sessions, public.friendships, public.room_friend_invites
  from anon, authenticated;

-- ---------------------------------------------------------------------
-- Limits
-- ---------------------------------------------------------------------
-- At most 300 friends and requests per account, and 20 sign-in sessions.
create or replace function private.enforce_friend_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.friendships f
       where f.requester_id = new.requester_id or f.addressee_id = new.requester_id) >= 300
     or (select count(*) from public.friendships f
          where f.requester_id = new.addressee_id or f.addressee_id = new.addressee_id) >= 300 then
    raise exception 'friend_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists friendships_limit on public.friendships;
create trigger friendships_limit before insert on public.friendships
  for each row execute function private.enforce_friend_limit();

create or replace function private.trim_account_sessions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.account_sessions
   where id in (
     select s.id from public.account_sessions s
      where s.user_id = new.user_id
      order by s.refreshed_at desc
      offset 19);
  return new;
end;
$$;
drop trigger if exists account_sessions_trim on public.account_sessions;
create trigger account_sessions_trim before insert on public.account_sessions
  for each row execute function private.trim_account_sessions();

-- ---------------------------------------------------------------------
-- Deleting a sign-in account
-- ---------------------------------------------------------------------
-- Used when a player deletes their account, and to undo a sign-up whose
-- profile could not be saved. Removing the auth user cascades to the
-- profile, sessions, friendships and invitations. Only the game server
-- may call it.
create or replace function public.delete_auth_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_server() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from auth.users where id = p_user_id;
end;
$$;
revoke all on function public.delete_auth_user(uuid) from public;
grant execute on function public.delete_auth_user(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Cleanup (hourly, and occasionally on room creation)
-- ---------------------------------------------------------------------
create or replace function public.cleanup_expired()
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform private.cleanup_rooms(500);
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.tts_cache where last_used_at < now() - interval '365 days';
  delete from public.account_sessions where expires_at < now();
  delete from public.room_friend_invites where expires_at < now();
  delete from public.friendships where status = 'pending' and created_at < now() - interval '90 days';
  -- Sign-ups that never got a profile (the server failed half way).
  delete from auth.users u
   where u.created_at < now() - interval '1 day'
     and not exists (select 1 from public.profiles p where p.id = u.id);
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
  delete from public.account_sessions where expires_at < now();
  delete from public.room_friend_invites where expires_at < now();
end;
$$;
revoke all on function public.request_cleanup() from public;
grant execute on function public.request_cleanup() to anon, authenticated, service_role;
