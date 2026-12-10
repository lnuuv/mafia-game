import { accuse, withdrawAccusation } from './day/day';
import { castVote } from './day/voting';
import { assignRole, clearLovers, distributeRandom, linkLovers, setFaction, validateAssignments } from './distribution';
import { EngineError } from './errors';
import { advance, autoAdvance, gameOver, passNext, resolveTie, startRoleReveal } from './flow';
import { emitAssignments } from './game';
import { killPlayers, revivePlayer } from './life';
import { submitNightAction } from './night/night';
import type { Actor, Permission } from './permissions';
import { permissionsFor } from './permissions';
import type { Ctx } from './phases';
import { cue, emit, pauseTimer, resumeTimer, timerExpired } from './phases';
import type { Rng } from './rng';
import type { FactionId, GameEvent, GameState, NightActionInput, PlayerId, RoleId, VoteTarget } from './types';
import { abortedResult, evaluateWin } from './win';

export type GameCommand =
  | { type: 'TICK' }
  | { type: 'PASS_REVEAL' }
  /** Shared phone: the holder has read their night result and passes the phone on. */
  | { type: 'PASS_DONE' }
  | { type: 'READY' }
  | { type: 'NIGHT_ACTION'; actions: NightActionInput[] }
  | { type: 'ACCUSE'; targetId: PlayerId }
  | { type: 'WITHDRAW_ACCUSATION' }
  | { type: 'NOMINATE'; targetId: PlayerId }
  | { type: 'VOTE'; targetId: VoteTarget }
  | { type: 'ADVANCE' }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'END_GAME' }
  | { type: 'MOD_ASSIGN_ROLE'; playerId: PlayerId; roleId: RoleId | null }
  | { type: 'MOD_SET_FACTION'; playerId: PlayerId; faction: FactionId }
  | { type: 'MOD_RANDOMIZE' }
  | { type: 'MOD_SET_LOVERS'; a: PlayerId | null; b: PlayerId | null }
  | { type: 'MOD_CONFIRM_ROLES' }
  | { type: 'MOD_KILL'; playerId: PlayerId }
  | { type: 'MOD_REVIVE'; playerId: PlayerId }
  | { type: 'MOD_RESOLVE_TIE'; playerId: PlayerId | null };

export type GameCommandType = GameCommand['type'];

export interface ApplyOptions {
  now: number;
  rng: Rng;
}

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
  changed: boolean;
}

function requirePerm(perms: ReadonlySet<Permission>, p: Permission): void {
  if (!perms.has(p)) throw new EngineError('NOT_ALLOWED', p);
}

/** The player on whose behalf a gameplay command is made. */
function actingPlayer(state: GameState, actor: Actor, perms: ReadonlySet<Permission>): PlayerId {
  if (actor.kind === 'player' && perms.has('play.self')) {
    if (!state.players[actor.playerId]) throw new EngineError('NOT_FOUND');
    return actor.playerId;
  }
  if (perms.has('play.as_holder')) {
    const pass = state.pass;
    if (!pass || !pass.revealed) throw new EngineError('NOT_YOUR_TURN');
    return pass.queue[pass.index];
  }
  throw new EngineError('NOT_ALLOWED');
}

function requirePhase(state: GameState, ...phases: GameState['phase'][]): void {
  if (!phases.includes(state.phase)) throw new EngineError('INVALID_PHASE', state.phase);
}

function adminLog(ctx: Ctx, kind: string, payload: Record<string, unknown>): void {
  emit(ctx, { type: 'ADMIN_ACTION', visibility: 'moderator', payload: { kind, ...payload } });
}

/**
 * Applies one command to a copy of the state. The input state is never
 * mutated. Throws EngineError on any rule or permission violation.
 */
