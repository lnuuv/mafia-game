import 'server-only';
import type { NextRequest, NextResponse } from 'next/server';
import type { Actor } from '@/engine';
import { randomToken, sha256Hex } from './crypto';
import { ApiError } from './errors';
import type { MemberRow, RoomRow } from './repo';
import { findMemberByToken, findRoomByCode, touchMember } from './repo';

/**
 * Sessions: each device gets a random 256-bit token per room, stored in an
 * httpOnly cookie. Only its SHA-256 hash is kept in the database. The token
 * is the player's identity for reconnection — no accounts required.
 */
export const SESSION_TTL_SECONDS = 60 * 60 * 48;

export function cookieName(code: string): string {
  return `mf_${code}`;
}

export function newSessionToken(): { token: string; hash: string } {
  const token = randomToken(32);
  return { token, hash: sha256Hex(token) };
}

export function setSessionCookie(res: NextResponse, code: string, token: string): void {
  res.cookies.set(cookieName(code), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse, code: string): void {
  res.cookies.set(cookieName(code), '', { httpOnly: true, path: '/', maxAge: 0 });
}

export interface Session {
  room: RoomRow;
  member: MemberRow;
}

/** Resolves the caller's room membership from the session cookie. */
export async function authenticate(req: NextRequest, code: string): Promise<Session> {
  const room = await findRoomByCode(code);
  if (!room) throw new ApiError('ROOM_NOT_FOUND', 404);
  const token = req.cookies.get(cookieName(code))?.value;
  if (!token || token.length < 20) throw new ApiError('UNAUTHORIZED', 401);
  const member = await findMemberByToken(room.id, sha256Hex(token));
  if (!member) throw new ApiError('UNAUTHORIZED', 401);
  // Presence: refresh at most every 15 seconds.
  if (Date.now() - new Date(member.last_seen_at).getTime() > 15_000) {
    void touchMember(member.id);
  }
  return { room, member };
}

/** Maps an authenticated member to an engine actor. Never trusts client input. */
export function actorFor(room: RoomRow, member: MemberRow): Actor {
  switch (member.kind) {
    case 'player':
      return { kind: 'player', playerId: member.id, isHost: member.is_host && room.mode === 'player_host' };
    case 'device':
      return { kind: 'device' };
    case 'director':
      return { kind: 'director' };
    case 'moderator':
      return { kind: 'moderator' };
    default:
      throw new ApiError('FORBIDDEN', 403);
  }
}

/** Members allowed to change lobby settings for the room. */
export function canManageLobby(member: MemberRow): boolean {
  return member.is_host;
}
