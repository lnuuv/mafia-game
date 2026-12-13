import { NextResponse, type NextRequest } from 'next/server';
import { joinRoomSchema } from '@/lib/schemas';
import { currentAccount } from '@/server/account';
import { sha256Hex } from '@/server/crypto';
import { ApiError } from '@/server/errors';
import { clientKey, handler, rateLimit, readJson } from '@/server/http';
import { findMemberByToken, findRoomByCode } from '@/server/repo';
import { joinRoom } from '@/server/room-service';
import { codeParam } from '@/server/route-utils';
import { cookieName, setSessionCookie } from '@/server/session';

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  await rateLimit(`join:${clientKey(req)}`, 600, 30);
  const input = joinRoomSchema.parse(await readJson(req));
  const room = await findRoomByCode(code);
  if (!room) throw new ApiError('ROOM_NOT_FOUND', 404);

  const existing = req.cookies.get(cookieName(code))?.value;
  const member = existing ? await findMemberByToken(room.id, sha256Hex(existing)) : null;
  const account = await currentAccount(req);
  const { token } = await joinRoom(room, input, member, account?.profile.id ?? null);
  const res = NextResponse.json({ code, joined: true }, { status: token ? 201 : 200 });
  if (token) setSessionCookie(res, code, token);
  return res;
});
