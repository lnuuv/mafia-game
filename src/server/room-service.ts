import 'server-only';
import { randomUUID } from 'node:crypto';
import {
  analyzeBalance,
  applyPreset,
  createGame,
  cryptoRng,
  defaultSettings,
  hasBlockingIssues,
  MAX_PLAYERS,
  MIN_PLAYERS,
  recommendRoles,
  type GameMode,
  type GameSettings,
} from '@/engine';
import type { RoomCommand } from '@/lib/schemas';
import { inviteToken, nameKey, randomCode, rejoinCode, safeEqual, sha256Hex } from './crypto';
import { db, dbFail, isUniqueViolation } from './db';
import { serverEnv } from './env';
import { ApiError } from './errors';
import { signalRoom } from './realtime';
import type { MemberKind, MemberRow, RoomRow } from './repo';
import { deleteRoomInvite, hasRoomInvite } from './friends';
import { audit, createGameRow, findRoomById, listMembers, updateRoom } from './repo';
import { playingMembers } from './room-view';
import { newSessionToken, type Session } from './session';

const MEMBER_COLS = 'id, room_id, kind, display_name, name_key, is_host, seat, session_token_hash, language, joined_at, last_seen_at, account_id';

/** The member kind that creates (and controls) a room in each mode. */
const CREATOR_KIND: Record<GameMode, MemberKind> = {
  single_device: 'device',
  auto_director: 'director',
  player_host: 'player',
  moderator: 'moderator',
};

const CONTROLLER_NAMES: Record<string, { ar: string; en: string }> = {
  device: { ar: 'الجهاز', en: 'Device' },
  director: { ar: 'الراوي', en: 'Director' },
  moderator: { ar: 'المدير', en: 'Moderator' },
};

async function createInvitation(roomId: string): Promise<string> {
  const env = serverEnv();
  const id = randomUUID();
  const token = inviteToken(env.signingSecret, id);
  const { error } = await db().from('room_invitations').insert({ id, room_id: roomId, token_hash: sha256Hex(token) });
  if (error) dbFail('createInvitation', error);
  return token;
}

async function insertMember(row: {
  room_id: string;
  kind: MemberKind;
  display_name: string;
  is_host: boolean;
  seat: number;
  session_token_hash: string | null;
  language: 'ar' | 'en';
  account_id?: string | null;
}): Promise<{ member: MemberRow | null; error: { code?: string; message?: string } | null }> {
  const { data, error } = await db()
    .from('room_members')
    .insert({ ...row, name_key: nameKey(row.display_name) })
    .select(MEMBER_COLS)
    .single();
  return { member: (data as MemberRow | null) ?? null, error };
}

/** Next free player seat (controllers always sit at seat 0). */
function nextSeat(members: MemberRow[]): number {
  return members.reduce((max, m) => Math.max(max, m.seat), 0) + 1;
}

// ---------------------------------------------------------------------------
// Create / join / rejoin
// ---------------------------------------------------------------------------

export async function createRoom(input: {
  mode: GameMode;
  roomName: string;
  hostName?: string;
  language: 'ar' | 'en';
  /** Signed-in account of the creator, if any. */
  accountId?: string | null;
}): Promise<{ room: RoomRow; token: string }> {
  const kind = CREATOR_KIND[input.mode];
  if (kind === 'player' && !input.hostName) throw new ApiError('INVALID_INPUT', 400, { field: 'hostName' });
  const settings: GameSettings = defaultSettings();

  let room: RoomRow | null = null;
  for (let attempt = 0; attempt < 5 && !room; attempt++) {
    const { data, error } = await db()
      .from('rooms')
      .insert({
        code: randomCode(6),
        name: input.roomName,
        mode: input.mode,
        settings,
        allow_join_by_code: input.mode !== 'single_device',
      })
      .select('*')
      .single();
    if (error && isUniqueViolation(error)) continue;
    if (error) dbFail('createRoom', error);
    room = data as RoomRow;
  }
  if (!room) throw new ApiError('SERVER_ERROR', 500);

  await createInvitation(room.id);
  const session = newSessionToken();
  const name = input.hostName ?? CONTROLLER_NAMES[kind][input.language];
  const { error } = await insertMember({
    room_id: room.id,
    kind,
    display_name: name,
    is_host: true,
    seat: kind === 'player' ? 1 : 0,
    session_token_hash: session.hash,
    language: input.language,
    account_id: input.accountId ?? null,
  });
  if (error) dbFail('createRoom.member', error);
  return { room, token: session.token };
}