export function applyCommand(prev: GameState, actor: Actor, cmd: GameCommand, opts: ApplyOptions): ApplyResult {
  const state = structuredClone(prev);
  const ctx: Ctx = { now: opts.now, rng: opts.rng, events: [], cues: [] };
  const perms = permissionsFor(state.mode, actor);

  if (state.status !== 'active') {
    if (cmd.type === 'TICK') return { state: prev, events: [], changed: false };
    throw new EngineError('GAME_OVER');
  }
  const gameplay = ['READY', 'NIGHT_ACTION', 'ACCUSE', 'WITHDRAW_ACCUSATION', 'VOTE', 'PASS_REVEAL', 'PASS_DONE', 'NOMINATE'];
  if (state.paused && gameplay.includes(cmd.type)) throw new EngineError('PAUSED');

  switch (cmd.type) {
    case 'TICK': {
      if (!timerExpired(state, opts.now)) {
        // Still give automatic completion a chance (e.g. after reconnects).
        autoAdvance(state, ctx);
        if (ctx.events.length === 0) return { state: prev, events: [], changed: false };
        break;
      }
      advance(state, ctx, 'timeout');
      break;
    }
    case 'PASS_REVEAL': {
      requirePerm(perms, 'play.as_holder');
      if (!state.pass) throw new EngineError('INVALID_PHASE');
      if (state.pass.revealed) throw new EngineError('ALREADY_SUBMITTED');
      state.pass.revealed = true;
      break;
    }
    case 'READY': {
      requirePhase(state, 'ROLE_REVEAL');
      const pid = actingPlayer(state, actor, perms);
      if (!state.roleRevealReady.includes(pid)) state.roleRevealReady.push(pid);
      emit(ctx, { type: 'PLAYER_READY', visibility: 'public', payload: { playerId: pid } });
      if (state.mode === 'single_device') passNext(state, ctx);
      break;
    }
    case 'NIGHT_ACTION': {
      requirePhase(state, 'NIGHT');
      const pid = actingPlayer(state, actor, perms);
      const inboxBefore = state.inbox[pid]?.length ?? 0;
      submitNightAction(state, pid, cmd.actions, ctx);
      // Shared phone: a holder who just got a private result reads it first,
      // then passes the phone on (PASS_DONE). Everyone else passes at once.
      const gotResult = (state.inbox[pid]?.length ?? 0) > inboxBefore;
      if (state.mode === 'single_device' && !gotResult) passNext(state, ctx);
      break;
    }
    case 'PASS_DONE': {
      requirePerm(perms, 'play.as_holder');
      requirePhase(state, 'NIGHT');
      const pid = actingPlayer(state, actor, perms);
      if (state.pass?.purpose !== 'night' || !(state.night?.done.all ?? []).includes(pid)) throw new EngineError('NOT_YOUR_TURN');
      passNext(state, ctx);
      break;
    }
    case 'ACCUSE': {
      if (perms.has('play.self')) accuse(state, actingPlayer(state, actor, perms), cmd.targetId, ctx);
      else if (perms.has('day.nominate')) accuse(state, null, cmd.targetId, ctx);
      else throw new EngineError('NOT_ALLOWED');
      break;
    }
    case 'NOMINATE': {
      requirePerm(perms, 'day.nominate');
      accuse(state, null, cmd.targetId, ctx);
      break;
    }
    case 'WITHDRAW_ACCUSATION': {
      withdrawAccusation(state, actingPlayer(state, actor, perms), ctx);
      break;
    }
    case 'VOTE': {
      const pid = actingPlayer(state, actor, perms);
      castVote(state, pid, cmd.targetId, ctx);
      if (state.mode === 'single_device') passNext(state, ctx);
      break;
    }
    case 'ADVANCE': {
      requirePerm(perms, 'flow.advance');
      if (state.paused) throw new EngineError('PAUSED');
      advance(state, ctx, 'manual');
      break;
    }
    case 'PAUSE': {
      requirePerm(perms, 'flow.pause');
      if (state.paused) return { state: prev, events: [], changed: false };
      pauseTimer(state, opts.now);
      emit(ctx, { type: 'GAME_PAUSED', visibility: 'public', payload: {} });
      cue(ctx, { key: 'paused' });
      break;
    }
    case 'RESUME': {
      requirePerm(perms, 'flow.pause');
      if (!state.paused) return { state: prev, events: [], changed: false };
      resumeTimer(state, opts.now);
      emit(ctx, { type: 'GAME_RESUMED', visibility: 'public', payload: {} });
      cue(ctx, { key: 'resumed' });
      break;
    }
    case 'END_GAME': {
      requirePerm(perms, 'flow.end');
      gameOver(state, abortedResult(), ctx);
      break;
    }
    case 'MOD_ASSIGN_ROLE': {
      requirePerm(perms, 'admin.roles');
      requirePhase(state, 'ROLE_DISTRIBUTION');
      if (state.settings.distribution === 'random') throw new EngineError('NOT_ALLOWED', 'random distribution');
      assignRole(state, cmd.playerId, cmd.roleId);
      adminLog(ctx, 'assign_role', { playerId: cmd.playerId, roleId: cmd.roleId });
      emit(ctx, { type: 'ROLE_CHANGED', visibility: 'moderator', payload: { playerId: cmd.playerId, roleId: cmd.roleId } });
      break;
    }
    case 'MOD_SET_FACTION': {
      requirePerm(perms, 'admin.roles');
      requirePhase(state, 'ROLE_DISTRIBUTION');
      if (state.settings.distribution === 'random') throw new EngineError('NOT_ALLOWED', 'random distribution');
      setFaction(state, cmd.playerId, cmd.faction);
      adminLog(ctx, 'set_faction', { playerId: cmd.playerId, faction: cmd.faction });
      break;
    }
    case 'MOD_RANDOMIZE': {
      requirePerm(perms, 'admin.roles');
      requirePhase(state, 'ROLE_DISTRIBUTION');
      distributeRandom(state, opts.rng);
      adminLog(ctx, 'randomize', {});
      break;
    }
    case 'MOD_SET_LOVERS': {
      requirePerm(perms, 'admin.roles');
      requirePhase(state, 'ROLE_DISTRIBUTION');
      if (!state.settings.lovers.enabled) throw new EngineError('NOT_ALLOWED', 'lovers disabled');
      if (cmd.a && cmd.b) linkLovers(state, cmd.a, cmd.b);
      else clearLovers(state);
      adminLog(ctx, 'set_lovers', { a: cmd.a, b: cmd.b });
      break;
    }
    case 'MOD_CONFIRM_ROLES': {
      requirePerm(perms, 'admin.roles');
      requirePhase(state, 'ROLE_DISTRIBUTION');
      const issues = validateAssignments(state);
      const errors = issues.filter((i) => i.severity === 'error');
      if (errors.length) throw new EngineError('INVALID_CONFIG', 'assignments', { issues: errors });
      emitAssignments(state, ctx, 'ROLES_CONFIRMED', true);
      adminLog(ctx, 'confirm_roles', {});
      startRoleReveal(state, ctx);
      break;
    }
    case 'MOD_KILL': {
      requirePerm(perms, 'admin.life');
      requirePhase(state, 'ROLE_REVEAL', 'NIGHT', 'MORNING', 'DISCUSSION', 'ACCUSATION', 'DEFENSE', 'VOTING', 'ELIMINATION');
      const target = state.players[cmd.playerId];
      if (!target) throw new EngineError('NOT_FOUND');
      if (!target.alive) throw new EngineError('NOT_ALIVE');
      killPlayers(state, new Map([[cmd.playerId, 'moderator' as const]]), ctx);
      state.log.push({ type: 'moderator_kill', round: state.round, playerId: cmd.playerId });
      adminLog(ctx, 'kill', { playerId: cmd.playerId });
      const win = evaluateWin(state);
      if (win) gameOver(state, win, ctx);
      break;
    }
    case 'MOD_REVIVE': {
      requirePerm(perms, 'admin.life');
      requirePhase(state, 'ROLE_REVEAL', 'NIGHT', 'MORNING', 'DISCUSSION', 'ACCUSATION', 'DEFENSE', 'VOTING', 'ELIMINATION');
      revivePlayer(state, cmd.playerId, ctx);
      adminLog(ctx, 'revive', { playerId: cmd.playerId });
      const win = evaluateWin(state);
      if (win) {
        gameOver(state, win, ctx);
        break;
      }
      // The revival may undo a faction win that was waiting for its
      // announcement; a jester who was voted out keeps their win.
      if (state.pendingWin && state.pendingWin.endedBy !== 'jester') state.pendingWin = null;
      break;
    }
    case 'MOD_RESOLVE_TIE': {
      requirePerm(perms, 'admin.tie');
      resolveTie(state, cmd.playerId, ctx);
      adminLog(ctx, 'resolve_tie', { playerId: cmd.playerId });
      break;
    }
    default: {
      const never: never = cmd;
      throw new EngineError('INVALID_ACTION', String((never as { type?: string }).type));
    }
  }

  autoAdvance(state, ctx);
  if (ctx.cues.length) state.narration = { seq: state.narration.seq + 1, cues: ctx.cues };
  state.updatedAt = opts.now;
  state.eventSeq += ctx.events.length;
  return { state, events: ctx.events, changed: true };
}
