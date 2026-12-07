/**
 * Core domain types for the Mafia game engine.
 *
 * The engine is a pure, framework-free module: it never touches the network,
 * the database or the DOM. The server loads a `GameState`, applies a command,
 * persists the new state and publishes per-viewer projections (see views.ts).
 *
 * Three concepts are kept strictly separate (see ROLE_SYSTEM.md):
 *  - Role     — the player's primary character and abilities (RoleId)
 *  - Faction  — the team the player belongs to (FactionId)
 *  - Status   — extra conditions/relationships that coexist with the role (StatusInstance)
 */

export const PRIMARY_ROLE_IDS = [
  'mafia',
  'mafia_boss',
  'deceiver',
  'hypnotist',
  'citizen',
  'detective',
  'doctor',
  'guard',
  'witch',
  'sniper',
  'avenger',
  'spy',
  'mayor',
  'jester',
  'survivor',
] as const;
export type RoleId = (typeof PRIMARY_ROLE_IDS)[number];

/** Card artwork ids. `lovers` is a status card, not a primary role. */
export const CARD_IDS = [...PRIMARY_ROLE_IDS, 'lovers'] as const;
export type CardId = (typeof CARD_IDS)[number];

export const FACTION_IDS = ['mafia', 'town', 'independent'] as const;
export type FactionId = (typeof FACTION_IDS)[number];

export const STATUS_IDS = ['lover', 'protected', 'hypnotized', 'framed', 'cursed'] as const;
export type StatusId = (typeof STATUS_IDS)[number];

export const GAME_MODES = ['single_device', 'auto_director', 'player_host', 'moderator'] as const;
export type GameMode = (typeof GAME_MODES)[number];

export const PHASES = [
  'LOBBY',
  'ROLE_DISTRIBUTION',
  'ROLE_REVEAL',
  'NIGHT',
  'MORNING',
  'DISCUSSION',
  'ACCUSATION',
  'DEFENSE',
  'VOTING',
  'ELIMINATION',
  'GAME_OVER',
] as const;
export type Phase = (typeof PHASES)[number];

export const NIGHT_STEP_IDS = [
  'hypnotist',
  'mafia',
  'deceiver',
  'sniper',
  'avenger',
  'guard',
  'doctor',
  'witch',
  'detective',
  'spy',
] as const;
export type NightStepId = (typeof NIGHT_STEP_IDS)[number];

