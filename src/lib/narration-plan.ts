import type { NarrationCue } from '@/engine/types';
import manifest from './narration-clips.json';
import voiceConfig from './narrator-voice.json';

/**
 * How a narration cue is played from recordings.
 *
 * Fixed lines are recordings shipped with the site, one set per narrator voice
 * (`narration-clips.json`, written by scripts/generate-narration.mjs). Lines
 * with player names are played as recording + name + recording, where each
 * name is a separate recording fetched from the server and cached.
 */

export type NarrationLanguage = 'ar' | 'en';
export type NarratorVoice = keyof typeof voiceConfig.voices;

export const NARRATOR_VOICES = Object.keys(voiceConfig.voices) as NarratorVoice[];
export const DEFAULT_NARRATOR_VOICE = voiceConfig.defaultVoice as NarratorVoice;

export function isNarratorVoice(v: unknown): v is NarratorVoice {
  return typeof v === 'string' && (NARRATOR_VOICES as string[]).includes(v);
}

export interface RecordedClip {
  file: string;
  text: string;
}

export interface NarrationManifest {
  modelId: string;
  voices: Partial<Record<string, { voiceId: string; clips: Partial<Record<NarrationLanguage, Record<string, RecordedClip>>> }>>;
}

export type Segment = { kind: 'clip'; url: string } | { kind: 'name'; playerId: string };

export const NARRATION_MANIFEST = manifest as NarrationManifest;

function clipsOf(voice: NarratorVoice, lang: NarrationLanguage, m: NarrationManifest): Record<string, RecordedClip> {
  return m.voices[voice]?.clips[lang] ?? {};
}

export function hasRecordedVoice(lang: NarrationLanguage, voice: NarratorVoice, m: NarrationManifest = NARRATION_MANIFEST): boolean {
  return Object.keys(clipsOf(voice, lang, m)).length > 0;
}

/**
 * The voice that speaks in a language: the chosen one when its lines are
 * recorded in that language, otherwise the default voice, otherwise any
 * recorded voice. Null when nothing is recorded in that language.
 */
export function speakingVoice(
  lang: NarrationLanguage,
  preferred: NarratorVoice,
  m: NarrationManifest = NARRATION_MANIFEST,
): NarratorVoice | null {
  for (const v of [preferred, DEFAULT_NARRATOR_VOICE, ...NARRATOR_VOICES]) if (hasRecordedVoice(lang, v, m)) return v;
  return null;
}

export function recordedClipUrls(lang: NarrationLanguage, voice: NarratorVoice, m: NarrationManifest = NARRATION_MANIFEST): string[] {
  return Object.values(clipsOf(voice, lang, m)).map((c) => c.file);
}

/** The `narrator.*` message a cue is spoken from, and the players it names. */
export function cueLine(cue: NarrationCue, includeNames: boolean): { key: string; playerIds: string[] } {
  switch (cue.key) {
    case 'pass_phone':
      return includeNames ? { key: 'pass_phone', playerIds: [cue.playerId] } : { key: 'pass_phone_anon', playerIds: [] };
    case 'step_wake':
    case 'step_sleep':
      return { key: `${cue.key}.${cue.step}`, playerIds: [] };
    case 'deaths':
      return includeNames && cue.playerIds.length > 0 ? { key: 'deaths', playerIds: cue.playerIds } : { key: 'deaths_anon', playerIds: [] };
    case 'defense_start':
      return includeNames ? { key: 'defense_start', playerIds: [cue.playerId] } : { key: 'defense_start_anon', playerIds: [] };
    case 'vote_eliminated':
      return includeNames ? { key: 'vote_eliminated', playerIds: [cue.playerId] } : { key: 'vote_eliminated_anon', playerIds: [] };
    case 'game_over':
      return { key: `game_over.${cue.result}`, playerIds: [] };
    default:
      return { key: cue.key, playerIds: [] };
  }
}

/**
 * Recorded segments for a cue in one voice, or null when its recordings are
 * missing (the line is then only shown as a subtitle). `fallback` is the same
 * cue without names, played when a name recording cannot be fetched.
 */
export function planCue(
  cue: NarrationCue,
  includeNames: boolean,
  lang: NarrationLanguage,
  voice: NarratorVoice,
  m: NarrationManifest = NARRATION_MANIFEST,
): { segments: Segment[]; fallback: Segment[] | null } | null {
  const clips = clipsOf(voice, lang, m);
  const clip = (id: string): Segment[] => (clips[id] ? [{ kind: 'clip', url: clips[id].file }] : []);
  const line = cueLine(cue, includeNames);
  if (line.playerIds.length === 0) {
    const whole = clip(line.key);
    return whole.length ? { segments: whole, fallback: null } : null;
  }
  const pre = clip(`${line.key}#pre`);
  const post = clip(`${line.key}#post`);
  if (!pre.length && !post.length) return null;
  const anon = clip(cueLine(cue, false).key);
  return {
    segments: [...pre, ...line.playerIds.map((playerId): Segment => ({ kind: 'name', playerId })), ...post],
    fallback: anon.length ? anon : null,
  };
}
