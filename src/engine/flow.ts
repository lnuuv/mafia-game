import { computeAccused, startAccusation, startDefense, startDiscussion, startVoting, nextDefendant } from './day/day';
import { allVotesIn, tallyVotes } from './day/voting';
import { EngineError } from './errors';
import { aliveIds, allPlayers } from './helpers';
import { eliminateByVote, publicRevealFor } from './life';
import { advanceNightStep, isStepComplete, resolveNight, skipRemainingInStep, startNight } from './night/night';
import type { Ctx } from './phases';
import { cue, emit, phaseTimerSeconds, setTimer, transition } from './phases';
import type { GameState, WinResult } from './types';
import { evaluateWin } from './win';

export type AdvanceCause = 'timeout' | 'manual' | 'complete';

export function startRoleReveal(state: GameState, ctx: Ctx): void {
  transition(state, 'ROLE_REVEAL', ctx);
  state.distributionConfirmed = true;
  state.roleRevealReady = [];
  setTimer(state, phaseTimerSeconds(state, 'ROLE_REVEAL'), ctx);
  if (state.mode === 'single_device') {
    state.pass = { purpose: 'reveal', queue: [...state.seatOrder], index: 0, revealed: false };
  }
  cue(ctx, { key: 'role_reveal' });
  if (state.pass) cue(ctx, { key: 'pass_phone', playerId: state.pass.queue[0] });
}

export function gameOver(state: GameState, result: WinResult, ctx: Ctx): void {
  transition(state, 'GAME_OVER', ctx);
  state.win = result;
  state.pendingWin = null;
  state.status = 'finished';
  state.pass = null;
  state.paused = false;
  setTimer(state, null, ctx);
  cue(ctx, { key: 'game_over', result: result.endedBy });
  emit(ctx, { type: result.endedBy === 'aborted' ? 'GAME_ABORTED' : 'GAME_WON', visibility: 'public', payload: { ...result } });
}

function endDiscussion(state: GameState, ctx: Ctx): void {
  if (state.settings.day.accusationEnabled) startAccusation(state, ctx);
  else startVoting(state, aliveIds(state), ctx);
}

function endAccusation(state: GameState, ctx: Ctx): void {
  const day = state.day!;
  const accused = computeAccused(state);
  day.accused = accused;
  if (accused.length === 0) {
    if (state.settings.day.noAccusation === 'vote_all') startVoting(state, aliveIds(state), ctx);
    else startNight(state, ctx);
    return;
  }
  if (state.settings.day.defenseEnabled) startDefense(state, accused, ctx);
  else startVoting(state, accused, ctx);
}

function enterElimination(state: GameState, ctx: Ctx): void {
  transition(state, 'ELIMINATION', ctx);
  setTimer(state, state.day?.awaitingModeratorTie ? null : phaseTimerSeconds(state, 'ELIMINATION'), ctx);
}

export function closeVoting(state: GameState, ctx: Ctx): void {
  const day = state.day;
  if (!day) throw new EngineError('INVALID_PHASE');
  const result = tallyVotes(state, ctx);
  day.lastResult = result;
  state.pass = null;
  emit(ctx, { type: 'VOTING_RESOLVED', visibility: 'public', payload: { round: state.round, ...result } });

  switch (result.outcome) {
    case 'tie_revote':
      day.revotes += 1;
      cue(ctx, { key: 'vote_tie' });
      startVoting(state, result.tie, ctx, true);
      return;
    case 'tie_defense':
      day.defenseRepeats += 1;
      cue(ctx, { key: 'vote_tie' });
      startDefense(state, result.tie, ctx);
      return;
    case 'tie_moderator':
      day.awaitingModeratorTie = true;
      cue(ctx, { key: 'vote_tie' });
      enterElimination(state, ctx);
      return;
    default:
      break;
  }
  enterElimination(state, ctx);
  if (result.eliminatedId) {
    eliminateByVote(state, result.eliminatedId, ctx);
    state.log.push({ type: 'vote_result', round: state.round, result, revealed: publicRevealFor(state, result.eliminatedId) });
    cue(ctx, { key: 'vote_eliminated', playerId: result.eliminatedId });
  } else {
    state.log.push({ type: 'vote_result', round: state.round, result });
    cue(ctx, { key: result.tie.length ? 'vote_tie' : 'vote_none' });
  }
  state.pendingWin = state.pendingWin ?? evaluateWin(state);
}

