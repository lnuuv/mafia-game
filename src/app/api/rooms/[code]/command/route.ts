import { NextResponse, type NextRequest } from 'next/server';
import type { GameCommand } from '@/engine';
import { gameCommandSchema, ROOM_COMMAND_TYPES, roomCommandSchema } from '@/lib/schemas';
import { sha256Hex } from '@/server/crypto';
import { ApiError } from '@/server/errors';
import { runGameCommand } from '@/server/game-service';
import { handler, rateLimit, readJson } from '@/server/http';
import { runRoomCommand } from '@/server/room-service';
import { buildRoomView } from '@/server/room-view';
import { codeParam } from '@/server/route-utils';
import { actorFor, authenticate, clearSessionCookie, cookieName } from '@/server/session';

/**
 * Single entry point for every lobby and game command. The server derives
 * the acting identity from the session cookie — never from the request body.
 */
export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  const token = req.cookies.get(cookieName(code))?.value ?? '';
  const [session, body] = await Promise.all([
    authenticate(req, code),
    readJson(req),
    rateLimit(`cmd:${sha256Hex(token).slice(0, 24)}`, 60, 120),
  ]);
  const type = (body as { type?: unknown })?.type;
  if (typeof type !== 'string') throw new ApiError('INVALID_INPUT', 400);

  if (ROOM_COMMAND_TYPES.has(type)) {
    const cmd = roomCommandSchema.parse(body);
    const result = await runRoomCommand(session, cmd);
    if (result.left) {
      const res = NextResponse.json({ left: true });
      clearSessionCookie(res, code);
      return res;
    }
    const member = cmd.type === 'SET_LANGUAGE' ? { ...session.member, language: cmd.language } : session.member;
    return NextResponse.json(await buildRoomView(result.room, member, { tick: false }));
  }

  const cmd = gameCommandSchema.parse(body) as GameCommand;
  const { room, member } = session;
  if (!room.current_game_id || room.status === 'lobby') throw new ApiError('INVALID_INPUT', 409, { reason: 'no_game' });
  await runGameCommand(room, room.current_game_id, actorFor(room, member), cmd, member.id);
  return NextResponse.json(await buildRoomView(room, member, { tick: false }));
});
