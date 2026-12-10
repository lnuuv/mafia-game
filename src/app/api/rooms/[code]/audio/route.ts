import { NextResponse, type NextRequest } from 'next/server';
import { listClips, MAX_CLIP_BYTES, saveClip } from '@/server/audio';
import { ApiError } from '@/server/errors';
import { clientKey, handler, rateLimit } from '@/server/http';
import { signalRoom } from '@/server/realtime';
import { codeParam } from '@/server/route-utils';
import { authenticate } from '@/server/session';

/** Lists the room's custom narrator clips (metadata only). */
export const GET = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  const { room } = await authenticate(req, code);
  return NextResponse.json({ clips: await listClips(room.id) });
});

/** Uploads (or replaces) a clip for a narration event. Host only, ≤ 1 MiB. */
export const POST = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string }> }) => {
  const code = await codeParam(ctx.params);
  const { room, member } = await authenticate(req, code);
  if (!member.is_host) throw new ApiError('FORBIDDEN', 403);
  await rateLimit(`upload:${member.id}`, 600, 20);
  // Per network as well, so making many rooms does not multiply the allowance.
  await rateLimit(`upload-ip:${clientKey(req)}`, 3600, 60);
  await rateLimit(`upload-ip-day:${clientKey(req)}`, 86_400, 150);
  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > MAX_CLIP_BYTES + 16 * 1024) throw new ApiError('FILE_TOO_LARGE', 413, { max: MAX_CLIP_BYTES });
  const form = await req.formData().catch(() => {
    throw new ApiError('INVALID_INPUT', 400);
  });
  const file = form.get('file');
  if (!(file instanceof File)) throw new ApiError('INVALID_INPUT', 400, { field: 'file' });
  const clip = await saveClip(room.id, member.id, {
    eventKey: String(form.get('eventKey') ?? ''),
    language: String(form.get('language') ?? 'any'),
    file,
  });
  await signalRoom(room.channel_id, `a:${Date.now()}`);
  return NextResponse.json({ clip }, { status: 201 });
});
