import 'server-only';
import type { GameEvent, GameMode, GameSettings, GameState } from '@/engine';
import { db, dbFail } from './db';

/** Row shapes (snake_case as stored). */
export interface RoomRow {
  id: string;
  code: string;
  channel_id: string;
  name: string;
  mode: GameMode;
  status: 'lobby' | 'in_game' | 'finished' | 'closed';
  locked: boolean;
  allow_join_by_code: boolean;
  settings: GameSettings;
  current_game_id: string | null;
  game_count: number;
  version: number;
  created_at: string;
  expires_at: string;
}

export type MemberKind = 'player' | 'local' | 'device' | 'director' | 'moderator';

export interface MemberRow {
  id: string;
  room_id: string;
  kind: MemberKind;
  display_name: string;
  name_key: string;
  is_host: boolean;
  seat: number;
  session_token_hash: string | null;
  language: 'ar' | 'en';
  joined_at: string;
  last_seen_at: string;
  /** Signed-in account that took this seat, if any. */
  account_id: string | null;
}

export interface GameRow {
  id: string;
  room_id: string;
  game_number: number;
  status: 'active' | 'finished';
  phase: string;
  round: number;
  version: number;
  state: GameState;
}

const ROOM_COLS = 'id, code, channel_id, name, mode, status, locked, allow_join_by_code, settings, current_game_id, game_count, version, created_at, expires_at';
const MEMBER_COLS = 'id, room_id, kind, display_name, name_key, is_host, seat, session_token_hash, language, joined_at, last_seen_at, account_id';

export async function findRoomByCode(code: string): Promise<RoomRow | null> {
  const { data, error } = await db().from('rooms').select(ROOM_COLS).eq('code', code).neq('status', 'closed').maybeSingle();
  if (error) dbFail('findRoomByCode', error);
  return (data as RoomRow | null) ?? null;
}

export async function findRoomById(id: string): Promise<RoomRow | null> {
  const { data, error } = await db().from('rooms').select(ROOM_COLS).eq('id', id).maybeSingle();
  if (error) dbFail('findRoomById', error);
  return (data as RoomRow | null) ?? null;
}

export async function findInvitation(tokenHash: string): Promise<{ id: string; room_id: string } | null> {
  const { data, error } = await db()
    .from('room_invitations')
    .select('id, room_id')
    .eq('token_hash', tokenHash)
    .is('revoked_at', null)
    .maybeSingle();
  if (error) dbFail('findInvitation', error);
  return data ?? null;
}

export async function activeInvitation(roomId: string): Promise<{ id: string } | null> {
  const { data, error } = await db()
    .from('room_invitations')
    .select('id')
    .eq('room_id', roomId)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) dbFail('activeInvitation', error);
  return data ?? null;
}

export async function listMembers(roomId: string): Promise<MemberRow[]> {
  const { data, error } = await db().from('room_members').select(MEMBER_COLS).eq('room_id', roomId).order('seat');
  if (error) dbFail('listMembers', error);
  return (data ?? []) as MemberRow[];
}

export async function findMemberByToken(roomId: string, tokenHash: string): Promise<MemberRow | null> {
  const { data, error } = await db()
    .from('room_members')
    .select(MEMBER_COLS)
    .eq('room_id', roomId)
    .eq('session_token_hash', tokenHash)
    .maybeSingle();
  if (error) dbFail('findMemberByToken', error);
  return (data as MemberRow | null) ?? null;
}

export async function touchMember(memberId: string): Promise<void> {
  await db().from('room_members').update({ last_seen_at: new Date().toISOString() }).eq('id', memberId);
}

export async function loadGame(gameId: string): Promise<GameRow> {
  const { data, error } = await db()
    .from('games')
    .select('id, room_id, game_number, status, phase, round, version, state')
    .eq('id', gameId)
    .single();
  if (error || !data) dbFail('loadGame', error);
  return data as GameRow;
}

export async function commitGameState(gameId: string, expectedVersion: number, state: GameState, events: GameEvent[]): Promise<number | null> {
  const { data, error } = await db().rpc('commit_game_state', {
    p_game_id: gameId,
    p_expected_version: expectedVersion,
    p_state: state,
    p_events: events,
  });
  if (error) dbFail('commitGameState', error);
  return (data as number | null) ?? null;
}

export async function createGameRow(
  roomId: string,
  state: GameState,
  events: GameEvent[],
  expectedRoomVersion: number,
): Promise<number | null> {
  const { data, error } = await db().rpc('create_game', {
    p_room_id: roomId,
    p_game_id: state.gameId,
    p_state: state,
    p_settings: state.settings,
    p_events: events,
    p_expected_room_version: expectedRoomVersion,
  });
  if (error) dbFail('createGame', error);
  return (data as number | null) ?? null;
}

/** Optimistic room update; returns false when the room changed meanwhile. */
export async function updateRoom(room: RoomRow, patch: Partial<Omit<RoomRow, 'id' | 'version'>>): Promise<boolean> {
  const { data, error } = await db()
    .from('rooms')
    .update({ ...patch, version: room.version + 1, updated_at: new Date().toISOString() })
    .eq('id', room.id)
    .eq('version', room.version)
    .select('id');
  if (error) dbFail('updateRoom', error);
  return (data ?? []).length === 1;
}

/**
 * Deletes expired rooms (with all their data), old rate-limit windows and old
 * TTS cache entries. pg_cron runs this hourly; the server also asks for it now
 * and then, so data never piles up if the cron job is missing.
 */
export async function requestCleanup(): Promise<void> {
  const { error } = await db().rpc('request_cleanup');
  if (error) console.warn('[cleanup] request failed', error.message);
}

export async function audit(roomId: string, gameId: string | null, memberId: string | null, action: string, details: Record<string, unknown>): Promise<void> {
  const { error } = await db().from('admin_audit_log').insert({ room_id: roomId, game_id: gameId, member_id: memberId, action, details });
  if (error) console.warn('[audit] insert failed', error.message);
}