/** Moderator decision for a tie (Mode 4). */
export function resolveTie(state: GameState, playerId: string | null, ctx: Ctx): void {
  const day = state.day;
  if (state.phase !== 'ELIMINATION' || !day?.awaitingModeratorTie || !day.lastResult) throw new EngineError('INVALID_PHASE');
  if (playerId !== null && !day.lastResult.tie.includes(playerId)) throw new EngineError('INVALID_TARGET');
  day.awaitingModeratorTie = false;
  const result = { ...day.lastResult, eliminatedId: playerId };
  day.lastResult = result;
  if (playerId) {
    eliminateByVote(state, playerId, ctx);
    state.log.push({ type: 'vote_result', round: state.round, result, revealed: publicRevealFor(state, playerId) });
    cue(ctx, { key: 'vote_eliminated', playerId });
  } else {
    state.log.push({ type: 'vote_result', round: state.round, result });
    cue(ctx, { key: 'vote_none' });
  }
  state.pendingWin = state.pendingWin ?? evaluateWin(state);
  setTimer(state, phaseTimerSeconds(state, 'ELIMINATION'), ctx);
}

function afterAnnouncement(state: GameState, ctx: Ctx, next: () => void): void {
  if (state.pendingWin) gameOver(state, state.pendingWin, ctx);
  else next();
}

/** Single-device: hand the phone to the next player, or finish the round of turns. */
export function passNext(state: GameState, ctx: Ctx): void {
  const pass = state.pass;
  if (!pass) return;
  pass.index += 1;
  pass.revealed = false;
  if (pass.index < pass.queue.length) {
    cue(ctx, { key: 'pass_phone', playerId: pass.queue[pass.index] });
    return;
  }
  const purpose = pass.purpose;
  state.pass = null;
  if (purpose === 'reveal') startNight(state, ctx);
  else if (purpose === 'night') resolveNight(state, ctx);
  else closeVoting(state, ctx);
}

/**
 * Ends the current phase (or night step / defendant) and moves on.
 * Used for timeouts, authorised manual advances and automatic completion.
 */
export function advance(state: GameState, ctx: Ctx, cause: AdvanceCause): void {
  switch (state.phase) {
    case 'LOBBY':
    case 'ROLE_DISTRIBUTION':
      throw new EngineError('INVALID_PHASE');
    case 'ROLE_REVEAL':
      state.pass = null;
      state.roleRevealReady = [...state.seatOrder];
      startNight(state, ctx);
      return;
    case 'NIGHT': {
      if (state.mode === 'single_device') {
        // Skip the current holder's turn.
        const holder = state.pass?.queue[state.pass.index];
        if (holder && state.night) {
          const done = state.night.done.all ?? [];
          if (!done.includes(holder)) state.night.done.all = [...done, holder];
        }
        passNext(state, ctx);
        return;
      }
      if (cause !== 'complete') skipRemainingInStep(state);
      if (advanceNightStep(state, ctx)) resolveNight(state, ctx);
      return;
    }
    case 'MORNING':
      afterAnnouncement(state, ctx, () => startDiscussion(state, ctx));
      return;
    case 'DISCUSSION':
      endDiscussion(state, ctx);
      return;
    case 'ACCUSATION':
      endAccusation(state, ctx);
      return;
    case 'DEFENSE':
      if (nextDefendant(state, ctx)) startVoting(state, state.day!.defenseQueue, ctx);
      return;
    case 'VOTING':
      closeVoting(state, ctx);
      return;
    case 'ELIMINATION':
      if (state.day?.awaitingModeratorTie) {
        if (cause === 'timeout') return;
        throw new EngineError('NOT_ALLOWED', 'tie must be resolved by the moderator');
      }
      afterAnnouncement(state, ctx, () => startNight(state, ctx));
      return;
    case 'GAME_OVER':
      throw new EngineError('GAME_OVER');
  }
}

/** Automatic completion: everybody ready / acted / voted. */
export function autoAdvance(state: GameState, ctx: Ctx): void {
  for (let guard = 0; guard < 25; guard++) {
    if (state.paused || state.status !== 'active') return;
    if (state.phase === 'ROLE_REVEAL' && state.mode !== 'single_device') {
      const everyone = allPlayers(state).every((p) => state.roleRevealReady.includes(p.id));
      if (!everyone) return;
      startNight(state, ctx);
      continue;
    }
    if (state.phase === 'NIGHT' && state.mode !== 'single_device' && isStepComplete(state, ctx.now)) {
      advance(state, ctx, 'complete');
      continue;
    }
    // On a shared phone the ballot closes when the phone has gone round (passNext),
    // or at once when nobody can vote.
    if (state.phase === 'VOTING' && (state.mode !== 'single_device' || !state.pass) && allVotesIn(state)) {
      closeVoting(state, ctx);
      continue;
    }
    return;
  }
}