/** Gives a signed-in player's existing seat in the room to this device. */
async function reclaimSeat(room: RoomRow, accountId: string): Promise<{ token: string } | null> {
  const members = await listMembers(room.id);
  const seat = members.find((m) => m.account_id === accountId && m.kind !== 'local');
  if (!seat) return null;
  const session = newSessionToken();
  const { error } = await db()
    .from('room_members')
    .update({ session_token_hash: session.hash, last_seen_at: new Date().toISOString() })
    .eq('id', seat.id);
  if (error) dbFail('reclaimSeat', error);
  return { token: session.token };
}

export async function joinRoom(
  room: RoomRow,
  input: { name: string; invite?: string; language: 'ar' | 'en' },
  existingMember: MemberRow | null,
  accountId: string | null = null,
): Promise<{ token: string | null }> {
  if (existingMember) return { token: null }; // already a member: idempotent
  if (room.mode === 'single_device') throw new ApiError('FORBIDDEN', 403, { reason: 'single_device' });
  if (room.status === 'closed') throw new ApiError('ROOM_NOT_FOUND', 404);

  if (accountId) {
    // Signed in and already seated here (another phone): move the seat to this device.
    const reclaimed = await reclaimSeat(room, accountId);
    if (reclaimed) return reclaimed;
  }

  // A friend's invitation counts like the room's invitation link.
  let viaInvite = accountId ? await hasRoomInvite(room.id, accountId) : false;
  if (input.invite && !viaInvite) {
    const { data, error } = await db()
      .from('room_invitations')
      .select('id, room_id')
      .eq('token_hash', sha256Hex(input.invite))
      .is('revoked_at', null)
      .maybeSingle();
    if (error) dbFail('joinRoom.invite', error);
    if (!data || data.room_id !== room.id) throw new ApiError('INVITE_INVALID', 403);
    viaInvite = true;
  }
  if (!viaInvite && !room.allow_join_by_code) throw new ApiError('INVITE_INVALID', 403, { reason: 'invite_required' });
  if (room.locked) throw new ApiError('ROOM_LOCKED', 403);
  if (room.status === 'in_game') throw new ApiError('ROOM_IN_GAME', 409);

  const session = newSessionToken();
  for (let attempt = 0; attempt < 4; attempt++) {
    const members = await listMembers(room.id);
    const players = playingMembers(room, members);
    if (players.length >= Math.min(room.settings.maxPlayers, MAX_PLAYERS)) throw new ApiError('ROOM_FULL', 409);
    const key = nameKey(input.name);
    if (members.some((m) => (m.kind === 'player' || m.kind === 'local') && m.name_key === key)) {
      throw new ApiError('NAME_TAKEN', 409);
    }
    const { error } = await insertMember({
      room_id: room.id,
      kind: 'player',
      display_name: input.name,
      is_host: false,
      seat: nextSeat(members),
      session_token_hash: session.hash,
      language: input.language,
      account_id: accountId,
    });
    if (!error) {
      if (accountId) await deleteRoomInvite(room.id, accountId);
      await signalRoom(room.channel_id, `m:${Date.now()}`);
      return { token: session.token };
    }
    if (isUniqueViolation(error) && accountId && /account/.test(error.message ?? '')) {
      // The same account joined from two phones at once: the later one takes the seat.
      const reclaimed = await reclaimSeat(room, accountId);
      if (reclaimed) return reclaimed;
    }
    if (isUniqueViolation(error)) {
      const fresh = await listMembers(room.id);
      if (fresh.some((m) => (m.kind === 'player' || m.kind === 'local') && m.name_key === key)) throw new ApiError('NAME_TAKEN', 409);
      continue; // seat race: retry
    }
    dbFail('joinRoom', error);
  }
  throw new ApiError('CONFLICT', 409);
}

