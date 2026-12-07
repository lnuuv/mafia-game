import { alivePlayers } from '../../helpers';
import type { ActionKind, GameState, PlayerId, PlayerState } from '../../types';
import type { ActionOption, RoleHandler } from '../handler-types';

export interface TargetRule {
  allowSelf: boolean;
  /** Max number of times the action may target the actor (only with allowSelf). */
  selfLimit?: number;
  /** Forbid targeting the same player as last time this action was used. */
  noRepeat?: boolean;
  /** Exclude players of the mafia faction (mafia kill when teammates are known). */
  excludeMafia?: boolean;
}

export function legalTargets(state: GameState, actor: PlayerState, kind: ActionKind, rule: TargetRule): PlayerId[] {
  return alivePlayers(state)
    .filter((t) => {
      if (t.id === actor.id) {
        if (!rule.allowSelf) return false;
        if (rule.selfLimit !== undefined && (actor.runtime.selfUses[kind] ?? 0) >= rule.selfLimit) return false;
      }
      if (rule.noRepeat && actor.runtime.lastTargets[kind] === t.id) return false;
      if (rule.excludeMafia && t.faction === 'mafia') return false;
      return true;
    })
    .map((t) => t.id);
}

/** Builds an option honouring limited uses and lost abilities. */
export function option(actor: PlayerState, kind: ActionKind, targets: PlayerId[]): ActionOption {
  const uses = actor.runtime.usesLeft[kind];
  if (actor.runtime.abilityLost) {
    return { kind, targets: [], usesLeft: uses ?? null, disabledReason: 'ability_lost' };
  }
  if (uses !== undefined && uses <= 0) {
    return { kind, targets: [], usesLeft: 0, disabledReason: 'no_uses' };
  }
  return { kind, targets, usesLeft: uses ?? null };
}

/** Handler for roles with a single targeted night action. */
export function singleTargetHandler(
  kind: ActionKind,
  rule: (state: GameState) => TargetRule,
): RoleHandler {
  return {
    nightOptions(state, player) {
      return [option(player, kind, legalTargets(state, player, kind, rule(state)))];
    },
  };
}
