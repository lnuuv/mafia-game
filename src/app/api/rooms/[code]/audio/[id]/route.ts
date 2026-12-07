import { NextResponse, type NextRequest } from 'next/server';
import { deleteClip, loadClip } from '@/server/audio';
import { ApiError } from '@/server/errors';
import { errorResponse } from '@/server/http';
import { codeParam } from '@/server/route-utils';
import { authenticate } from '@/server/session';

type Ctx = { params: Promise<{ code: string; id: string }> };

async function clipId(params: Ctx['params']): Promise<string> {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError('INVALID_INPUT', 404);
  return id;
}

/** Streams one clip to room members (private, cacheable per browser). */
export async function GET(req: NextRequest, ctx: Ctx): Promise<Response> {
  try {
    const code = await codeParam(ctx.params);
    const id = await clipId(ctx.params);
    const { room } = await authenticate(req, code);
    const clip = await loadClip(room.id, id);
    if (!clip) throw new ApiError('INVALID_INPUT', 404);
    return new Response(new Uint8Array(clip.data), {
      headers: {
        'Content-Type': clip.mime,
        'Content-Length': String(clip.data.length),
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx): Promise<Response> {
  try {
    const code = await codeParam(ctx.params);
    const id = await clipId(ctx.params);
    const { room, member } = await authenticate(req, code);
    if (!member.is_host) throw new ApiError('FORBIDDEN', 403);
    await deleteClip(room.id, id);
    return NextResponse.json({ deleted: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
