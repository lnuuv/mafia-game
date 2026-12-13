import { NextResponse, type NextRequest } from 'next/server';
import { roomInviteSchema } from '@/lib/account';
import { requireAccount } from '@/server/account';
import { canInviteFriends, inviteFriendToRoom, listRoomFriends } from '@/server/friends';
import { handler, rateLimit, readJson } from '@/server/http';
import { codeParam } from '@/server/route-utils';
import { authenticate } from '@/server/session';

/** The caller's friends, marked as in this room / invited / not yet. */
export const GET = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  const { room, member } = await authenticate(req, code);
  const account = await requireAccount(req);
  await rateLimit(`room-friends:${account.profile.id}`, 60, 30);
  if (!canInviteFriends(room, member)) return NextResponse.json({ canInvite: false, friends: [] });
  return NextResponse.json({ canInvite: true, friends: await listRoomFriends(room, account.profile) });
});

/** Invites a friend into this room: they get a notice and join with one tap. */
export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  const { room, member } = await authenticate(req, code);
  const account = await requireAccount(req);
  await rateLimit(`room-invite:${account.profile.id}`, 600, 40);
  const { friend } = roomInviteSchema.parse(await readJson(req, 4096));
  await inviteFriendToRoom(room, member, account.profile, friend);
  return NextResponse.json({ friends: await listRoomFriends(room, account.profile) });
});