/** Moves an existing membership to this browser using the name + rejoin code. */
export async function rejoinRoom(room: RoomRow, input: { name: string; rejoinCode: string }): Promise<{ token: string }> {
  const env = serverEnv();
  const key = nameKey(input.name);
  const members = await listMembers(room.id);
  const member = members.find((m) => m.kind !== 'local' && m.name_key === key && safeEqual(rejoinCode(env.signingSecret, m.id), input.rejoinCode));
  if (!member) throw new ApiError('REJOIN_FAILED', 403);
  const session = newSessionToken();
  const { error } = await db()
    .from('room_members')
    .update({ session_token_hash: session.hash, last_seen_at: new Date().toISOString() })
    .eq('id', member.id);
  if (error) dbFail('rejoinRoom', error);
  return { token: session.token };
}

// ---------------------------------------------------------------------------
// Lobby / room commands
// ---------------------------------------------------------------------------

export interface RoomCommandResult {
  room: RoomRow;
  /** Set when the caller's own membership ended (left or room closed). */
  left?: boolean;
}

function requireManager(member: MemberRow): void {
  if (!member.is_host) throw new ApiError('FORBIDDEN', 403);
}

function requireStatus(room: RoomRow, ...allowed: RoomRow['status'][]): void {
  if (!allowed.includes(room.status)) throw new ApiError('ROOM_IN_GAME', 409, { status: room.status });
}

/** Applies a room patch with optimistic concurrency, re-reading on conflict. */
async function patchRoom(
  room: RoomRow,
  build: (current: RoomRow) => Partial<Omit<RoomRow, 'id' | 'version'>>,
): Promise<RoomRow> {
  let current = room;
  for (let attempt = 0; attempt < 4; attempt++) {
    const patch = build(current);
    if (await updateRoom(current, patch)) {
      const fresh = (await findRoomById(current.id))!;
      await signalRoom(fresh.channel_id, `r:${fresh.version}`);
      return fresh;
    }
    const reread = await findRoomById(current.id);
    if (!reread) throw new ApiError('ROOM_NOT_FOUND', 404);
    current = reread;
  }
  throw new ApiError('CONFLICT', 409);
}

async function startGame(session: Session): Promise<RoomRow> {
  const { room, member } = session;
  requireManager(member);
  requireStatus(room, 'lobby', 'finished');
  const members = await listMembers(room.id);
  const players = playingMembers(room, members);
  if (players.length < MIN_PLAYERS) throw new ApiError('TOO_FEW_PLAYERS', 409, { min: MIN_PLAYERS, count: players.length });
  if (players.length > Math.min(room.settings.maxPlayers, MAX_PLAYERS)) throw new ApiError('TOO_MANY_PLAYERS', 409);

  const report = analyzeBalance(room.settings, players.length);
  if (hasBlockingIssues(report)) {
    throw new ApiError('BALANCE_ERRORS', 409, { issues: report.issues.filter((i) => i.severity === 'error') });
  }

  const host = room.mode === 'player_host' ? members.find((m) => m.is_host && m.kind === 'player') : undefined;
  const { state, events } = createGame({
    gameId: randomUUID(),
    mode: room.mode,
    settings: room.settings,
    players: players.map((p) => ({ id: p.id, name: p.display_name })),
    hostPlayerId: host?.id ?? null,
    now: Date.now(),
    rng: cryptoRng(),
  });
  const number = await createGameRow(room.id, state, events, room.version);
  if (number === null) throw new ApiError('CONFLICT', 409);
  const fresh = (await findRoomById(room.id))!;
  await signalRoom(fresh.channel_id, `g:${number}`);
  return fresh;
}

