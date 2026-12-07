import { NextResponse, type NextRequest } from 'next/server';
import { sha256Hex } from '@/server/crypto';
import { ApiError } from '@/server/errors';
import { clientKey, handler, rateLimit } from '@/server/http';
import { findInvitation, findRoomById } from '@/server/repo';

/** Resolves an invitation token to its room (used by `/j/<token>`). */
export const GET = handler(async (req: NextRequest, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  await rateLimit(`invite:${clientKey(req)}`, 60, 30);
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw new ApiError('INVITE_INVALID', 404);
  const invitation = await findInvitation(sha256Hex(token));
  const room = invitation ? await findRoomById(invitation.room_id) : null;
  if (!room || room.status === 'closed') throw new ApiError('INVITE_INVALID', 404);
  return NextResponse.json({ code: room.code, name: room.name, mode: room.mode, status: room.status, locked: room.locked });
});
