import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { languageSchema, roomCodeSchema } from '@/lib/schemas';
import { errorResponse, rateLimit, readJson } from '@/server/http';
import { authenticate } from '@/server/session';
import { speak, ttsAvailable } from '@/server/tts';

const bodySchema = z.object({
  code: roomCodeSchema,
  text: z.string().min(1).max(400),
  language: languageSchema,
});

/** Reports whether server TTS is configured (the client falls back to the browser voice). */
export async function GET(): Promise<Response> {
  return NextResponse.json({ available: ttsAvailable() }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Synthesises narrator speech. Only room members may use it (no open TTS proxy). */
export async function POST(req: NextRequest): Promise<Response> {
  try {
    const body = bodySchema.parse(await readJson(req, 4096));
    const { member } = await authenticate(req, body.code);
    await rateLimit(`tts:${member.id}`, 60, 60);
    const audio = await speak(body.text, body.language);
    return new Response(new Uint8Array(audio.data), {
      headers: { 'Content-Type': audio.mime, 'Cache-Control': 'private, max-age=86400' },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
