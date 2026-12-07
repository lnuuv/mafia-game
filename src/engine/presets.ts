import type { DeepPartial, GameSettings, PresetId } from './settings';
import { defaultSettings, emptyRoleCounts, mergeSettings } from './settings';
import type { RoleId } from './types';

/** Recommended mafia team size for a table. */
export function recommendedMafiaCount(playerCount: number): number {
  return Math.max(1, Math.round(playerCount * 0.27));
}

type Recipe = (n: number) => Partial<Record<RoleId, number>>;

/**
 * Adds special roles in priority order (each with a minimum table size)
 * while keeping at least `minCitizens` plain citizens. Never exceeds `n`.
 */
function fit(
  n: number,
  base: Partial<Record<RoleId, number>>,
  priority: [RoleId, number][],
  minCitizens: number,
): Partial<Record<RoleId, number>> {
  const out = { ...base };
  let used = Object.values(out).reduce((a, b) => a + (b ?? 0), 0);
  for (const [role, minPlayers] of priority) {
    if (n < minPlayers || used + 1 > n - minCitizens) continue;
    out[role] = (out[role] ?? 0) + 1;
    used += 1;
  }
  return out;
}

const RECIPES: Record<Exclude<PresetId, 'custom'>, Recipe> = {
  beginner: (n) => ({
    mafia: recommendedMafiaCount(n),
    detective: 1,
    doctor: 1,
  }),
  classic: (n) => {
    const m = recommendedMafiaCount(n);
    const boss = n >= 6 && m >= 2 ? 1 : 0;
    return {
      mafia: m - boss,
      mafia_boss: boss,
      detective: 1,
      doctor: 1,
      guard: n >= 9 ? 1 : 0,
      mayor: n >= 8 ? 1 : 0,
      sniper: n >= 10 ? 1 : 0,
    };
  },
  advanced: (n) => {
    const m = recommendedMafiaCount(n);
    const boss = n >= 6 ? 1 : 0;
    const deceiver = n >= 7 && m >= 2 ? 1 : 0;
    const hypnotist = n >= 10 && m >= 3 ? 1 : 0;
    return fit(n, {
      mafia: Math.max(0, m - boss - deceiver - hypnotist),
      mafia_boss: boss,
      deceiver,
      hypnotist,
    }, [
      ['detective', 4], ['doctor', 4], ['guard', 8], ['jester', 8], ['mayor', 8], ['witch', 9],
      ['spy', 10], ['sniper', 12], ['avenger', 14], ['survivor', 16],
    ], 1);
  },
  chaos: (n) => {
    const m = recommendedMafiaCount(n);
    const boss = n >= 5 ? 1 : 0;
    const deceiver = m - boss >= 1 && n >= 7 ? 1 : 0;
    const hypnotist = m - boss - deceiver >= 1 && n >= 8 ? 1 : 0;
    return fit(n, {
      mafia: Math.max(0, m - boss - deceiver - hypnotist),
      mafia_boss: boss,
      deceiver,
      hypnotist,
    }, [
      ['detective', 4], ['doctor', 5], ['witch', 6], ['jester', 6], ['sniper', 7], ['guard', 8],
      ['spy', 9], ['mayor', 10], ['avenger', 11], ['survivor', 12],
    ], 0);
  },
};

const PRESET_SETTINGS: Record<Exclude<PresetId, 'custom'>, DeepPartial<GameSettings>> = {
  beginner: {
    timers: { discussion: 240, accusation: 90, defense: 60, voting: 60, nightStep: 40, night: 120 },
    voting: { mode: 'public', tieBehavior: 'no_elimination' },
    announcements: { revealOnDeath: 'role', announceCause: true, notifySaved: true },
    lovers: { enabled: false },
  },
  classic: {
    voting: { mode: 'secret', tieBehavior: 'revote' },
    announcements: { revealOnDeath: 'role', announceCause: false },
    lovers: { enabled: false },
  },
  advanced: {
    voting: { mode: 'secret', tieBehavior: 'defense_again' },
    announcements: { revealOnDeath: 'none', announceCause: false },
    lovers: { enabled: true, allowCrossFaction: true },
  },
  chaos: {
    timers: { discussion: 150, accusation: 45, defense: 30, voting: 30 },
    voting: { mode: 'secret', tieBehavior: 'random' },
    announcements: { revealOnDeath: 'faction' },
    lovers: { enabled: true, allowCrossFaction: true, sharedVictory: true },
    roleRules: { jester: { endsGame: true }, witch: { bothSameNight: true } },
  },
};

export const PRESET_IDS: PresetId[] = ['classic', 'beginner', 'advanced', 'chaos', 'custom'];

export function recommendRoles(preset: PresetId, playerCount: number): Record<RoleId, number> {
  const recipe = RECIPES[preset === 'custom' ? 'classic' : preset];
  const counts = emptyRoleCounts();
  for (const [k, v] of Object.entries(recipe(playerCount))) counts[k as RoleId] = v ?? 0;
  return counts;
}

/**
 * Returns new settings for a preset. Keeps per-device preferences (audio,
 * notifications) and max players from `current`. The caller is responsible
 * for asking confirmation before overwriting custom changes.
 */
export function applyPreset(current: GameSettings, preset: PresetId, playerCount: number): GameSettings {
  if (preset === 'custom') return { ...current, preset: 'custom' };
  const base = mergeSettings(defaultSettings(), PRESET_SETTINGS[preset]);
  return {
    ...base,
    preset,
    maxPlayers: current.maxPlayers,
    audio: current.audio,
    notifications: current.notifications,
    roles: recommendRoles(preset, Math.max(playerCount, 4)),
  };
}