export async function runRoomCommand(session: Session, cmd: RoomCommand): Promise<RoomCommandResult> {
  const { room, member } = session;
  switch (cmd.type) {
    case 'UPDATE_SETTINGS': {
      requireManager(member);
      requireStatus(room, 'lobby', 'finished');
      const next = cmd.settings as GameSettings;
      return { room: await patchRoom(room, () => ({ settings: next })) };
    }
    case 'APPLY_PRESET': {
      requireManager(member);
      requireStatus(room, 'lobby', 'finished');
      const count = playingMembers(room, await listMembers(room.id)).length;
      return { room: await patchRoom(room, (r) => ({ settings: applyPreset(r.settings, cmd.preset, count) })) };
    }
    case 'USE_RECOMMENDED_ROLES': {
      requireManager(member);
      requireStatus(room, 'lobby', 'finished');
      const count = Math.max(MIN_PLAYERS, playingMembers(room, await listMembers(room.id)).length);
      return {
        room: await patchRoom(room, (r) => ({ settings: { ...r.settings, roles: recommendRoles(r.settings.preset, count) } })),
      };
    }
    case 'SET_LOCK': {
      requireManager(member);
      return { room: await patchRoom(room, () => ({ locked: cmd.locked })) };
    }
    case 'SET_JOIN_BY_CODE': {
      requireManager(member);
      if (room.mode === 'single_device') throw new ApiError('FORBIDDEN', 403);
      return { room: await patchRoom(room, () => ({ allow_join_by_code: cmd.allowed })) };
    }
    case 'RENAME_ROOM': {
      requireManager(member);
      return { room: await patchRoom(room, () => ({ name: cmd.name })) };
    }
    case 'KICK': {
      requireManager(member);
      requireStatus(room, 'lobby', 'finished');
      if (cmd.memberId === member.id) throw new ApiError('FORBIDDEN', 403);
      const { data, error } = await db()
        .from('room_members')
        .delete()
        .eq('id', cmd.memberId)
        .eq('room_id', room.id)
        .in('kind', ['player', 'local'])
        .eq('is_host', false)
        .select('id');
      if (error) dbFail('kick', error);
      if (!data?.length) throw new ApiError('INVALID_INPUT', 404);
      await audit(room.id, null, member.id, 'KICK', { memberId: cmd.memberId });
      await signalRoom(room.channel_id, `k:${Date.now()}`);
      return { room };
    }
    case 'ADD_LOCAL_PLAYER': {
      requireManager(member);
      requireStatus(room, 'lobby', 'finished');
      if (room.mode !== 'single_device') throw new ApiError('FORBIDDEN', 403);
      for (let attempt = 0; attempt < 4; attempt++) {
        const members = await listMembers(room.id);
        if (playingMembers(room, members).length >= Math.min(room.settings.maxPlayers, MAX_PLAYERS)) throw new ApiError('ROOM_FULL', 409);
        const key = nameKey(cmd.name);
        if (members.some((m) => m.kind === 'local' && m.name_key === key)) throw new ApiError('NAME_TAKEN', 409);
        const { error } = await insertMember({
          room_id: room.id,
          kind: 'local',
          display_name: cmd.name,
          is_host: false,
          seat: nextSeat(members),
          session_token_hash: null,
          language: member.language,
        });
        if (!error) return { room };
        if (!isUniqueViolation(error)) dbFail('addLocal', error);
      }
      throw new ApiError('CONFLICT', 409);
    }
    case 'REMOVE_LOCAL_PLAYER': {
      requireManager(member);
      requireStatus(room, 'lobby', 'finished');
      const { error } = await db().from('room_members').delete().eq('id', cmd.memberId).eq('room_id', room.id).eq('kind', 'local');
      if (error) dbFail('removeLocal', error);
      return { room };
    }
    case 'START_GAME':
    case 'REMATCH':
      return { room: await startGame(session) };
    case 'BACK_TO_LOBBY': {
      requireManager(member);
      requireStatus(room, 'finished');
      return { room: await patchRoom(room, () => ({ status: 'lobby' })) };
    }
    case 'REGENERATE_INVITE': {
      requireManager(member);
      const { error } = await db()
        .from('room_invitations')
        .update({ revoked_at: new Date().toISOString() })
        .eq('room_id', room.id)
        .is('revoked_at', null);
      if (error) dbFail('revokeInvites', error);
      await createInvitation(room.id);
      await audit(room.id, null, member.id, 'REGENERATE_INVITE', {});
      return { room };
    }
    case 'SET_LANGUAGE': {
      const { error } = await db().from('room_members').update({ language: cmd.language }).eq('id', member.id);
      if (error) dbFail('setLanguage', error);
      return { room };
    }
    case 'LEAVE': {
      if (member.is_host) {
        // The host leaving closes the room for everyone.
        const closed = await patchRoom(room, () => ({ status: 'closed', locked: true }));
        return { room: closed, left: true };
      }
      if (room.status === 'in_game') {
        // Mid-game the seat stays (the player can rejoin); only this browser forgets it.
        await db().from('room_members').update({ session_token_hash: null }).eq('id', member.id);
        return { room, left: true };
      }
      const { error } = await db().from('room_members').delete().eq('id', member.id);
      if (error) dbFail('leave', error);
      await signalRoom(room.channel_id, `l:${Date.now()}`);
      return { room, left: true };
    }
  }
}
