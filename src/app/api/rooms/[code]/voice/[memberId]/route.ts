import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { NARRATOR_VOICES, type NarratorVoice } from '@/lib/narration-plan';
import { languageSchema } from '@/lib/schemas';
import { ApiError } from '@/server/errors';
import { handler, rateLimit } from '@/server/http';
import { listMembers } from '@/server/repo';
import { codeParam } from '@/server/route-utils';
import { authenticate } from '@/server/session';
import { nameVoice } from '@/server/tts';

const memberIdSchema = z.string().uuid();
const voiceSchema = z.enum(NARRATOR_VOICES as [NarratorVoice, ...NarratorVoice[]]);

/**
 * The narrator's recording of a player's name (`?lang=ar|en&voice=<narrator voice>`). Room members
 * only, and only for names of players in that room, so the voice allowance
 * cannot be spent on arbitrary text.
 */
export const GET = handler(async (req: NextRequest, ctx: { params: Promise<{ code: string; memberId: string }> }) => {
  const code = await codeParam(ctx.params);
  const memberId = memberIdSchema.safeParse((await ctx.params).memberId);
  const language = languageSchema.safeParse(req.nextUrl.searchParams.get('lang'));
  const voice = voiceSchema.safeParse(req.nextUrl.searchParams.get('voice'));
  if (!memberId.success || !language.success || !voice.success) throw new ApiError('INVALID_INPUT', 400);

  const { room, member } = await authenticate(req, code);
  await rateLimit(`voice:${member.id}`, 600, 200);
  const target = (await listMembers(room.id)).find((m) => m.id === memberId.data && (m.kind === 'player' || m.kind === 'local'));
  if (!target) throw new ApiError('INVALID_INPUT', 404);

  const audio = await nameVoice(target.display_name, language.data, voice.data);
  return new Response(new Uint8Array(audio.data), {
    headers: { 'Content-Type': audio.mime, 'Cache-Control': 'private, max-age=604800' },
  });
});
