import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ar from '../messages/ar.json';
import en from '../messages/en.json';
import { NIGHT_STEP_IDS, type NarrationCue } from '@/engine/types';
import { narrationClipTexts, splitNameLine } from '@/lib/narration-lines.mjs';
import {
  DEFAULT_NARRATOR_VOICE,
  NARRATION_MANIFEST,
  NARRATOR_VOICES,
  cueLine,
  planCue,
  speakingVoice,
  type NarrationManifest,
} from '@/lib/narration-plan';

const MESSAGES = { ar: ar.narrator, en: en.narrator } as const;
const RESULTS = Object.keys(en.narrator.game_over) as Extract<NarrationCue, { key: 'game_over' }>['result'][];

/** One cue of every kind the engine can emit. */
const CUES: NarrationCue[] = [
  { key: 'game_start' },
  { key: 'role_reveal' },
  { key: 'pass_phone', playerId: 'p1' },
  { key: 'night_start' },
  ...[...NIGHT_STEP_IDS, 'all' as const].flatMap((step): NarrationCue[] => [
    { key: 'step_wake', step },
    { key: 'step_sleep', step },
  ]),
  { key: 'morning' },
  { key: 'deaths', playerIds: ['p1', 'p2'] },
  { key: 'no_deaths' },
  { key: 'discussion_start' },
  { key: 'accusation_start' },
  { key: 'defense_start', playerId: 'p1' },
  { key: 'voting_start' },
  { key: 'vote_eliminated', playerId: 'p1' },
  { key: 'vote_none' },
  { key: 'vote_tie' },
  { key: 'revote' },
  ...RESULTS.map((result): NarrationCue => ({ key: 'game_over', result })),
  { key: 'paused' },
  { key: 'resumed' },
];

/** A manifest where George has every line in both languages and Brian only in Arabic, as the generator would write it. */
function fullManifest(): NarrationManifest {
  const clips = (lang: 'ar' | 'en') =>
    Object.fromEntries(Object.entries(narrationClipTexts(MESSAGES[lang])).map(([id, text]) => [id, { file: `/x/${lang}/${id}.mp3`, text }]));
  return {
    modelId: 'm',
    voices: { george: { voiceId: 'g', clips: { ar: clips('ar'), en: clips('en') } }, brian: { voiceId: 'b', clips: { ar: clips('ar') } } },
  };
}

describe('narrator lines', () => {
  it('splits lines around the player name', () => {
    expect(splitNameLine('{name}، قدّم دفاعك.')).toEqual({ pre: '', post: 'قدّم دفاعك.' });
    expect(splitNameLine('The town has decided. {name} is eliminated.')).toEqual({ pre: 'The town has decided.', post: 'is eliminated.' });
    expect(splitNameLine('Last night we lost {names}.')).toEqual({ pre: 'Last night we lost', post: '' });
    expect(splitNameLine('Close your eyes.')).toBeNull();
  });

  it('maps every cue to a narrator message in both languages', () => {
    for (const lang of ['ar', 'en'] as const) {
      const texts = narrationClipTexts(MESSAGES[lang]);
      for (const cue of CUES) {
        for (const includeNames of [true, false]) {
          const { key, playerIds } = cueLine(cue, includeNames);
          const ids = playerIds.length ? [`${key}#pre`, `${key}#post`] : [key];
          expect(ids.some((id) => id in texts), `${lang} ${key}`).toBe(true);
        }
      }
    }
  });

  it('plays names between the recorded parts, with the nameless line as fallback', () => {
    const m = fullManifest();
    const plan = planCue({ key: 'vote_eliminated', playerId: 'p1' }, true, 'en', 'george', m)!;
    expect(plan.segments).toEqual([
      { kind: 'clip', url: '/x/en/vote_eliminated#pre.mp3' },
      { kind: 'name', playerId: 'p1' },
      { kind: 'clip', url: '/x/en/vote_eliminated#post.mp3' },
    ]);
    expect(plan.fallback).toEqual([{ kind: 'clip', url: '/x/en/vote_eliminated_anon.mp3' }]);

    const deaths = planCue({ key: 'deaths', playerIds: ['a', 'b'] }, true, 'ar', 'george', m)!;
    expect(deaths.segments.map((s) => (s.kind === 'name' ? s.playerId : 'clip'))).toEqual(['clip', 'a', 'b']);

    expect(planCue({ key: 'deaths', playerIds: ['a'] }, false, 'ar', 'george', m)!.segments).toEqual([{ kind: 'clip', url: '/x/ar/deaths_anon.mp3' }]);
    expect(planCue({ key: 'step_wake', step: 'mafia' }, true, 'ar', 'george', m)!.segments).toEqual([{ kind: 'clip', url: '/x/ar/step_wake.mafia.mp3' }]);
  });

  it('has a recorded plan for every cue when all clips exist', () => {
    const m = fullManifest();
    for (const lang of ['ar', 'en'] as const) for (const cue of CUES) expect(planCue(cue, true, lang, 'george', m), `${lang} ${cue.key}`).not.toBeNull();
  });

  it('stays silent when nothing is recorded', () => {
    const empty: NarrationManifest = { modelId: 'm', voices: {} };
    expect(planCue({ key: 'night_start' }, true, 'ar', 'george', empty)).toBeNull();
    expect(planCue({ key: 'pass_phone', playerId: 'p1' }, true, 'ar', 'george', empty)).toBeNull();
    expect(speakingVoice('ar', 'brian', empty)).toBeNull();
  });

  it('uses the chosen voice where it is recorded, and George elsewhere', () => {
    const m = fullManifest();
    expect(speakingVoice('ar', 'brian', m)).toBe('brian');
    expect(speakingVoice('en', 'brian', m)).toBe('george');
    expect(speakingVoice('en', 'daniel', m)).toBe('george');
  });

  it('ships the default voice complete, and only complete sets for the others', () => {
    for (const lang of ['ar', 'en'] as const) {
      const ids = Object.keys(narrationClipTexts(MESSAGES[lang])).sort();
      // After editing a narrator message, run `node scripts/generate-narration.mjs` again.
      expect(Object.keys(NARRATION_MANIFEST.voices[DEFAULT_NARRATOR_VOICE]?.clips[lang] ?? {}).sort(), `${DEFAULT_NARRATOR_VOICE} ${lang}`).toEqual(ids);
      for (const voice of NARRATOR_VOICES) {
        const clips = NARRATION_MANIFEST.voices[voice]?.clips[lang];
        if (clips) expect(Object.keys(clips).sort(), `${voice} ${lang}`).toEqual(ids);
      }
    }
  });

  it('ships recordings that match the current texts', () => {
    for (const [voice, entry] of Object.entries(NARRATION_MANIFEST.voices)) {
      expect(NARRATOR_VOICES as string[], voice).toContain(voice);
      for (const lang of ['ar', 'en'] as const) {
        const texts = narrationClipTexts(MESSAGES[lang]);
        for (const [id, clip] of Object.entries(entry?.clips[lang] ?? {})) {
          expect(clip.text, `${voice} ${lang} ${id} is out of date`).toBe(texts[id]);
          expect(existsSync(join(__dirname, '..', 'public', clip.file)), clip.file).toBe(true);
        }
      }
    }
  });
});
