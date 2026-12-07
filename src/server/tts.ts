import 'server-only';
import { sha256Hex } from './crypto';
import { db, fromBytea, toBytea } from './db';
import { ttsEnv } from './env';
import { ApiError } from './errors';

/**
 * Optional server-side text-to-speech. Browsers use the Web Speech API by
 * default; this provider is used only when configured (TTS_PROVIDER) and
 * results are cached so each line is synthesised once.
 */
export function ttsAvailable(): boolean {
  const env = ttsEnv();
  return env.provider !== 'none' && Boolean(env.apiKey);
}

async function synthesize(text: string, language: 'ar' | 'en'): Promise<{ mime: string; data: Buffer }> {
  const env = ttsEnv();
  if (env.provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.model || 'gpt-4o-mini-tts',
        voice: env.voice || 'onyx',
        input: text,
        response_format: 'mp3',
        instructions: 'Speak as a calm, deep, suspenseful game narrator.',
      }),
    });
    if (!res.ok) throw new ApiError('TTS_UNAVAILABLE', 502, { status: res.status });
    return { mime: 'audio/mpeg', data: Buffer.from(await res.arrayBuffer()) };
  }
  if (env.provider === 'elevenlabs') {
    const voice = env.voice || 'pNInz6obpgDQGcFmaJgB';
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': env.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: env.model || 'eleven_multilingual_v2' }),
    });
    if (!res.ok) throw new ApiError('TTS_UNAVAILABLE', 502, { status: res.status });
    return { mime: 'audio/mpeg', data: Buffer.from(await res.arrayBuffer()) };
  }
  if (env.provider === 'google') {
    const res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.apiKey },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: language === 'ar' ? 'ar-XA' : 'en-US', ...(env.voice ? { name: env.voice } : {}) },
        audioConfig: { audioEncoding: 'MP3' },
      }),
    });
    if (!res.ok) throw new ApiError('TTS_UNAVAILABLE', 502, { status: res.status });
    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent) throw new ApiError('TTS_UNAVAILABLE', 502);
    return { mime: 'audio/mpeg', data: Buffer.from(json.audioContent, 'base64') };
  }
  throw new ApiError('TTS_UNAVAILABLE', 501);
}

export async function speak(text: string, language: 'ar' | 'en'): Promise<{ mime: string; data: Buffer }> {
  if (!ttsAvailable()) throw new ApiError('TTS_UNAVAILABLE', 501);
  const env = ttsEnv();
  const key = sha256Hex([env.provider, env.model, env.voice, language, text].join('|'));
  const cached = await db().from('tts_cache').select('mime_type, data').eq('key', key).maybeSingle();
  if (cached.data) return { mime: cached.data.mime_type, data: fromBytea(cached.data.data as string) };
  const audio = await synthesize(text, language);
  await db()
    .from('tts_cache')
    .upsert({ key, provider: env.provider, mime_type: audio.mime, data: toBytea(audio.data) })
    .then(({ error }) => error && console.warn('[tts] cache write failed', error.message));
  return audio;
}
