import { NextResponse, type NextRequest } from 'next/server';
import { currentAccount } from '@/server/account';
import { sha256Hex } from '@/server/crypto';
import { ApiError } from '@/server/errors';
import { hasRoomInvite } from '@/server/friends';
import { clientKey, handler, rateLimit } from '@/server/http';
import { findMemberByToken, findRoomByCode, listMembers } from '@/server/repo';
import { playingMembers } from '@/server/room-view';
import { codeParam } from '@/server/route-utils';
import { cookieName } from '@/server/session';

/**
 * Public room preview used by the join screen. Reveals nothing about the game
 * and, when joining by code is disabled, nothing beyond "invite required".
 */
export const GET = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  await rateLimit(`lookup:${clientKey(req)}`, 60, 40);
  const room = await findRoomByCode(code);
  if (!room) throw new ApiError('ROOM_NOT_FOUND', 404);

  const token = req.cookies.get(cookieName(code))?.value;
  const member = token ? await findMemberByToken(room.id, sha256Hex(token)) : null;
  // A friend's invitation opens the room to this signed-in player like the invitation link.
  const account = member ? null : await currentAccount(req);
  const friendInvite = account ? await hasRoomInvite(room.id, account.profile.id) : false;
  if (!member && !room.allow_join_by_code && !friendInvite) {
    return NextResponse.json({ code, joinByCode: false, isMember: false });
  }
  const players = playingMembers(room, await listMembers(room.id));
  return NextResponse.json({
    code,
    joinByCode: room.allow_join_by_code,
    isMember: Boolean(member),
    friendInvite,
    name: room.name,
    mode: room.mode,
    status: room.status,
    locked: room.locked,
    playerCount: players.length,
    maxPlayers: room.settings.maxPlayers,
  });
});
