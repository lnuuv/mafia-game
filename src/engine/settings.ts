import type { FactionId, NightStepId, RoleId } from './types';
import { NIGHT_STEP_IDS, PRIMARY_ROLE_IDS } from './types';

/**
 * Central rule configuration. Every ambiguous mechanic from the design brief
 * is a setting here with a documented default (see GAME_RULES.md).
 * Timer values are in seconds; `null` means "no timer" — the phase waits for
 * the required actions or for an authorized flow-control action.
 */

export type PresetId = 'classic' | 'beginner' | 'advanced' | 'chaos' | 'custom';
export type DistributionMethod = 'random' | 'manual' | 'mixed';
export type TieBehavior = 'no_elimination' | 'revote' | 'defense_again' | 'moderator' | 'random';

export interface TimerSettings {
  roleReveal: number | null;
  /** Per night step (sequential flow) or per player turn. */
  nightStep: number | null;
  /** Whole night (simultaneous flow). */
  night: number | null;
  morning: number | null;
  discussion: number | null;
  accusation: number | null;
  /** Per defendant. */
  defense: number | null;
  voting: number | null;
  elimination: number | null;
}

export interface LoversSettings {
  enabled: boolean;
  dieTogether: boolean;
  knowEachOther: boolean;
  allowCrossFaction: boolean;
  /** Variant: a lover also wins when their partner wins. */
  sharedVictory: boolean;
  /** Variant: if the two lovers are the last two alive, they win together. */
  winIfLastTwo: boolean;
}

export interface RoleRules {
  mafia: { killParticipants: 'all_mafia_faction' | 'core_only'; knowTeammates: boolean; tieBreak: 'boss' | 'random' | 'no_kill' };
  detective: { resultMode: 'faction' | 'role'; bossAppearsInnocent: boolean };
  doctor: { canSelfHeal: boolean; selfHealLimit: number; canRepeatTarget: boolean };
  guard: { canSelfProtect: boolean; canRepeatTarget: boolean; blocksPoison: boolean };
  witch: { healUses: number; poisonUses: number; bothSameNight: boolean; canSelfHeal: boolean; seesVictim: boolean };
  sniper: { shots: number; bypassesProtection: boolean };
  avenger: { uses: number; guiltPenalty: 'none' | 'lose_ability' | 'die' };
  spy: { mode: 'tracker' | 'mafia_target' | 'role_peek' };
  deceiver: { frameDuration: 'night' | 'permanent' };
  hypnotist: { blocksVoteNextDay: boolean; notifyTarget: boolean; canRepeatTarget: boolean };
  mayor: { voteWeight: number };
  jester: { endsGame: boolean };
  survivor: { mustBeAliveAtEnd: boolean };
}

export interface GameSettings {
  version: 1;
  preset: PresetId;
  maxPlayers: number;
  /** Desired count per primary role. Citizens fill the rest when autoFillCitizens. */
  roles: Record<RoleId, number>;
  autoFillCitizens: boolean;
  distribution: DistributionMethod;
  factionOverrides: Partial<Record<RoleId, FactionId>>;
  lovers: LoversSettings;
  timers: TimerSettings;
  night: {
    flow: 'sequential' | 'simultaneous';
    order: NightStepId[];
    /** Duration of a step whose actors are all dead/absent (keeps deaths secret). */
    fakeStepSeconds: number;
    investigationTiming: 'immediate' | 'morning';
  };
  day: {
    accusationEnabled: boolean;
    defenseEnabled: boolean;
    /** Accusations needed to put a player on trial. */
    accusationThreshold: number;
    noAccusation: 'skip_to_night' | 'vote_all';
  };
  voting: {
    mode: 'secret' | 'public';
    tieBehavior: TieBehavior;
    allowAbstain: boolean;
    rule: 'plurality' | 'majority';
    maxRevotes: number;
    deadCanVote: boolean;
  };
  announcements: {
    revealOnDeath: 'none' | 'faction' | 'role';
    announceCause: boolean;
    revealRoleSetup: boolean;
    endGameReveal: 'all' | 'none';
    notifySaved: boolean;
  };
  roleRules: RoleRules;
  win: { mafiaWinsAtParity: boolean };
  notifications: { vibration: boolean; visual: boolean; sound: boolean };
  audio: { narratorEnabled: boolean; includeNames: boolean; useCustomClips: boolean };
}

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 30;

