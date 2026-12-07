import { EngineError } from './errors';
import type { Rng } from './rng';
import { expireStatuses } from './statuses';
import type { GameEvent, GameState, NarrationCue, Phase } from './types';

/** Mutable context threaded through one command application. */
export interface Ctx {
  now: number;
  rng: Rng;
  events: GameEvent[];
  cues: NarrationCue[];
}

/** The validated state machine. Any other transition is rejected. */
export const TRANSITIONS: Record<Phase, Phase[]> = {
  LOBBY: ['ROLE_DISTRIBUTION', 'ROLE_REVEAL'],
  ROLE_DISTRIBUTION: ['ROLE_REVEAL', 'GAME_OVER'],
  ROLE_REVEAL: ['NIGHT', 'GAME_OVER'],
  NIGHT: ['MORNING', 'GAME_OVER'],
  MORNING: ['DISCUSSION', 'GAME_OVER'],
  DISCUSSION: ['ACCUSATION', 'VOTING', 'NIGHT', 'GAME_OVER'],
  ACCUSATION: ['DEFENSE', 'VOTING', 'NIGHT', 'GAME_OVER'],
  DEFENSE: ['VOTING', 'GAME_OVER'],
  VOTING: ['VOTING', 'DEFENSE', 'ELIMINATION', 'NIGHT', 'GAME_OVER'],
  ELIMINATION: ['NIGHT', 'GAME_OVER'],
  GAME_OVER: [],
};

export function canTransition(from: Phase, to: Phase): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transition(state: GameState, to: Phase, ctx: Ctx): void {
  const from = state.phase;
  if (!canTransition(from, to)) throw new EngineError('INVALID_TRANSITION', `${from} -> ${to}`);
  state.phase = to;
  expireStatuses(state, to);
  ctx.events.push({ type: 'PHASE_CHANGED', visibility: 'public', payload: { from, to, round: state.round } });
}

/** Seconds configured for a phase timer, honouring mode-specific rules. */
export function phaseTimerSeconds(state: GameState, phase: Phase): number | null {
  const t = state.settings.timers;
  const single = state.mode === 'single_device';
  switch (phase) {
    case 'ROLE_REVEAL':
      return single ? null : t.roleReveal; // pass-and-play is paced by the hand-over
    case 'NIGHT':
      if (single) return null;
      return state.settings.night.flow === 'simultaneous' ? t.night : t.nightStep;
    case 'MORNING':
      return t.morning;
    case 'DISCUSSION':
      return t.discussion;
    case 'ACCUSATION':
      return t.accusation;
    case 'DEFENSE':
      return t.defense;
    case 'VOTING':
      return single ? null : t.voting;
    case 'ELIMINATION':
      return t.elimination;
    default:
      return null;
  }
}

export function setTimer(state: GameState, seconds: number | null, ctx: Ctx): void {
  if (seconds === null || seconds <= 0) {
    state.timer = { endsAt: null, durationMs: null, pausedRemainingMs: null };
    return;
  }
  const ms = Math.round(seconds * 1000);
  state.timer = state.paused
    ? { endsAt: null, durationMs: ms, pausedRemainingMs: ms }
    : { endsAt: ctx.now + ms, durationMs: ms, pausedRemainingMs: null };
}

export function timerExpired(state: GameState, now: number): boolean {
  return !state.paused && state.timer.endsAt !== null && now >= state.timer.endsAt;
}

export function pauseTimer(state: GameState, now: number): void {
  if (state.paused) return;
  state.paused = true;
  if (state.timer.endsAt !== null) {
    state.timer = { ...state.timer, pausedRemainingMs: Math.max(0, state.timer.endsAt - now), endsAt: null };
  }
}

export function resumeTimer(state: GameState, now: number): void {
  if (!state.paused) return;
  state.paused = false;
  if (state.timer.pausedRemainingMs !== null) {
    state.timer = { ...state.timer, endsAt: now + state.timer.pausedRemainingMs, pausedRemainingMs: null };
  }
}

export function cue(ctx: Ctx, c: NarrationCue): void {
  ctx.cues.push(c);
}

export function emit(ctx: Ctx, event: GameEvent): void {
  ctx.events.push(event);
}
