import 'server-only';
import { NARRATION_CLIP_KEY_SET } from '@/lib/narration-keys';
import { db, dbFail, fromBytea, toBytea } from './db';
import { ApiError } from './errors';

export const MAX_CLIP_BYTES = 1024 * 1024;
/** Per-room limits, so one room cannot fill the database (also enforced by a database trigger). */
export const MAX_ROOM_CLIPS = 40;
export const MAX_ROOM_AUDIO_BYTES = 20 * 1024 * 1024;

const MIME_ALIASES: Record<string, string> = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/m4a': 'audio/x-m4a',
};

/** Detects the real audio container from magic bytes (never trust the client's type). */
export function sniffAudio(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  const ascii = (start: number, len: number) => buf.subarray(start, start + len).toString('latin1');
  if (ascii(0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
    // MPEG audio, or ADTS AAC (0xFFF1/0xFFF9).
    return (buf[1] & 0xf6) === 0xf0 ? 'audio/aac' : 'audio/mpeg';
  }
  if (ascii(0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return 'audio/wav';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm';
  if (ascii(4, 4) === 'ftyp') return 'audio/mp4';
  return null;
}

export interface ClipMeta {
  id: string;
  eventKey: string;
  language: 'ar' | 'en' | 'any';
  mimeType: string;
  byteSize: number;
}

export async function listClips(roomId: string): Promise<ClipMeta[]> {
  const { data, error } = await db()
    .from('audio_assets')
    .select('id, event_key, language, mime_type, byte_size')
    .eq('room_id', roomId)
    .order('event_key');
  if (error) dbFail('listClips', error);
  return (data ?? []).map((r) => ({
    id: r.id,
    eventKey: r.event_key,
    language: r.language,
    mimeType: r.mime_type,
    byteSize: r.byte_size,
  }));
}

export async function saveClip(
  roomId: string,
  memberId: string,
  input: { eventKey: string; language: string; file: File },
): Promise<ClipMeta> {
  if (!NARRATION_CLIP_KEY_SET.has(input.eventKey)) throw new ApiError('INVALID_INPUT', 400, { field: 'eventKey' });
  if (!['ar', 'en', 'any'].includes(input.language)) throw new ApiError('INVALID_INPUT', 400, { field: 'language' });
  if (input.file.size > MAX_CLIP_BYTES) throw new ApiError('FILE_TOO_LARGE', 413, { max: MAX_CLIP_BYTES });
  const buf = Buffer.from(await input.file.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_CLIP_BYTES) throw new ApiError('FILE_TOO_LARGE', 413, { max: MAX_CLIP_BYTES });
  const sniffed = sniffAudio(buf);
  if (!sniffed) throw new ApiError('UNSUPPORTED_FILE', 415);
  // Replacing a clip for the same cue and language does not add to the room's total.
  const others = (await listClips(roomId)).filter((c) => !(c.eventKey === input.eventKey && c.language === input.language));
  const usedBytes = others.reduce((sum, c) => sum + c.byteSize, 0);
  if (others.length + 1 > MAX_ROOM_CLIPS || usedBytes + buf.length > MAX_ROOM_AUDIO_BYTES) {
    throw new ApiError('AUDIO_QUOTA', 413, { maxClips: MAX_ROOM_CLIPS, maxBytes: MAX_ROOM_AUDIO_BYTES });
  }
  const declared = MIME_ALIASES[input.file.type] ?? input.file.type;
  // Keep the declared subtype when it is compatible (e.g. m4a inside an mp4 container).
  const mime = declared === 'audio/x-m4a' && sniffed === 'audio/mp4' ? declared : sniffed;

  const { data, error } = await db()
    .from('audio_assets')
    .upsert(
      {
        room_id: roomId,
        event_key: input.eventKey,
        language: input.language,
        mime_type: mime,
        byte_size: buf.length,
        data: toBytea(buf),
        uploaded_by: memberId,
      },
      { onConflict: 'room_id,event_key,language' },
    )
    .select('id, event_key, language, mime_type, byte_size')
    .single();
  // Quota errors raised by the database trigger (see the hardening migration).
  if (error?.message?.includes('audio_quota')) throw new ApiError('AUDIO_QUOTA', 413, { maxClips: MAX_ROOM_CLIPS, maxBytes: MAX_ROOM_AUDIO_BYTES });
  if (error?.message?.includes('storage_full')) throw new ApiError('STORAGE_FULL', 507);
  if (error || !data) dbFail('saveClip', error);
  return { id: data.id, eventKey: data.event_key, language: data.language, mimeType: data.mime_type, byteSize: data.byte_size };
}

export async function loadClip(roomId: string, clipId: string): Promise<{ mime: string; data: Buffer } | null> {
  const { data, error } = await db()
    .from('audio_assets')
    .select('mime_type, data')
    .eq('room_id', roomId)
    .eq('id', clipId)
    .maybeSingle();
  if (error) dbFail('loadClip', error);
  if (!data) return null;
  return { mime: data.mime_type, data: fromBytea(data.data as string) };
}

export async function deleteClip(roomId: string, clipId: string): Promise<void> {
  const { error } = await db().from('audio_assets').delete().eq('room_id', roomId).eq('id', clipId);
  if (error) dbFail('deleteClip', error);
}