export function emptyRoleCounts(): Record<RoleId, number> {
  return Object.fromEntries(PRIMARY_ROLE_IDS.map((r) => [r, 0])) as Record<RoleId, number>;
}

export const DEFAULT_ROLE_RULES: RoleRules = {
  mafia: { killParticipants: 'all_mafia_faction', knowTeammates: true, tieBreak: 'boss' },
  detective: { resultMode: 'faction', bossAppearsInnocent: true },
  doctor: { canSelfHeal: true, selfHealLimit: 1, canRepeatTarget: false },
  guard: { canSelfProtect: false, canRepeatTarget: false, blocksPoison: true },
  witch: { healUses: 1, poisonUses: 1, bothSameNight: false, canSelfHeal: true, seesVictim: true },
  sniper: { shots: 1, bypassesProtection: false },
  avenger: { uses: 1, guiltPenalty: 'die' },
  spy: { mode: 'tracker' },
  deceiver: { frameDuration: 'night' },
  hypnotist: { blocksVoteNextDay: false, notifyTarget: true, canRepeatTarget: false },
  mayor: { voteWeight: 2 },
  jester: { endsGame: false },
  survivor: { mustBeAliveAtEnd: true },
};

export function defaultSettings(): GameSettings {
  const roles = emptyRoleCounts();
  roles.mafia = 1;
  roles.detective = 1;
  roles.doctor = 1;
  return {
    version: 1,
    preset: 'classic',
    maxPlayers: 16,
    roles,
    autoFillCitizens: true,
    distribution: 'random',
    factionOverrides: {},
    lovers: {
      enabled: false,
      dieTogether: true,
      knowEachOther: true,
      allowCrossFaction: true,
      sharedVictory: false,
      winIfLastTwo: false,
    },
    timers: {
      roleReveal: null,
      nightStep: 30,
      night: 90,
      morning: 12,
      discussion: 180,
      accusation: 60,
      defense: 45,
      voting: 45,
      elimination: 10,
    },
    night: {
      flow: 'sequential',
      order: [...NIGHT_STEP_IDS],
      fakeStepSeconds: 8,
      investigationTiming: 'immediate',
    },
    day: {
      accusationEnabled: true,
      defenseEnabled: true,
      accusationThreshold: 1,
      noAccusation: 'skip_to_night',
    },
    voting: {
      mode: 'secret',
      tieBehavior: 'revote',
      allowAbstain: true,
      rule: 'plurality',
      maxRevotes: 1,
      deadCanVote: false,
    },
    announcements: {
      revealOnDeath: 'role',
      announceCause: false,
      revealRoleSetup: true,
      endGameReveal: 'all',
      notifySaved: false,
    },
    roleRules: structuredClone(DEFAULT_ROLE_RULES),
    win: { mafiaWinsAtParity: true },
    notifications: { vibration: true, visual: true, sound: false },
    audio: { narratorEnabled: true, includeNames: true, useCustomClips: true },
  };
}

/** Deep-merge helper used when applying presets and partial updates. */
export function mergeSettings(base: GameSettings, patch: DeepPartial<GameSettings>): GameSettings {
  return deepMerge(base, patch) as GameSettings;
}

export type DeepPartial<T> = T extends readonly (infer U)[]
  ? U[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return structuredClone(base);
  if (!isPlainObject(base) || !isPlainObject(patch)) return structuredClone(patch);
  const out: Record<string, unknown> = { ...structuredClone(base) };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = k in out ? deepMerge(out[k], v) : structuredClone(v);
  }
  return out;
}
