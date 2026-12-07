import { distributeRandom } from './distribution';
import { EngineError } from './errors';
import { startRoleReveal } from './flow';
import type { Ctx } from './phases';
import { cue, emit, transition } from './phases';
import type { Rng } from './rng';
import type { GameSettings } from './settings';
import { MAX_PLAYERS, MIN_PLAYERS } from './settings';
import type { GameEvent, GameMode, GameState, PlayerId, PlayerState } from './types';

export interface CreateGameInput {
  gameId: string;
  mode: GameMode;
  settings: GameSettings;
  players: { id: PlayerId; name: string }[];
  hostPlayerId?: PlayerId | null;
  now: number;
  rng: Rng;
}

function newPlayer(id: PlayerId, name: string, seat: number): PlayerState {
  return {
    id,
    name,
    seat,
    role: null,
    faction: null,
    statuses: [],
    alive: true,
    publiclyRevealed: 'none',
    runtime: { usesLeft: {}, lastTargets: {}, selfUses: {}, abilityLost: false },
  };
}

/**
 * Creates the authoritative game state and distributes roles.
 * Mode 4 stops in ROLE_DISTRIBUTION so the moderator can review/edit;
 * other modes go straight to the private role reveal.
 */
export function createGame(input: CreateGameInput): { state: GameState; events: GameEvent[] } {
  const { players } = input;
  if (players.length < MIN_PLAYERS) throw new EngineError('INVALID_CONFIG', 'too_few_players');
  if (players.length > MAX_PLAYERS) throw new EngineError('INVALID_CONFIG', 'too_many_players');
  const state: GameState = {
    schema: 1,
    gameId: input.gameId,
    mode: input.mode,
    settings: structuredClone(input.settings),
    phase: 'LOBBY',
    round: 0,
    status: 'active',
    players: Object.fromEntries(players.map((p, i) => [p.id, newPlayer(p.id, p.name, i + 1)])),
    seatOrder: players.map((p) => p.id),
    hostPlayerId: input.mode === 'player_host' ? (input.hostPlayerId ?? null) : null,
    timer: { endsAt: null, durationMs: null, pausedRemainingMs: null },
    paused: false,
    roleRevealReady: [],
    night: null,
    day: null,
    pass: null,
    distributionConfirmed: false,
    log: [],
    inbox: {},
    independentWinners: [],
    pendingWin: null,
    win: null,
    narration: { seq: 0, cues: [] },
    eventSeq: 0,
    createdAt: input.now,
    updatedAt: input.now,
  };
  const ctx: Ctx = { now: input.now, rng: input.rng, events: [], cues: [] };
  emit(ctx, { type: 'GAME_STARTED', visibility: 'public', payload: { mode: state.mode, players: players.length } });
  cue(ctx, { key: 'game_start' });

  if (input.mode === 'moderator') {
    transition(state, 'ROLE_DISTRIBUTION', ctx);
    if (state.settings.distribution !== 'manual') distributeRandom(state, input.rng);
  } else {
    distributeRandom(state, input.rng);
    emitAssignments(state, ctx, 'ROLES_ASSIGNED', true);
    startRoleReveal(state, ctx);
  }
  if (input.mode === 'moderator') emitAssignments(state, ctx, 'ROLES_ASSIGNED', false);
  state.narration = { seq: 1, cues: ctx.cues };
  return { state, events: ctx.events };
}

/** Records role assignments; `final` = the distribution is locked. */
export function emitAssignments(state: GameState, ctx: Ctx, type: 'ROLES_ASSIGNED' | 'ROLES_CONFIRMED', final: boolean): void {
  emit(ctx, {
    type,
    visibility: 'moderator',
    payload: {
      assignments: state.seatOrder.map((id) => {
        const p = state.players[id];
        return { playerId: id, roleId: p.role, faction: p.faction, statuses: p.statuses };
      }),
    },
  });
  const lovers = state.seatOrder.filter((id) => state.players[id].statuses.some((s) => s.id === 'lover'));
  if (lovers.length === 2 && final) {
    emit(ctx, { type: 'LOVERS_LINKED', visibility: 'moderator', payload: { a: lovers[0], b: lovers[1] } });
  }
}