export const ACTION_KINDS = [
  'hypnotize',
  'mafia_kill',
  'frame',
  'snipe',
  'vigilante_kill',
  'guard',
  'heal',
  'witch_heal',
  'witch_poison',
  'investigate',
  'spy',
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export type PlayerId = string;

export type DeathCause =
  | 'mafia'
  | 'sniper'
  | 'vigilante'
  | 'poison'
  | 'vote'
  | 'heartbreak'
  | 'guilt'
  | 'moderator';

export interface StatusInstance {
  id: StatusId;
  /** Player that applied the status (e.g. the hypnotist). */
  sourceId?: PlayerId;
  /** For relationship statuses (lover): the linked player. */
  linkedTo?: PlayerId;
  /** Round number after which the status expires (inclusive). Undefined = permanent. */
  expiresAfterRound?: number;
  /** Phase at which the status expires within `expiresAfterRound`. */
  expiresAtPhase?: Phase;
}

export interface RoleRuntimeState {
  /** Remaining uses per limited action kind. */
  usesLeft: Partial<Record<ActionKind, number>>;
  /** Last target per action kind (for "cannot repeat" rules). */
  lastTargets: Partial<Record<ActionKind, PlayerId | null>>;
  selfUses: Partial<Record<ActionKind, number>>;
  abilityLost: boolean;
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  seat: number;
  role: RoleId | null;
  faction: FactionId | null;
  statuses: StatusInstance[];
  alive: boolean;
  deathRound?: number;
  deathCause?: DeathCause;
  /** Role has been publicly revealed (e.g. on death). */
  publiclyRevealed?: 'none' | 'faction' | 'role';
  runtime: RoleRuntimeState;
}

export interface NightActionInput {
  kind: ActionKind;
  targetId: PlayerId | null;
}

export interface SubmittedNightAction extends NightActionInput {
  actorId: PlayerId;
  step: NightStepId | 'all';
  at: number;
}

export interface NightStep {
  id: NightStepId | 'all';
  actorIds: PlayerId[];
  /** True when nobody can act: the step still runs for secrecy, on a short fake timer. */
  fake: boolean;
}

export interface NightState {
  steps: NightStep[];
  stepIndex: number;
  /** Actors that finished (submitted or skipped) — keyed by step id. */
  done: Record<string, PlayerId[]>;
  actions: SubmittedNightAction[];
  /** Mafia faction kill votes: voter -> target (null = no kill). */
  mafiaVotes: Record<PlayerId, PlayerId | null>;
  /**
   * For a fake step (all actors dead): the hidden moment it ends. The public
   * timer shows the same duration as a real step so deaths are not leaked.
   */
  fakeEndsAt: number | null;
}

export interface Accusation {
  accuserId: PlayerId | null; // null = group nomination (single-device mode)
  accusedId: PlayerId;
}

export type VoteTarget = PlayerId | 'abstain';

export interface VoteResult {
  ballot: number;
  tally: { targetId: PlayerId; votes: number }[];
  abstentions: number;
  eliminatedId: PlayerId | null;
  tie: PlayerId[];
  outcome: 'eliminated' | 'no_majority' | 'tie_no_elimination' | 'tie_revote' | 'tie_defense' | 'tie_moderator' | 'tie_random' | 'no_votes';
  /** Present only when the vote was public. voter -> target */
  publicVotes?: Record<PlayerId, VoteTarget>;
}

export interface DayState {
  accusations: Accusation[];
  accused: PlayerId[];
  defenseQueue: PlayerId[];
  defenseIndex: number;
  candidates: PlayerId[];
  ballot: number;
  votes: Record<PlayerId, VoteTarget>;
  revotes: number;
  defenseRepeats: number;
  lastResult: VoteResult | null;
  awaitingModeratorTie: boolean;
}

export interface PassState {
  purpose: 'reveal' | 'night' | 'vote';
  queue: PlayerId[];
  index: number;
  revealed: boolean;
}

export interface TimerState {
  /** Epoch ms when the current phase/step times out. Null = no timer. */
  endsAt: number | null;
  durationMs: number | null;
  /** When paused: remaining ms at the moment of pausing. */
  pausedRemainingMs: number | null;
}

export type NarrationCue =
  | { key: 'game_start' }
  | { key: 'role_reveal' }
  | { key: 'pass_phone'; playerId: PlayerId }
  | { key: 'night_start' }
  | { key: 'step_wake'; step: NightStepId | 'all' }
  | { key: 'step_sleep'; step: NightStepId | 'all' }
  | { key: 'morning' }
  | { key: 'deaths'; playerIds: PlayerId[] }
  | { key: 'no_deaths' }
  | { key: 'discussion_start' }
  | { key: 'accusation_start' }
  | { key: 'defense_start'; playerId: PlayerId }
  | { key: 'voting_start' }
  | { key: 'vote_eliminated'; playerId: PlayerId }
  | { key: 'vote_none' }
  | { key: 'vote_tie' }
  | { key: 'revote' }
  | { key: 'game_over'; result: WinEndedBy }
  | { key: 'paused' }
  | { key: 'resumed' };

export interface Narration {
  seq: number;
  cues: NarrationCue[];
}

export type PublicLogEntry =
  | { type: 'night_deaths'; round: number; deaths: { playerId: PlayerId; revealed?: RoleId | FactionId; cause?: DeathCause }[] }
  | { type: 'vote_result'; round: number; result: VoteResult; revealed?: RoleId | FactionId }
  | { type: 'moderator_kill'; round: number; playerId: PlayerId }
  | { type: 'moderator_revive'; round: number; playerId: PlayerId }
  | { type: 'jester_win'; round: number; playerId: PlayerId }
  | { type: 'heartbreak'; round: number; playerId: PlayerId };

export type PrivateMessage =
  | { type: 'investigation'; round: number; targetId: PlayerId; result: 'mafia' | 'not_mafia' | 'blocked'; role?: RoleId }
  | { type: 'spy_report'; round: number; targetId: PlayerId | null; visited?: PlayerId[]; role?: RoleId; mafiaTarget?: PlayerId | null; blocked?: boolean }
  | { type: 'hypnotized'; round: number }
  | { type: 'saved'; round: number }
  | { type: 'ability_lost'; round: number }
  | { type: 'out_of_uses'; round: number; kind: ActionKind };

export type WinEndedBy = 'town' | 'mafia' | 'jester' | 'lovers' | 'draw' | 'aborted';

export interface WinResult {
  endedBy: WinEndedBy;
  winningFaction: FactionId | null;
  winners: PlayerId[];
  /** playerId -> reason key (faction | jester | survivor | lovers) */
  reasons: Record<PlayerId, 'faction' | 'jester' | 'survivor' | 'lovers'>;
}

export interface GameState {
  schema: 1;
  gameId: string;
  mode: GameMode;
  settings: import('./settings').GameSettings;
  phase: Phase;
  /** Night/day cycle counter. Round 1 = first night + first day. */
  round: number;
  status: 'active' | 'finished';
  players: Record<PlayerId, PlayerState>;
  seatOrder: PlayerId[];
  /** Mode 3 player-host. Ordinary player with flow controls only. */
  hostPlayerId: PlayerId | null;
  timer: TimerState;
  paused: boolean;
  roleRevealReady: PlayerId[];
  night: NightState | null;
  day: DayState | null;
  pass: PassState | null;
  distributionConfirmed: boolean;
  log: PublicLogEntry[];
  inbox: Record<PlayerId, PrivateMessage[]>;
  /** Independent wins that happened before the end (e.g. jester voted out). */
  independentWinners: PlayerId[];
  /** Computed when a win condition is met; applied after the announcement phase. */
  pendingWin: WinResult | null;
  win: WinResult | null;
  narration: Narration;
  eventSeq: number;
  createdAt: number;
  updatedAt: number;
}

export type EventVisibility = 'public' | 'moderator' | 'mafia' | `player:${string}`;

export const GAME_EVENT_TYPES = [
  'GAME_STARTED',
  'ROLES_ASSIGNED',
  'ROLE_CHANGED',
  'ROLES_CONFIRMED',
  'LOVERS_LINKED',
  'PLAYER_READY',
  'PHASE_CHANGED',
  'NIGHT_STARTED',
  'NIGHT_STEP_STARTED',
  'ROLE_ACTION_SUBMITTED',
  'NIGHT_RESOLVED',
  'PLAYER_ELIMINATED',
  'PLAYER_REVIVED',
  'ACCUSATION_SUBMITTED',
  'ACCUSATION_WITHDRAWN',
  'DEFENSE_STARTED',
  'VOTE_SUBMITTED',
  'VOTING_RESOLVED',
  'GAME_PAUSED',
  'GAME_RESUMED',
  'GAME_WON',
  'GAME_ABORTED',
  'ADMIN_ACTION',
] as const;
export type GameEventType = (typeof GAME_EVENT_TYPES)[number];

export interface GameEvent {
  type: GameEventType;
  visibility: EventVisibility;
  payload: Record<string, unknown>;
}
