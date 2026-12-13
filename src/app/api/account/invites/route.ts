import { NextResponse, type NextRequest } from 'next/server';
import { inviteAnswerSchema } from '@/lib/account';
import { requireAccount } from '@/server/account';
import { sha256Hex } from '@/server/crypto';
import { ApiError } from '@/server/errors';
import { declineInvite, findMyInvite, listMyInvites } from '@/server/friends';
import { handler, rateLimit, readJson } from '@/server/http';
import { findMemberByToken, findRoomById } from '@/server/repo';
import { joinRoom } from '@/server/room-service';
import { cookieName, setSessionCookie } from '@/server/session';

/** Games that friends invited this account to. */
export const GET = handler(async (req: NextRequest) => {
  const session = await requireAccount(req);
  await rateLimit(`invites:${session.profile.id}`, 60, 30);
  return NextResponse.json({ invites: await listMyInvites(session.profile) });
});

/** Accepts (joins the room with the username) or declines an invitation. */
export const POST = handler(async (req: NextRequest) => {
  const session = await requireAccount(req);
  await rateLimit(`invite-answer:${session.profile.id}`, 600, 30);
  const { id, action, language } = inviteAnswerSchema.parse(await readJson(req, 4096));
  if (action === 'decline') {
    await declineInvite(session.profile, id);
    return NextResponse.json({ ok: true });
  }
  const invite = await findMyInvite(session.profile, id);
  const room = invite ? await findRoomById(invite.room_id) : null;
  if (!room || room.status === 'closed') throw new ApiError('INVITE_EXPIRED', 410);

  const existing = req.cookies.get(cookieName(room.code))?.value;
  const member = existing ? await findMemberByToken(room.id, sha256Hex(existing)) : null;
  const { token } = await joinRoom(room, { name: session.profile.username, language }, member, session.profile.id);
  const res = NextResponse.json({ code: room.code });
  if (token) setSessionCookie(res, room.code, token);
  return res;
});
