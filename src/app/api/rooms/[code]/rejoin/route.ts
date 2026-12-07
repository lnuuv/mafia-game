import { NextResponse, type NextRequest } from 'next/server';
import { rejoinSchema } from '@/lib/schemas';
import { ApiError } from '@/server/errors';
import { clientKey, handler, rateLimit, readJson } from '@/server/http';
import { findRoomByCode } from '@/server/repo';
import { rejoinRoom } from '@/server/room-service';
import { codeParam } from '@/server/route-utils';
import { setSessionCookie } from '@/server/session';

/** Moves a membership to this browser (name + 6-character rejoin code). */
export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  await rateLimit(`rejoin:${clientKey(req)}`, 600, 10);
  await rateLimit(`rejoin-room:${code}`, 600, 30);
  const input = rejoinSchema.parse(await readJson(req));
  const room = await findRoomByCode(code);
  if (!room) throw new ApiError('ROOM_NOT_FOUND', 404);
  const { token } = await rejoinRoom(room, input);
  const res = NextResponse.json({ code, rejoined: true });
  setSessionCookie(res, code, token);
  return res;
});
