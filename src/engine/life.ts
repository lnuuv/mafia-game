import { applyLoverLink } from './night/effects';
import type { Ctx } from './phases';
import { emit } from './phases';
import { getRole } from './roles/registry';
import { jesterResult } from './win';
import type { DeathCause, FactionId, GameState, PlayerId, RoleId } from './types';

/** What the public learns about a dead player, per the announcement settings. */
export function publicRevealFor(state: GameState, id: PlayerId): RoleId | FactionId | undefined {
  const p = state.players[id];
  const mode = state.settings.announcements.revealOnDeath;
  if (mode === 'role') return p.role ?? undefined;
  if (mode === 'faction') return p.faction ?? undefined;
  return undefined;
}

/**
 * Marks players dead (with the lovers' death link) and records the events.
 * Returns every player that died, including heartbreak victims.
 */
export function killPlayers(state: GameState, deaths: Map<PlayerId, DeathCause>, ctx: Ctx): PlayerId[] {
  applyLoverLink(state, deaths);
  const died: PlayerId[] = [];
  for (const [id, cause] of deaths) {
    const p = state.players[id];
    if (!p || !p.alive) continue;
    p.alive = false;
    p.deathRound = state.round;
    p.deathCause = cause;
    p.publiclyRevealed = state.settings.announcements.revealOnDeath;
    died.push(id);
    emit(ctx, { type: 'PLAYER_ELIMINATED', visibility: 'public', payload: { playerId: id, round: state.round, cause, phase: state.phase } });
    if (cause === 'heartbreak') state.log.push({ type: 'heartbreak', round: state.round, playerId: id });
  }
  return died;
}

/** Day-vote elimination, including the jester's independent objective. */
export function eliminateByVote(state: GameState, id: PlayerId, ctx: Ctx): PlayerId[] {
  const died = killPlayers(state, new Map([[id, 'vote' as DeathCause]]), ctx);
  const p = state.players[id];
  if (p.role && getRole(p.role).winCondition === 'jester' && !state.independentWinners.includes(id)) {
    state.independentWinners.push(id);
    state.log.push({ type: 'jester_win', round: state.round, playerId: id });
    if (state.settings.roleRules.jester.endsGame) state.pendingWin = jesterResult(state);
  }
  return died;
}

export function revivePlayer(state: GameState, id: PlayerId, ctx: Ctx): void {
  const p = state.players[id];
  if (!p || p.alive) return;
  p.alive = true;
  delete p.deathRound;
  delete p.deathCause;
  p.publiclyRevealed = 'none';
  state.log.push({ type: 'moderator_revive', round: state.round, playerId: id });
  emit(ctx, { type: 'PLAYER_REVIVED', visibility: 'public', payload: { playerId: id, round: state.round } });
}
