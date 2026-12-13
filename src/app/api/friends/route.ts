import { NextResponse, type NextRequest } from 'next/server';
import { friendActionSchema } from '@/lib/account';
import { requireAccount } from '@/server/account';
import { acceptFriend, listFriends, removeFriend, requestFriend } from '@/server/friends';
import { handler, rateLimit, readJson } from '@/server/http';

/** Friends, and friend requests both ways. */
export const GET = handler(async (req: NextRequest) => {
  const session = await requireAccount(req);
  await rateLimit(`friends-list:${session.profile.id}`, 60, 30);
  return NextResponse.json(await listFriends(session.profile));
});

/** request: send a request (by friend ID) · accept: accept theirs · remove: decline, cancel or unfriend. */
export const POST = handler(async (req: NextRequest) => {
  const session = await requireAccount(req);
  await rateLimit(`friends:${session.profile.id}`, 600, 60);
  const { action, code } = friendActionSchema.parse(await readJson(req, 4096));
  const relation =
    action === 'request'
      ? await requestFriend(session.profile, code)
      : action === 'accept'
        ? await acceptFriend(session.profile, code)
        : await removeFriend(session.profile, code);
  return NextResponse.json({ relation });
});
