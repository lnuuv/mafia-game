import { NIGHT_STEP_IDS, type NarrationCue } from '@/engine/types';

/**
 * Keys that custom narrator clips can be mapped to. A clip for a specific key
 * (e.g. `step_wake:mafia`) wins over the generic one (`step_wake`).
 */
const STEP_KEYS = [...NIGHT_STEP_IDS, 'all'] as const;
const RESULT_KEYS = ['town', 'mafia', 'jester', 'lovers', 'draw', 'aborted'] as const;

export const NARRATION_CLIP_KEYS: string[] = [
  'game_start',
  'role_reveal',
  'pass_phone',
  'night_start',
  'step_wake',
  ...STEP_KEYS.map((s) => `step_wake:${s}`),
  'step_sleep',
  ...STEP_KEYS.map((s) => `step_sleep:${s}`),
  'morning',
  'deaths',
  'no_deaths',
  'discussion_start',
  'accusation_start',
  'defense_start',
  'voting_start',
  'vote_eliminated',
  'vote_none',
  'vote_tie',
  'revote',
  'game_over',
  ...RESULT_KEYS.map((r) => `game_over:${r}`),
  'paused',
  'resumed',
];

export const NARRATION_CLIP_KEY_SET = new Set(NARRATION_CLIP_KEYS);

/** Most specific clip key first, then the generic fallback. */
export function clipKeysForCue(cue: NarrationCue): string[] {
  switch (cue.key) {
    case 'step_wake':
    case 'step_sleep':
      return [`${cue.key}:${cue.step}`, cue.key];
    case 'game_over':
      return [`game_over:${cue.result}`, 'game_over'];
    default:
      return [cue.key];
  }
}
