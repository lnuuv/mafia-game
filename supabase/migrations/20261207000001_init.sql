-- =====================================================================
-- MAFIA — initial schema
-- All game data is private: Row Level Security is enabled on every table
-- and only the trusted Next.js server (authenticated with a server key
-- header, or the service role) may read or write. Browsers never query
-- tables directly; they receive per-viewer projections from the API.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Server authentication
-- ---------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- Only the SHA-256 hash of the server key is stored.
create table private.server_keys (
  id smallint primary key default 1 check (id = 1),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
revoke all on private.server_keys from public, anon, authenticated;

-- True when the current PostgREST request carries the valid server key.
create or replace function private.is_server()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select current_user = 'service_role'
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
-- Reference data
-- ---------------------------------------------------------------------
create table public.roles (
  id text primary key check (id ~ '^[a-z_]{2,32}$'),
  default_faction text not null check (default_faction in ('mafia', 'town', 'independent')),
  is_unique boolean not null,
  night_step text,
  card text not null
);

insert into public.roles (id, default_faction, is_unique, night_step, card) values
  ('mafia', 'mafia', false, null, 'mafia'),
  ('mafia_boss', 'mafia', true, null, 'mafia_boss'),
  ('deceiver', 'mafia', true, 'deceiver', 'deceiver'),
  ('hypnotist', 'mafia', true, 'hypnotist', 'hypnotist'),
  ('citizen', 'town', false, null, 'citizen'),
  ('detective', 'town', true, 'detective', 'detective'),
  ('doctor', 'town', true, 'doctor', 'doctor'),
  ('guard', 'town', true, 'guard', 'guard'),
  ('witch', 'town', true, 'witch', 'witch'),
  ('sniper', 'town', true, 'sniper', 'sniper'),
  ('avenger', 'town', true, 'avenger', 'avenger'),
  ('spy', 'town', true, 'spy', 'spy'),
  ('mayor', 'town', true, null, 'mayor'),
  ('jester', 'independent', true, null, 'jester'),
  ('survivor', 'independent', true, null, 'survivor');

-- ---------------------------------------------------------------------
-- Rooms and membership
-- ---------------------------------------------------------------------
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  -- Short human code for manual entry. Not a credential on its own.
  code text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  -- Random id of the realtime broadcast channel (never derived from ids).
  channel_id uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  mode text not null check (mode in ('single_device', 'auto_director', 'player_host', 'moderator')),
  status text not null default 'lobby' check (status in ('lobby', 'in_game', 'finished', 'closed')),
  locked boolean not null default false,
  allow_join_by_code boolean not null default true,
  settings jsonb not null,
  current_game_id uuid,
  game_count int not null default 0,
  version int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 days'
);
create index rooms_expires_at_idx on public.rooms (expires_at);

-- Invitation links. Only token hashes are stored; links can be revoked.
create table public.room_invitations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  uses int not null default 0,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index room_invitations_room_idx on public.room_invitations (room_id);

create table public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  -- player: own phone · local: pass-and-play name (no device) ·
  -- device: the shared phone · director: automated director · moderator: external moderator
  kind text not null check (kind in ('player', 'local', 'device', 'director', 'moderator')),
  display_name text not null check (char_length(display_name) between 1 and 24),
  name_key text not null,
  is_host boolean not null default false,
  seat int not null,
  session_token_hash text unique check (session_token_hash is null or session_token_hash ~ '^[0-9a-f]{64}$'),
  rejoin_code_hash text,
  language text not null default 'ar' check (language in ('ar', 'en')),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (room_id, seat)
);
create index room_members_room_idx on public.room_members (room_id);
-- Player names are unique per room (case/space-insensitive key).
create unique index room_members_player_name_uq on public.room_members (room_id, name_key) where kind in ('player', 'local');
-- At most one host per room.
create unique index room_members_one_host_uq on public.room_members (room_id) where is_host;

-- ---------------------------------------------------------------------
-- Games
-- ---------------------------------------------------------------------
create table public.games (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  game_number int not null,
  mode text not null,
  status text not null default 'active' check (status in ('active', 'finished')),
  phase text not null check (phase in ('LOBBY', 'ROLE_DISTRIBUTION', 'ROLE_REVEAL', 'NIGHT', 'MORNING', 'DISCUSSION', 'ACCUSATION', 'DEFENSE', 'VOTING', 'ELIMINATION', 'GAME_OVER')),
  round int not null default 0,
  -- Optimistic concurrency: every commit must name the version it read.
  version int not null default 1,
  -- Authoritative engine snapshot. Never sent to browsers as-is.
  state jsonb not null,
  settings jsonb not null,
  winner jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (room_id, game_number)
);
create index games_room_idx on public.games (room_id);
alter table public.rooms
  add constraint rooms_current_game_fk foreign key (current_game_id) references public.games (id) on delete set null;
