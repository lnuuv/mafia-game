import { alivePlayers, allPlayers, getStatus, hasStatus, loverPartner } from './helpers';
import { getRole } from './roles/registry';
import type { FactionId, GameState, PlayerId, WinEndedBy, WinResult } from './types';

/**
 * Victory is computed from: primary role (independent objectives), faction,
 * statuses (lovers), earlier independent wins and the configuration.
 * A status never changes a player's faction.
 */
export function evaluateWin(state: GameState): WinResult | null {
  const alive = alivePlayers(state);
  if (alive.length === 0) return buildResult(state, 'draw', null);

  const lovers = state.settings.lovers;
  if (lovers.enabled && lovers.winIfLastTwo && alive.length === 2) {
    const [a, b] = alive;
    if (hasStatus(a, 'lover') && getStatus(a, 'lover')?.linkedTo === b.id) return buildResult(state, 'lovers', null);
  }

  const mafiaAlive = alive.filter((p) => p.faction === 'mafia').length;
  const othersAlive = alive.length - mafiaAlive;
  if (mafiaAlive === 0) return buildResult(state, 'town', 'town');
  if (state.settings.win.mafiaWinsAtParity ? mafiaAlive >= othersAlive : othersAlive === 0) {
    return buildResult(state, 'mafia', 'mafia');
  }
  return null;
}

/** Jester voted out with "jester ends game" enabled. */
export function jesterResult(state: GameState): WinResult {
  return buildResult(state, 'jester', 'independent');
}

export function abortedResult(): WinResult {
  return { endedBy: 'aborted', winningFaction: null, winners: [], reasons: {} };
}

export function buildResult(state: GameState, endedBy: WinEndedBy, faction: FactionId | null): WinResult {
  const reasons: WinResult['reasons'] = {};
  const players = allPlayers(state);

  if (faction && faction !== 'independent') {
    for (const p of players) {
      if (p.faction === faction && p.role && getRole(p.role).winCondition === 'faction') reasons[p.id] = 'faction';
    }
  }
  if (endedBy === 'lovers') {
    for (const p of alivePlayers(state)) reasons[p.id] = 'lovers';
  }
  // Independent objectives are evaluated whatever the main outcome.
  for (const id of state.independentWinners) reasons[id] = 'jester';
  for (const p of players) {
    if (p.role && getRole(p.role).winCondition === 'survivor') {
      const ok = state.settings.roleRules.survivor.mustBeAliveAtEnd ? p.alive : true;
      if (ok && endedBy !== 'draw') reasons[p.id] = 'survivor';
    }
  }
  // Optional variant: a lover shares their partner's victory.
  if (state.settings.lovers.enabled && state.settings.lovers.sharedVictory) {
    for (const p of players) {
      const partner = loverPartner(state, p);
      if (partner && reasons[partner.id] && !reasons[p.id]) reasons[p.id] = 'lovers';
    }
  }
  const winners = Object.keys(reasons) as PlayerId[];
  return { endedBy, winningFaction: faction, winners, reasons };
}
