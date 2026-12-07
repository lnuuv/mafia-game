import { NextResponse, type NextRequest } from 'next/server';
import { handler } from '@/server/http';
import { buildRoomView } from '@/server/room-view';
import { codeParam } from '@/server/route-utils';
import { authenticate } from '@/server/session';

/**
 * The caller's authorised view of the room and game. Also enforces expired
 * timers lazily, so the game advances even if every controller goes quiet.
 */
export const GET = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  const { room, member } = await authenticate(req, code);
  return NextResponse.json(await buildRoomView(room, member));
});