create index rooms_current_game_idx on public.rooms (current_game_id);

create table public.game_players (
  game_id uuid not null references public.games (id) on delete cascade,
  member_id uuid not null references public.room_members (id) on delete cascade,
  seat int not null,
  role_id text references public.roles (id),
  faction text check (faction in ('mafia', 'town', 'independent')),
  statuses jsonb not null default '[]'::jsonb,
  alive boolean not null default true,
  death_round int,
  death_cause text,
  locked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (game_id, member_id),
  unique (game_id, seat)
);
create index game_players_member_idx on public.game_players (member_id);
create index game_players_role_idx on public.game_players (role_id);

create table public.lover_relationships (
  game_id uuid primary key references public.games (id) on delete cascade,
  member_a uuid not null references public.room_members (id) on delete cascade,
  member_b uuid not null references public.room_members (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (member_a <> member_b)
);
create index lover_relationships_a_idx on public.lover_relationships (member_a);
create index lover_relationships_b_idx on public.lover_relationships (member_b);

create table public.game_phases (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  round int not null,
  phase text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index game_phases_game_idx on public.game_phases (game_id, id);

create table public.player_actions (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  round int not null,
  step text not null,
  actor_id uuid not null references public.room_members (id) on delete cascade,
  action_kind text not null,
  target_id uuid references public.room_members (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- One action of each kind per player per night.
  unique (game_id, round, actor_id, action_kind)
);
create index player_actions_actor_idx on public.player_actions (actor_id);
create index player_actions_target_idx on public.player_actions (target_id);

create table public.accusations (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  round int not null,
  accuser_id uuid references public.room_members (id) on delete cascade,
  accused_id uuid not null references public.room_members (id) on delete cascade,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now()
);
create index accusations_game_idx on public.accusations (game_id, round);
create index accusations_accuser_idx on public.accusations (accuser_id);
create index accusations_accused_idx on public.accusations (accused_id);

create table public.votes (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  round int not null,
  ballot int not null,
  voter_id uuid not null references public.room_members (id) on delete cascade,
  target_id uuid references public.room_members (id) on delete cascade, -- null = abstain
  weight int not null default 1 check (weight between 1 and 5),
  created_at timestamptz not null default now(),
  -- Database-level guarantee against double voting.
  unique (game_id, round, ballot, voter_id)
);
create index votes_voter_idx on public.votes (voter_id);
create index votes_target_idx on public.votes (target_id);

create table public.game_events (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  seq int not null,
  type text not null,
  -- public | moderator | mafia | player:<member id>
  visibility text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (game_id, seq)
);

create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms (id) on delete cascade,
  game_id uuid references public.games (id) on delete cascade,
  member_id uuid references public.room_members (id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index admin_audit_log_room_idx on public.admin_audit_log (room_id, id);
create index admin_audit_log_game_idx on public.admin_audit_log (game_id);
create index admin_audit_log_member_idx on public.admin_audit_log (member_id);

-- ---------------------------------------------------------------------
-- Audio
-- ---------------------------------------------------------------------
-- Custom narrator clips uploaded by a room host (max 1 MiB each).
create table public.audio_assets (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  event_key text not null check (event_key ~ '^[a-z0-9_.:-]{1,64}$'),
  language text not null check (language in ('ar', 'en', 'any')),
  mime_type text not null check (mime_type in ('audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm', 'audio/mp4', 'audio/x-m4a', 'audio/aac')),
  byte_size int not null check (byte_size between 1 and 1048576),
  data bytea not null,
  uploaded_by uuid references public.room_members (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (room_id, event_key, language)
);
create index audio_assets_uploaded_by_idx on public.audio_assets (uploaded_by);

-- Server-side text-to-speech cache (only used when a TTS provider is configured).
create table public.tts_cache (
  key text primary key check (key ~ '^[0-9a-f]{64}$'),
  provider text not null,
  mime_type text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Rate limiting
-- ---------------------------------------------------------------------
create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits int not null
);

-- ---------------------------------------------------------------------
-- Row Level Security: server-only access on every table
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'roles', 'rooms', 'room_invitations', 'room_members', 'games', 'game_players',
    'lover_relationships', 'game_phases', 'player_actions', 'accusations', 'votes',
    'game_events', 'admin_audit_log', 'audio_assets', 'tts_cache', 'rate_limits'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy server_only on public.%I for all to anon, authenticated using ((select private.is_server())) with check ((select private.is_server()))',
      t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------

-- Fixed-window rate limiter. Returns true while under the limit.
create or replace function public.hit_rate_limit(p_key text, p_window_seconds int, p_max int)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_hits int;
begin
  if not private.is_server() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_max;
end;
$$;

-- Projects engine events into the relational history tables.
create or replace function private.project_events(p_game_id uuid, p_events jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_seq int;
  e jsonb;
  a jsonb;
  v_type text;
  v_payload jsonb;
begin
  select coalesce(max(seq), 0) into v_seq from public.game_events where game_id = p_game_id;
  for e in select value from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    v_type := e ->> 'type';
    v_payload := coalesce(e -> 'payload', '{}'::jsonb);
    insert into public.game_events (game_id, seq, type, visibility, payload)
    values (p_game_id, v_seq, v_type, coalesce(e ->> 'visibility', 'moderator'), v_payload);

    if v_type = 'VOTE_SUBMITTED' then
      insert into public.votes (game_id, round, ballot, voter_id, target_id, weight)
      values (p_game_id, (v_payload ->> 'round')::int, (v_payload ->> 'ballot')::int,
              (v_payload ->> 'voterId')::uuid, (v_payload ->> 'targetId')::uuid,
              coalesce((v_payload ->> 'weight')::int, 1));

    elsif v_type = 'ROLE_ACTION_SUBMITTED' then
      for a in select value from jsonb_array_elements(coalesce(v_payload -> 'actions', '[]'::jsonb)) loop
        if a ->> 'targetId' is not null then
          insert into public.player_actions (game_id, round, step, actor_id, action_kind, target_id)
          values (p_game_id, (v_payload ->> 'round')::int, v_payload ->> 'step',
                  (v_payload ->> 'actorId')::uuid, a ->> 'kind', (a ->> 'targetId')::uuid);
        end if;
      end loop;

    elsif v_type = 'ACCUSATION_SUBMITTED' then
      if v_payload ->> 'accuserId' is not null then
        update public.accusations set withdrawn_at = now()
         where game_id = p_game_id and round = (v_payload ->> 'round')::int
           and accuser_id = (v_payload ->> 'accuserId')::uuid and withdrawn_at is null;
      end if;
      insert into public.accusations (game_id, round, accuser_id, accused_id)
      values (p_game_id, (v_payload ->> 'round')::int, (v_payload ->> 'accuserId')::uuid, (v_payload ->> 'accusedId')::uuid);

    elsif v_type = 'ACCUSATION_WITHDRAWN' then
      update public.accusations set withdrawn_at = now()
       where game_id = p_game_id and round = (v_payload ->> 'round')::int
         and accuser_id = (v_payload ->> 'accuserId')::uuid and withdrawn_at is null;

    elsif v_type in ('ROLES_ASSIGNED', 'ROLES_CONFIRMED') then
      update public.game_players gp
         set role_id = x ->> 'roleId',
             faction = x ->> 'faction',
             statuses = coalesce(x -> 'statuses', '[]'::jsonb),
             locked_at = case when v_type = 'ROLES_CONFIRMED' then now() else gp.locked_at end,
             updated_at = now()
        from jsonb_array_elements(coalesce(v_payload -> 'assignments', '[]'::jsonb)) as x
       where gp.game_id = p_game_id and gp.member_id = (x ->> 'playerId')::uuid;

    elsif v_type = 'ROLE_CHANGED' then
      update public.game_players set role_id = v_payload ->> 'roleId', updated_at = now()
       where game_id = p_game_id and member_id = (v_payload ->> 'playerId')::uuid;

    elsif v_type = 'LOVERS_LINKED' then
      insert into public.lover_relationships (game_id, member_a, member_b)
      values (p_game_id, (v_payload ->> 'a')::uuid, (v_payload ->> 'b')::uuid)
      on conflict (game_id) do update set member_a = excluded.member_a, member_b = excluded.member_b;

    elsif v_type = 'PLAYER_ELIMINATED' then
      update public.game_players
         set alive = false, death_round = (v_payload ->> 'round')::int, death_cause = v_payload ->> 'cause', updated_at = now()
       where game_id = p_game_id and member_id = (v_payload ->> 'playerId')::uuid;

    elsif v_type = 'PLAYER_REVIVED' then
      update public.game_players set alive = true, death_round = null, death_cause = null, updated_at = now()
       where game_id = p_game_id and member_id = (v_payload ->> 'playerId')::uuid;

    elsif v_type = 'PHASE_CHANGED' then
      update public.game_phases set ended_at = now() where game_id = p_game_id and ended_at is null;
      insert into public.game_phases (game_id, round, phase)
      values (p_game_id, coalesce((v_payload ->> 'round')::int, 0), v_payload ->> 'to');
    end if;
  end loop;
end;
$$;
revoke all on function private.project_events(uuid, jsonb) from public;
grant execute on function private.project_events(uuid, jsonb) to anon, authenticated, service_role;

-- Atomically creates a game for a room (players, events, room pointer).
create or replace function public.create_game(
  p_room_id uuid,
  p_game_id uuid,
  p_state jsonb,
  p_settings jsonb,
  p_events jsonb,
  p_expected_room_version int
)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_number int;
begin
  if not private.is_server() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.rooms
     set game_count = game_count + 1,
         status = 'in_game',
         current_game_id = null,
         version = version + 1,
         updated_at = now(),
         expires_at = greatest(expires_at, now() + interval '1 day')
   where id = p_room_id and version = p_expected_room_version and status <> 'in_game'
  returning game_count into v_number;
  if v_number is null then
    return null; -- concurrent start or already in game
  end if;

  insert into public.games (id, room_id, game_number, mode, status, phase, round, version, state, settings)
  values (p_game_id, p_room_id, v_number, p_state ->> 'mode', p_state ->> 'status', p_state ->> 'phase',
          (p_state ->> 'round')::int, 1, p_state, p_settings);

  insert into public.game_players (game_id, member_id, seat)
  select p_game_id, (p ->> 'id')::uuid, (p ->> 'seat')::int
    from jsonb_each(p_state -> 'players') as j(k, p);

  update public.rooms set current_game_id = p_game_id where id = p_room_id;
  perform private.project_events(p_game_id, p_events);
  return v_number;
end;
$$;

-- Optimistic commit of a new engine state plus its events.
-- Returns the new version, or null when another writer got there first.
create or replace function public.commit_game_state(
  p_game_id uuid,
  p_expected_version int,
  p_state jsonb,
  p_events jsonb
)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_version int;
  v_room uuid;
begin
  if not private.is_server() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.games
     set state = p_state,
         phase = p_state ->> 'phase',
         round = (p_state ->> 'round')::int,
         status = p_state ->> 'status',
         winner = p_state -> 'win',
         version = version + 1,
         updated_at = now(),
         ended_at = case when p_state ->> 'status' = 'finished' then coalesce(ended_at, now()) else ended_at end
   where id = p_game_id and version = p_expected_version
  returning version, room_id into v_version, v_room;
  if v_version is null then
    return null;
  end if;
  if p_state ->> 'status' = 'finished' then
    update public.rooms set status = 'finished', version = version + 1, updated_at = now()
     where id = v_room and current_game_id = p_game_id;
  end if;
  perform private.project_events(p_game_id, p_events);
  return v_version;
end;
$$;

-- Housekeeping (scheduled hourly when pg_cron is available).
create or replace function public.cleanup_expired()
returns void
language sql
set search_path = ''
as $$
  delete from public.rooms where expires_at < now();
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.tts_cache where created_at < now() - interval '30 days';
$$;

revoke all on function public.hit_rate_limit(text, int, int) from public;
revoke all on function public.create_game(uuid, uuid, jsonb, jsonb, jsonb, int) from public;
revoke all on function public.commit_game_state(uuid, int, jsonb, jsonb) from public;
revoke all on function public.cleanup_expired() from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, int, int) to anon, authenticated, service_role;
grant execute on function public.create_game(uuid, uuid, jsonb, jsonb, jsonb, int) to anon, authenticated, service_role;
grant execute on function public.commit_game_state(uuid, int, jsonb, jsonb) to anon, authenticated, service_role;
