import 'server-only';
import type { NarratorVoice } from '@/lib/narration-plan';
import voiceConfig from '@/lib/narrator-voice.json';
import { sha256Hex } from './crypto';
import { db, dbFail, fromBytea, toBytea } from './db';
import { ttsEnv } from './env';
import { ApiError } from './errors';

/**
 * Player names spoken by the narrator.
 *
 * Every other narrator line is a recording shipped with the site (see
 * scripts/generate-narration.mjs). Only names change from game to game, so each
 * name is recorded once per narrator voice and language, with the same voice
 * and settings as those recordings, and kept in `tts_cache` for later games.
 * There is deliberately no endpoint that speaks arbitrary text, so nobody can
 * spend the ElevenLabs allowance on anything but player names.
 */

/** New names per day and per 30 days, to stay inside the free monthly allowance. */
export const NEW_NAMES_PER_DAY = 150;
export const NEW_NAMES_PER_MONTH = 800;

export function ttsAvailable(): boolean {
  const env = ttsEnv();
  return env.provider === 'elevenlabs' && Boolean(env.apiKey);
}

type Language = 'ar' | 'en';
type Audio = { mime: string; data: Buffer };

async function synthesize(text: string, language: Language, voice: NarratorVoice): Promise<Audio> {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceConfig.voices[voice].id)}?output_format=${voiceConfig.outputFormat}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'xi-api-key': ttsEnv().apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      model_id: voiceConfig.modelId,
      voice_settings: voiceConfig.voiceSettings,
      // Spoken as the end of a sentence, like "Last night we lost <name>".
      previous_text: voiceConfig.nameContext[language],
    }),
  });
  if (!res.ok) {
    console.warn('[tts] elevenlabs failed', res.status);
    throw new ApiError('TTS_UNAVAILABLE', 502, { status: res.status });
  }
  return { mime: 'audio/mpeg', data: Buffer.from(await res.arrayBuffer()) };
}

/** Cache key: the same name in the same voice and language is recorded once. */
export function nameVoiceKey(name: string, language: Language, voice: NarratorVoice): string {
  return sha256Hex(
    ['name', 'elevenlabs', voiceConfig.modelId, voiceConfig.voices[voice].id, voiceConfig.outputFormat, language, name.normalize('NFC').trim()].join('|'),
  );
}

async function countNewNames(sinceMs: number): Promise<number> {
  const { count, error } = await db()
    .from('tts_cache')
    .select('key', { count: 'exact', head: true })
    .eq('kind', 'name')
    .gte('created_at', new Date(Date.now() - sinceMs).toISOString());
  if (error) dbFail('countNewNames', error);
  return count ?? 0;
}

/** The recorded voice of one player name: from the cache, or recorded and stored. */
export async function nameVoice(name: string, language: Language, voice: NarratorVoice): Promise<Audio> {
  if (!ttsAvailable()) throw new ApiError('TTS_UNAVAILABLE', 501);
  const key = nameVoiceKey(name, language, voice);

  const cached = await db().from('tts_cache').select('mime_type, data, last_used_at').eq('key', key).maybeSingle();
  if (cached.error) dbFail('nameVoice', cached.error);
  if (cached.data) {
    // Kept for a year after its last use; refresh the date at most weekly.
    if (Date.parse(cached.data.last_used_at as string) < Date.now() - 7 * 86_400_000) {
      await db().from('tts_cache').update({ last_used_at: new Date().toISOString() }).eq('key', key);
    }
    return { mime: cached.data.mime_type as string, data: fromBytea(cached.data.data as string) };
  }

  if ((await countNewNames(86_400_000)) >= NEW_NAMES_PER_DAY || (await countNewNames(30 * 86_400_000)) >= NEW_NAMES_PER_MONTH) {
    throw new ApiError('TTS_UNAVAILABLE', 503, { reason: 'allowance' });
  }

  const audio = await synthesize(name, language, voice);
  const { error } = await db().from('tts_cache').upsert({
    key,
    kind: 'name',
    provider: 'elevenlabs',
    mime_type: audio.mime,
    byte_size: audio.data.length,
    data: toBytea(audio.data),
  });
  // Still return the audio if it could not be stored (for example storage_full).
  if (error) console.warn('[tts] cache write failed', error.message);
  return audio;
}
