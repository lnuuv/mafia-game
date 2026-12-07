import { NextResponse, type NextRequest } from 'next/server';
import { createRoomSchema } from '@/lib/schemas';
import { clientKey, handler, rateLimit, readJson } from '@/server/http';
import { createRoom } from '@/server/room-service';
import { setSessionCookie } from '@/server/session';

/** Creates a room; the caller becomes its host/controller. */
export const POST = handler(async (req: NextRequest) => {
  await rateLimit(`create:${clientKey(req)}`, 600, 10);
  const input = createRoomSchema.parse(await readJson(req));
  const { room, token } = await createRoom(input);
  const res = NextResponse.json({ code: room.code }, { status: 201 });
  setSessionCookie(res, room.code, token);
  return res;
});
