import { EngineError } from '../errors';
import { aliveIds } from '../helpers';
import type { Ctx } from '../phases';
import { cue, emit, phaseTimerSeconds, setTimer, transition } from '../phases';
import type { DayState, GameState, PlayerId } from '../types';
import { eligibleVoters } from './voting';

export function freshDay(): DayState {
  return {
    accusations: [],
    accused: [],
    defenseQueue: [],
    defenseIndex: 0,
    candidates: [],
    ballot: 1,
    votes: {},
    revotes: 0,
    defenseRepeats: 0,
    lastResult: null,
    awaitingModeratorTie: false,
  };
}

export function startDiscussion(state: GameState, ctx: Ctx): void {
  transition(state, 'DISCUSSION', ctx);
  state.night = null;
  state.day = freshDay();
  setTimer(state, phaseTimerSeconds(state, 'DISCUSSION'), ctx);
  cue(ctx, { key: 'discussion_start' });
}

export function startAccusation(state: GameState, ctx: Ctx): void {
  transition(state, 'ACCUSATION', ctx);
  setTimer(state, phaseTimerSeconds(state, 'ACCUSATION'), ctx);
  cue(ctx, { key: 'accusation_start' });
}

export function accuse(state: GameState, accuserId: PlayerId | null, accusedId: PlayerId, ctx: Ctx): void {
  const day = state.day;
  if (state.phase !== 'ACCUSATION' || !day) throw new EngineError('INVALID_PHASE');
  const target = state.players[accusedId];
  if (!target?.alive) throw new EngineError('INVALID_TARGET');
  if (accuserId !== null) {
    const accuser = state.players[accuserId];
    if (!accuser) throw new EngineError('NOT_FOUND');
    if (!accuser.alive) throw new EngineError('NOT_ALIVE');
    if (accuserId === accusedId) throw new EngineError('INVALID_TARGET', 'self');
    // One active accusation per player; accusing again replaces the previous one.
    day.accusations = day.accusations.filter((a) => a.accuserId !== accuserId);
    day.accusations.push({ accuserId, accusedId });
  } else {
    // Group nomination (single-device or moderator): toggles the nomination.
    const exists = day.accusations.some((a) => a.accuserId === null && a.accusedId === accusedId);
    day.accusations = exists
      ? day.accusations.filter((a) => !(a.accuserId === null && a.accusedId === accusedId))
      : [...day.accusations, { accuserId: null, accusedId }];
  }
  emit(ctx, { type: 'ACCUSATION_SUBMITTED', visibility: 'public', payload: { round: state.round, accuserId, accusedId } });
}

export function withdrawAccusation(state: GameState, accuserId: PlayerId, ctx: Ctx): void {
  const day = state.day;
  if (state.phase !== 'ACCUSATION' || !day) throw new EngineError('INVALID_PHASE');
  day.accusations = day.accusations.filter((a) => a.accuserId !== accuserId);
  emit(ctx, { type: 'ACCUSATION_WITHDRAWN', visibility: 'public', payload: { round: state.round, accuserId } });
}

/** Players on trial: group nominations always count, others need the threshold. */
export function computeAccused(state: GameState): PlayerId[] {
  const day = state.day;
  if (!day) return [];
  const counts = new Map<PlayerId, number>();
  const nominated = new Set<PlayerId>();
  for (const a of day.accusations) {
    if (!state.players[a.accusedId]?.alive) continue;
    if (a.accuserId === null) nominated.add(a.accusedId);
    else counts.set(a.accusedId, (counts.get(a.accusedId) ?? 0) + 1);
  }
  const threshold = Math.max(1, state.settings.day.accusationThreshold);
  const list = aliveIds(state).filter((id) => nominated.has(id) || (counts.get(id) ?? 0) >= threshold);
  return list.sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
}

export function startDefense(state: GameState, queue: PlayerId[], ctx: Ctx): void {
  const day = state.day;
  if (!day) throw new EngineError('INVALID_PHASE');
  transition(state, 'DEFENSE', ctx);
  day.defenseQueue = queue;
  day.defenseIndex = 0;
  setTimer(state, phaseTimerSeconds(state, 'DEFENSE'), ctx);
  emit(ctx, { type: 'DEFENSE_STARTED', visibility: 'public', payload: { round: state.round, playerId: queue[0] } });
  cue(ctx, { key: 'defense_start', playerId: queue[0] });
}

/** Next defendant. Returns true when every accused player has spoken. */
export function nextDefendant(state: GameState, ctx: Ctx): boolean {
  const day = state.day;
  if (!day) return true;
  day.defenseIndex += 1;
  if (day.defenseIndex >= day.defenseQueue.length) return true;
  const id = day.defenseQueue[day.defenseIndex];
  setTimer(state, phaseTimerSeconds(state, 'DEFENSE'), ctx);
  emit(ctx, { type: 'DEFENSE_STARTED', visibility: 'public', payload: { round: state.round, playerId: id } });
  cue(ctx, { key: 'defense_start', playerId: id });
  return false;
}

export function startVoting(state: GameState, candidates: PlayerId[], ctx: Ctx, isRevote = false): void {
  const day = state.day;
  if (!day) throw new EngineError('INVALID_PHASE');
  transition(state, 'VOTING', ctx);
  day.candidates = candidates;
  day.votes = {};
  if (isRevote) day.ballot += 1;
  setTimer(state, phaseTimerSeconds(state, 'VOTING'), ctx);
  if (state.mode === 'single_device') {
    const queue = eligibleVoters(state).map((p) => p.id);
    state.pass = queue.length ? { purpose: 'vote', queue, index: 0, revealed: false } : null;
  }
  cue(ctx, { key: isRevote ? 'revote' : 'voting_start' });
  if (state.pass) cue(ctx, { key: 'pass_phone', playerId: state.pass.queue[0] });
}
