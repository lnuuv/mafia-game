import { NextResponse, type NextRequest } from 'next/server';
import { friendCodeSchema } from '@/lib/account';
import { requireAccount } from '@/server/account';
import { ApiError } from '@/server/errors';
import { lookupFriend } from '@/server/friends';
import { handler, rateLimit } from '@/server/http';

/** Finds a player by friend ID (signed-in players only, to keep usernames from being harvested). */
export const GET = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const session = await requireAccount(req);
  await rateLimit(`friend-lookup:${session.profile.id}`, 600, 60);
  const parsed = friendCodeSchema.safeParse((await ctx.params).code);
  if (!parsed.success) throw new ApiError('FRIEND_NOT_FOUND', 404);
  return NextResponse.json(await lookupFriend(session.profile, parsed.data));
});
